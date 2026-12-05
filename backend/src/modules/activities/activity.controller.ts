import type { Request, Response } from 'express';
import { activitySchema } from '@time-tracker/shared';
import { AppError } from '../../shared/errors/app-error.js';
import { sendData } from '../../shared/http/response.js';
import { activityService } from './activity.service.js';

async function listPersonal(request: Request, response: Response): Promise<void> {
  if (!request.user) {
    throw new AppError('Platnost přihlášení vypršela. Přihlaste se prosím znovu', 401);
  }

  const query = activitySchema.listQuery.parse(request.query);
  const result = await activityService.listActivities({ userId: request.user.id }, query);
  sendData(response, activitySchema.listResponse.parse(result));
}

async function listOrganization(request: Request, response: Response): Promise<void> {
  if (!request.organization) {
    throw new AppError('Nemáte dostatečná oprávnění v této organizaci!', 403);
  }

  const query = activitySchema.listQuery.parse(request.query);
  const result = await activityService.listActivities(
    { organizationId: request.organization.id },
    query,
  );
  sendData(response, activitySchema.listResponse.parse(result));
}

async function createActivity(
  request: Request,
  response: Response,
  organizationId?: string,
): Promise<void> {
  if (!request.user) {
    throw new AppError('Platnost přihlášení vypršela. Přihlaste se prosím znovu', 401);
  }

  const input = activitySchema.createRequest.parse(request.body);
  const result = await activityService.createActivity(input, request.user.id, organizationId);
  sendData(response, activitySchema.activityResponse.parse(result), 201);
}

async function createPersonal(request: Request, response: Response): Promise<void> {
  await createActivity(request, response);
}

async function createOrganization(request: Request, response: Response): Promise<void> {
  if (!request.organization) {
    throw new AppError('Nemáte dostatečná oprávnění v této organizaci!', 403);
  }

  await createActivity(request, response, request.organization.id);
}

async function share(request: Request, response: Response): Promise<void> {
  if (!request.user) {
    throw new AppError('Platnost přihlášení vypršela. Přihlaste se prosím znovu', 401);
  }

  const { activityId } = activitySchema.params.parse(request.params);
  const input = activitySchema.shareRequest.parse(request.body);
  const result = await activityService.shareActivity(activityId, request.user.id, input);
  sendData(response, activitySchema.activityResponse.parse(result));
}

export const activityController = {
  listPersonal,
  listOrganization,
  createPersonal,
  createOrganization,
  share,
};
