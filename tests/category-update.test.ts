import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { after, before, describe, test } from 'node:test';
import type { Prisma } from '@prisma/client';
import {
  activitySchema,
  blankCategoryEditName,
  categorySchema,
  duplicateCategoryName,
  missingCategoryEditData,
  tagSchema,
} from '@time-tracker/shared';
import { app } from '../backend/src/app.js';
import { env } from '../backend/src/config/env.js';
import { ensureCategoryNameIndex } from '../backend/src/db/category-name-index.js';
import { prisma } from '../backend/src/db/prisma.js';

describe('Úprava kategorie (MongoDB)', () => {
  const server = app.listen(0, '127.0.0.1');
  const groupId = randomUUID();
  const otherGroupId = randomUUID();
  const groupIds = [groupId, otherGroupId];
  const schoolId = randomUUID();
  const sportId = randomUUID();
  const personalId = randomUUID();
  const activityId = randomUUID();
  const [a, b, c, foreign] = Array.from({ length: 4 }, () => randomUUID());
  const users: string[] = [];
  const path = '/api/categories';
  const groupPath = `/api/organizations/${groupId}`;
  let baseURL: string;
  let owner: string;
  let member: string;
  let outsider: string;

  function request(url: string, cookie?: string, body?: object, method = body ? 'PATCH' : 'GET') {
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
    const response = await request(
      '/api/auth/sign-up/email',
      undefined,
      {
        name: 'Test',
        surname: 'Úprava kategorie',
        email: `${randomUUID()}@example.com`,
        password: 'Heslo12345!',
      },
      'POST',
    );
    assert.equal(response.status, 200);
    users.push((await response.json()).user.id);
    const cookie = response.headers.get('set-cookie')?.split(';')[0];
    assert.ok(cookie);
    return cookie;
  }

  async function listCategories(cookie = owner) {
    const response = await request(path, cookie);
    assert.equal(response.status, 200);
    return categorySchema.listResponse.parse(await response.json()).items;
  }

  async function category(id: string, cookie = owner) {
    const result = (await listCategories(cookie)).find((item) => item.id === id);
    assert.ok(result);
    return result;
  }

  async function edit(id: string, body: object, cookie = owner) {
    const response = await request(`${path}/${id}`, cookie, body);
    assert.equal(response.status, 200, await response.clone().text());
    return categorySchema.categoryResponse.parse(await response.json());
  }

  function stored(id: string) {
    return prisma.category.findUniqueOrThrow({ where: { id } });
  }

  before(async () => {
    await once(server, 'listening');
    await ensureCategoryNameIndex();
    baseURL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    owner = await signup();
    member = await signup();
    outsider = await signup();
    await prisma.organization.createMany({
      data: [
        {
          id: groupId,
          slug: groupId,
          name: 'Skupina G',
          categories: ['Škola', 'Starší výběr', 'Sport'],
          metadata: JSON.stringify({
            categoryColors: [
              { name: 'Škola', color: 'green' },
              { name: 'Starší výběr', color: 'gray' },
              { name: 'Sport', color: 'green' },
            ],
          }),
          createdAt: new Date(),
        },
        { id: otherGroupId, slug: otherGroupId, name: 'Skupina H', createdAt: new Date() },
      ],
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
    await prisma.tag.createMany({
      data: [
        { id: a, name: 'A', organizationId: groupId },
        { id: b, name: 'B', organizationId: groupId },
        { id: c, name: 'C', organizationId: groupId },
        { id: foreign, name: 'Cizí', organizationId: otherGroupId },
      ].map((tag) => ({ ...tag, color: 'blue', normalizedName: tag.name.toLowerCase() })),
    });
    await prisma.category.createMany({
      data: [
        {
          id: schoolId,
          name: 'Škola',
          organizationId: groupId,
          color: 'green',
          icon: 'folder',
          tagIds: [a, b],
          useTags: true,
        },
        { id: sportId, name: 'Sport', organizationId: groupId },
        { name: 'Hudba', organizationId: otherGroupId },
        { id: personalId, name: 'Osobní', userId: users[0] },
        { name: 'Osobní', userId: users[0] },
      ],
    });
    await prisma.activity.create({
      data: {
        id: activityId,
        name: 'Výuka',
        userId: users[0],
        organizationId: groupId,
        startedAt: new Date('2026-10-10T09:00:00Z'),
        endedAt: new Date('2026-10-10T10:00:00Z'),
        categoryIds: [schoolId],
        tagIds: [a],
      },
    });
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    const userId = { in: users };
    const organizationId = { in: groupIds };
    try {
      await prisma.activity.deleteMany({ where: { userId } });
      await prisma.category.deleteMany({ where: { OR: [{ userId }, { organizationId }] } });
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

  test('odmítne přiřazení štítku, který už používá jiná kategorie ve skupině', async () => {
    const before = await stored(sportId);
    const response = await request(`${path}/${sportId}`, owner, { tagIds: [a, c] });
    assert.equal(response.status, 409);
    assert.deepEqual(await stored(sportId), before);
  });

  test('načte formulář a dostupné štítky bez zápisu, uloží úpravu a promítne ji do dalších čtení', async () => {
    const before = await stored(schoolId);
    const form = await category(schoolId);
    assert.equal(form.organizationName, 'Skupina G');
    assert.equal(form.name, 'Škola');
    assert.equal(form.description, null);
    assert.equal(form.icon, 'folder');
    assert.equal(form.color, 'green');
    assert.deepEqual(
      form.tags.map(({ id }) => id),
      [a, b],
    );
    const choices = await request(`${groupPath}/tags`, owner);
    assert.equal(choices.status, 200);
    const tags = tagSchema.listResponse.parse(await choices.json());
    assert.deepEqual(
      tags.items.map(({ id }) => id),
      [a, b, c],
    );
    assert.deepEqual(await stored(schoolId), before);

    const saved = await edit(schoolId, {
      name: '  Hudba  ',
      description: 'Učení\na doučování',
      color: 'blue',
      icon: 'education',
      tagIds: [b, c, b],
    });
    assert.deepEqual(saved, {
      ...form,
      name: 'Hudba',
      description: 'Učení\na doučování',
      color: 'blue',
      icon: 'education',
      tags: tags.items.slice(1),
    });
    const refreshed = await listCategories(member);
    assert.deepEqual(
      refreshed.find(({ id }) => id === schoolId),
      saved,
    );
    const assigned = (tagId: string) =>
      refreshed.filter((item) => item.tags.some(({ id }) => id === tagId)).map(({ id }) => id);
    assert.deepEqual([assigned(a), assigned(b), assigned(c)], [[], [schoolId], [schoolId]]);
    assert.deepEqual((await stored(schoolId)).tagIds, [b, c]);
    assert.deepEqual(await (await request(`${groupPath}/tags`, owner)).json(), tags);

    const detail = await request(groupPath, member);
    assert.equal(detail.status, 200);
    const group = await detail.json();
    assert.ok(group.categories.includes('Hudba'));
    assert.ok(group.categories.includes('Starší výběr'));
    assert.ok(!group.categories.includes('Škola'));
    assert.ok(!group.categoryColors.some(({ name }: { name: string }) => name === 'Škola'));
    assert.deepEqual(
      group.categoryColors.find(({ name }: { name: string }) => name === 'Hudba'),
      { name: 'Hudba', color: 'blue' },
    );

    const activityResponse = await request(`${groupPath}/activities/${activityId}`, owner);
    assert.equal(activityResponse.status, 200);
    const activity = activitySchema.activityResponse.parse(await activityResponse.json());
    assert.deepEqual(activity.categoryIds, [schoolId]);
    assert.deepEqual(activity.tagIds, [a]);
  });

  test('zachová vynechaná pole, přijme stávající název a umí nahradit a vymazat volitelná pole', async () => {
    const before = await category(schoolId);
    assert.deepEqual(await edit(schoolId, { color: 'purple' }), { ...before, color: 'purple' });
    const recolored = await category(schoolId);
    assert.deepEqual(await edit(schoolId, { name: recolored.name }), recolored);
    assert.deepEqual(await edit(schoolId, { description: 'Nový popis' }), {
      ...recolored,
      description: 'Nový popis',
    });
    assert.deepEqual(await edit(schoolId, { description: null, icon: null, tagIds: [] }), {
      ...recolored,
      description: null,
      icon: 'folder',
      tags: [],
      useTags: false,
    });
    assert.equal((await stored(schoolId)).description, null);
    assert.deepEqual((await stored(schoolId)).tagIds, []);
  });

  test('odmítne neplatné údaje i duplicitní název a zachová uložená data', async () => {
    const before = await stored(schoolId);
    for (const [body, status, message] of [
      [{ name: ' Sport ', tagIds: [a] }, 409, duplicateCategoryName],
      [{ name: ' \t ' }, 400, blankCategoryEditName],
      [{ color: null }, 400, missingCategoryEditData],
      [{ name: null, color: 'blue' }, 400, missingCategoryEditData],
      [{}, 400, missingCategoryEditData],
      [{ color: 'white' }, 400],
      [{ icon: 'star' }, 400],
      [{ organizationId: otherGroupId }, 400],
      [{ userId: users[2] }, 400],
      [{ tagIds: [a, foreign] }, 400],
      [{ tagIds: [randomUUID()] }, 400],
    ] as const) {
      const response = await request(`${path}/${schoolId}`, owner, body);
      assert.equal(response.status, status, JSON.stringify(body));
      if (message) assert.equal((await response.json()).error, message);
      assert.deepEqual(await stored(schoolId), before);
    }
    const duplicateCreate = await request(
      path,
      owner,
      { name: before.name, color: 'blue', icon: 'folder', organizationId: groupId },
      'POST',
    );
    assert.equal(duplicateCreate.status, 409);
    assert.equal((await duplicateCreate.json()).error, duplicateCategoryName);
  });

  test('vyžaduje relaci a oprávnění vlastníka skupiny nebo vlastnictví osobní kategorie', async () => {
    const body = { color: 'gray' };
    for (const [id, cookie, status] of [
      [schoolId, undefined, 401],
      [schoolId, member, 403],
      [schoolId, outsider, 404],
      [personalId, member, 404],
      [randomUUID(), owner, 404],
    ] as const) {
      assert.equal((await request(`${path}/${id}`, cookie, body)).status, status);
    }
    const personal = await category(personalId);
    assert.equal(personal.description, null);
    assert.equal(personal.color, 'green');
    assert.equal(personal.icon, 'folder');
    assert.equal(personal.organizationId, null);
    const personalTags = await request('/api/users/tags', owner);
    assert.equal(personalTags.status, 200);
    const tagResponse = await request('/api/users/tags', owner, { name: 'Osobní štítek' }, 'POST');
    assert.equal(tagResponse.status, 201);
    const tag = tagSchema.tagResponse.parse(await tagResponse.json());
    assert.deepEqual(await edit(personalId, { ...body, tagIds: [tag.id], name: 'Osobní' }), {
      ...personal,
      color: 'gray',
      useTags: true,
      tags: [tag],
    });
    assert.equal((await request(`${path}/${personalId}`, owner, { tagIds: [a] })).status, 400);
  });

  test('souběžné přejmenování ve skupině dovolí právě jeden zápis', async () => {
    const ids = await Promise.all(
      ['První', 'Druhá'].map(
        async (name) =>
          (await prisma.category.create({ data: { organizationId: groupId, name } })).id,
      ),
    );
    const results = await Promise.all(
      ids.map((id, index) =>
        request(`${path}/${id}`, owner, {
          name: 'Souběh',
          description: 'Uloženo',
          tagIds: [index === 0 ? b : c],
        }),
      ),
    );
    assert.deepEqual(results.map(({ status }) => status).sort(), [200, 409]);
    const loser = results.findIndex(({ status }) => status === 409);
    assert.equal((await results[loser].json()).error, duplicateCategoryName);
    const unchanged = await stored(ids[loser]);
    assert.equal(unchanged.name, ['První', 'Druhá'][loser]);
    assert.equal(unchanged.description, null);
    assert.deepEqual(unchanged.tagIds, []);
    assert.equal(
      await prisma.category.count({ where: { organizationId: groupId, name: 'Souběh' } }),
      1,
    );
  });

  test('chyba před potvrzením transakce vrátí všechny změny a dovolí opakování', async () => {
    const before = await stored(sportId);
    const groupBefore = await prisma.organization.findUniqueOrThrow({ where: { id: groupId } });
    const transaction = prisma.$transaction;
    const runTransaction = transaction.bind(prisma);
    let completedWrites = false;
    Object.assign(prisma, {
      $transaction: (work: (tx: Prisma.TransactionClient) => Promise<unknown>) =>
        runTransaction(async (tx) => {
          await work(tx);
          completedWrites = true;
          throw new Error('Simulated category edit commit failure');
        }),
    });
    const patch = { name: 'Atletika', description: 'Trénink', color: 'red', tagIds: [a] };
    try {
      const failed = await request(`${path}/${sportId}`, owner, patch);
      assert.equal(failed.status, 500);
      assert.deepEqual(await failed.json(), { error: 'Internal server error' });
    } finally {
      prisma.$transaction = transaction;
    }
    assert.ok(completedWrites);
    assert.deepEqual(await stored(sportId), before);
    assert.deepEqual(
      await prisma.organization.findUniqueOrThrow({ where: { id: groupId } }),
      groupBefore,
    );
    const retried = await edit(sportId, patch);
    assert.equal(retried.name, patch.name);
    assert.deepEqual(
      retried.tags.map(({ id }) => id),
      [a],
    );
  });
});
