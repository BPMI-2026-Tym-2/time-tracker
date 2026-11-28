import { createHash } from 'node:crypto';
import { tagSchema, type TagInput } from '@time-tracker/shared';
import { isPrismaError } from '../../db/prisma-errors.js';
import { AppError } from '../../shared/errors/app-error.js';
import { toTagResponse } from './tag.mapper.js';
import { findMemberGroupTags, findTags, insertTag, type TagScope } from './tag.repository.js';

const duplicateMessage = 'Štítek s tímto názvem již existuje';

function normalizeName(name: string) {
  return name.trim().normalize('NFC').toLocaleLowerCase('cs-CZ').normalize('NFC');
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
  const name = normalizeName(input.name);
  // The MongoDB primary key enforces uniqueness even for concurrent requests.
  const id = createHash('sha256')
    .update(JSON.stringify([scope, name]))
    .digest('hex');
  if ('organizationId' in scope) {
    // Older group tags may have UUIDs instead of a key derived from their name.
    const existing = await findTags(scope);
    if (existing.some((tag) => normalizeName(tag.name) === name)) {
      throw new AppError(duplicateMessage, 409);
    }
  }
  try {
    return toTagResponse(await insertTag(scope, id, input));
  } catch (error) {
    if (isPrismaError(error) && error.code === 'P2002') {
      throw new AppError(duplicateMessage, 409);
    }
    throw error;
  }
}
