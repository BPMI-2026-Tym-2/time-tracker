import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, describe, test } from 'node:test';
import {
  activityCalendarDate,
  activitySchema,
  pastActivityDateMessage,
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
    });

    const groupResponse = await fetch(baseURL + groupDetail, { headers });
    assert.equal(groupResponse.status, 200);
    assert.deepEqual(activitySchema.detailResponse.parse(await groupResponse.json()), {
      ...group,
      organizationId,
      sharedOrganizationIds: [organizationId],
    });

    assert.equal((await fetch(baseURL + personalDetail)).status, 401);
    assert.equal(
      (await fetch(baseURL + personalDetail, { headers: { Cookie: outsiderCookie } })).status,
      404,
    );
    assert.equal((await fetch(`${baseURL}${personalPath}/${group.id}`, { headers })).status, 404);
    assert.equal((await fetch(`${baseURL}${groupPath}/${shared.id}`, { headers })).status, 404);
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
    assert.deepEqual((await readRecorder(personalPath + filters)).items, [saved]);
  });

  test('odmítne vytvoření osobní i skupinové aktivity před dneškem', async () => {
    const yesterday = activityCalendarDate(new Date(Date.parse(interval.startedAt) - 86_400_000));
    for (const path of [personalPath, groupPath]) {
      const response = await createActivity(
        path,
        { ...interval, startedAt: `${yesterday}T12:00:00Z`, endedAt: `${yesterday}T13:00:00Z` },
        memberCookie,
      );
      assert.equal(response.status, 400);
      assert.equal((await response.json()).error, pastActivityDateMessage);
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
});
