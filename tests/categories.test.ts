import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { after, before, describe, test } from 'node:test';
import { categorySchema, emptyCategoryName } from '@time-tracker/shared';
import { app } from '../backend/src/app.js';
import { env } from '../backend/src/config/env.js';
import { ensureTagNameIndexes } from '../backend/src/db/tag-name-indexes.js';
import { prisma } from '../backend/src/db/prisma.js';

describe('Vytvoření a načtení kategorií (MongoDB)', () => {
  const groupId = randomUUID();
  const secondGroupId = randomUUID();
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

  function request(url: string, cookie?: string, body?: object, method = body ? 'POST' : 'GET') {
    return fetch(baseURL + url, {
      method,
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
    await ensureTagNameIndexes();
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
    const organizationId = { in: [groupId, secondGroupId] };
    try {
      await prisma.category.deleteMany({
        where: { OR: [{ userId }, { organizationId }] },
      });
      await prisma.tag.deleteMany({ where: { organizationId } });
      await prisma.personalTag.deleteMany({ where: { userId } });
      await prisma.member.deleteMany({ where: { organizationId } });
      await prisma.organization.deleteMany({ where: { id: organizationId } });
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
    const single = await addTag('/api/users/tags', owner, 'Samostatný');
    const extra = await addTag('/api/users/tags', owner, 'Další');
    for (const tagIds of [[], [single], [personalIds[1], extra, extra]]) {
      const response = await request(path, owner, { ...appearance, tagIds });
      assert.equal(response.status, 201);
      const category = categorySchema.categoryResponse.parse(await response.json());
      assert.equal(category.organizationId, null);
      assert.equal(category.color, appearance.color);
      assert.equal(category.icon, appearance.icon);
      assert.deepEqual(
        category.tags.map(({ id }) => id),
        [...new Set(tagIds)],
      );
      const stored = await prisma.category.findUniqueOrThrow({ where: { id: category.id } });
      assert.deepEqual(stored.tagIds, [...new Set(tagIds)]);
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

  test('odmítne obsazený štítek podle ID i názvu a vrátí zpět vytvoření nového štítku', async () => {
    const assigned = await addTag('/api/users/tags', owner, 'Čtení');
    const free = await addTag('/api/users/tags', owner, 'Psaní');
    const first = await request(path, owner, { ...appearance, tagIds: [assigned] });
    assert.equal(first.status, 201);
    const before = await readCategories(owner);
    for (const input of [
      { tagIds: [assigned] },
      { tagNames: ['Čtení'] },
      { tagNames: [' ČTENÍ '] },
      { tagIds: [free, assigned] },
      { tagIds: [assigned], tagNames: ['Nový štítek'] },
      { tagNames: ['Nový štítek', 'Čtení'] },
    ]) {
      const response = await request(path, owner, { ...appearance, ...input });
      assert.equal(response.status, 409);
      assert.deepEqual(await response.json(), {
        error: 'Vybraný štítek je již přiřazen k jiné kategorii.',
      });
    }
    assert.deepEqual(await readCategories(owner), before);
    assert.equal(
      await prisma.personalTag.count({ where: { userId: users[0], name: 'Nový štítek' } }),
      0,
    );

    const release = await request(
      `${path}/${(await first.json()).id}`,
      owner,
      { tagIds: [] },
      'PATCH',
    );
    assert.equal(release.status, 200);
    assert.equal(
      (await request(path, owner, { ...appearance, tagIds: [assigned, free] })).status,
      201,
    );
  });

  test('stejný název je nezávislý pro různé uživatele a skupiny', async () => {
    await prisma.organization.create({
      data: {
        id: secondGroupId,
        name: 'Druhá skupina',
        slug: secondGroupId,
        createdAt: new Date(),
      },
    });
    await prisma.member.create({
      data: {
        id: randomUUID(),
        organizationId: secondGroupId,
        userId: users[0],
        role: 'owner',
        createdAt: new Date(),
      },
    });
    const input = { ...appearance, name: 'Rozsahy', tagNames: ['Společný'] };
    const ids = new Set<string>();
    for (const [cookie, organizationId] of [
      [owner, undefined],
      [outsider, undefined],
      [owner, groupId],
      [owner, secondGroupId],
    ] as const) {
      const response = await request(path, cookie, { ...input, organizationId });
      assert.equal(response.status, 201);
      ids.add((await response.json()).tags[0].id);
    }
    assert.equal(ids.size, 4);
    const conflict = await request(path, owner, {
      ...input,
      name: 'Jiná',
      organizationId: groupId,
    });
    assert.equal(conflict.status, 409);
    assert.equal((await conflict.json()).error, 'Vybraný štítek je již přiřazen k jiné kategorii.');
  });

  test('při souběžném vytvoření dvou kategorií získá štítek pouze jedna', async () => {
    const tagId = await addTag('/api/users/tags', owner, 'Souběh');
    const results = await Promise.all(
      ['První', 'Druhá'].map((name) =>
        request(path, owner, { ...appearance, name, tagIds: [tagId] }),
      ),
    );
    assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
    assert.equal(
      await prisma.category.count({ where: { userId: users[0], tagIds: { has: tagId } } }),
      1,
    );
  });

  test('souběžné vytvoření podle názvu a úprava podle ID nesdílejí skupinový štítek', async () => {
    const tagId = await addTag(`/api/organizations/${groupId}/tags`, owner, 'Závod');
    const input = { ...appearance, organizationId: groupId };
    const original = await request(path, owner, { ...input, name: 'Původní' });
    assert.equal(original.status, 201);
    const id = (await original.json()).id;
    const [create, edit] = await Promise.all([
      request(path, owner, { ...input, name: 'Nová', tagNames: ['ZÁVOD'] }),
      request(`${path}/${id}`, owner, { tagIds: [tagId] }, 'PATCH'),
    ]);
    assert.deepEqual([create.status, edit.status], create.status === 201 ? [201, 409] : [409, 200]);
    assert.equal(
      await prisma.category.count({ where: { organizationId: groupId, tagIds: { has: tagId } } }),
      1,
    );
  });
});
