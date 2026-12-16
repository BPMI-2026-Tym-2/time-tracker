import type { CreateCategoryRequest } from '@time-tracker/shared';
import { prisma } from '../../db/prisma.js';
import { AppError } from '../../shared/errors/app-error.js';

import { findScopedTagsByIds, findTags, insertTag } from '../tags/tag.repository.js';
import { normalizeTagName } from '../tags/tag-name.js';

const organization = { select: { name: true } } as const;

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

export function findCategoryOwnership(id: string) {
  return prisma.category.findUnique({
    where: { id },
    select: { userId: true, organizationId: true },
  });
}

export function findMembershipRole(userId: string, organizationId: string) {
  return prisma.member.findFirst({
    where: { userId, organizationId, role: { in: ['owner', 'member'] } },
    select: { role: true },
  });
}

export function deleteCategoryById(id: string) {
  return prisma.$transaction(async (tx) => {
    // Aktivity zůstávají, jen přestanou odkazovat na odstraněnou kategorii.
    const activities = await tx.activity.findMany({
      where: { categoryIds: { has: id } },
      select: { id: true, categoryIds: true },
    });
    for (const activity of activities) {
      await tx.activity.update({
        where: { id: activity.id },
        data: { categoryIds: activity.categoryIds.filter((categoryId) => categoryId !== id) },
      });
    }
    await tx.category.delete({ where: { id } });
  });
}

export async function insertCategory(userId: string, input: CreateCategoryRequest) {
  const { organizationId, tagIds, tagNames, useTags, ...appearance } = input;
  const ids = useTags === false ? [] : [...new Set(tagIds)];
  const names = useTags === false ? [] : (tagNames ?? []);
  const scope = organizationId ? { organizationId } : { userId };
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
    const tags = [...(await findScopedTagsByIds(tx, userId, organizationId ?? null, ids))];
    if (tags.length !== ids.length)
      throw new AppError('Některé štítky nejsou v tomto rozsahu dostupné.', 400);
    if (names.length) {
      const existing = await findTags(scope, tx);
      const byName = new Map<string, Awaited<ReturnType<typeof insertTag>>>(
        existing.map((tag) => [tag.normalizedName, tag]),
      );
      for (const name of names) {
        const normalized = normalizeTagName(name);
        const tag =
          byName.get(normalized) ??
          (await insertTag(scope, { name, normalizedName: normalized, color: 'blue' }, tx));
        byName.set(normalized, tag);
        if (ids.includes(tag.id)) continue;
        ids.push(tag.id);
        tags.push(tag);
      }
    }
    if (ids.length > 100) throw new AppError('Můžete přidat nejvýše 100 štítků.', 400);
    const category = await tx.category.create({
      data: {
        ...appearance,
        ...(organizationId
          ? { organization: { connect: { id: organizationId } } }
          : { user: { connect: { id: userId } } }),
        useTags: useTags ?? ids.length > 0,
        tagIds: ids,
      },
      include: { organization },
    });
    return { category, tags };
  });
}
