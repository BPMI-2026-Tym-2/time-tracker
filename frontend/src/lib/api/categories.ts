import {
  categorySaveError,
  categorySchema,
  emptyCategoryName,
  type CategoryResponse,
  type CreateCategoryRequest,
} from '@time-tracker/shared';
import { publicEnv } from '@/lib/env';
import { fetchOrganizations } from './organizations';

const categoryUrl = `${publicEnv.apiUrl.replace(/\/+$/, '')}/api/categories`;
export const categoryUpdateError = 'Chyba při ukládání změn kategorie.';

export type EditableCategoryResponse = CategoryResponse & { description?: string };
export type UpdateCategoryRequest = Pick<CategoryResponse, 'name' | 'color' | 'icon'> & {
  description: string;
  useTags: boolean;
  tagIds: string[];
};

function readCategoryItems(value: unknown): unknown[] {
  if (typeof value !== 'object' || value === null || !('items' in value)) {
    throw new Error('Seznam kategorií má neplatný formát.');
  }
  if (!Array.isArray(value.items)) throw new Error('Seznam kategorií má neplatný formát.');
  return value.items;
}

function withDescription(category: CategoryResponse, source: unknown): EditableCategoryResponse {
  if (typeof source !== 'object' || source === null || !('description' in source)) return category;
  const description = source.description;
  if (description == null) return category;
  if (typeof description !== 'string') throw new Error('Popis kategorie má neplatný formát.');
  return { ...category, description };
}

function parseCategoryResponse(value: unknown) {
  return withDescription(categorySchema.categoryResponse.parse(value), value);
}

export async function listCategories(signal: AbortSignal) {
  const response = await fetch(categoryUrl, { credentials: 'include', signal });
  if (!response.ok) throw new Error('Kategorie se nepodařilo načíst.');
  const value: unknown = await response.json();
  const result = categorySchema.listResponse.parse(value);
  const items = readCategoryItems(value);
  return { items: result.items.map((category, index) => withDescription(category, items[index])) };
}

export async function createCategory(input: CreateCategoryRequest) {
  const response = await fetch(categoryUrl, {
    credentials: 'include',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  if (response.status === 400) {
    const result = await response.json();
    if (result.error === emptyCategoryName) throw new Error(emptyCategoryName);
  }
  if (!response.ok) throw new Error(categorySaveError);
  return categorySchema.categoryResponse.parse(await response.json());
}

export async function updateCategory(id: string, input: UpdateCategoryRequest) {
  let response: Response;
  try {
    response = await fetch(`${categoryUrl}/${encodeURIComponent(id)}`, {
      credentials: 'include',
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
  } catch {
    throw new Error(categoryUpdateError);
  }

  if (response.status === 400 || response.status === 409) {
    const result: unknown = await response.json();
    if (
      typeof result === 'object' &&
      result !== null &&
      'error' in result &&
      typeof result.error === 'string'
    ) {
      throw new Error(result.error);
    }
  }
  if (!response.ok) throw new Error(categoryUpdateError);
  return parseCategoryResponse(await response.json());
}

export async function listOwnedCategoryGroups() {
  const groups: { id: string; name: string }[] = [];
  for (let page = 1; ; page += 1) {
    const result = await fetchOrganizations({
      page,
      pageSize: 100,
      role: 'owner',
      sort: 'name_asc',
    });
    groups.push(...result.items.map(({ id, name }) => ({ id, name })));
    if (page >= result.pageInfo.totalPages) return groups;
  }
}
