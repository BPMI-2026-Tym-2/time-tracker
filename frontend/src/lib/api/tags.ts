import { tagSchema, type CreateTagRequest } from '@time-tracker/shared';
import { publicEnv } from '@/lib/env';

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
