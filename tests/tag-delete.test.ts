import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { after, before, describe, test } from 'node:test';
import { tagSchema } from '@time-tracker/shared';
import { app } from '../backend/src/app.js';
import { env } from '../backend/src/config/env.js';
import { prisma } from '../backend/src/db/prisma.js';
import { ensureTagNameIndexes } from '../backend/src/db/tag-name-indexes.js';

describe('Odstranění štítku (MongoDB)', () => {
  const server = app.listen(0, '127.0.0.1');
  const groupId = randomUUID();
  const personalPath = '/api/users/tags';
  const deletedMessage = 'Štítek již neexistuje nebo byl odstraněn.';
  const users: string[] = [];
  let base: string;
  let tereza: string;
  let adam: string;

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
      surname: 'Odstranění štítku',
      email: `${randomUUID()}@example.com`,
      password: 'Heslo12345!',
    });
    assert.equal(response.status, 200);
    users.push((await response.json()).user.id);
    const cookie = response.headers.get('set-cookie')?.split(';')[0];
    assert.ok(cookie);
    return cookie;
  }

  async function create(path: string, cookie: string, name: string) {
    const response = await request('POST', path, cookie, { name });
    assert.equal(response.status, 201);
    return tagSchema.tagResponse.parse(await response.json());
  }

  function createActivity(userId: string, tagIds: string[]) {
    return prisma.activity.create({
      data: {
        name: 'Výlet',
        startedAt: new Date('2026-12-01T08:00:00Z'),
        endedAt: new Date('2026-12-01T09:00:00Z'),
        userId,
        tagIds,
      },
    });
  }

  before(async () => {
    await once(server, 'listening');
    await ensureTagNameIndexes();
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    tereza = await signup();
    adam = await signup();
    await prisma.organization.create({
      data: { id: groupId, name: 'Turistika', slug: groupId, createdAt: new Date() },
    });
    await prisma.member.create({
      data: {
        id: randomUUID(),
        userId: users[0],
        organizationId: groupId,
        role: 'owner',
        createdAt: new Date(),
      },
    });
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    try {
      const owner = { userId: { in: users } };
      await prisma.activity.deleteMany({ where: owner });
      await prisma.category.deleteMany({ where: owner });
      await prisma.tag.deleteMany({ where: { organizationId: groupId } });
      await prisma.personalTag.deleteMany({ where: owner });
      await prisma.member.deleteMany({ where: { organizationId: groupId } });
      await prisma.organization.deleteMany({ where: { id: groupId } });
      await prisma.session.deleteMany({ where: owner });
      await prisma.account.deleteMany({ where: owner });
      await prisma.user.deleteMany({ where: { id: { in: users } } });
    } finally {
      await prisma.$disconnect();
    }
  });

  test('seznam vrací počet aktivit, odstranění zachová aktivity i kategorii bez štítku', async () => {
    const tag = await create(personalPath, tereza, 'Nápady');
    const other = await create(personalPath, tereza, 'Les');
    const activities = await Promise.all([
      createActivity(users[0], [tag.id, other.id]),
      createActivity(users[0], [tag.id]),
    ]);
    const category = await request('POST', '/api/categories', tereza, {
      name: 'Sport',
      color: 'blue',
      icon: 'folder',
      tagIds: [tag.id, other.id],
    });
    assert.equal(category.status, 201);
    const categoryId = (await category.json()).id;

    const list = await request('GET', personalPath, tereza);
    assert.deepEqual(tagSchema.personalListResponse.parse(await list.json()).items, [
      { ...other, noteCount: 1 },
      { ...tag, noteCount: 2 },
    ]);

    const response = await request('DELETE', `${personalPath}/${tag.id}`, tereza);
    assert.equal(response.status, 204);

    const remaining = await request('GET', personalPath, tereza);
    assert.deepEqual(tagSchema.personalListResponse.parse(await remaining.json()).items, [
      { ...other, noteCount: 1 },
    ]);
    assert.equal(await prisma.personalTag.count({ where: { id: tag.id } }), 0);
    const saved = await prisma.activity.findMany({
      where: { id: { in: activities.map(({ id }) => id) } },
    });
    assert.equal(saved.length, 2);
    assert.deepEqual(new Set(saved.map(({ tagIds }) => tagIds.join())), new Set([other.id, '']));
    const savedCategory = await prisma.category.findUniqueOrThrow({ where: { id: categoryId } });
    assert.deepEqual(savedCategory.tagIds, [other.id]);
  });

  test('vyžaduje přihlášení a odstraní jen existující vlastní osobní štítek', async () => {
    const tag = await create(personalPath, tereza, 'Soukromý');
    const groupTag = await create(`/api/organizations/${groupId}/tags`, tereza, 'Skupinový');

    assert.equal((await request('DELETE', `${personalPath}/${tag.id}`)).status, 401);
    for (const [path, cookie] of [
      [`${personalPath}/${tag.id}`, adam],
      [`${personalPath}/${groupTag.id}`, tereza],
      [`${personalPath}/${randomUUID()}`, tereza],
    ]) {
      const response = await request('DELETE', path, cookie);
      assert.equal(response.status, 404);
      assert.equal((await response.json()).error, deletedMessage);
    }
    assert.equal(await prisma.personalTag.count({ where: { id: tag.id } }), 1);
    assert.equal(await prisma.tag.count({ where: { id: groupTag.id } }), 1);

    assert.equal((await request('DELETE', `${personalPath}/${tag.id}`, tereza)).status, 204);
    const repeated = await request('DELETE', `${personalPath}/${tag.id}`, tereza);
    assert.equal(repeated.status, 404);
    assert.equal((await repeated.json()).error, deletedMessage);
  });
});
