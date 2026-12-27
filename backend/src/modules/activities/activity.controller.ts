import type { Request, Response } from 'express';
import { activitySchema, invalidActivityFieldMessage } from '@time-tracker/shared';
import { AppError } from '../../shared/errors/app-error.js';
import { sendData } from '../../shared/http/response.js';
import { activityService } from './activity.service.js';

async function listPersonal(request: Request, response: Response): Promise<void> {
  if (!request.user) {
    throw new AppError('Platnost přihlášení vypršela. Přihlaste se prosím znovu', 401);
  }

  const query = activitySchema.listQuery.parse(request.query);
  const result = await activityService.listActivities(request.user.id, query);
  sendData(response, activitySchema.listResponse.parse(result));
}

async function listOrganization(request: Request, response: Response): Promise<void> {
  if (!request.user || !request.organization) {
    throw new AppError('Nemáte dostatečná oprávnění v této organizaci!', 403);
  }

  const query = activitySchema.listQuery.parse(request.query);
  const result = await activityService.listActivities(
    request.user.id,
    query,
    request.organization.id,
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

function detailAccess(request: Request) {
  if (!request.user) {
    throw new AppError('Platnost přihlášení vypršela. Přihlaste se prosím znovu', 401);
  }

  const { activityId } = activitySchema.detailParams.parse(request.params);
  return { activityId, userId: request.user.id, organizationId: request.organization?.id };
}

async function getDetail(request: Request, response: Response): Promise<void> {
  const { activityId, userId, organizationId } = detailAccess(request);
  const result = await activityService.getActivityDetail(activityId, userId, organizationId);
  sendData(response, activitySchema.detailResponse.parse(result));
}

async function updateDetail(request: Request, response: Response): Promise<void> {
  const { activityId, userId, organizationId } = detailAccess(request);
  const input = activitySchema.updateRequest.safeParse(request.body);
  if (!input.success) {
    throw new AppError(invalidActivityFieldMessage, 400);
  }

  const result = await activityService.updateActivity(
    activityId,
    input.data,
    userId,
    organizationId,
  );
  sendData(response, activitySchema.detailResponse.parse(result));
}

async function deleteDetail(request: Request, response: Response): Promise<void> {
  const { activityId, userId, organizationId } = detailAccess(request);
  await activityService.deleteActivity(activityId, userId, organizationId);
  response.status(204).end();
}

async function share(request: Request, response: Response): Promise<void> {
  if (!request.user) {
    throw new AppError('Platnost přihlášení vypršela. Přihlaste se prosím znovu', 401);
  }

  const { activityId } = activitySchema.shareParams.parse(request.params);
  const input = activitySchema.shareRequest.parse(request.body);
  const result = await activityService.shareActivity(activityId, request.user.id, input);
  sendData(response, activitySchema.activityResponse.parse(result));
}

export const activityController = {
  listPersonal,
  listOrganization,
  createPersonal,
  createOrganization,
  getDetail,
  updateDetail,
  deleteDetail,
  share,
};
