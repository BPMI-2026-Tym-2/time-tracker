import {
  categorySchema,
  duplicateCategoryName,
  member,
  missingCategoryEditData,
  owner,
  type CreateCategoryRequest,
  type UpdateCategoryRequest,
} from '@time-tracker/shared';
import { isPrismaError } from '../../db/prisma-errors.js';
import { prisma } from '../../db/prisma.js';
import { AppError } from '../../shared/errors/app-error.js';
import { duplicateTagNameMessage } from '../tags/tag-name.js';
import { toCategoryResponse } from './category.mapper.js';
import { findScopedTagsByIds } from '../tags/tag.repository.js';
import {
  findCategories,
  findCategoryAccess,
  findCategoryUsingTags,
  insertCategory,
  removeShadowedCategoryName,
  updateCategoryById,
  withCategoryTransaction,
  deleteCategoryById,
  findCategoryOwnership,
  findMembershipRole,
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

export async function updateCategory(userId: string, id: string, input: UpdateCategoryRequest) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await withCategoryTransaction(async (tx) => {
        const access = await findCategoryAccess(tx, userId, id);
        if (!access) throw new AppError(notFoundMessage, 404);
        const { category, membership } = access;
        if (membership) {
          const role = membership.role === 'owner' ? owner : member;
          if (!role.authorize({ category: ['update'] }).success) {
            throw new AppError('Nemáte oprávnění upravit kategorii v této skupině.', 403);
          }
        }

        const name = input.name ?? category.name;
        const color = input.color ?? category.color ?? 'green';
        if (!name.trim()) throw new AppError(missingCategoryEditData, 400);
        if (
          !categorySchema.updateRequest.shape.name.safeParse(name).success ||
          !categorySchema.color.safeParse(color).success
        ) {
          throw new AppError('Zkontrolujte údaje kategorie.', 400);
        }

        const { tagIds, ...fields } = input;
        const ids = tagIds === undefined ? category.tagIds : [...new Set(tagIds)];
        const tags = await findScopedTagsByIds(tx, userId, category.organizationId, ids);
        if (tagIds !== undefined && tags.length !== ids.length) {
          throw new AppError('Některé štítky nejsou v tomto rozsahu dostupné.', 400);
        }

        const added = ids.filter((tagId) => !category.tagIds.includes(tagId));
        if (
          added.length &&
          (await findCategoryUsingTags(tx, userId, category.organizationId, added))
        ) {
          throw new AppError('Vybraný štítek je již přiřazen k jiné kategorii.', 409);
        }

        const updated = await updateCategoryById(tx, id, {
          ...fields,
          ...(input.description !== undefined && { description: input.description || null }),
          ...(tagIds !== undefined && { tagIds: ids, useTags: ids.length > 0 }),
        });
        if (category.organizationId !== null && name !== category.name) {
          await removeShadowedCategoryName(tx, category.organizationId, category.name);
        }
        return toCategoryResponse(updated, tags);
      });
    } catch (error) {
      if (isPrismaError(error)) {
        if (error.code === 'P2002') throw new AppError(duplicateCategoryName, 409);
        if (error.code === 'P2025') throw new AppError(notFoundMessage, 404);
        if (error.code === 'P2034' && attempt < 3) continue;
      }
      throw error;
    }
  }
}
