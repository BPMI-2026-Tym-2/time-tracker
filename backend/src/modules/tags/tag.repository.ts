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

async function detachTagFromActivitiesAndCategories(tx: Prisma.TransactionClient, id: string) {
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
}

export function deletePersonalTagById(userId: string, id: string) {
  return prisma.$transaction(async (tx) => {
    await detachTagFromActivitiesAndCategories(tx, id);
    await tx.personalTag.delete({ where: { id, userId } });
  });
}

export function deleteGroupTagById(organizationId: string, id: string) {
  return prisma.$transaction(async (tx) => {
    await detachTagFromActivitiesAndCategories(tx, id);
    await tx.tag.delete({ where: { id, organizationId } });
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

export function updateTagById(scope: TagScope, id: string, input: TagWriteInput) {
  const data = { ...input, description: input.description || null };
  if ('organizationId' in scope) {
    // A direct group edit makes this copy independent.
    return prisma.tag.update({
      where: { id, organizationId: scope.organizationId },
      data: { ...data, sourcePersonalTagId: null },
    });
  }
  return prisma.$transaction(async (tx) => {
    const tag = await tx.personalTag.update({ where: { id, userId: scope.userId }, data });
    const memberships = await tx.member.findMany({
      where: { userId: scope.userId, role: { in: ['owner', 'member'] } },
      select: { organizationId: true },
    });
    // Legacy copies have no reliable source ID. Never infer one from a name.
    await tx.tag.updateMany({
      where: {
        sourcePersonalTagId: id,
        organizationId: { in: memberships.map(({ organizationId }) => organizationId) },
      },
      data,
    });
    return tag;
  });
}
