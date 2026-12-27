import { tagSchema, type TagInput } from '@time-tracker/shared';
import { isPrismaError } from '../../db/prisma-errors.js';
import { AppError } from '../../shared/errors/app-error.js';
import { toTagResponse } from './tag.mapper.js';
import { duplicateTagNameMessage, normalizeTagName } from './tag-name.js';
import {
  countActivitiesByTagIds,
  deleteGroupTagById,
  deletePersonalTagById,
  findMemberGroupTags,
  findTagById,
  findTags,
  insertTag,
  updateTagById,
  type TagScope,
} from './tag.repository.js';

const notFoundMessage = 'Štítek nebyl nalezen.';
const deletedMessage = 'Štítek již neexistuje nebo byl odstraněn.';

export async function listTags(scope: TagScope) {
  const tags = await findTags(scope);
  if (!('userId' in scope)) return { items: tags.map(toTagResponse) };
  const counts = await countActivitiesByTagIds(tags.map(({ id }) => id));
  return tagSchema.personalListResponse.parse({
    items: tags.map((tag) => ({ ...toTagResponse(tag), noteCount: counts.get(tag.id) ?? 0 })),
  });
}

export async function deletePersonalTag(userId: string, id: string) {
  if (!(await findTagById({ userId }, id))) throw new AppError(deletedMessage, 404);
  try {
    await deletePersonalTagById(userId, id);
  } catch (error) {
    if (isPrismaError(error) && error.code === 'P2025') throw new AppError(deletedMessage, 404);
    throw error;
  }
}

export async function deleteGroupTag(organizationId: string, id: string) {
  if (!(await findTagById({ organizationId }, id))) throw new AppError(deletedMessage, 404);
  try {
    await deleteGroupTagById(organizationId, id);
  } catch (error) {
    if (isPrismaError(error) && error.code === 'P2025') throw new AppError(deletedMessage, 404);
    throw error;
  }
}

export async function listMemberGroupTags(userId: string) {
  const tags = await findMemberGroupTags(userId);
  return tagSchema.groupListResponse.parse({
    items: tags.map((tag) => ({
      ...toTagResponse(tag),
      organizationId: tag.organizationId,
      organizationName: tag.organization.name,
    })),
  });
}

export async function createTag(scope: TagScope, input: TagInput) {
  try {
    const tag = await insertTag(scope, { ...input, normalizedName: normalizeTagName(input.name) });
    return toTagResponse(tag);
  } catch (error) {
    if (isPrismaError(error) && error.code === 'P2002') {
      throw new AppError(duplicateTagNameMessage, 409);
    }
    throw error;
  }
}

export async function updateTag(scope: TagScope, id: string, input: TagInput) {
  if (!(await findTagById(scope, id))) throw new AppError(notFoundMessage, 404);

  try {
    const tag = await updateTagById(scope, id, {
      ...input,
      normalizedName: normalizeTagName(input.name),
    });
    return toTagResponse(tag);
  } catch (error) {
    if (isPrismaError(error)) {
      if (error.code === 'P2002') throw new AppError(duplicateTagNameMessage, 409);
      if (error.code === 'P2025') throw new AppError(notFoundMessage, 404);
    }
    throw error;
  }
}
