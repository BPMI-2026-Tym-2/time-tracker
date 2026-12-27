import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, describe, test } from 'node:test';
import {
  activityCalendarDate,
  activitySchema,
  invalidActivityFieldMessage,
} from '@time-tracker/shared';
import { app } from '../backend/src/app.js';
import { env } from '../backend/src/config/env.js';
import { prisma } from '../backend/src/db/prisma.js';

describe('Zobrazení záznamníku a přidání aktivity (MongoDB)', () => {
  const runId = randomUUID();
  const organizationId = randomUUID();
  const emptyOrganizationId = randomUUID();
  const otherOrganizationId = randomUUID();
  const organizationIds = [organizationId, emptyOrganizationId, otherOrganizationId];
  const groupPath = `/api/organizations/${organizationId}/activities`;
  const personalPath = '/api/users/activities';
  let server: Server | undefined;
  let baseURL: string;
  let memberCookie: string;
  let ownerCookie: string;
  let outsiderCookie: string;
  const userIds: string[] = [];

  async function signUp(email: string) {
    const response = await fetch(`${baseURL}/api/auth/sign-up/email`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: env.corsOrigin },
      body: JSON.stringify({ email, name: 'Test', surname: 'Recorder', password: 'Heslo12345!' }),
    });
    assert.equal(response.status, 200);
    const { user } = await response.json();
    userIds.push(user.id);
    const cookie = response.headers.get('set-cookie')?.split(';')[0];
    assert.ok(cookie);
    return { userId: user.id as string, cookie };
  }

  async function readRecorder(path: string, cookie = memberCookie) {
    const response = await fetch(baseURL + path, { headers: { Cookie: cookie } });
    assert.equal(response.status, 200);
    return activitySchema.listResponse.parse(await response.json());
  }

  function createActivity(path: string, body: object, cookie?: string) {
    return fetch(baseURL + path, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(cookie && { Cookie: cookie }),
      },
      body: JSON.stringify(body),
    });
  }

  function patchActivity(path: string, body: object, cookie = memberCookie) {
    return fetch(baseURL + path, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify(body),
    });
  }

  function deleteActivity(path: string, cookie = memberCookie) {
    return fetch(baseURL + path, {
      method: 'DELETE',
      headers: cookie ? { Cookie: cookie } : undefined,
    });
  }

  before(async () => {
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    baseURL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    const member = await signUp(`member.${runId}@example.com`);
    const owner = await signUp(`owner.${runId}@example.com`);
    const outsider = await signUp(`outsider.${runId}@example.com`);
    memberCookie = member.cookie;
    ownerCookie = owner.cookie;
    outsiderCookie = outsider.cookie;

    await prisma.organization.createMany({
      data: organizationIds.map((id) => ({ id, name: id, slug: id, createdAt: new Date() })),
    });
    await prisma.member.createMany({
      data: [
        { userId: member.userId, organizationId, role: 'member' },
        { userId: member.userId, organizationId: emptyOrganizationId, role: 'member' },
        { userId: owner.userId, organizationId, role: 'owner' },
      ].map((membership) => ({ ...membership, id: randomUUID(), createdAt: new Date() })),
    });

    const activity = {
      userId: member.userId,
      startedAt: new Date('2026-11-16T09:00:00Z'),
      endedAt: new Date('2026-11-16T10:00:00Z'),
    };
    await prisma.activity.createMany({
      data: [
        { ...activity, name: 'Personal' },
        { ...activity, name: 'Group', organizationId, sharedOrganizationIds: [organizationId] },
        {
          ...activity,
          name: 'Shared',
          userId: outsider.userId,
          startedAt: new Date('2026-11-16T08:00:00Z'),
          description: 'Tajný popis autora',
          sharedOrganizationIds: [organizationId],
          categoryIds: ['work'],
          tagIds: ['planning'],
        },
        { ...activity, name: 'Other group', organizationId: otherOrganizationId },
      ],
    });
  });

  after(async () => {
    if (server?.listening) {
      server.close();
      await once(server, 'close');
    }
    try {
      await prisma.activity.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.category.deleteMany({
        where: {
          OR: [{ userId: { in: userIds } }, { organizationId: { in: organizationIds } }],
        },
      });
      await prisma.personalTag.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.tag.deleteMany({ where: { organizationId: { in: organizationIds } } });
      await prisma.member.deleteMany({ where: { organizationId: { in: organizationIds } } });
      await prisma.organization.deleteMany({ where: { id: { in: organizationIds } } });
      await prisma.session.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.account.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    } finally {
      await prisma.$disconnect();
    }
  });

  test('vlastní záznamník vrací osobní aktivity přihlášeného uživatele', async () => {
    const personal = await readRecorder(personalPath);
    assert.deepEqual(
      personal.items.map(({ name }) => name),
      ['Personal'],
    );
    assert.equal(personal.hasActivities, true);
  });

  test('záznamník skupiny vrací pouze vlastní a sdílené aktivity skupiny bez duplicit', async () => {
    const group = await readRecorder(groupPath);
    assert.deepEqual(
      group.items.map(({ name }) => name),
      ['Shared', 'Group'],
    );
    assert.equal(group.hasActivities, true);
    assert.equal('description' in group.items[0], false);
    assert.deepEqual(await readRecorder(groupPath, ownerCookie), group);
  });

  test('detail vlastní aktivity vrátí údaje záznamníku včetně skupin sdílení', async () => {
    const [personal] = (await readRecorder(personalPath)).items;
    const [shared, group] = (await readRecorder(groupPath)).items;
    const personalDetail = `${personalPath}/${personal.id}`;
    const groupDetail = `${groupPath}/${group.id}`;
    const headers = { Cookie: memberCookie };

    const personalResponse = await fetch(baseURL + personalDetail, { headers });
    assert.equal(personalResponse.status, 200);
    assert.deepEqual(activitySchema.detailResponse.parse(await personalResponse.json()), {
      ...personal,
      organizationId: null,
      sharedOrganizationIds: [],
      isAuthor: true,
      author: { id: userIds[0], name: 'Test', surname: 'Recorder' },
      categories: [],
      tags: [],
    });

    const groupResponse = await fetch(baseURL + groupDetail, { headers });
    assert.equal(groupResponse.status, 200);
    assert.deepEqual(activitySchema.detailResponse.parse(await groupResponse.json()), {
      ...group,
      organizationId,
      sharedOrganizationIds: [organizationId],
      isAuthor: true,
      author: { id: userIds[0], name: 'Test', surname: 'Recorder' },
      categories: [],
      tags: [],
    });

    const sharedResponse = await fetch(`${baseURL}${groupPath}/${shared.id}`, { headers });
    assert.equal(sharedResponse.status, 200);
    const sharedBody = await sharedResponse.json();
    assert.equal('description' in sharedBody, false);
    assert.deepEqual(activitySchema.detailResponse.parse(sharedBody), {
      id: shared.id,
      name: shared.name,
      ...(shared.recurrence && { recurrence: shared.recurrence }),
      startedAt: shared.startedAt,
      endedAt: shared.endedAt,
      categoryIds: shared.categoryIds,
      tagIds: shared.tagIds,
      organizationId: null,
      sharedOrganizationIds: [organizationId],
      isAuthor: false,
      author: { id: userIds[2], name: 'Test', surname: 'Recorder' },
      categories: [],
      tags: [],
    });

    assert.equal((await fetch(baseURL + personalDetail)).status, 401);
    assert.equal(
      (await fetch(baseURL + personalDetail, { headers: { Cookie: outsiderCookie } })).status,
      404,
    );
    assert.equal((await fetch(`${baseURL}${personalPath}/${group.id}`, { headers })).status, 404);
    assert.equal(
      (await fetch(baseURL + groupDetail, { headers: { Cookie: outsiderCookie } })).status,
      403,
    );
  });

  test('období, kategorie a štítky se filtrují společně a prázdný výsledek zachová stav záznamníku', async () => {
    const filters = '&categoryId=other&categoryId=%20work%20&tagId=planning';
    const overlap = await readRecorder(
      `${groupPath}?from=2026-11-16T09:00:00Z&to=2026-11-16T09:30:00Z${filters}`,
    );
    assert.deepEqual(
      overlap.items.map(({ name }) => name),
      ['Shared'],
    );
    assert.deepEqual(await readRecorder(`${groupPath}?from=2026-11-16T10:00:00Z${filters}`), {
      items: [],
      hasActivities: true,
    });
    assert.deepEqual(await readRecorder(`${groupPath}?categoryId=work&tagId=other`), {
      items: [],
      hasActivities: true,
    });
    assert.deepEqual(await readRecorder(`/api/organizations/${emptyOrganizationId}/activities`), {
      items: [],
      hasActivities: false,
    });
  });

  test('nepřihlášený uživatel ani nečlen skupiny nemají přístup', async () => {
    assert.equal((await fetch(baseURL + personalPath)).status, 401);
    assert.equal((await fetch(baseURL + groupPath)).status, 401);
    assert.equal(
      (await fetch(baseURL + groupPath, { headers: { Cookie: outsiderCookie } })).status,
      403,
    );
  });

  test('záznamník odmítne neplatné filtry', async () => {
    const invalidQueries = [
      'categoryIds=work',
      'tagIds=planning',
      'categoryId=%20',
      'tagId=planning&tagId=%20',
      'from=2026-11-17T00:00:00Z&to=2026-11-16T00:00:00Z',
      'from=2026-11-16T00:00:00Z&to=2026-11-16T00:00:00Z',
      'from=2026-11-16T00:00:00',
    ];
    for (const query of invalidQueries) {
      const response = await fetch(`${baseURL}${groupPath}?${query}`, {
        headers: { Cookie: memberCookie },
      });
      assert.equal(response.status, 400, query);
    }
  });

  const today = activityCalendarDate();
  const interval = {
    name: '  Plánování  ',
    startedAt: `${today}T12:00:00Z`,
    endedAt: `${today}T13:00:00Z`,
  };

  test('uloží osobní i skupinovou aktivitu do správného záznamníku', async () => {
    const filters = `?from=${today}T11:00:00Z&to=${today}T14:00:00Z`;
    const personal = await createActivity(personalPath, interval, memberCookie);
    assert.equal(personal.status, 201);
    const saved = activitySchema.activityResponse.parse(await personal.json());
    assert.equal(saved.name, 'Plánování');
    assert.equal(saved.startedAt.toISOString(), `${today}T12:00:00.000Z`);
    assert.deepEqual((await readRecorder(personalPath + filters)).items, [saved]);
    assert.deepEqual((await readRecorder(personalPath + filters, outsiderCookie)).items, []);
    assert.deepEqual((await readRecorder(groupPath + filters)).items, []);

    const quickInput = {
      ...interval,
      name: 'Porada',
      description: '  Týmová porada  ',
      recurrence: 'none',
    };
    const group = await createActivity(groupPath, quickInput, memberCookie);
    assert.equal(group.status, 201);
    const savedGroup = activitySchema.activityResponse.parse(await group.json());
    assert.equal(savedGroup.description, 'Týmová porada');
    assert.equal(savedGroup.recurrence, 'none');
    assert.deepEqual((await readRecorder(groupPath + filters)).items, [savedGroup]);
    const [otherView] = (await readRecorder(groupPath + filters, ownerCookie)).items;
    assert.equal(otherView.id, savedGroup.id);
    assert.equal('description' in otherView, false);
    assert.deepEqual((await readRecorder(personalPath + filters)).items, [saved]);
  });

  test('umožní vytvoření osobní i skupinové aktivity před dneškem', async () => {
    const yesterday = activityCalendarDate(new Date(Date.parse(interval.startedAt) - 86_400_000));
    for (const path of [personalPath, groupPath]) {
      const response = await createActivity(
        path,
        { ...interval, startedAt: `${yesterday}T12:00:00Z`, endedAt: `${yesterday}T13:00:00Z` },
        memberCookie,
      );
      assert.equal(response.status, 201);
      const saved = activitySchema.activityResponse.parse(await response.json());
      assert.equal(saved.startedAt.toISOString(), `${yesterday}T12:00:00.000Z`);
      assert.equal(saved.endedAt.toISOString(), `${yesterday}T13:00:00.000Z`);
      const filters = `?from=${yesterday}T11:00:00Z&to=${yesterday}T14:00:00Z`;
      assert.ok((await readRecorder(path + filters)).items.some(({ id }) => id === saved.id));
    }
  });

  test('odmítne nepřihlášené uživatele, nečleny a neplatné aktivity', async () => {
    assert.equal((await createActivity(personalPath, interval)).status, 401);
    assert.equal((await createActivity(groupPath, interval, outsiderCookie)).status, 403);

    const count = await prisma.activity.count({ where: { userId: userIds[0] } });
    for (const body of [
      { ...interval, endedAt: interval.startedAt },
      { ...interval, name: ' ' },
      { ...interval, userId: userIds[1] },
      { ...interval, organizationId: otherOrganizationId },
    ]) {
      assert.equal((await createActivity(personalPath, body, memberCookie)).status, 400);
    }
    assert.equal(await prisma.activity.count({ where: { userId: userIds[0] } }), count);
  });

  test('průběžně ukládá změny údajů, výběr kategorií a štítků i sdílení', async () => {
    const userId = userIds[0];
    const startedAt = '2026-11-18T09:00:00Z';
    const endedAt = '2026-11-18T10:00:00Z';
    const saveFrom = '2026-11-19T09:00:00+01:00';
    const saveTo = '2026-11-19T10:00:00+01:00';
    const [activity, category, tag, groupCategory, groupTag] = await Promise.all([
      prisma.activity.create({ data: { userId, name: 'Původní název', startedAt, endedAt } }),
      prisma.category.create({ data: { userId, name: 'Osobní kategorie' } }),
      prisma.personalTag.create({
        data: {
          id: randomUUID(),
          userId,
          name: 'Osobní štítek',
          normalizedName: 'osobní štítek',
          color: 'blue',
        },
      }),
      prisma.category.create({ data: { organizationId, name: 'Skupinová kategorie' } }),
      prisma.tag.create({
        data: { organizationId, name: 'Skupinový štítek', normalizedName: 'skupinový štítek' },
      }),
    ]);
    const detailPath = `${personalPath}/${activity.id}`;
    const sharedPath = `${groupPath}/${activity.id}`;
    const headers = { Cookie: memberCookie };

    const renamed = await patchActivity(detailPath, { name: '  Nový název  ' });
    assert.equal(renamed.status, 200);
    const renamedDetail = activitySchema.detailResponse.parse(await renamed.json());
    assert.equal(renamedDetail.name, 'Nový název');
    assert.equal(renamedDetail.description, undefined);
    assert.equal(renamedDetail.startedAt.toISOString(), new Date(startedAt).toISOString());

    const patches = [
      { description: '  Nový popis  ' },
      { startedAt: saveFrom, endedAt: saveTo },
      { endedAt: '2026-11-19T10:30:00+01:00' },
      { categoryIds: [category.id, category.id] },
      { tagIds: [tag.id] },
      { sharedOrganizationIds: [organizationId] },
    ];
    let saved = renamedDetail;
    for (const patch of patches) {
      const response = await patchActivity(detailPath, patch);
      assert.equal(response.status, 200, JSON.stringify(patch));
      saved = activitySchema.detailResponse.parse(await response.json());
    }
    assert.deepEqual(saved, {
      ...renamedDetail,
      description: 'Nový popis',
      startedAt: new Date(saveFrom),
      endedAt: new Date('2026-11-19T09:30:00Z'),
      categoryIds: [category.id],
      tagIds: [tag.id],
      sharedOrganizationIds: [organizationId],
      categories: [
        { id: category.id, name: category.name, ...(category.color && { color: category.color }) },
      ],
      tags: [{ id: tag.id, name: tag.name, color: tag.color }],
    });
    assert.ok((await readRecorder(groupPath)).items.some(({ id }) => id === activity.id));
    const shared = await fetch(baseURL + sharedPath, { headers });
    assert.equal(shared.status, 200);
    assert.deepEqual(activitySchema.detailResponse.parse(await shared.json()), saved);

    const sharedForOwner = await fetch(baseURL + sharedPath, { headers: { Cookie: ownerCookie } });
    assert.equal(sharedForOwner.status, 200);
    const sharedForOwnerBody = await sharedForOwner.json();
    assert.equal('description' in sharedForOwnerBody, false);
    const sharedForOwnerDetail = activitySchema.detailResponse.parse(sharedForOwnerBody);
    assert.equal(sharedForOwnerDetail.isAuthor, false);
    assert.equal(sharedForOwnerDetail.description, undefined);
    assert.deepEqual(sharedForOwnerDetail.author, {
      id: userId,
      name: 'Test',
      surname: 'Recorder',
    });
    assert.deepEqual(sharedForOwnerDetail.categories, [
      { id: category.id, name: category.name, ...(category.color && { color: category.color }) },
    ]);
    assert.deepEqual(sharedForOwnerDetail.tags, [{ id: tag.id, name: tag.name, color: tag.color }]);

    const invalidPatches = [
      {},
      { name: '   ', description: 'Změna se neuloží' },
      { startedAt: '', endedAt: saveTo },
      { startedAt: saved.endedAt.toISOString() },
      { endedAt: saveFrom },
      { startedAt: saveTo, endedAt: saveFrom },
      { categoryIds: [groupCategory.id] },
      { sharedOrganizationIds: [organizationId, otherOrganizationId] },
      { userId: userIds[1] },
    ];
    for (const patch of invalidPatches) {
      const invalid = await patchActivity(detailPath, patch);
      assert.equal(invalid.status, 400, JSON.stringify(patch));
      assert.deepEqual(await invalid.json(), { error: invalidActivityFieldMessage });
    }
    assert.equal((await patchActivity(detailPath, { name: 'Cizí změna' }, '')).status, 401);
    assert.equal(
      (await patchActivity(detailPath, { name: 'Cizí změna' }, ownerCookie)).status,
      404,
    );
    assert.equal(
      (await patchActivity(sharedPath, { name: 'Cizí změna' }, ownerCookie)).status,
      404,
    );
    assert.equal(
      (await patchActivity(sharedPath, { name: 'Cizí změna' }, outsiderCookie)).status,
      403,
    );
    const afterInvalid = await fetch(baseURL + detailPath, { headers });
    assert.deepEqual(activitySchema.detailResponse.parse(await afterInvalid.json()), saved);

    const clearedDescription = await patchActivity(detailPath, { description: '' });
    assert.equal(clearedDescription.status, 200);
    saved = activitySchema.detailResponse.parse(await clearedDescription.json());
    assert.equal(saved.description, '');

    const cleared = await patchActivity(sharedPath, {
      categoryIds: [],
      tagIds: [],
      sharedOrganizationIds: [],
    });
    assert.equal(cleared.status, 200);
    assert.deepEqual(activitySchema.detailResponse.parse(await cleared.json()), {
      ...saved,
      categoryIds: [],
      tagIds: [],
      sharedOrganizationIds: [],
      categories: [],
      tags: [],
    });
    assert.equal((await fetch(baseURL + sharedPath, { headers })).status, 404);
    assert.ok((await readRecorder(groupPath)).items.every(({ id }) => id !== activity.id));

    const groupActivity = await prisma.activity.create({
      data: { userId, organizationId, name: 'Skupinová aktivita', startedAt, endedAt },
    });
    const groupSave = await patchActivity(`${groupPath}/${groupActivity.id}`, {
      categoryIds: [groupCategory.id],
      tagIds: [groupTag.id],
    });
    assert.equal(groupSave.status, 200);
    const groupDetail = activitySchema.detailResponse.parse(await groupSave.json());
    assert.deepEqual(groupDetail.categoryIds, [groupCategory.id]);
    assert.deepEqual(groupDetail.tagIds, [groupTag.id]);
  });

  test('označí aktivitu štítky, odebere odškrtnuté a odmítne nedostupný štítek', async () => {
    const [userId, ownerId] = userIds;
    const createTag = (name: string, tagUserId = userId) =>
      prisma.personalTag.create({
        data: { userId: tagUserId, name, normalizedName: name, color: 'blue' },
      });
    const [friends, indoor, deleted, foreign, groupTag] = await Promise.all([
      createTag('s kamarády'),
      createTag('halový sport'),
      createTag('smazaný'),
      createTag('cizí', ownerId),
      prisma.tag.create({ data: { organizationId, name: 'les', normalizedName: 'les' } }),
    ]);
    const activity = await prisma.activity.create({
      data: {
        userId,
        name: 'Badminton',
        description: 'Trénink',
        startedAt: '2026-11-21T09:00:00Z',
        endedAt: '2026-11-21T10:00:00Z',
        categoryIds: ['sport'],
        sharedOrganizationIds: [organizationId],
      },
    });
    const detailPath = `${personalPath}/${activity.id}`;
    const stored = () => prisma.activity.findUniqueOrThrow({ where: { id: activity.id } });

    for (const tagIds of [[friends.id, indoor.id], [indoor.id]]) {
      const response = await patchActivity(detailPath, { tagIds });
      assert.equal(response.status, 200);
      assert.deepEqual(activitySchema.detailResponse.parse(await response.json()).tagIds, tagIds);
      assert.deepEqual(await stored(), { ...activity, tagIds });
      const listed = (await readRecorder(personalPath)).items.find(({ id }) => id === activity.id);
      assert.deepEqual(listed?.tagIds, tagIds);
    }

    const removed = await fetch(`${baseURL}/api/users/tags/${deleted.id}`, {
      method: 'DELETE',
      headers: { Cookie: memberCookie },
    });
    assert.ok(removed.ok);
    for (const id of [deleted.id, foreign.id, groupTag.id]) {
      const response = await patchActivity(detailPath, { tagIds: [friends.id, id] });
      assert.equal(response.status, 409);
      assert.deepEqual(await response.json(), {
        error: 'Vybraný štítek již neexistuje nebo byl odstraněn.',
      });
    }
    assert.equal((await patchActivity(detailPath, { tagIds: [] }, '')).status, 401);
    assert.equal((await patchActivity(detailPath, { tagIds: [] }, ownerCookie)).status, 404);
    assert.deepEqual(await stored(), { ...activity, tagIds: [indoor.id] });
  });

  test('souběžné změny začátku a konce zachovají platný interval', async () => {
    const activity = await prisma.activity.create({
      data: {
        userId: userIds[0],
        name: 'Souběžné úpravy',
        startedAt: '2026-11-18T09:00:00Z',
        endedAt: '2026-11-18T10:00:00Z',
      },
    });
    const detailPath = `${personalPath}/${activity.id}`;
    const responses = await Promise.all([
      patchActivity(detailPath, { startedAt: '2026-11-18T09:45:00Z' }),
      patchActivity(detailPath, { endedAt: '2026-11-18T09:15:00Z' }),
    ]);
    assert.deepEqual(responses.map(({ status }) => status).sort(), [200, 400]);
    const saved = await prisma.activity.findUniqueOrThrow({ where: { id: activity.id } });
    assert.ok(saved.startedAt < saved.endedAt);
  });

  test('odebrání skupiny smaže jen zprávy pro odebrané skupiny', async () => {
    const retainedMessage = { organizationId: emptyOrganizationId, message: 'Zůstane' };
    const activity = await prisma.activity.create({
      data: {
        userId: userIds[0],
        name: 'Sdílená aktivita',
        startedAt: '2026-11-18T09:00:00Z',
        endedAt: '2026-11-18T10:00:00Z',
        sharedOrganizationIds: [organizationId, emptyOrganizationId],
        shareMessages: [{ organizationId, message: 'Původní zpráva' }, retainedMessage],
      },
    });

    const response = await patchActivity(`${personalPath}/${activity.id}`, {
      sharedOrganizationIds: [emptyOrganizationId],
    });
    assert.equal(response.status, 200);

    const saved = await prisma.activity.findUniqueOrThrow({ where: { id: activity.id } });
    assert.deepEqual(saved.sharedOrganizationIds, [emptyOrganizationId]);
    assert.deepEqual(saved.shareMessages, [retainedMessage]);
  });

  test('odstraní vlastní aktivitu z osobního záznamníku i ze všech sdílených skupin', async () => {
    const shared = await prisma.activity.create({
      data: {
        userId: userIds[0],
        name: 'Ke smazání',
        startedAt: '2026-11-20T09:00:00Z',
        endedAt: '2026-11-20T10:00:00Z',
        sharedOrganizationIds: [organizationId, emptyOrganizationId],
        shareMessages: [{ organizationId, message: 'Sdíleno' }],
      },
    });
    const detailPath = `${personalPath}/${shared.id}`;
    const groupDetailPath = `${groupPath}/${shared.id}`;

    assert.equal((await deleteActivity(detailPath, '')).status, 401);
    assert.equal((await deleteActivity(detailPath, ownerCookie)).status, 404);
    assert.equal((await deleteActivity(groupDetailPath, ownerCookie)).status, 404);
    assert.equal((await deleteActivity(groupDetailPath, outsiderCookie)).status, 403);
    assert.ok(await prisma.activity.findUnique({ where: { id: shared.id } }));

    const deleted = await deleteActivity(detailPath);
    assert.equal(deleted.status, 204);
    assert.equal(await prisma.activity.findUnique({ where: { id: shared.id } }), null);
    assert.ok((await readRecorder(personalPath)).items.every(({ id }) => id !== shared.id));
    assert.ok((await readRecorder(groupPath)).items.every(({ id }) => id !== shared.id));
    assert.ok(
      (await readRecorder(`/api/organizations/${emptyOrganizationId}/activities`)).items.every(
        ({ id }) => id !== shared.id,
      ),
    );
    assert.equal((await deleteActivity(detailPath)).status, 404);
  });

  test('odstraní vlastní skupinovou aktivitu jen přes záznamník dané skupiny', async () => {
    const groupActivity = await prisma.activity.create({
      data: {
        userId: userIds[0],
        organizationId,
        name: 'Skupinová ke smazání',
        startedAt: '2026-11-20T11:00:00Z',
        endedAt: '2026-11-20T12:00:00Z',
      },
    });

    assert.equal((await deleteActivity(`${personalPath}/${groupActivity.id}`)).status, 404);
    assert.equal((await deleteActivity(`${groupPath}/${groupActivity.id}`)).status, 204);
    assert.equal(await prisma.activity.findUnique({ where: { id: groupActivity.id } }), null);
  });

  test('změní kategorii u aktivity, promítne ji do seznamu a odmítne cizí nebo neexistující kategorii', async () => {
    const [userId, ownerId] = userIds;
    const [work, sport, foreign] = await Promise.all([
      prisma.category.create({
        data: { userId, name: 'Práce', color: 'green', icon: 'briefcase' },
      }),
      prisma.category.create({ data: { userId, name: 'Sport', color: 'blue', icon: 'ball' } }),
      prisma.category.create({
        data: { userId: ownerId, name: 'Cizí kategorie', color: 'red', icon: 'folder' },
      }),
    ]);
    const activity = await prisma.activity.create({
      data: {
        userId,
        name: 'Týmová schůzka',
        startedAt: '2026-12-12T14:00:00Z',
        endedAt: '2026-12-12T15:00:00Z',
      },
    });
    const detailPath = `${personalPath}/${activity.id}`;

    for (const categoryIds of [[work.id], [sport.id]]) {
      const response = await patchActivity(detailPath, { categoryIds });
      assert.equal(response.status, 200);
      assert.deepEqual(
        activitySchema.detailResponse.parse(await response.json()).categoryIds,
        categoryIds,
      );
      const listed = (await readRecorder(personalPath)).items.find(({ id }) => id === activity.id);
      assert.deepEqual(listed?.categoryIds, categoryIds);
    }

    for (const badId of [foreign.id, randomUUID()]) {
      const response = await patchActivity(detailPath, { categoryIds: [badId] });
      assert.equal(response.status, 400);
      assert.deepEqual(await response.json(), { error: invalidActivityFieldMessage });
    }
    const stored = await prisma.activity.findUniqueOrThrow({ where: { id: activity.id } });
    assert.deepEqual(stored.categoryIds, [sport.id]);
  });

  test('odstraní jednotlivou i všechny kategorie z osobní i skupinové aktivity', async () => {
    const userId = userIds[0];
    const [work, sport, groupWork, groupSport, tag] = await Promise.all([
      prisma.category.create({ data: { userId, name: 'Práce odstranit', color: 'green' } }),
      prisma.category.create({ data: { userId, name: 'Sport odstranit', color: 'blue' } }),
      prisma.category.create({
        data: { organizationId, name: 'Skupina A', color: 'green' },
      }),
      prisma.category.create({
        data: { organizationId, name: 'Skupina B', color: 'blue' },
      }),
      prisma.personalTag.create({
        data: {
          userId,
          name: 'Zachovaný štítek',
          normalizedName: 'zachovaný štítek',
          color: 'purple',
        },
      }),
    ]);

    const personal = await prisma.activity.create({
      data: {
        userId,
        name: 'Osobní s kategoriemi',
        description: 'Původní popis',
        startedAt: '2026-12-13T09:00:00Z',
        endedAt: '2026-12-13T10:00:00Z',
        categoryIds: [work.id, sport.id],
        tagIds: [tag.id],
      },
    });
    const personalDetail = `${personalPath}/${personal.id}`;

    const removedOne = await patchActivity(personalDetail, { categoryIds: [sport.id] });
    assert.equal(removedOne.status, 200);
    const afterOne = activitySchema.detailResponse.parse(await removedOne.json());
    assert.deepEqual(afterOne.categoryIds, [sport.id]);
    assert.equal(afterOne.name, 'Osobní s kategoriemi');
    assert.equal(afterOne.description, 'Původní popis');
    assert.deepEqual(afterOne.tagIds, [tag.id]);
    assert.deepEqual(
      (await readRecorder(personalPath)).items.find(({ id }) => id === personal.id)?.categoryIds,
      [sport.id],
    );

    const removedAll = await patchActivity(personalDetail, { categoryIds: [] });
    assert.equal(removedAll.status, 200);
    assert.deepEqual(activitySchema.detailResponse.parse(await removedAll.json()).categoryIds, []);
    assert.deepEqual(
      (await readRecorder(personalPath)).items.find(({ id }) => id === personal.id)?.categoryIds,
      [],
    );

    const groupActivity = await prisma.activity.create({
      data: {
        userId,
        organizationId,
        name: 'Skupinová s kategoriemi',
        startedAt: '2026-12-13T11:00:00Z',
        endedAt: '2026-12-13T12:00:00Z',
        categoryIds: [groupWork.id, groupSport.id],
      },
    });
    const groupDetail = `${groupPath}/${groupActivity.id}`;

    assert.equal((await patchActivity(personalDetail, { categoryIds: [] }, '')).status, 401);
    assert.equal(
      (await patchActivity(personalDetail, { categoryIds: [] }, ownerCookie)).status,
      404,
    );
    assert.equal(
      (await patchActivity(groupDetail, { categoryIds: [] }, outsiderCookie)).status,
      403,
    );

    const groupRemovedOne = await patchActivity(groupDetail, { categoryIds: [groupSport.id] });
    assert.equal(groupRemovedOne.status, 200);
    assert.deepEqual(
      activitySchema.detailResponse.parse(await groupRemovedOne.json()).categoryIds,
      [groupSport.id],
    );

    const groupRemovedAll = await patchActivity(groupDetail, { categoryIds: [] });
    assert.equal(groupRemovedAll.status, 200);
    assert.deepEqual(
      activitySchema.detailResponse.parse(await groupRemovedAll.json()).categoryIds,
      [],
    );
    assert.deepEqual(
      (await readRecorder(groupPath)).items.find(({ id }) => id === groupActivity.id)?.categoryIds,
      [],
    );
  });

  test('štítek patřící ke kategorii lze přiřadit jen s danou kategorií a při jejím odebrání se sám odebere', async () => {
    const [userId] = userIds;
    const [freeTag, boundTag, groupFreeTag, groupBoundTag] = await Promise.all([
      prisma.personalTag.create({
        data: { userId, name: 'Volný osobní', normalizedName: 'volný osobní', color: 'blue' },
      }),
      prisma.personalTag.create({
        data: {
          userId,
          name: 'Kategorický osobní',
          normalizedName: 'kategorický osobní',
          color: 'green',
        },
      }),
      prisma.tag.create({
        data: {
          organizationId,
          name: 'Volný skupinový',
          normalizedName: 'volný skupinový',
          color: 'blue',
        },
      }),
      prisma.tag.create({
        data: {
          organizationId,
          name: 'Kategorický skupinový',
          normalizedName: 'kategorický skupinový',
          color: 'green',
        },
      }),
    ]);
    const [personalCat, groupCat] = await Promise.all([
      prisma.category.create({
        data: { userId, name: 'S vazbou osobní', useTags: true, tagIds: [boundTag.id] },
      }),
      prisma.category.create({
        data: {
          organizationId,
          name: 'S vazbou skupinová',
          useTags: true,
          tagIds: [groupBoundTag.id],
        },
      }),
    ]);
    const [personalActivity, groupActivity] = await Promise.all([
      prisma.activity.create({
        data: {
          userId,
          name: 'Osobní test vazby',
          startedAt: '2026-12-14T09:00:00Z',
          endedAt: '2026-12-14T10:00:00Z',
        },
      }),
      prisma.activity.create({
        data: {
          userId,
          organizationId,
          name: 'Skupinový test vazby',
          startedAt: '2026-12-14T11:00:00Z',
          endedAt: '2026-12-14T12:00:00Z',
        },
      }),
    ]);

    for (const { detailPath, categoryId, freeTagId, boundTagId } of [
      {
        detailPath: `${personalPath}/${personalActivity.id}`,
        categoryId: personalCat.id,
        freeTagId: freeTag.id,
        boundTagId: boundTag.id,
      },
      {
        detailPath: `${groupPath}/${groupActivity.id}`,
        categoryId: groupCat.id,
        freeTagId: groupFreeTag.id,
        boundTagId: groupBoundTag.id,
      },
    ]) {
      const rejected = await patchActivity(detailPath, { tagIds: [boundTagId] });
      assert.equal(rejected.status, 400);

      const withFreeOnly = await patchActivity(detailPath, { tagIds: [freeTagId] });
      assert.equal(withFreeOnly.status, 200);
      assert.deepEqual(activitySchema.detailResponse.parse(await withFreeOnly.json()).tagIds, [
        freeTagId,
      ]);

      const withCategoryAndBound = await patchActivity(detailPath, {
        categoryIds: [categoryId],
        tagIds: [freeTagId, boundTagId],
      });
      assert.equal(withCategoryAndBound.status, 200);
      const assigned = activitySchema.detailResponse.parse(await withCategoryAndBound.json());
      assert.deepEqual(assigned.categoryIds, [categoryId]);
      assert.deepEqual(assigned.tagIds, [freeTagId, boundTagId]);

      const afterCategoryRemoved = await patchActivity(detailPath, { categoryIds: [] });
      assert.equal(afterCategoryRemoved.status, 200);
      const pruned = activitySchema.detailResponse.parse(await afterCategoryRemoved.json());
      assert.deepEqual(pruned.categoryIds, []);
      assert.deepEqual(pruned.tagIds, [freeTagId]);
      assert.deepEqual(
        pruned.tags.map(({ id }) => id),
        [freeTagId],
      );
    }
  });
});
