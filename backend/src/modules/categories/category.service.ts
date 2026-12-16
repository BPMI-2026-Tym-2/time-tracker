import { member, owner, type CreateCategoryRequest } from '@time-tracker/shared';
import { isPrismaError } from '../../db/prisma-errors.js';
import { prisma } from '../../db/prisma.js';
import { AppError } from '../../shared/errors/app-error.js';
import { duplicateTagNameMessage } from '../tags/tag-name.js';
import { toCategoryResponse } from './category.mapper.js';
import { findScopedTagsByIds } from '../tags/tag.repository.js';
import {
  deleteCategoryById,
  findCategories,
  findCategoryOwnership,
  findMembershipRole,
  insertCategory,
} from './category.repository.js';

const notFoundMessage = 'Kategorie nebyla nalezena.';

export async function listCategories(userId: string) {
  const categories = await findCategories(userId);
  const idsByScope = new Map<string | null, Set<string>>();
  for (const category of categories) {
    const ids = idsByScope.get(category.organizationId) ?? new Set<string>();
    for (const id of category.tagIds) ids.add(id);
    idsByScope.set(category.organizationId, ids);
  }
  const tagsByScope = new Map(
    await Promise.all(
      Array.from(
        idsByScope,
        async ([scope, ids]) =>
          [scope, await findScopedTagsByIds(prisma, userId, scope, [...ids])] as const,
      ),
    ),
  );
  return {
    items: categories.map((category) =>
      toCategoryResponse(category, tagsByScope.get(category.organizationId) ?? []),
    ),
  };
}

export async function deleteCategory(userId: string, id: string) {
  const category = await findCategoryOwnership(id);
  if (!category) throw new AppError(notFoundMessage, 404);
  if (category.organizationId) {
    const membership = await findMembershipRole(userId, category.organizationId);
    if (!membership) throw new AppError(notFoundMessage, 404);
    const role = membership.role === 'owner' ? owner : member;
    if (!role.authorize({ category: ['delete'] }).success)
      throw new AppError('Nemáte oprávnění odstranit kategorii v této skupině.', 403);
  } else if (category.userId !== userId) {
    throw new AppError(notFoundMessage, 404);
  }

  try {
    await deleteCategoryById(id);
  } catch (error) {
    if (isPrismaError(error) && error.code === 'P2025') throw new AppError(notFoundMessage, 404);
    throw error;
  }
}

export async function createCategory(userId: string, input: CreateCategoryRequest) {
  const tagNames = input.useTags === false ? [] : (input.tagNames ?? []);
  for (let attempt = 1; ; attempt++) {
    try {
      const { category, tags } = await insertCategory(userId, input);
      return toCategoryResponse(category, tags);
    } catch (error) {
      // Restart the transaction so it can reuse the tag committed by another request.
      if (
        !tagNames.length ||
        !isPrismaError(error) ||
        (error.code !== 'P2002' && error.code !== 'P2034')
      ) {
        throw error;
      }
      if (attempt === 3) {
        if (error.code === 'P2002') throw new AppError(duplicateTagNameMessage, 409);
        throw error;
      }
    }
  }
}
