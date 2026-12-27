import type { Request, Response } from 'express';
import { tagSchema, type TagInput } from '@time-tracker/shared';
import type { z } from 'zod';
import { AppError } from '../../shared/errors/app-error.js';
import { sendData } from '../../shared/http/response.js';
import {
  createTag,
  deleteGroupTag,
  deletePersonalTag,
  listMemberGroupTags,
  listTags,
  updateTag,
} from './tag.service.js';

function parseTagInput(schema: z.ZodType<TagInput>, body: Request['body']) {
  const input = schema.safeParse(body);
  if (input.success) return input.data;
  const name = body?.name;
  const message =
    name == null || (typeof name === 'string' && !name.trim())
      ? 'Chybějící povinné údaje'
      : 'Zkontrolujte název, popis a barvu štítku.';
  throw new AppError(message, 400);
}

export async function listGroupTags(request: Request, response: Response) {
  if (!request.user) throw new AppError('Přihlaste se prosím znovu.', 401);
  sendData(response, await listMemberGroupTags(request.user.id));
}

export async function removePersonalTag(request: Request, response: Response) {
  if (!request.user) throw new AppError('Přihlaste se prosím znovu.', 401);
  const { tagId } = tagSchema.detailParams.parse(request.params);
  await deletePersonalTag(request.user.id, tagId);
  response.status(204).end();
}

export async function removeGroupTag(request: Request, response: Response) {
  if (!request.organization) throw new AppError('Nemáte oprávnění v této skupině.', 403);
  const { tagId } = tagSchema.detailParams.parse(request.params);
  await deleteGroupTag(request.organization.id, tagId);
  response.status(204).end();
}

export function tagController(scope: 'personal' | 'organization') {
  function getScope(request: Request) {
    if (scope === 'organization') {
      if (!request.organization) throw new AppError('Nemáte oprávnění v této skupině.', 403);
      return { organizationId: request.organization.id };
    }
    if (!request.user) throw new AppError('Přihlaste se prosím znovu.', 401);
    return { userId: request.user.id };
  }

  return {
    async list(request: Request, response: Response) {
      sendData(response, await listTags(getScope(request)));
    },
    async create(request: Request, response: Response) {
      const owner = getScope(request);
      const input = parseTagInput(tagSchema.createRequest, request.body);
      sendData(response, await createTag(owner, input), 201);
    },
    async update(request: Request, response: Response) {
      const owner = getScope(request);
      const input = parseTagInput(tagSchema.updateRequest, request.body);
      const { tagId } = tagSchema.detailParams.parse(request.params);
      sendData(response, await updateTag(owner, tagId, input));
    },
  };
}
