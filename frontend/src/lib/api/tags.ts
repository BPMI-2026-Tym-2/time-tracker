import { tagSchema, type CreateTagRequest, type UpdateTagRequest } from '@time-tracker/shared';
import { publicEnv } from '@/lib/env';

export const duplicateTagNameMessage = 'Štítek s tímto názvem již existuje.';
export const updateTagErrorMessage = 'Chyba při ukládání změn štítku.';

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
  organizationId: string | null,
  tagId: string,
  input: UpdateTagRequest,
) {
  const url = tagUrl(organizationId ?? '') + '/' + encodeURIComponent(tagId);
  const response = await fetch(url, {
    method: 'PUT',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  }).catch(() => {
    throw new Error(updateTagErrorMessage);
  });

  if (response.status === 409) throw new Error(duplicateTagNameMessage);
  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as { error?: unknown } | null;
    const message = payload?.error;
    throw new Error(
      response.status < 500 && typeof message === 'string' && message.trim()
        ? message
        : updateTagErrorMessage,
    );
  }

  const result = tagSchema.tagResponse.safeParse(await response.json().catch(() => null));
  if (!result.success) throw new Error(updateTagErrorMessage);
  return result.data;
}
