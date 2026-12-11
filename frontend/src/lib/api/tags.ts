import { tagSchema, type CreateTagRequest, type TagResponse } from '@time-tracker/shared';
import { publicEnv } from '@/lib/env';
import { fetchAllOrganizations } from './organizations';

export const missingRequiredTagFieldsMessage = 'Chybějící povinné údaje.';
export const duplicateTagNameMessage = 'Štítek s tímto názvem již existuje.';
export const updateTagErrorMessage = 'Chyba při ukládání změn štítku.';

export type UpdateTagInput = {
  name: string;
  description?: string;
  color: TagResponse['color'];
};

const apiUrl = publicEnv.apiUrl.replace(/\/+$/, '');

function tagUrl(organizationId: string) {
  const owner = organizationId ? `organizations/${encodeURIComponent(organizationId)}` : 'users';
  return `${apiUrl}/api/${owner}/tags`;
}

export async function listTags(organizationId: string, signal: AbortSignal) {
  const response = await fetch(tagUrl(organizationId), { credentials: 'include', signal });
  if (!response.ok) throw new Error('Štítky se nepodařilo načíst.');
  return tagSchema.listResponse.parse(await response.json());
}

export async function listGroupTags(signal: AbortSignal) {
  const response = await fetch(`${apiUrl}/api/users/group-tags`, {
    credentials: 'include',
    signal,
  });
  if (!response.ok) throw new Error('Skupinové štítky se nepodařilo načíst.');
  return tagSchema.groupListResponse.parse(await response.json());
}

export async function createTag(organizationId: string, input: CreateTagRequest) {
  try {
    const response = await fetch(tagUrl(organizationId), {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });

    if (response.status === 409) return { duplicate: true } as const;
    if (!response.ok) throw new Error();
    return { tag: tagSchema.tagResponse.parse(await response.json()) };
  } catch {
    throw new Error('Chyba při ukládání štítku');
  }
}

export async function updateTag(
  organizationId: string,
  tagId: string,
  input: UpdateTagInput,
): Promise<TagResponse> {
  const trimmedTagId = tagId.trim();
  if (!trimmedTagId) {
    throw new Error(updateTagErrorMessage);
  }

  let response: Response;
  try {
    response = await fetch(`${tagUrl(organizationId)}/${encodeURIComponent(trimmedTagId)}`, {
      method: 'PUT',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
  } catch {
    throw new Error(updateTagErrorMessage);
  }

  if (response.status === 409) {
    throw new Error(duplicateTagNameMessage);
  }

  if (response.status === 400) {
    let errorText = '';
    try {
      const payload = (await response.json()) as { error?: unknown };
      if (typeof payload.error === 'string') {
        errorText = payload.error.trim();
      }
    } catch {
      // Non-JSON 400 body; fall through to default error handling.
    }

    if (errorText.startsWith('Chybějící povinné údaje')) {
      throw new Error(missingRequiredTagFieldsMessage);
    }
    throw new Error(updateTagErrorMessage);
  }

  if (!response.ok) {
    throw new Error(updateTagErrorMessage);
  }

  try {
    return tagSchema.tagResponse.parse(await response.json());
  } catch {
    throw new Error(updateTagErrorMessage);
  }
}

export async function resolveGroupTagOrganizationId(
  tagId: string,
  organizationName: string,
  cachedOrganizations?: { id: string; name: string }[],
): Promise<string> {
  const organizations = cachedOrganizations ?? (await fetchAllOrganizations());
  const matchingByName = organizations.filter((org) => org.name === organizationName);

  if (matchingByName.length === 1) {
    return matchingByName[0].id;
  }

  const candidates = matchingByName.length > 1 ? matchingByName : organizations;
  for (const candidate of candidates) {
    const controller = new AbortController();
    try {
      const groupTagList = await listTags(candidate.id, controller.signal);
      if (groupTagList.items.some((item) => item.id === tagId)) {
        return candidate.id;
      }
    } catch {
      // Ignore inaccessible or transient failures while probing candidate groups.
    }
  }

  throw new Error(updateTagErrorMessage);
}
