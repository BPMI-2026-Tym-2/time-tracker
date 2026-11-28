import type { Request, Response } from 'express';
import { tagSchema } from '@time-tracker/shared';
import { AppError } from '../../shared/errors/app-error.js';
import { sendData } from '../../shared/http/response.js';
import { createTag, listMemberGroupTags, listTags } from './tag.service.js';

export async function listGroupTags(request: Request, response: Response) {
  if (!request.user) throw new AppError('Přihlaste se prosím znovu.', 401);
  sendData(response, await listMemberGroupTags(request.user.id));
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
      const input = tagSchema.createRequest.safeParse(request.body);
      if (!input.success) {
        const name = request.body?.name;
        const message =
          name == null || (typeof name === 'string' && !name.trim())
            ? 'Chybějící povinné údaje'
            : 'Zkontrolujte název, popis a barvu štítku.';
        throw new AppError(message, 400);
      }
      sendData(response, await createTag(owner, input.data), 201);
    },
  };
}
