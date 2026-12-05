import type { CreateCategoryRequest } from '@time-tracker/shared';
import { prisma } from '../../db/prisma.js';
import { toCategoryResponse } from './category.mapper.js';
import { findScopedTagsByIds } from '../tags/tag.repository.js';
import { findCategories, insertCategory } from './category.repository.js';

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

export async function createCategory(userId: string, input: CreateCategoryRequest) {
  const { category, tags } = await insertCategory(userId, input);
  return toCategoryResponse(category, tags);
}
