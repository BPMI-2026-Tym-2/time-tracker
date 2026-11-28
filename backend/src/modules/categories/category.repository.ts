import type { Prisma } from '@prisma/client';
import type { CreateCategoryRequest } from '@time-tracker/shared';
import { prisma } from '../../db/prisma.js';
import { AppError } from '../../shared/errors/app-error.js';

const organization = { select: { name: true } } as const;

export async function readCategoryTags(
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

export function findPersonalCategoryColors(userId: string, names: string[]) {
  return prisma.category.findMany({
    where: {
      userId,
      name: { in: names },
      OR: [{ organizationId: null }, { organizationId: { isSet: false } }],
    },
    select: { name: true, color: true },
    orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
  });
}

export function findGroupCategoryColors(organizationId: string) {
  return prisma.category.findMany({
    where: { organizationId },
    select: { name: true, color: true },
    orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
  });
}

export async function findCategories(userId: string) {
  const memberships = await prisma.member.findMany({
    where: { userId, role: { in: ['owner', 'member'] } },
    select: { organizationId: true },
  });
  return prisma.category.findMany({
    where: {
      OR: [
        { userId, OR: [{ organizationId: null }, { organizationId: { isSet: false } }] },
        { organizationId: { in: memberships.map(({ organizationId }) => organizationId) } },
      ],
    },
    include: { organization },
    orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
  });
}

export async function insertCategory(userId: string, input: CreateCategoryRequest) {
  const { organizationId, tagIds, ...appearance } = input;
  const ids = [...new Set(tagIds)];
  return prisma.$transaction(async (tx) => {
    if (organizationId) {
      const membership = await tx.member.findFirst({
        where: { userId, organizationId, role: 'owner' },
        select: { id: true },
      });
      if (!membership)
        throw new AppError('Kategorie ve skupině může vytvářet jen její vlastník.', 403);
      const group = await tx.organization.findUnique({
        where: { id: organizationId },
        select: { id: true },
      });
      if (!group) throw new AppError('Skupina nebyla nalezena.', 404);
    }
    const tags = await readCategoryTags(tx, userId, organizationId ?? null, ids);
    if (tags.length !== ids.length)
      throw new AppError('Některé štítky nejsou v tomto rozsahu dostupné.', 400);
    const category = await tx.category.create({
      data: {
        ...appearance,
        ...(organizationId
          ? { organization: { connect: { id: organizationId } } }
          : { user: { connect: { id: userId } } }),
        tagIds: ids,
      },
      include: { organization },
    });
    return { category, tags };
  });
}
