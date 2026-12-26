import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { after, before, describe, test } from 'node:test';
import { app } from '../backend/src/app.js';
import { env } from '../backend/src/config/env.js';
import { prisma } from '../backend/src/db/prisma.js';

describe('Odstranění kategorie (MongoDB)', () => {
  const server = app.listen(0, '127.0.0.1');
  const groupId = randomUUID();
  const users: string[] = [];
  let base: string;
  let tereza: string;
  let adam: string;
  let klara: string;

  function request(method: string, path: string, cookie?: string, body?: object) {
    return fetch(base + path, {
      method,
      headers: {
        ...(cookie && { Cookie: cookie }),
        ...(body && { 'Content-Type': 'application/json', Origin: env.corsOrigin }),
      },
      body: body && JSON.stringify(body),
    });
  }

  async function signup() {
    const response = await request('POST', '/api/auth/sign-up/email', undefined, {
      name: 'Test',
      surname: 'Odstranění kategorie',
      email: `${randomUUID()}@example.com`,
      password: 'Heslo12345!',
    });
    assert.equal(response.status, 200);
    users.push((await response.json()).user.id);
    const cookie = response.headers.get('set-cookie')?.split(';')[0];
    assert.ok(cookie);
    return cookie;
  }

  async function createCategory(cookie: string, organizationId?: string) {
    const response = await request('POST', '/api/categories', cookie, {
      name: `Sport ${randomUUID()}`,
      color: 'green',
      icon: 'ball',
      ...(organizationId && { organizationId }),
    });
    assert.equal(response.status, 201);
    return (await response.json()).id as string;
  }

  function createActivity(userId: string, categoryIds: string[]) {
    return prisma.activity.create({
      data: {
        name: 'Výlet',
        startedAt: new Date('2026-12-01T08:00:00Z'),
        endedAt: new Date('2026-12-01T12:00:00Z'),
        userId,
        categoryIds,
      },
    });
  }

  before(async () => {
    await once(server, 'listening');
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    tereza = await signup();
    adam = await signup();
    klara = await signup();
    await prisma.organization.create({
      data: { id: groupId, name: 'Turistika', slug: groupId, createdAt: new Date() },
    });
    await prisma.member.createMany({
      data: [
        { userId: users[0], role: 'owner' },
        { userId: users[1], role: 'member' },
      ].map((member) => ({
        ...member,
        id: randomUUID(),
        organizationId: groupId,
        createdAt: new Date(),
      })),
    });
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    try {
      const owner = { userId: { in: users } };
      await prisma.activity.deleteMany({ where: owner });
      await prisma.category.deleteMany({ where: { OR: [owner, { organizationId: groupId }] } });
      await prisma.member.deleteMany({ where: { organizationId: groupId } });
      await prisma.organization.delete({ where: { id: groupId } });
      await prisma.session.deleteMany({ where: owner });
      await prisma.account.deleteMany({ where: owner });
      await prisma.user.deleteMany({ where: { id: { in: users } } });
    } finally {
      await prisma.$disconnect();
    }
  });

  test('odstraní osobní kategorii a aktivity zachová bez této kategorie', async () => {
    const categoryId = await createCategory(tereza);
    const otherCategoryId = await createCategory(tereza);
    const activity = await createActivity(users[0], [categoryId, otherCategoryId]);
    const uncategorized = await createActivity(users[0], [categoryId]);

    const response = await request('DELETE', `/api/categories/${categoryId}`, tereza);
    assert.equal(response.status, 204);

    assert.equal(await prisma.category.findUnique({ where: { id: categoryId } }), null);
    const saved = await prisma.activity.findMany({
      where: { id: { in: [activity.id, uncategorized.id] } },
      orderBy: { name: 'asc' },
    });
    assert.deepEqual(Object.fromEntries(saved.map(({ id, categoryIds }) => [id, categoryIds])), {
      [activity.id]: [otherCategoryId],
      [uncategorized.id]: [],
    });
    const list = await request('GET', '/api/categories', tereza);
    const ids = (await list.json()).items.map(({ id }: { id: string }) => id);
    assert.ok(!ids.includes(categoryId));
  });

  test('vlastník skupiny odstraní skupinovou kategorii včetně vazeb u aktivit členů', async () => {
    const categoryId = await createCategory(tereza, groupId);
    const activity = await createActivity(users[1], [categoryId]);

    const response = await request('DELETE', `/api/categories/${categoryId}`, tereza);
    assert.equal(response.status, 204);

    assert.equal(await prisma.category.findUnique({ where: { id: categoryId } }), null);
    const saved = await prisma.activity.findUniqueOrThrow({ where: { id: activity.id } });
    assert.deepEqual(saved.categoryIds, []);
  });

  test('člen skupiny bez oprávnění kategorii neodstraní', async () => {
    const categoryId = await createCategory(tereza, groupId);

    const response = await request('DELETE', `/api/categories/${categoryId}`, adam);
    assert.equal(response.status, 403);
    assert.ok(await prisma.category.findUnique({ where: { id: categoryId } }));
  });

  test('cizí nebo neexistující kategorie vrací 404', async () => {
    const personal = await createCategory(tereza);
    const group = await createCategory(tereza, groupId);

    for (const id of [personal, group, randomUUID()]) {
      const response = await request('DELETE', `/api/categories/${id}`, klara);
      assert.equal(response.status, 404);
    }
    assert.equal(await prisma.category.count({ where: { id: { in: [personal, group] } } }), 2);
  });

  test('nepřihlášený uživatel dostane 401', async () => {
    const categoryId = await createCategory(tereza);

    const response = await request('DELETE', `/api/categories/${categoryId}`);
    assert.equal(response.status, 401);
    assert.ok(await prisma.category.findUnique({ where: { id: categoryId } }));
  });
});
