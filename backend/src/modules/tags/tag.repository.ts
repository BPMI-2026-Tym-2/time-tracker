import type { Prisma } from '@prisma/client';
import { prisma } from '../../db/prisma.js';
import type { TagInput } from '@time-tracker/shared';

type TagWriteInput = TagInput & { normalizedName: string };

export type TagScope = { userId: string } | { organizationId: string };

export async function findScopedTagsByIds(
  db: Prisma.TransactionClient,
  userId: string,
  organizationId: string | null,
  ids: string[],
) {
  if (!ids.length) return [];
  const where = { id: { in: ids } };
  return organizationId
    ? db.tag.findMany({ where: { ...where, organizationId } })
    : db.personalTag.findMany({ where: { ...where, userId } });
}

export function findTags(scope: TagScope, db: Prisma.TransactionClient = prisma) {
  const orderBy = [{ name: 'asc' }, { id: 'asc' }] as const;
  return 'userId' in scope
    ? db.personalTag.findMany({ where: scope, orderBy: [...orderBy] })
    : db.tag.findMany({ where: scope, orderBy: [...orderBy] });
}

function readInheritedTagIds(metadata: string | null) {
  try {
    const ids: unknown = JSON.parse(metadata ?? '{}')?.inheritedTagIds;
    return new Set(
      Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : [],
    );
  } catch {
    return new Set<string>();
  }
}

export async function findMemberGroupTags(userId: string) {
  const memberships = await prisma.member.findMany({
    where: { userId, role: { in: ['owner', 'member'] } },
    select: { organizationId: true },
  });
  const tags = await prisma.tag.findMany({
    where: { organizationId: { in: memberships.map(({ organizationId }) => organizationId) } },
    select: {
      id: true,
      name: true,
      description: true,
      color: true,
      organizationId: true,
      organization: { select: { name: true, metadata: true } },
    },
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
  });
  const inheritedIdsByGroup = new Map<string, Set<string>>();
  return tags.filter(({ id, organizationId, organization }) => {
    let inheritedIds = inheritedIdsByGroup.get(organizationId);
    if (!inheritedIds) {
      inheritedIds = readInheritedTagIds(organization.metadata);
      inheritedIdsByGroup.set(organizationId, inheritedIds);
    }
    return !inheritedIds.has(id);
  });
}

export function findTagById(scope: TagScope, id: string) {
  const args = { where: { id, ...scope }, select: { id: true } };
  return 'userId' in scope ? prisma.personalTag.findUnique(args) : prisma.tag.findUnique(args);
}

export async function countActivitiesByTagIds(tagIds: string[]) {
  const counts = new Map<string, number>();
  if (!tagIds.length) return counts;
  const activities = await prisma.activity.findMany({
    where: { tagIds: { hasSome: tagIds } },
    select: { tagIds: true },
  });
  for (const { tagIds: ids } of activities) {
    for (const id of ids) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return counts;
}

export function deletePersonalTagById(userId: string, id: string) {
  return prisma.$transaction(async (tx) => {
    // Aktivity a kategorie zůstávají, jen přestanou odkazovat na odstraněný štítek.
    const activities = await tx.activity.findMany({
      where: { tagIds: { has: id } },
      select: { id: true, tagIds: true },
    });
    for (const activity of activities) {
      await tx.activity.update({
        where: { id: activity.id },
        data: { tagIds: activity.tagIds.filter((tagId) => tagId !== id) },
      });
    }
    const categories = await tx.category.findMany({
      where: { tagIds: { has: id } },
      select: { id: true, tagIds: true },
    });
    for (const category of categories) {
      await tx.category.update({
        where: { id: category.id },
        data: { tagIds: category.tagIds.filter((tagId) => tagId !== id) },
      });
    }
    await tx.personalTag.delete({ where: { id, userId } });
  });
}

export function insertTag(
  scope: TagScope,
  input: TagWriteInput,
  db: Prisma.TransactionClient = prisma,
) {
  const data = { ...input, description: input.description || undefined };
  return 'userId' in scope
    ? db.personalTag.create({ data: { ...data, ...scope } })
    : db.tag.create({ data: { ...data, ...scope } });
}

// Skupinové kopie osobního štítku: štítky z inheritedTagIds se stejným názvem
// ve skupinách, které uživatel založil (je jejich nejstarším členem).
async function findInheritedCopyIds(
  db: Prisma.TransactionClient,
  userId: string,
  normalizedName: string,
) {
  const memberships = await db.member.findMany({
    where: { userId },
    select: { organizationId: true },
  });
  const organizations = await db.organization.findMany({
    where: { id: { in: memberships.map(({ organizationId }) => organizationId) } },
    select: {
      metadata: true,
      members: {
        select: { userId: true },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: 1,
      },
    },
  });
  const inheritedIds = organizations
    .filter(({ members }) => members[0]?.userId === userId)
    .flatMap(({ metadata }) => [...readInheritedTagIds(metadata)]);
  if (!inheritedIds.length) return [];
  const copies = await db.tag.findMany({
    where: { id: { in: inheritedIds }, normalizedName },
    select: { id: true },
  });
  return copies.map(({ id }) => id);
}

export function updateTagById(scope: TagScope, id: string, input: TagWriteInput) {
  const data = { ...input, description: input.description || null };
  if ('organizationId' in scope) {
    return prisma.tag.update({ where: { id, organizationId: scope.organizationId }, data });
  }
  return prisma.$transaction(async (tx) => {
    const { normalizedName } = await tx.personalTag.findUniqueOrThrow({
      where: { id, userId: scope.userId },
      select: { normalizedName: true },
    });
    const tag = await tx.personalTag.update({ where: { id, userId: scope.userId }, data });
    // Kolize názvu ve skupině vyhodí P2002 a vrátí celou úpravu zpět.
    for (const copyId of await findInheritedCopyIds(tx, scope.userId, normalizedName)) {
      await tx.tag.update({ where: { id: copyId }, data });
    }
    return tag;
  });
}
