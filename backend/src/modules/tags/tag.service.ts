import { tagSchema, type TagInput } from '@time-tracker/shared';
import { isPrismaError } from '../../db/prisma-errors.js';
import { AppError } from '../../shared/errors/app-error.js';
import { toTagResponse } from './tag.mapper.js';
import { duplicateTagNameMessage, normalizeTagName } from './tag-name.js';
import {
  findMemberGroupTags,
  findTagById,
  findTags,
  insertTag,
  updateTagById,
  type TagScope,
} from './tag.repository.js';

const notFoundMessage = 'Štítek nebyl nalezen.';

export async function listTags(scope: TagScope) {
  return { items: (await findTags(scope)).map(toTagResponse) };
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
