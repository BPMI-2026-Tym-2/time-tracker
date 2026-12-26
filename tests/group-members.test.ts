import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { after, before, describe, test } from 'node:test';
import { organizationSchema } from '@time-tracker/shared';
import { app } from '../backend/src/app.js';
import { auth } from '../backend/src/config/auth.js';
import { prisma } from '../backend/src/db/prisma.js';

const organizationId = randomUUID();
const users: { id: string; email: string; cookie: string }[] = [];
const memberIds = [randomUUID(), randomUUID(), randomUUID()];
const [owner, member, outsider, admin] = [0, 1, 3, 4];
let baseURL: string;

function request(index: number, query = '', id = organizationId) {
  return fetch(`${baseURL}/api/organizations/${id}/members?${query}`, {
    headers: { cookie: users[index].cookie },
  });
}

async function list(index: number, query = '') {
  const response = await request(index, query);
  assert.equal(response.status, 200);
  return organizationSchema.listMembersResponse.parse(await response.json());
}

describe('Seznam členů organizace (HTTP + MongoDB)', () => {
  const server = app.listen(0, '127.0.0.1');
  before(async () => {
    if (!server.listening) await once(server, 'listening');
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    baseURL = `http://127.0.0.1:${address.port}`;
    for (const [name, surname] of [
      ['Tereza', 'Nováková'],
      ['Adam', 'Dvořák'],
      ['Klára', 'Svobodová'],
      ['Petr', 'Černý'],
      ['Jan', 'Admin'],
    ]) {
      const email = `${randomUUID()}@example.com`;
      const { headers, response } = await auth.api.signUpEmail({
        body: { name, surname, email, password: `Test1!${randomUUID()}` },
        returnHeaders: true,
      });
      const cookie = headers
        .getSetCookie()
        .map((value) => value.split(';')[0])
        .join('; ');
      users.push({ id: response.user.id, email, cookie });
    }
    await prisma.user.update({ where: { id: users[admin].id }, data: { role: 'admin' } });
    await prisma.organization.create({
      data: { id: organizationId, name: 'Turistika', slug: organizationId, createdAt: new Date() },
    });
    await prisma.member.createMany({
      data: memberIds.map((id, index) => ({
        id,
        organizationId,
        userId: users[index].id,
        role: index === owner ? 'owner' : 'member',
        createdAt: new Date(2026, 9, index + 1),
      })),
    });
  });

  after(async () => {
    server.close();
    const userId = { in: users.map((user) => user.id) };
    await prisma.member.deleteMany({ where: { organizationId } });
    await prisma.organization.deleteMany({ where: { id: organizationId } });
    await prisma.session.deleteMany({ where: { userId } });
    await prisma.account.deleteMany({ where: { userId } });
    await prisma.user.deleteMany({ where: { id: userId } });
    await prisma.$disconnect();
  });

  test('člen vidí členy v pořadí vstupu a může pořadí obrátit', async () => {
    const result = await list(member);
    assert.equal(result.organization.name, 'Turistika');
    assert.deepEqual(
      result.items.map((m) => m.id),
      memberIds,
    );
    assert.deepEqual(result.pageInfo, { page: 1, pageSize: 20, total: 3 });
    assert.deepEqual(
      (await list(member, 'sort=newest')).items.map((m) => m.id),
      [...memberIds].reverse(),
    );
  });

  test('vlastník vidí e-maily a může podle nich vyhledávat', async () => {
    assert.deepEqual(
      (await list(owner)).items.map((m) => m.email),
      users.slice(0, 3).map((u) => u.email),
    );
    assert.deepEqual(
      (await list(owner, 'search=' + encodeURIComponent(users[member].email))).items.map(
        (m) => m.id,
      ),
      [memberIds[member]],
    );
  });

  test('nečlen ani globální administrátor bez členství nemá přístup', async () => {
    for (const index of [outsider, admin]) assert.equal((await request(index)).status, 403);
    assert.equal((await request(owner, '', randomUUID())).status, 403);
  });

  test('vyhledá členy podle části jména a příjmení', async () => {
    assert.deepEqual(
      (await list(member, 'search=kLÁ')).items.map((m) => m.id),
      [memberIds[2]],
    );
    assert.deepEqual(
      (await list(member, 'search=dvoř')).items.map((m) => m.id),
      [memberIds[1]],
    );
  });

  test('filtruje podle role a stránkuje', async () => {
    assert.deepEqual(
      (await list(member, 'role=owner')).items.map((m) => m.id),
      [memberIds[0]],
    );
    assert.deepEqual(
      (await list(member, 'role=member')).items.map((m) => m.id),
      memberIds.slice(1),
    );
    const result = await list(member, 'page=2&pageSize=2');
    assert.deepEqual(
      result.items.map((m) => m.id),
      [memberIds[2]],
    );
    assert.deepEqual(result.pageInfo, { page: 2, pageSize: 2, total: 3 });
  });
});

describe('Validace query parametrů', () => {
  test('výchozí hodnoty a převod čísel', () => {
    assert.deepEqual(organizationSchema.listMembersQuery.parse({}), { page: 1, pageSize: 20 });
    assert.deepEqual(organizationSchema.listMembersQuery.parse({ page: '3', pageSize: '100' }), {
      page: 3,
      pageSize: 100,
    });
  });

  test('neplatný vstup je odmítnut', () => {
    for (const query of [{ role: 'admin' }, { pageSize: '101' }, { page: '0' }, { search: '  ' }]) {
      assert.equal(
        organizationSchema.listMembersQuery.safeParse(query).success,
        false,
        JSON.stringify(query),
      );
    }
  });
});
