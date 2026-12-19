import {
  categorySaveError,
  categorySchema,
  emptyCategoryName,
  type CategoryResponse,
  type CreateCategoryRequest,
  type UpdateCategoryRequest,
} from '@time-tracker/shared';
import { publicEnv } from '@/lib/env';
import { fetchOrganizations } from './organizations';

const categoryUrl = `${publicEnv.apiUrl.replace(/\/+$/, '')}/api/categories`;
export const categoryUpdateError = 'Chyba při ukládání změn kategorie.';

export type EditableCategoryResponse = CategoryResponse;
const categoryDeleteError = 'Kategorii se nepodařilo odstranit. Zkuste to prosím znovu.';

export async function listCategories(signal: AbortSignal) {
  const response = await fetch(categoryUrl, { credentials: 'include', signal });
  if (!response.ok) throw new Error('Kategorie se nepodařilo načíst.');
  return categorySchema.listResponse.parse(await response.json());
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
  return categorySchema.categoryResponse.parse(await response.json());
}

export async function deleteCategory(categoryId: string): Promise<void> {
  const response = await fetch(`${categoryUrl}/${encodeURIComponent(categoryId)}`, {
    credentials: 'include',
    method: 'DELETE',
  });

  if (response.status === 204) return;
  if (response.status === 401) {
    throw new Error('Přihlášení vypršelo. Přihlaste se prosím znovu.');
  }
  if (response.status === 403) {
    throw new Error('Nemáte oprávnění odstranit tuto kategorii.');
  }
  if (response.ok) {
    throw new Error('Server vrátil neočekávanou odpověď při odstraňování kategorie.');
  }
  throw new Error(categoryDeleteError);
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
