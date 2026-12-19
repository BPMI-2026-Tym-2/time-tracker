import type { Request, RequestHandler, Response } from 'express';
import { organizationSchema } from '@time-tracker/shared';
import { sendData } from '../../shared/http/response.js';
import organizationService from './organization.service.js';
import { AppError } from '../../shared/errors/app-error.js';

function respondToInvitation(action: 'accept' | 'reject'): RequestHandler {
  return async (request, response) => {
    const { invitationId } = organizationSchema.invitationParams.parse(request.params);
    const result = await organizationService.respondToInvitation(request, invitationId, action);

    for (const name of ['content-type', 'cache-control']) {
      const value = result.headers.get(name);
      if (value) response.setHeader(name, value);
    }
    for (const cookie of result.headers.getSetCookie()) {
      response.append('Set-Cookie', cookie);
    }
    response.status(result.status).send(await result.text());
  };
}

async function createInvitation(request: Request, response: Response): Promise<void> {
  const { organizationId } = organizationSchema.organizationParams.parse(request.params);
  const input = organizationSchema.createInvitationRequest.safeParse(request.body);
  if (!input.success) {
    throw new AppError('Zadejte platnou e-mailovou adresu.', 400);
  }
  const invitation = await organizationService.createInvitation(
    request,
    organizationId,
    input.data,
  );
  sendData(response, organizationSchema.invitationResponse.parse(invitation), 201);
}

async function listMembers(request: Request, response: Response): Promise<void> {
  const { organizationId } = organizationSchema.organizationParams.parse(request.params);
  const query = organizationSchema.listMembersQuery.parse(request.query);
  const result = await organizationService.listMembers(organizationId, query);

  sendData(response, organizationSchema.listMembersResponse.parse(result));
}

async function createOrganization(request: Request, response: Response): Promise<void> {
  const body =
    request.body && typeof request.body === 'object'
      ? { categories: [], tags: [], ...request.body }
      : request.body;
  const input = organizationSchema.createOrganizationRequest.parse(body);
  const organization = await organizationService.createOrganization(request, input);

  sendData(response, organizationSchema.createOrganizationResponse.parse(organization), 201);
}

async function getOrganization(request: Request, response: Response): Promise<void> {
  if (!request.user) {
    throw new AppError('Platnost přihlášení vypršela. Přihlaste se prosím znovu', 401);
  }
  const { organizationId } = organizationSchema.organizationParams.parse(request.params);
  const organization = await organizationService.getOrganization(request.user, organizationId);

  sendData(response, organizationSchema.organizationDetailResponse.parse(organization));
}

async function listOrganizations(request: Request, response: Response): Promise<void> {
  const query = organizationSchema.listOrganizationsQuery.parse(request.query);
  const result = await organizationService.listOrganizations(request, query);

  sendData(response, organizationSchema.listOrganizationsResponse.parse(result));
}

async function getSettings(request: Request, response: Response): Promise<void> {
  const { organizationId } = organizationSchema.organizationParams.parse(request.params);
  const result = await organizationService.getSettings(request, organizationId);

  sendData(response, organizationSchema.organizationSettingsResponse.parse(result));
}

async function updateSettings(request: Request, response: Response): Promise<void> {
  const { organizationId } = organizationSchema.organizationParams.parse(request.params);
  const input = organizationSchema.updateOrganizationSettingsRequest.parse(request.body);
  const result = await organizationService.updateSettings(request, organizationId, input);

  sendData(response, organizationSchema.organizationSettingsResponse.parse(result));
}

async function transferOwnership(request: Request, response: Response): Promise<void> {
  if (!request.user) {
    throw new AppError('Platnost přihlášení vypršela. Přihlaste se prosím znovu', 401);
  }
  const { organizationId } = organizationSchema.organizationParams.parse(request.params);
  const input = organizationSchema.transferOwnershipRequest.safeParse(request.body ?? {});
  if (!input.success) {
    throw new AppError(input.error.issues[0].message, 400);
  }
  const newOwner = await organizationService.transferOwnership(
    request.user,
    organizationId,
    input.data,
  );

  sendData(response, organizationSchema.memberResponse.parse(newOwner));
}

async function deleteOrganization(request: Request, response: Response): Promise<void> {
  const { organizationId } = organizationSchema.organizationParams.parse(request.params);
  await organizationService.deleteOrganization(request, organizationId);

  response.status(204).end();
}

const organizationController = {
  createInvitation,
  respondToInvitation,
  listMembers,
  createOrganization,
  getOrganization,
  listOrganizations,
  getSettings,
  updateSettings,
  deleteOrganization,
  transferOwnership,
};

export default organizationController;
