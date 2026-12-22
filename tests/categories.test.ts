import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { after, before, describe, test } from 'node:test';
import { categorySchema, emptyCategoryName } from '@time-tracker/shared';
import { app } from '../backend/src/app.js';
import { env } from '../backend/src/config/env.js';
import { prisma } from '../backend/src/db/prisma.js';

describe('Vytvoření a načtení kategorií (MongoDB)', () => {
  const groupId = randomUUID();
  const server = app.listen(0, '127.0.0.1');
  const users: string[] = [];
  const path = '/api/categories';
  const appearance = { name: 'Osobní kategorie', color: 'purple', icon: 'calendar' };
  let baseURL: string;
  let owner: string;
  let member: string;
  let outsider: string;
  let personalIds: string[];
  let groupTagId: string;
  let foreignTagId: string;

  function request(url: string, cookie?: string, body?: object) {
    return fetch(baseURL + url, {
      method: body ? 'POST' : 'GET',
      headers: {
        ...(cookie && { Cookie: cookie }),
        ...(body && { 'Content-Type': 'application/json', Origin: env.corsOrigin }),
      },
      body: body && JSON.stringify(body),
    });
  }

  async function signup() {
    const response = await request('/api/auth/sign-up/email', undefined, {
      name: 'Test',
      surname: 'Kategorie',
      email: `${randomUUID()}@example.com`,
      password: 'Heslo12345!',
    });
    assert.equal(response.status, 200);
    users.push((await response.json()).user.id);
    const cookie = response.headers.get('set-cookie')?.split(';')[0];
    assert.ok(cookie);
    return cookie;
  }

  async function addTag(tagPath: string, cookie: string, name: string) {
    const response = await request(tagPath, cookie, { name, color: 'pink' });
    assert.equal(response.status, 201);
    return (await response.json()).id as string;
  }

  async function readCategories(cookie: string) {
    const response = await request(path, cookie);
    assert.equal(response.status, 200);
    return categorySchema.listResponse.parse(await response.json()).items;
  }

  before(async () => {
    await once(server, 'listening');
    baseURL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    owner = await signup();
    member = await signup();
    outsider = await signup();
    await prisma.organization.create({
      data: { id: groupId, name: 'Testovací skupina', slug: groupId, createdAt: new Date() },
    });
    await prisma.member.createMany({
      data: ['owner', 'member'].map((role, index) => ({
        id: randomUUID(),
        userId: users[index],
        organizationId: groupId,
        role,
        createdAt: new Date(),
      })),
    });
    personalIds = await Promise.all(
      ['Práce', 'Projekt'].map((name) => addTag('/api/users/tags', owner, name)),
    );
    groupTagId = await addTag(`/api/organizations/${groupId}/tags`, owner, 'Skupinový štítek');
    foreignTagId = await addTag('/api/users/tags', outsider, 'Cizí štítek');
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    const userId = { in: users };
    try {
      await prisma.category.deleteMany({
        where: { OR: [{ userId }, { organizationId: groupId }] },
      });
      await prisma.tag.deleteMany({ where: { organizationId: groupId } });
      await prisma.personalTag.deleteMany({ where: { userId } });
      await prisma.member.deleteMany({ where: { organizationId: groupId } });
      await prisma.organization.deleteMany({ where: { id: groupId } });
      await prisma.session.deleteMany({ where: { userId } });
      await prisma.account.deleteMany({ where: { userId } });
      await prisma.user.deleteMany({ where: { id: userId } });
    } finally {
      await prisma.$disconnect();
    }
  });

  test('saves the switch and creates or reuses tags in the category scope', async () => {
    const tagNames = ['práce', 'Priorita', 'PRIORITA'];
    const response = await request(path, owner, { ...appearance, useTags: true, tagNames });
    assert.equal(response.status, 201);
    const category = categorySchema.categoryResponse.parse(await response.json());
    assert.equal(category.useTags, true);
    assert.deepEqual(
      category.tags.map((tag) => tag.name),
      ['Práce', 'Priorita'],
    );
    assert.equal(category.tags[0].id, personalIds[0]);
    assert.deepEqual(
      (await readCategories(owner)).find(({ id }) => id === category.id),
      category,
    );

    const disabled = await request(path, owner, {
      ...appearance,
      useTags: false,
      tagNames: ['Vynechat'],
      tagIds: personalIds,
    });
    assert.equal(disabled.status, 201);
    const disabledCategory = categorySchema.categoryResponse.parse(await disabled.json());
    assert.equal(disabledCategory.useTags, false);
    assert.deepEqual(disabledCategory.tags, []);
    assert.equal(
      await prisma.personalTag.count({ where: { userId: users[0], name: 'Vynechat' } }),
      0,
    );
  });

  test('uloží osobní kategorii bez štítků, s jedním i s více bez opakování', async () => {
    for (const tagIds of [[], personalIds.slice(0, 1), [...personalIds, personalIds[0]]]) {
      const response = await request(path, owner, { ...appearance, tagIds });
      assert.equal(response.status, 201);
      const category = categorySchema.categoryResponse.parse(await response.json());
      assert.equal(category.organizationId, null);
      assert.equal(category.color, appearance.color);
      assert.equal(category.icon, appearance.icon);
      const assigned = category.tags.map((tag) => tag.id);
      assert.equal(assigned.length, new Set(tagIds).size);
      for (const [index, id] of [...new Set(tagIds)].entries()) {
        const original = await prisma.personalTag.findUniqueOrThrow({ where: { id } });
        assert.equal(category.tags[index].name, original.name);
        if (original.categoryId !== category.id) assert.notEqual(assigned[index], id);
      }
      const stored = await prisma.category.findUniqueOrThrow({ where: { id: category.id } });
      assert.deepEqual(stored.tagIds, assigned);
      assert.equal(
        await prisma.category.count({
          where: { id: { not: category.id }, tagIds: { hasSome: assigned } },
        }),
        0,
      );
      assert.deepEqual(
        (await readCategories(owner)).find(({ id }) => id === category.id),
        category,
      );
    }
    assert.deepEqual(await readCategories(outsider), []);
  });

  test('skupinovou kategorii vytváří vlastník, člen ji může načíst', async () => {
    const response = await request(path, owner, {
      ...appearance,
      organizationId: groupId,
      tagIds: [groupTagId],
    });
    assert.equal(response.status, 201);
    const category = categorySchema.categoryResponse.parse(await response.json());
    assert.equal(category.organizationName, 'Testovací skupina');
    assert.equal(category.tags[0].id, groupTagId);
    assert.deepEqual(await readCategories(member), [category]);
    const dashboard = await request(`/api/organizations/${groupId}`, member);
    assert.equal(dashboard.status, 200);
    const detail = await dashboard.json();
    assert.ok(detail.categories.includes(category.name));
    assert.deepEqual(detail.categoryColors, [{ name: category.name, color: category.color }]);
    assert.deepEqual(await readCategories(outsider), []);
  });

  test('starší skupinová kategorie bez vzhledu funguje s výchozí barvou a ikonou', async () => {
    const legacy = await prisma.category.create({
      data: { name: 'Dřívější kategorie', organizationId: groupId },
    });
    const listed = (await readCategories(member)).find(({ id }) => id === legacy.id);
    assert.equal(listed?.color, 'green');
    assert.equal(listed.icon, 'folder');
    assert.deepEqual(listed.tags, []);
  });

  test('validuje název, barvu a ikonu', async () => {
    for (const name of [undefined, '', '  ']) {
      const response = await request(path, owner, { ...appearance, name });
      assert.equal(response.status, 400);
      assert.equal((await response.json()).error, emptyCategoryName);
    }
    assert.equal((await request(path, owner, { ...appearance, color: 'white' })).status, 400);
    assert.equal((await request(path, owner, { ...appearance, icon: 'unnamed' })).status, 400);
  });

  test('API odmítne nepřihlášeného, člena, cizí skupinu a podvrženého vlastníka', async () => {
    assert.equal((await request(path)).status, 401);
    assert.equal((await request(path, undefined, appearance)).status, 401);
    assert.equal(
      (await request(path, member, { ...appearance, organizationId: groupId })).status,
      403,
    );
    assert.equal(
      (await request(path, outsider, { ...appearance, organizationId: groupId })).status,
      403,
    );
    assert.equal(
      (await request(path, owner, { ...appearance, organizationId: randomUUID() })).status,
      403,
    );
    assert.equal((await request(path, owner, { ...appearance, userId: users[2] })).status, 400);
  });

  test('neexistující či cizí štítek nevytvoří kategorii ani částečné vazby', async () => {
    const personal = await readCategories(owner);
    for (const input of [
      { tagIds: [personalIds[0], randomUUID()] },
      { tagIds: [foreignTagId] },
      { tagIds: [groupTagId] },
      { organizationId: groupId, tagIds: [groupTagId, personalIds[0]] },
    ]) {
      assert.equal((await request(path, owner, { ...appearance, ...input })).status, 400);
    }
    assert.deepEqual(await readCategories(owner), personal);
  });
});
