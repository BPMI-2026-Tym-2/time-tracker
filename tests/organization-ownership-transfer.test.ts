import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { Server } from 'node:http';
import { after, before, describe, test } from 'node:test';

// Requires MongoDB replica set. Keep test fixtures separate from application data.
process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL ??
  'mongodb://127.0.0.1:27017/time_tracker_ownership_transfer_test?replicaSet=rs0&directConnection=true';
process.env.BETTER_AUTH_URL ??= 'http://localhost:3001';
process.env.BETTER_AUTH_SECRET ??= 'ownership-transfer-test-secret-at-least-32-characters';
process.env.GOOGLE_CLIENT_ID ??= 'ownership-transfer-test';
process.env.GOOGLE_CLIENT_SECRET ??= 'ownership-transfer-test';

let auth: typeof import('../backend/src/config/auth.js').auth;
let prisma: typeof import('../backend/src/db/prisma.js').prisma;

type TestUser = { id: string; cookie: string };
const runId = randomUUID();
const users: Record<'tereza' | 'adam' | 'klara' | 'outsider', TestUser> = {} as never;
const organizationIds: string[] = [];
let server: Server;
let baseURL: string;

// Turistika: Tereza je vlastník, Adam a Klára členové
async function createTuristika() {
  const id = randomUUID();
  organizationIds.push(id);
  await prisma.organization.create({
    data: { id, name: 'Turistika', slug: id, createdAt: new Date() },
  });
  const memberIds = { tereza: randomUUID(), adam: randomUUID(), klara: randomUUID() };
  await prisma.member.createMany({
    data: (['tereza', 'adam', 'klara'] as const).map((name) => ({
      id: memberIds[name],
      organizationId: id,
      userId: users[name].id,
      role: name === 'tereza' ? 'owner' : 'member',
      createdAt: new Date(),
    })),
  });
  return { id, memberIds };
}

function transfer(organizationId: string, body: unknown, cookie?: string) {
  return fetch(`${baseURL}/api/organizations/${organizationId}/ownership-transfer`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: JSON.stringify(body),
  });
}

async function roles(organizationId: string) {
  const members = await prisma.member.findMany({ where: { organizationId } });
  return Object.fromEntries(members.map((member) => [member.userId, member.role]));
}

async function assertUnchanged(organizationId: string) {
  assert.deepEqual(await roles(organizationId), {
    [users.tereza.id]: 'owner',
    [users.adam.id]: 'member',
    [users.klara.id]: 'member',
  });
}

describe('Organization ownership transfer (HTTP + Better Auth + MongoDB replica set)', () => {
  before(async () => {
    const [appModule, authModule, prismaModule] = await Promise.all([
      import('../backend/src/app.js'),
      import('../backend/src/config/auth.js'),
      import('../backend/src/db/prisma.js'),
    ]);
    auth = authModule.auth;
    prisma = prismaModule.prisma;
    server = appModule.app.listen(0, '127.0.0.1');
    if (!server.listening) await once(server, 'listening');
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    baseURL = `http://127.0.0.1:${address.port}`;

    for (const name of ['tereza', 'adam', 'klara', 'outsider'] as const) {
      const { headers, response } = await auth.api.signUpEmail({
        body: {
          name: name[0].toUpperCase() + name.slice(1),
          surname: 'Test',
          email: `${name}-${runId}@example.com`,
          password: 'Test-password-1!',
        },
        returnHeaders: true,
      });
      const cookie = headers
        .getSetCookie()
        .map((value) => value.split(';')[0])
        .join('; ');
      assert.ok(cookie);
      users[name] = { id: response.user.id, cookie };
    }
  });

  after(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
    try {
      const userId = { in: Object.values(users).map((user) => user.id) };
      await prisma.member.deleteMany({ where: { organizationId: { in: organizationIds } } });
      await prisma.organization.deleteMany({ where: { id: { in: organizationIds } } });
      await prisma.session.deleteMany({ where: { userId } });
      await prisma.account.deleteMany({ where: { userId } });
      await prisma.user.deleteMany({ where: { id: userId } });
    } finally {
      await prisma.$disconnect();
    }
  });

  test('owner transfers ownership to a member and becomes an ordinary member', async () => {
    const { id, memberIds } = await createTuristika();

    const response = await transfer(id, { memberId: memberIds.adam }, users.tereza.cookie);
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.id, memberIds.adam);
    assert.equal(body.role, 'owner');
    assert.equal(body.name, 'Adam');

    assert.deepEqual(await roles(id), {
      [users.tereza.id]: 'member',
      [users.adam.id]: 'owner',
      [users.klara.id]: 'member',
    });

    // Původní vlastník už nemůže vlastnictví předat, nový vlastník ano
    assert.equal(
      (await transfer(id, { memberId: memberIds.klara }, users.tereza.cookie)).status,
      403,
    );
    assert.equal(
      (await transfer(id, { memberId: memberIds.tereza }, users.adam.cookie)).status,
      200,
    );
    await assertUnchanged(id);
  });

  test('missing or empty member returns 400 (A1) without changes', async () => {
    const { id } = await createTuristika();
    for (const body of [{}, { memberId: '' }, { memberId: '   ' }]) {
      const response = await transfer(id, body, users.tereza.cookie);
      assert.equal(response.status, 400);
      assert.deepEqual(await response.json(), { error: 'Vyberte nového vlastníka skupiny' });
    }
    await assertUnchanged(id);
  });

  test('transfer to yourself returns 400 without changes', async () => {
    const { id, memberIds } = await createTuristika();
    const response = await transfer(id, { memberId: memberIds.tereza }, users.tereza.cookie);
    assert.equal(response.status, 400);
    await assertUnchanged(id);
  });

  test('unauthenticated request returns 401 without changes', async () => {
    const { id, memberIds } = await createTuristika();
    assert.equal((await transfer(id, { memberId: memberIds.adam })).status, 401);
    await assertUnchanged(id);
  });

  test('ordinary member and outsider cannot transfer ownership (403)', async () => {
    const { id, memberIds } = await createTuristika();
    assert.equal(
      (await transfer(id, { memberId: memberIds.klara }, users.adam.cookie)).status,
      403,
    );
    assert.equal(
      (await transfer(id, { memberId: memberIds.adam }, users.outsider.cookie)).status,
      403,
    );
    await assertUnchanged(id);
  });

  test('member that is not in the group returns 404 without changes', async () => {
    const { id } = await createTuristika();
    const other = await createTuristika();
    for (const memberId of [randomUUID(), other.memberIds.adam]) {
      const response = await transfer(id, { memberId }, users.tereza.cookie);
      assert.equal(response.status, 404);
    }
    await assertUnchanged(id);
    await assertUnchanged(other.id);
  });
});
