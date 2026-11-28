import { prisma } from '../../db/prisma.js';
import type { TagInput } from '@time-tracker/shared';

export type TagScope = { userId: string } | { organizationId: string };

export function findTags(scope: TagScope) {
  const orderBy = [{ name: 'asc' }, { id: 'asc' }] as const;
  return 'userId' in scope
    ? prisma.personalTag.findMany({ where: scope, orderBy: [...orderBy] })
    : prisma.tag.findMany({ where: scope, orderBy: [...orderBy] });
}

export async function findMemberGroupTags(userId: string) {
  const memberships = await prisma.member.findMany({
    where: { userId, role: { in: ['owner', 'member'] } },
    select: { organizationId: true },
  });
  return prisma.tag.findMany({
    where: { organizationId: { in: memberships.map(({ organizationId }) => organizationId) } },
    include: { organization: { select: { name: true } } },
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
  });
}

export function insertTag(scope: TagScope, id: string, input: TagInput) {
  const data = { ...input, description: input.description || undefined, id };
  return 'userId' in scope
    ? prisma.personalTag.create({ data: { ...data, ...scope } })
    : prisma.tag.create({ data: { ...data, ...scope } });
}
