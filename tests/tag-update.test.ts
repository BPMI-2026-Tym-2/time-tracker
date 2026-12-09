import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { after, before, describe, test } from 'node:test';
import { tagSchema } from '@time-tracker/shared';
import { app } from '../backend/src/app.js';
import { env } from '../backend/src/config/env.js';
import { prisma } from '../backend/src/db/prisma.js';

describe('Úprava štítku (MongoDB)', () => {
  const server = app.listen(0, '127.0.0.1');
  const groupId = randomUUID();
  const personalPath = '/api/users/tags';
  const groupPath = `/api/organizations/${groupId}/tags`;
  const users: string[] = [];
  let base: string;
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
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    member = await signup();
    outsider = await signup();
    await prisma.organization.create({
      data: { id: groupId, name: 'Turistika', slug: groupId, createdAt: new Date() },
    });
    await prisma.member.create({
      data: { id: randomUUID(), userId: users[0], organizationId: groupId, createdAt: new Date() },
    });
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    try {
      const owner = { userId: { in: users } };
      await prisma.activity.deleteMany({ where: owner });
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

  test('uloží nový název, barvu, odstraní popis a zachová ID i vazbu na aktivitu', async () => {
    const tag = await create(personalPath, member, {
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

    const response = await request('PUT', `${personalPath}/${tag.id}`, member, {
      name: '  Běhání ',
      color: 'red',
    });
    assert.equal(response.status, 200);
    const updated = { id: tag.id, name: 'Běhání', color: 'red' };
    assert.deepEqual(tagSchema.tagResponse.parse(await response.json()), updated);

    const list = await request('GET', personalPath, member);
    assert.deepEqual(tagSchema.listResponse.parse(await list.json()).items, [updated]);
    const saved = await prisma.activity.findUniqueOrThrow({ where: { id: activity.id } });
    assert.deepEqual(saved.tagIds, [tag.id]);
  });

  test('člen upraví skupinový štítek, který zůstane ve své skupině', async () => {
    const tag = await create(groupPath, member, { name: 'les', color: 'green' });
    const response = await request('PUT', `${groupPath}/${tag.id}`, member, {
      name: 'Les',
      description: 'Výlety do lesa',
      color: 'green',
    });
    assert.equal(response.status, 200);
    const saved = await prisma.tag.findUniqueOrThrow({ where: { id: tag.id } });
    assert.equal(saved.organizationId, groupId);
    assert.equal(saved.name, 'Les');
    assert.equal(saved.description, 'Výlety do lesa');
  });

  test('odmítne název, který již má jiný štítek ve stejném rozsahu', async () => {
    await create(personalPath, member, { name: 'Práce' });
    const tag = await create(personalPath, member, { name: 'Škola' });
    const response = await request('PUT', `${personalPath}/${tag.id}`, member, {
      name: ' PRÁCE ',
      color: 'blue',
    });
    assert.equal(response.status, 409);
    assert.equal((await response.json()).error, 'Štítek s tímto názvem již existuje');

    const group = await create(groupPath, member, { name: 'Škola' });
    const renamed = await request('PUT', `${groupPath}/${group.id}`, member, {
      name: 'Práce',
      color: 'blue',
    });
    assert.equal(renamed.status, 200);
  });

  test('po přejmenování lze znovu vytvořit původní název a nový název je obsazený', async () => {
    const tag = await create(personalPath, member, { name: 'Původní' });
    const response = await request('PUT', `${personalPath}/${tag.id}`, member, {
      name: 'Nový',
      color: 'blue',
    });
    assert.equal(response.status, 200);
    assert.equal((await request('POST', personalPath, member, { name: 'nový' })).status, 409);
    const recreated = await create(personalPath, member, { name: 'Původní' });
    assert.notEqual(recreated.id, tag.id);
  });

  test('odmítne chybějící povinné údaje a neplatná data', async () => {
    const tag = await create(personalPath, member, { name: 'Validace' });
    const path = `${personalPath}/${tag.id}`;
    for (const body of [{ color: 'blue' }, { name: '   ', color: 'blue' }]) {
      const response = await request('PUT', path, member, body);
      assert.equal(response.status, 400);
      assert.equal((await response.json()).error, 'Chybějící povinné údaje');
    }
    for (const body of [
      { name: 'Validace' },
      { name: 'Validace', color: 'white' },
      { name: 'Validace', color: 'blue', organizationId: groupId },
    ]) {
      assert.equal((await request('PUT', path, member, body)).status, 400);
    }
  });

  test('vyžaduje přihlášení, členství ve skupině a existující štítek v rozsahu', async () => {
    const personal = await create(personalPath, member, { name: 'Soukromý' });
    const group = await create(groupPath, member, { name: 'Skupinový' });
    const body = { name: 'Změna', color: 'blue' };

    assert.equal(
      (await request('PUT', `${personalPath}/${personal.id}`, undefined, body)).status,
      401,
    );
    assert.equal((await request('PUT', `${groupPath}/${group.id}`, undefined, body)).status, 401);
    assert.equal((await request('PUT', `${groupPath}/${group.id}`, outsider, body)).status, 403);
    for (const [path, cookie] of [
      [`${personalPath}/${personal.id}`, outsider],
      [`${personalPath}/${group.id}`, member],
      [`${groupPath}/${personal.id}`, member],
      [`${personalPath}/${randomUUID()}`, member],
    ]) {
      const response = await request('PUT', path, cookie, body);
      assert.equal(response.status, 404);
      assert.equal((await response.json()).error, 'Štítek nebyl nalezen.');
    }
    const saved = await prisma.personalTag.findUniqueOrThrow({ where: { id: personal.id } });
    assert.equal(saved.name, 'Soukromý');
  });
});
