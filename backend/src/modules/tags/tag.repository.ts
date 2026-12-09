import type { Prisma } from '@prisma/client';
import { prisma } from '../../db/prisma.js';
import type { TagInput } from '@time-tracker/shared';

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
    include: { organization: { select: { name: true, metadata: true } } },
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

export function insertTag(
  scope: TagScope,
  id: string,
  input: TagInput,
  db: Prisma.TransactionClient = prisma,
) {
  const data = { ...input, description: input.description || undefined, id };
  return 'userId' in scope
    ? db.personalTag.create({ data: { ...data, ...scope } })
    : db.tag.create({ data: { ...data, ...scope } });
}

export function updateTagById(scope: TagScope, id: string, input: TagInput) {
  const data = { ...input, description: input.description || null };
  return 'userId' in scope
    ? prisma.personalTag.update({ where: { id }, data })
    : prisma.tag.update({ where: { id }, data });
}
