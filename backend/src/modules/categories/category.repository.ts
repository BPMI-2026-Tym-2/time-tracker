import { randomUUID } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import {
  assignedTagError,
  duplicateCategoryName,
  type CreateCategoryRequest,
} from '@time-tracker/shared';
import { prisma } from '../../db/prisma.js';
import { isPrismaError } from '../../db/prisma-errors.js';
import { AppError } from '../../shared/errors/app-error.js';

import { findScopedTagsByIds, findTags, insertTag } from '../tags/tag.repository.js';
import { normalizeTagName } from '../tags/tag-name.js';

const organization = { select: { name: true } } as const;
const personalScope: Prisma.CategoryWhereInput = {
  OR: [{ organizationId: null }, { organizationId: { isSet: false } }],
};

export function findPersonalCategoryColors(userId: string, names: string[]) {
  return prisma.category.findMany({
    where: {
      userId,
      name: { in: names },
      ...personalScope,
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
        { userId, ...personalScope },
        { organizationId: { in: memberships.map(({ organizationId }) => organizationId) } },
      ],
    },
    include: { organization },
    orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
  });
}

export function withCategoryTransaction<T>(work: (tx: Prisma.TransactionClient) => Promise<T>) {
  return prisma.$transaction(work);
}

export async function findCategoryAccess(tx: Prisma.TransactionClient, userId: string, id: string) {
  const category = await tx.category.findUnique({ where: { id } });
  if (!category) return null;
  if (category.organizationId === null) {
    return category.userId === userId ? { category, membership: null } : null;
  }
  const membership = await tx.member.findFirst({
    where: { userId, organizationId: category.organizationId, role: { in: ['owner', 'member'] } },
    select: { role: true },
  });
  return membership ? { category, membership } : null;
}

export function findCategoryUsingTags(
  tx: Prisma.TransactionClient,
  userId: string,
  organizationId: string | null,
  tagIds: string[],
) {
  return tx.category.findFirst({
    where: {
      ...(organizationId ? { organizationId } : { userId, ...personalScope }),
      tagIds: { hasSome: tagIds },
    },
    select: { id: true },
  });
}

export async function claimCategoryTags(
  tx: Prisma.TransactionClient,
  userId: string,
  organizationId: string | null,
  tagIds: string[],
) {
  if (!tagIds.length) return;
  if (await findCategoryUsingTags(tx, userId, organizationId, tagIds)) {
    throw new AppError(assignedTagError, 409);
  }

  // Zápisy do různých kategorií nekolidují. Změna verze stejného štítku
  // vynutí při souběhu opakování transakce s novou kontrolou přiřazení.
  const id = { in: tagIds };
  const data = { assignmentVersion: randomUUID() };
  if (organizationId) {
    await tx.tag.updateMany({ where: { organizationId, id }, data });
  } else {
    await tx.personalTag.updateMany({ where: { userId, id }, data });
  }
}

export function updateCategoryById(
  tx: Prisma.TransactionClient,
  id: string,
  data: Pick<
    Prisma.CategoryUpdateInput,
    'name' | 'description' | 'color' | 'icon' | 'tagIds' | 'useTags'
  >,
) {
  return tx.category.update({ where: { id }, data, include: { organization } });
}

export async function removeShadowedCategoryName(
  tx: Prisma.TransactionClient,
  organizationId: string,
  name: string,
) {
  // Group detail merges legacy snapshots with live categories by name. Retire
  // the shadowed entry when a live category leaves that name.
  const group = await tx.organization.findUniqueOrThrow({
    where: { id: organizationId },
    select: { categories: true, metadata: true },
  });
  let metadata: string | undefined;
  try {
    const stored: { categoryColors?: unknown } | null = JSON.parse(group.metadata ?? '{}');
    if (
      Array.isArray(stored?.categoryColors) &&
      stored.categoryColors.some((entry: { name?: unknown } | null) => entry?.name === name)
    ) {
      metadata = JSON.stringify({
        ...stored,
        categoryColors: stored.categoryColors.filter(
          (entry: { name?: unknown } | null) => entry?.name !== name,
        ),
      });
    }
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
  }
  if (metadata !== undefined || group.categories.includes(name)) {
    await tx.organization.update({
      where: { id: organizationId },
      data: { categories: group.categories.filter((entry) => entry !== name), metadata },
    });
  }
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
    await claimCategoryTags(tx, userId, organizationId ?? null, ids);
    try {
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
    } catch (error) {
      if (organizationId && isPrismaError(error) && error.code === 'P2002') {
        throw new AppError(duplicateCategoryName, 409);
      }
      throw error;
    }
  });
}
