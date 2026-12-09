import { createHash, randomUUID } from 'node:crypto';
import { tagSchema, type TagInput } from '@time-tracker/shared';
import { isPrismaError } from '../../db/prisma-errors.js';
import { AppError } from '../../shared/errors/app-error.js';
import { toTagResponse } from './tag.mapper.js';
import {
  findMemberGroupTags,
  findTags,
  insertTag,
  updateTagById,
  type TagScope,
} from './tag.repository.js';

const duplicateMessage = 'Štítek s tímto názvem již existuje';
const notFoundMessage = 'Štítek nebyl nalezen.';

export function normalizeTagName(name: string) {
  return name.trim().normalize('NFC').toLocaleLowerCase('cs-CZ').normalize('NFC');
}

// The ID is derived from the name; a renamed tag keeps the ID of its original name.
export function tagId(scope: TagScope, normalizedName: string, existing: { id: string }[]) {
  const id = createHash('sha256')
    .update(JSON.stringify([scope, normalizedName]))
    .digest('hex');
  return existing.some((tag) => tag.id === id) ? randomUUID() : id;
}

export async function listTags(scope: TagScope) {
  return { items: (await findTags(scope)).map(toTagResponse) };
}

export async function listMemberGroupTags(userId: string) {
  const tags = await findMemberGroupTags(userId);
  return tagSchema.groupListResponse.parse({
    items: tags.map((tag) => ({ ...toTagResponse(tag), organizationName: tag.organization.name })),
  });
}

export async function createTag(scope: TagScope, input: TagInput) {
  const name = normalizeTagName(input.name);
  // Older group tags and renamed tags have IDs not derived from their current name.
  const existing = await findTags(scope);
  if (existing.some((tag) => normalizeTagName(tag.name) === name)) {
    throw new AppError(duplicateMessage, 409);
  }
  const id = tagId(scope, name, existing);
  try {
    return toTagResponse(await insertTag(scope, id, input));
  } catch (error) {
    if (isPrismaError(error) && error.code === 'P2002') {
      throw new AppError(duplicateMessage, 409);
    }
    throw error;
  }
}

export async function updateTag(scope: TagScope, id: string, input: TagInput) {
  const tags = await findTags(scope);
  if (!tags.some((tag) => tag.id === id)) throw new AppError(notFoundMessage, 404);
  const name = normalizeTagName(input.name);
  if (tags.some((tag) => tag.id !== id && normalizeTagName(tag.name) === name)) {
    throw new AppError(duplicateMessage, 409);
  }
  return toTagResponse(await updateTagById(scope, id, input));
}
