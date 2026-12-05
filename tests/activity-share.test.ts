import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, describe, test } from 'node:test';
import { activitySchema } from '@time-tracker/shared';
import { app } from '../backend/src/app.js';
import { env } from '../backend/src/config/env.js';
import { prisma } from '../backend/src/db/prisma.js';

describe('Sdílení aktivity se skupinou (MongoDB)', () => {
  const runId = randomUUID();
  const turistikaId = randomUUID();
  const behId = randomUUID();
  const foreignId = randomUUID();
  const organizationIds = [turistikaId, behId, foreignId];
  const personalId = randomUUID();
  const groupActivityId = randomUUID();
  let server: Server | undefined;
  let baseURL: string;
  let terezaCookie: string;
  let adamCookie: string;
  const userIds: string[] = [];

  async function signUp(email: string) {
    const response = await fetch(`${baseURL}/api/auth/sign-up/email`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: env.corsOrigin },
      body: JSON.stringify({ email, name: 'Test', surname: 'Share', password: 'Heslo12345!' }),
    });
    assert.equal(response.status, 200);
    const { user } = await response.json();
    userIds.push(user.id);
    const cookie = response.headers.get('set-cookie')?.split(';')[0];
    assert.ok(cookie);
    return { userId: user.id as string, cookie };
  }

  function share(activityId: string, body: object, cookie?: string) {
    return fetch(`${baseURL}/api/users/activities/${activityId}/share`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(cookie && { Cookie: cookie }) },
      body: JSON.stringify(body),
    });
  }

  function findActivity(id: string) {
    return prisma.activity.findUniqueOrThrow({ where: { id } });
  }

  before(async () => {
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    baseURL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    const tereza = await signUp(`tereza.${runId}@example.com`);
    const adam = await signUp(`adam.${runId}@example.com`);
    terezaCookie = tereza.cookie;
    adamCookie = adam.cookie;

    await prisma.organization.createMany({
      data: organizationIds.map((id) => ({ id, name: id, slug: id, createdAt: new Date() })),
    });
    await prisma.member.createMany({
      data: [
        { userId: tereza.userId, organizationId: turistikaId, role: 'owner' },
        { userId: tereza.userId, organizationId: behId, role: 'member' },
        { userId: adam.userId, organizationId: turistikaId, role: 'member' },
      ].map((membership) => ({ ...membership, id: randomUUID(), createdAt: new Date() })),
    });

    const activity = {
      userId: tereza.userId,
      startedAt: new Date('2026-11-16T09:00:00Z'),
      endedAt: new Date('2026-11-16T10:00:00Z'),
    };
    await prisma.activity.createMany({
      data: [
        { ...activity, id: personalId, name: 'Výlet', categoryIds: ['sport'] },
        { ...activity, id: groupActivityId, name: 'Schůzka', organizationId: turistikaId },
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

  test('odmítne nepřihlášeného, cizí aktivitu, cizí skupinu a neexistující aktivitu', async () => {
    const body = { organizationIds: [turistikaId] };
    assert.equal((await share(personalId, body)).status, 401);
    assert.equal((await share(personalId, body, adamCookie)).status, 403);
    assert.equal(
      (await share(personalId, { organizationIds: [behId, foreignId] }, terezaCookie)).status,
      403,
    );
    assert.equal((await share(randomUUID(), body, terezaCookie)).status, 404);
    assert.deepEqual((await findActivity(personalId)).sharedOrganizationIds, []);
  });

  test('odmítne prázdný výběr skupin a neplatný vstup (A2)', async () => {
    const empty = await share(personalId, { organizationIds: [] }, terezaCookie);
    assert.equal(empty.status, 400);
    assert.equal((await empty.json()).details[0].message, 'Není vybrána žádná skupina.');

    for (const [id, body] of [
      ['not-uuid', { organizationIds: [turistikaId] }],
      [personalId, { organizationIds: ['not-uuid'] }],
      [personalId, { organizationIds: [turistikaId], userId: userIds[1] }],
      [personalId, {}],
    ] as const) {
      assert.equal((await share(id, body, terezaCookie)).status, 400);
    }
    assert.deepEqual((await findActivity(personalId)).sharedOrganizationIds, []);
  });

  test('sdílí aktivitu se skupinami, uloží zprávu a původní aktivitu nezmění', async () => {
    const original = await findActivity(personalId);
    const response = await share(
      personalId,
      { organizationIds: [turistikaId, behId, turistikaId], message: '  Krásný výlet  ' },
      terezaCookie,
    );
    assert.equal(response.status, 200);
    const shared = activitySchema.activityResponse.parse(await response.json());
    assert.equal(shared.id, personalId);

    const stored = await findActivity(personalId);
    assert.deepEqual(stored.sharedOrganizationIds, [turistikaId, behId]);
    assert.deepEqual(stored.shareMessages, [
      { organizationId: turistikaId, message: 'Krásný výlet' },
      { organizationId: behId, message: 'Krásný výlet' },
    ]);
    assert.deepEqual({ ...stored, sharedOrganizationIds: [], shareMessages: [] }, original);

    const recorder = await fetch(`${baseURL}/api/organizations/${turistikaId}/activities`, {
      headers: { Cookie: adamCookie },
    });
    const { items } = activitySchema.listResponse.parse(await recorder.json());
    assert.ok(items.some(({ id }) => id === personalId));
  });

  test('upozorní na již sdílenou skupinu a nic nezmění (A3)', async () => {
    const response = await share(personalId, { organizationIds: [behId] }, terezaCookie);
    assert.equal(response.status, 409);
    assert.deepEqual(await response.json(), {
      error: 'Aktivita je již sdílena.',
      details: { alreadySharedOrganizationIds: [behId] },
    });

    const groupActivity = await share(
      groupActivityId,
      { organizationIds: [turistikaId, behId] },
      terezaCookie,
    );
    assert.equal(groupActivity.status, 409);
    assert.deepEqual((await groupActivity.json()).details.alreadySharedOrganizationIds, [
      turistikaId,
    ]);
    assert.deepEqual((await findActivity(groupActivityId)).sharedOrganizationIds, []);

    const remaining = await share(groupActivityId, { organizationIds: [behId] }, terezaCookie);
    assert.equal(remaining.status, 200);
    const shared = await findActivity(groupActivityId);
    assert.deepEqual(shared.sharedOrganizationIds, [behId]);
    assert.deepEqual(shared.shareMessages, []);
  });

  test('souběžné sdílení se stejnou skupinou uloží jen jednu zprávu', async () => {
    const id = randomUUID();
    await prisma.activity.create({
      data: {
        id,
        userId: userIds[0],
        name: 'Souběžné sdílení',
        startedAt: '2026-11-16T09:00:00Z',
        endedAt: '2026-11-16T10:00:00Z',
      },
    });
    const selections = [
      { organizationIds: [turistikaId], message: 'První zpráva' },
      { organizationIds: [turistikaId, behId], message: 'Druhá zpráva' },
    ];
    const responses = await Promise.all(selections.map((input) => share(id, input, terezaCookie)));
    assert.deepEqual(responses.map(({ status }) => status).sort(), [200, 409]);
    const conflict = responses.find(({ status }) => status === 409);
    assert.ok(conflict);
    assert.deepEqual(await conflict.json(), {
      error: 'Aktivita je již sdílena.',
      details: { alreadySharedOrganizationIds: [turistikaId] },
    });

    const winner = selections[responses.findIndex(({ status }) => status === 200)];
    const stored = await findActivity(id);
    assert.deepEqual(stored.sharedOrganizationIds, winner.organizationIds);
    assert.deepEqual(
      stored.shareMessages,
      winner.organizationIds.map((organizationId) => ({ organizationId, message: winner.message })),
    );
  });

  test('po odebrání skupiny se při dalším sdílení uloží jen nová zpráva', async () => {
    const id = randomUUID();
    await prisma.activity.create({
      data: {
        id,
        userId: userIds[0],
        name: 'Opětovné sdílení',
        startedAt: '2026-11-16T09:00:00Z',
        endedAt: '2026-11-16T10:00:00Z',
      },
    });

    const selection = { organizationIds: [turistikaId] };
    const first = await share(id, { ...selection, message: 'Původní zpráva' }, terezaCookie);
    assert.equal(first.status, 200);

    const removed = await fetch(baseURL + '/api/users/activities/' + id, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: terezaCookie },
      body: JSON.stringify({ sharedOrganizationIds: [] }),
    });
    assert.equal(removed.status, 200);
    const unshared = await findActivity(id);
    assert.deepEqual(unshared.sharedOrganizationIds, []);
    assert.deepEqual(unshared.shareMessages, []);

    const second = await share(id, { ...selection, message: 'Nová zpráva' }, terezaCookie);
    assert.equal(second.status, 200);
    const saved = await findActivity(id);
    assert.deepEqual(saved.sharedOrganizationIds, [turistikaId]);
    assert.deepEqual(saved.shareMessages, [
      { organizationId: turistikaId, message: 'Nová zpráva' },
    ]);
  });
});
