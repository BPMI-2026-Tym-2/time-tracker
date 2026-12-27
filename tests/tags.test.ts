import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { after, before, describe, test } from 'node:test';
import { categorySchema, tagSchema } from '@time-tracker/shared';
import { app } from '../backend/src/app.js';
import { env } from '../backend/src/config/env.js';
import { prisma } from '../backend/src/db/prisma.js';
import { ensureTagNameIndexes } from '../backend/src/db/tag-name-indexes.js';

describe('Vytvoření a načtení štítků (MongoDB)', () => {
  const server = app.listen(0, '127.0.0.1');
  const groupId = randomUUID();
  const groupIds = [groupId];
  const personalPath = '/api/users/tags';
  const groupPath = `/api/organizations/${groupId}/tags`;
  const users: string[] = [];
  let base: string;
  let owner: string;
  let member: string;
  let outsider: string;

  function request(path: string, cookie?: string, body?: object, method = body ? 'POST' : 'GET') {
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
    const response = await request('/api/auth/sign-up/email', undefined, {
      name: 'Test',
      surname: 'Štítky',
      email: `${randomUUID()}@example.com`,
      password: 'Heslo12345!',
    });
    assert.equal(response.status, 200);
    users.push((await response.json()).user.id);
    const cookie = response.headers.get('set-cookie')?.split(';')[0];
    assert.ok(cookie);
    return cookie;
  }

  before(async () => {
    await once(server, 'listening');
    await ensureTagNameIndexes();
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    owner = await signup();
    outsider = await signup();
    member = await signup();
    await prisma.organization.create({
      data: { id: groupId, name: 'Test štítků', slug: groupId, createdAt: new Date() },
    });
    await prisma.member.createMany({
      data: [
        {
          id: randomUUID(),
          userId: users[0],
          organizationId: groupId,
          role: 'owner',
          createdAt: new Date(),
        },
        {
          id: randomUUID(),
          userId: users[2],
          organizationId: groupId,
          role: 'member',
          createdAt: new Date(),
        },
      ],
    });
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    try {
      const owner = { userId: { in: users } };
      const groups = { organizationId: { in: groupIds } };
      await prisma.category.deleteMany({ where: { OR: [groups, owner] } });
      await prisma.tag.deleteMany({ where: groups });
      await prisma.personalTag.deleteMany({ where: owner });
      await prisma.member.deleteMany({ where: groups });
      await prisma.organization.deleteMany({ where: { id: { in: groupIds } } });
      await prisma.session.deleteMany({ where: owner });
      await prisma.account.deleteMany({ where: owner });
      await prisma.user.deleteMany({ where: { id: { in: users } } });
    } finally {
      await prisma.$disconnect();
    }
  });

  test('založení skupiny zachová vybrané kategorie ve skupině bez duplikace v přehledu', async () => {
    const categoryName = 'Vlastní týmová kategorie';
    const tagName = 'Vlastní týmový štítek';
    const groupName = 'Skupina s vlastními položkami';
    const personalCategory = await request('/api/categories', owner, {
      name: categoryName,
      color: 'purple',
      icon: 'folder',
    });
    assert.equal(personalCategory.status, 201);
    const savedCategory = categorySchema.categoryResponse.parse(await personalCategory.json());

    const response = await request('/api/organizations', owner, {
      name: groupName,
      description: 'Test skupinových položek',
      categories: [categoryName],
      tags: [tagName, tagName.toLocaleUpperCase('cs-CZ')],
    });
    assert.equal(response.status, 201);
    const { id } = await response.json();
    groupIds.push(id);

    const categories = await request('/api/categories', owner);
    assert.equal(categories.status, 200);
    const listedCategories = categorySchema.listResponse.parse(await categories.json()).items;
    assert.deepEqual(
      listedCategories.filter((item) => item.organizationId === null),
      [savedCategory],
    );
    const createdGroupCategory = listedCategories.find((item) => item.organizationId === id);
    assert.ok(createdGroupCategory);
    assert.equal(createdGroupCategory.name, categoryName);
    assert.equal(createdGroupCategory.color, 'purple');
    assert.equal(createdGroupCategory.icon, 'folder');
    assert.equal(createdGroupCategory.useTags, false);
    assert.deepEqual(createdGroupCategory.tags, []);

    const group = await request(`/api/organizations/${id}`, owner);
    assert.equal(group.status, 200);
    const detail = await group.json();
    assert.deepEqual(detail.categories, [categoryName]);
    assert.deepEqual(detail.categoryColors, [{ name: categoryName, color: 'purple' }]);

    const tags = await request('/api/users/group-tags', owner);
    const tag = tagSchema.groupListResponse
      .parse(await tags.json())
      .items.find(({ name }) => name === tagName);
    assert.equal(tag?.color, 'gray');
    assert.equal(tag?.organizationName, groupName);
    assert.equal(tag?.organizationId, id);
    assert.ok(tag);
    assert.deepEqual(detail.tags, [tagName]);

    const renamed = 'Přejmenovaný týmový štítek';
    const updated = await request(
      '/api/organizations/' + id + '/tags/' + tag.id,
      owner,
      { name: renamed, color: 'green' },
      'PUT',
    );
    assert.equal(updated.status, 200);
    const refreshed = await request('/api/organizations/' + id, owner);
    assert.equal(refreshed.status, 200);
    const refreshedDetail = await refreshed.json();
    assert.deepEqual(refreshedDetail.tags, [renamed]);
    assert.deepEqual(refreshedDetail.tagColors, [{ name: renamed, color: 'green' }]);

    const outsiderTags = await request('/api/users/group-tags', outsider);
    assert.deepEqual(tagSchema.groupListResponse.parse(await outsiderTags.json()).items, []);
    const personalTags = await request(personalPath, owner);
    assert.deepEqual(tagSchema.listResponse.parse(await personalTags.json()).items, []);
  });

  test('uloží název, popis a barvu, použije výchozí barvu a vrátí uložené štítky', async () => {
    const custom = await request(personalPath, owner, {
      name: '  Plánování  ',
      description: '  Pracovní schůzky ',
      color: 'purple',
    });
    assert.equal(custom.status, 201);
    const saved = tagSchema.tagResponse.parse(await custom.json());
    assert.deepEqual(saved, {
      id: saved.id,
      name: 'Plánování',
      description: 'Pracovní schůzky',
      color: 'purple',
    });

    const defaults = await request(personalPath, owner, { name: 'Výchozí' });
    assert.equal(defaults.status, 201);
    const defaultTag = tagSchema.tagResponse.parse(await defaults.json());
    assert.equal(defaultTag.color, 'blue');
    assert.equal(defaultTag.description, undefined);

    const list = await request(personalPath, owner);
    assert.equal(list.status, 200);
    assert.deepEqual(tagSchema.listResponse.parse(await list.json()).items, [saved, defaultTag]);
  });

  test('odmítne chybějící název, mezery, neplatnou barvu a podvrženého vlastníka', async () => {
    for (const body of [{}, { name: '' }, { name: '   ' }]) {
      const response = await request(personalPath, owner, body);
      assert.equal(response.status, 400);
      assert.equal((await response.json()).error, 'Chybějící povinné údaje');
    }
    for (const body of [
      { name: 'Test', color: 'white' },
      { name: 'Test', userId: users[1] },
    ]) {
      assert.equal((await request(personalPath, owner, body)).status, 400);
    }
  });

  test('při souběžných požadavcích vznikne jeden štítek na rozsah a opravený pokus projde', async () => {
    for (const path of [personalPath, groupPath]) {
      const responses = await Promise.all(
        ['Souběh', ' SOUBĚH '].map((name) => request(path, owner, { name })),
      );
      assert.deepEqual(responses.map(({ status }) => status).sort(), [201, 409]);
      const duplicate = responses.find(({ status }) => status === 409);
      assert.ok(duplicate);
      assert.equal((await duplicate.json()).error, 'Štítek s tímto názvem již existuje');
      assert.equal((await request(path, owner, { name: 'Opravený název' })).status, 201);
    }
  });

  test('starší skupinový štítek zůstává čitelný a brání vytvoření duplicity', async () => {
    const legacy = await prisma.tag.create({
      data: { organizationId: groupId, name: 'Starší', normalizedName: 'starší' },
    });
    const list = tagSchema.listResponse.parse(await (await request(groupPath, owner)).json());
    assert.ok(list.items.some(({ id, color }) => id === legacy.id && color === 'blue'));
    assert.equal((await request(groupPath, owner, { name: 'STARŠÍ' })).status, 409);
  });

  test('převzatý osobní štítek je dostupný ve skupině bez kopie v přehledu štítků', async () => {
    const name = 'Převzatý štítek';
    const personal = await request(personalPath, owner, { name, color: 'purple' });
    assert.equal(personal.status, 201);

    const created = await request('/api/organizations', owner, {
      name: 'Skupina s převzatým štítkem',
      description: 'Test převzetí',
      categories: [],
      tags: [name],
    });
    assert.equal(created.status, 201);
    const { id } = await created.json();
    groupIds.push(id);

    const scoped = await request(`/api/organizations/${id}/tags`, owner);
    assert.equal(scoped.status, 200);
    const { items } = tagSchema.listResponse.parse(await scoped.json());
    assert.deepEqual(
      items.map(({ name, color }) => ({ name, color })),
      [{ name, color: 'purple' }],
    );

    const overview = await request('/api/users/group-tags', owner);
    assert.equal(overview.status, 200);
    assert.ok(
      !tagSchema.groupListResponse
        .parse(await overview.json())
        .items.some((tag) => tag.name === name),
    );
  });

  test('vyžaduje přihlášení, roli vlastníka pro zápis a odděluje osobní i skupinové štítky', async () => {
    for (const path of [personalPath, groupPath]) {
      assert.equal((await request(path)).status, 401);
      assert.equal((await request(path, undefined, { name: 'Test' })).status, 401);
    }
    assert.equal((await request(groupPath, member)).status, 200);
    assert.equal((await request(groupPath, member, { name: 'Členský' })).status, 403);
    assert.equal((await request(groupPath, outsider)).status, 403);
    assert.equal((await request(groupPath, outsider, { name: 'Test' })).status, 403);
    assert.deepEqual(await (await request(personalPath, outsider)).json(), { items: [] });
    assert.equal((await request(personalPath, outsider, { name: 'Plánování' })).status, 201);
  });
});
