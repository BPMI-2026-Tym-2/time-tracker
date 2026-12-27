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

describe('Úprava štítku (MongoDB)', () => {
  const server = app.listen(0, '127.0.0.1');
  const groupId = randomUUID();
  const otherGroupId = randomUUID();
  const organizationIds = [groupId, otherGroupId];
  const groups = { organizationId: { in: organizationIds } };
  const personalPath = '/api/users/tags';
  const groupPath = `/api/organizations/${groupId}/tags`;
  const users: string[] = [];
  let base: string;
  let owner: string;
  let member: string;
  let outsider: string;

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
      surname: 'Úprava štítku',
      email: `${randomUUID()}@example.com`,
      password: 'Heslo12345!',
    });
    assert.equal(response.status, 200);
    users.push((await response.json()).user.id);
    const cookie = response.headers.get('set-cookie')?.split(';')[0];
    assert.ok(cookie);
    return cookie;
  }

  async function create(path: string, cookie: string, body: object) {
    const response = await request('POST', path, cookie, body);
    assert.equal(response.status, 201);
    return tagSchema.tagResponse.parse(await response.json());
  }

  before(async () => {
    await once(server, 'listening');
    await ensureTagNameIndexes();
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    owner = await signup();
    outsider = await signup();
    member = await signup();
    await prisma.organization.createMany({
      data: [groupId, otherGroupId].map((id) => ({
        id,
        name: 'Turistika',
        slug: id,
        createdAt: new Date(),
      })),
    });
    await prisma.member.createMany({
      data: [
        ...[groupId, otherGroupId].map((organizationId) => ({
          id: randomUUID(),
          userId: users[0],
          organizationId,
          role: 'owner',
          createdAt: new Date(),
        })),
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
      await prisma.activity.deleteMany({ where: owner });
      await prisma.category.deleteMany({ where: owner });
      await prisma.tag.deleteMany({ where: groups });
      await prisma.personalTag.deleteMany({ where: owner });
      await prisma.member.deleteMany({ where: groups });
      await prisma.organization.deleteMany({ where: { id: { in: organizationIds } } });
      await prisma.session.deleteMany({ where: owner });
      await prisma.account.deleteMany({ where: owner });
      await prisma.user.deleteMany({ where: { id: { in: users } } });
    } finally {
      await prisma.$disconnect();
    }
  });

  test('uloží nový název, barvu, odstraní popis a zachová ID i vazbu na aktivitu', async () => {
    const tag = await create(personalPath, owner, {
      name: 'Běh',
      description: 'Ranní trénink',
      color: 'green',
    });
    const activity = await prisma.activity.create({
      data: {
        name: 'Trénink',
        startedAt: new Date('2026-12-01T08:00:00Z'),
        endedAt: new Date('2026-12-01T09:00:00Z'),
        userId: users[0],
        tagIds: [tag.id],
      },
    });

    const category = await request('POST', '/api/categories', owner, {
      name: 'Sport',
      color: 'blue',
      icon: 'folder',
      tagIds: [tag.id],
    });
    assert.equal(category.status, 201);

    const response = await request('PUT', `${personalPath}/${tag.id}`, owner, {
      name: '  Běhání ',
      color: 'red',
    });
    assert.equal(response.status, 200);
    const updated = { id: tag.id, name: 'Běhání', color: 'red' };
    assert.deepEqual(tagSchema.tagResponse.parse(await response.json()), updated);

    const list = await request('GET', personalPath, owner);
    assert.deepEqual(tagSchema.listResponse.parse(await list.json()).items, [updated]);
    const saved = await prisma.activity.findUniqueOrThrow({ where: { id: activity.id } });
    assert.deepEqual(saved.tagIds, [tag.id]);
    const categories = await request('GET', '/api/categories', owner);
    assert.deepEqual(categorySchema.listResponse.parse(await categories.json()).items[0].tags, [
      updated,
    ]);
  });

  test('vlastník upraví skupinový štítek, který zůstane ve své skupině, a člen nemá oprávnění', async () => {
    const tag = await create(groupPath, owner, { name: 'les', color: 'green' });
    const response = await request('PUT', `${groupPath}/${tag.id}`, owner, {
      name: 'Les',
      description: 'Výlety do lesa',
      color: 'green',
    });
    assert.equal(response.status, 200);
    const saved = await prisma.tag.findUniqueOrThrow({ where: { id: tag.id } });
    assert.equal(saved.organizationId, groupId);
    assert.equal(saved.name, 'Les');
    assert.equal(saved.description, 'Výlety do lesa');
    const groupTags = await request('GET', '/api/users/group-tags', owner);
    assert.deepEqual(tagSchema.groupListResponse.parse(await groupTags.json()).items, [
      {
        id: tag.id,
        name: 'Les',
        description: 'Výlety do lesa',
        color: 'green',
        organizationId: groupId,
        organizationName: 'Turistika',
      },
    ]);
    assert.equal(
      (await request('PUT', `${groupPath}/${tag.id}`, member, { name: 'Pokus', color: 'red' }))
        .status,
      403,
    );
    assert.equal((await request('GET', groupPath, member)).status, 200);
  });

  test('odmítne název, který již má jiný štítek ve stejném rozsahu', async () => {
    await create(personalPath, owner, { name: 'Práce' });
    const tag = await create(personalPath, owner, { name: 'Škola' });
    const response = await request('PUT', `${personalPath}/${tag.id}`, owner, {
      name: ' PRÁCE ',
      color: 'blue',
    });
    assert.equal(response.status, 409);
    assert.equal((await response.json()).error, 'Štítek s tímto názvem již existuje');

    const group = await create(groupPath, owner, { name: 'Škola' });
    const renamed = await request('PUT', `${groupPath}/${group.id}`, owner, {
      name: 'Práce',
      color: 'blue',
    });
    assert.equal(renamed.status, 200);
  });

  test('po přejmenování lze znovu vytvořit původní název a nový název je obsazený', async () => {
    const tag = await create(personalPath, owner, { name: 'Původní' });
    const response = await request('PUT', `${personalPath}/${tag.id}`, owner, {
      name: 'Nový',
      color: 'blue',
    });
    assert.equal(response.status, 200);
    assert.equal((await request('POST', personalPath, owner, { name: 'nový' })).status, 409);
    const recreated = await create(personalPath, owner, { name: 'Původní' });
    assert.notEqual(recreated.id, tag.id);
  });

  test('odmítne chybějící povinné údaje a neplatná data', async () => {
    const tag = await create(personalPath, owner, { name: 'Validace' });
    const path = `${personalPath}/${tag.id}`;
    for (const body of [{ color: 'blue' }, { name: '   ', color: 'blue' }]) {
      const response = await request('PUT', path, owner, body);
      assert.equal(response.status, 400);
      assert.equal((await response.json()).error, 'Chybějící povinné údaje');
    }
    for (const body of [
      { name: 'Validace' },
      { name: 'Validace', color: 'white' },
      { name: 'Validace', color: 'blue', organizationId: groupId },
    ]) {
      assert.equal((await request('PUT', path, owner, body)).status, 400);
    }
  });

  test('vyžaduje přihlášení, vlastnictví skupiny a existující štítek v rozsahu', async () => {
    const personal = await create(personalPath, owner, { name: 'Soukromý' });
    const group = await create(groupPath, owner, { name: 'Skupinový' });
    const body = { name: 'Změna', color: 'blue' };

    assert.equal(
      (await request('PUT', `${personalPath}/${personal.id}`, undefined, body)).status,
      401,
    );
    assert.equal((await request('PUT', `${groupPath}/${group.id}`, undefined, body)).status, 401);
    assert.equal((await request('PUT', `${groupPath}/${group.id}`, member, body)).status, 403);
    assert.equal((await request('PUT', `${groupPath}/${group.id}`, outsider, body)).status, 403);
    for (const [path, cookie] of [
      [`${personalPath}/${personal.id}`, outsider],
      [`${personalPath}/${group.id}`, owner],
      [`${groupPath}/${personal.id}`, owner],
      [`${personalPath}/${randomUUID()}`, owner],
    ]) {
      const response = await request('PUT', path, cookie, body);
      assert.equal(response.status, 404);
      assert.equal((await response.json()).error, 'Štítek nebyl nalezen.');
    }
    const saved = await prisma.personalTag.findUniqueOrThrow({ where: { id: personal.id } });
    assert.equal(saved.name, 'Soukromý');
  });

  test('souběžné vytvoření a přejmenování dovolí jen jeden normalizovaný název v každém rozsahu', async () => {
    for (const path of [personalPath, groupPath]) {
      const current = await create(path, owner, { name: 'Před souběhem' });
      const responses = await Promise.all([
        request('POST', path, owner, { name: '  Čerstvý název ' }),
        request('PUT', path + '/' + current.id, owner, {
          name: 'C\u030cERSTVÝ NÁZEV',
          color: 'blue',
        }),
      ]);
      const conflict = responses.find(({ status }) => status === 409);
      const success = responses.find(({ status }) => status === 200 || status === 201);
      assert.ok(success);
      assert.ok(conflict);
      assert.equal((await conflict.json()).error, 'Štítek s tímto názvem již existuje');

      const list = await request('GET', path, owner);
      const { items } = tagSchema.listResponse.parse(await list.json());
      assert.equal(
        items.filter(
          ({ name }) => name.normalize('NFC').toLocaleLowerCase('cs-CZ') === 'čerstvý název',
        ).length,
        1,
      );
    }
  });

  test('při souběžném přejmenování dvou štítků na stejný název uspěje jediný požadavek', async () => {
    const tags = await Promise.all(
      ['První štítek', 'Druhý štítek'].map((name) => create(groupPath, owner, { name })),
    );
    const responses = await Promise.all(
      tags.map(({ id }) =>
        request('PUT', groupPath + '/' + id, owner, { name: 'Cílový štítek', color: 'blue' }),
      ),
    );
    assert.deepEqual(responses.map(({ status }) => status).sort(), [200, 409]);
    const stored = await prisma.tag.findMany({
      where: { organizationId: groupId, id: { in: tags.map(({ id }) => id) } },
    });
    assert.equal(stored.length, 2);
    assert.equal(stored.filter((tag) => tag.normalizedName === 'cílový štítek').length, 1);
  });

  test('stejné názvy zůstanou oddělené mezi uživateli a skupinami se stejným názvem', async () => {
    const name = 'Izolovaný štítek';
    const own = await create(personalPath, owner, { name });
    const outside = await create(personalPath, outsider, { name });
    const otherGroupPath = '/api/organizations/' + otherGroupId + '/tags';
    const inGroup = await create(groupPath, owner, { name });
    const inOtherGroup = await create(otherGroupPath, owner, { name });
    assert.equal(new Set([own.id, outside.id, inGroup.id, inOtherGroup.id]).size, 4);

    const body = { name: 'Jiné jméno', color: 'blue' };
    const crossed = await request('PUT', otherGroupPath + '/' + inGroup.id, owner, body);
    assert.equal(crossed.status, 404);
    const groupTags = await request('GET', '/api/users/group-tags', owner);
    const { items } = tagSchema.groupListResponse.parse(await groupTags.json());
    const sameNameTags = items.filter((tag) => tag.name === name);
    assert.deepEqual(
      new Set(sameNameTags.map(({ organizationId }) => organizationId)),
      new Set([groupId, otherGroupId]),
    );
    assert.ok(sameNameTags.every(({ organizationName }) => organizationName === 'Turistika'));
  });

  test('při souběžném vytvoření kategorií získá nový štítek pouze jedna', async () => {
    const responses = await Promise.all(
      ['Turistika', 'Běh'].map((name, index) =>
        request('POST', '/api/categories', owner, {
          name,
          color: 'blue',
          icon: 'folder',
          useTags: true,
          tagNames: [index === 0 ? ' Společný štítek ' : 'SPOLEČNÝ ŠTÍTEK'],
        }),
      ),
    );
    const [created, conflict] = responses.sort((a, b) => a.status - b.status);
    assert.equal(created.status, 201);
    assert.equal(conflict.status, 409);
    assert.equal((await conflict.json()).error, 'Vybraný štítek je již přiřazen k jiné kategorii.');
    const category = categorySchema.categoryResponse.parse(await created.json());
    assert.equal(category.tags.length, 1);
    assert.equal(
      await prisma.category.count({ where: { tagIds: { has: category.tags[0].id } } }),
      1,
    );
    const duplicate = await request('POST', personalPath, owner, { name: 'Společný štítek' });
    assert.equal(duplicate.status, 409);
  });

  // Skupina založená přes API zkopíruje vybrané osobní štítky do skupiny.
  async function createGroupWithTags(tags: string[]) {
    const response = await request('POST', '/api/organizations', owner, {
      name: 'Hory',
      description: 'Skupina pro výlety',
      categories: [],
      tags,
    });
    assert.equal(response.status, 201);
    const { id } = await response.json();
    organizationIds.push(id);
    return id as string;
  }

  async function groupDetail(id: string) {
    const response = await request('GET', `/api/organizations/${id}`, owner);
    assert.equal(response.status, 200);
    const { tags, tagColors } = await response.json();
    return { tags, tagColors };
  }

  test('úprava osobního štítku se promítne do skupiny, kterou uživatel založil', async () => {
    const tag = await create(personalPath, owner, { name: 'Vrcholy', color: 'green' });
    const id = await createGroupWithTags(['Vrcholy']);
    // Jiný člen skupiny se stejně pojmenovaným osobním štítkem kopii nezmění.
    await prisma.member.create({
      data: { id: randomUUID(), userId: users[1], organizationId: id, createdAt: new Date() },
    });
    const foreign = await create(personalPath, outsider, { name: 'Vrcholy', color: 'green' });
    const foreignUpdate = await request('PUT', `${personalPath}/${foreign.id}`, outsider, {
      name: 'Cizí',
      color: 'red',
    });
    assert.equal(foreignUpdate.status, 200);
    assert.deepEqual(await groupDetail(id), {
      tags: ['Vrcholy'],
      tagColors: [{ name: 'Vrcholy', color: 'green' }],
    });

    const response = await request('PUT', `${personalPath}/${tag.id}`, owner, {
      name: 'Štíty',
      description: 'Horské štíty',
      color: 'blue',
    });
    assert.equal(response.status, 200);
    assert.deepEqual(await groupDetail(id), {
      tags: ['Štíty'],
      tagColors: [{ name: 'Štíty', color: 'blue' }],
    });
    const copy = await prisma.tag.findFirstOrThrow({ where: { organizationId: id } });
    assert.equal(copy.description, 'Horské štíty');
    assert.equal(copy.normalizedName, 'štíty');
  });

  test('kolize názvu ve skupině odmítne celou úpravu osobního štítku', async () => {
    const tag = await create(personalPath, owner, { name: 'Skály', color: 'green' });
    const id = await createGroupWithTags(['Skály']);
    await create(`/api/organizations/${id}/tags`, owner, { name: 'Útes', color: 'red' });

    const response = await request('PUT', `${personalPath}/${tag.id}`, owner, {
      name: 'útes',
      color: 'blue',
    });
    assert.equal(response.status, 409);
    assert.equal((await response.json()).error, 'Štítek s tímto názvem již existuje');
    const saved = await prisma.personalTag.findUniqueOrThrow({ where: { id: tag.id } });
    assert.equal(saved.name, 'Skály');
    assert.equal(saved.color, 'green');
    const { tags } = await groupDetail(id);
    assert.deepEqual([...tags].sort(), ['Skály', 'Útes']);
  });
});
