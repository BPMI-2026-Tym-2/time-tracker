import {
  activitySchema,
  type CreateActivityRequest,
  type ShareActivityInput,
  type UpdateActivityRequest,
} from '@time-tracker/shared';
import { publicEnv } from '@/lib/env';
import { activityOccurrences } from './activity-occurrences';

export type ActivityApiErrorDetails = {
  alreadySharedOrganizationIds?: string[];
};

export class ActivityApiError extends Error {
  constructor(
    message: string,
    public statusCode: number,
    public details?: ActivityApiErrorDetails,
  ) {
    super(message);
    this.name = 'ActivityApiError';
  }
}

function activityUrl(organizationId?: string): string {
  const path = organizationId
    ? `/api/organizations/${encodeURIComponent(organizationId)}/activities`
    : '/api/users/activities';
  return `${publicEnv.apiUrl.replace(/\/+$/, '')}${path}`;
}

async function responseError(response: Response, fallback: string): Promise<ActivityApiError> {
  let message = fallback;
  let details: ActivityApiErrorDetails | undefined;
  try {
    const payload: unknown = await response.json();
    if (payload && typeof payload === 'object' && 'error' in payload) {
      const error = payload.error;
      if (typeof error === 'string' && error.trim()) {
        message = error;
      } else if (
        error &&
        typeof error === 'object' &&
        'message' in error &&
        typeof error.message === 'string' &&
        error.message.trim()
      ) {
        message = error.message;
      }
    } else if (
      payload &&
      typeof payload === 'object' &&
      'message' in payload &&
      typeof payload.message === 'string' &&
      payload.message.trim()
    ) {
      message = payload.message;
    }
    if (
      payload &&
      typeof payload === 'object' &&
      'details' in payload &&
      payload.details &&
      typeof payload.details === 'object' &&
      'alreadySharedOrganizationIds' in payload.details &&
      Array.isArray(payload.details.alreadySharedOrganizationIds)
    ) {
      const alreadySharedOrganizationIds = payload.details.alreadySharedOrganizationIds.filter(
        (id): id is string => typeof id === 'string' && id.length > 0,
      );
      details = { alreadySharedOrganizationIds };
    }
  } catch {
    // Keep the action-specific fallback when the error body is not JSON.
  }
  return new ActivityApiError(message, response.status, details);
}

export async function listActivities(
  from: string,
  to: string,
  signal: AbortSignal | undefined,
  organizationId?: string,
) {
  const query = new URLSearchParams({ from, to, includeRecurring: 'true' });
  const response = await fetch(`${activityUrl(organizationId)}?${query}`, {
    credentials: 'include',
    signal,
  });
  if (!response.ok) throw new Error('Aktivity se nepodařilo načíst.');
  const result = activitySchema.listResponse.parse(await response.json());
  return { ...result, items: activityOccurrences(result.items, new Date(from), new Date(to)) };
}

export async function getActivityDetail(
  activityId: string,
  signal: AbortSignal | undefined,
  organizationId?: string,
) {
  const response = await fetch(`${activityUrl(organizationId)}/${encodeURIComponent(activityId)}`, {
    credentials: 'include',
    signal,
  });
  if (!response.ok) {
    throw await responseError(response, 'Detail aktivity se nepodařilo načíst.');
  }
  return activitySchema.detailResponse.parse(await response.json());
}

export async function updateActivity(
  activityId: string,
  input: UpdateActivityRequest,
  organizationId?: string,
) {
  const response = await fetch(`${activityUrl(organizationId)}/${encodeURIComponent(activityId)}`, {
    method: 'PATCH',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  if (!response.ok) {
    throw await responseError(response, 'Změnu aktivity se nepodařilo uložit.');
  }
  return activitySchema.detailResponse.parse(await response.json());
}

export async function shareActivity(activityId: string, input: ShareActivityInput) {
  const response = await fetch(`${activityUrl()}/${encodeURIComponent(activityId)}/share`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  if (!response.ok) {
    throw await responseError(response, 'Aktivitu se nepodařilo sdílet.');
  }
  return activitySchema.activityResponse.parse(await response.json());
}

export async function createActivity(input: CreateActivityRequest, organizationId?: string) {
  const response = await fetch(activityUrl(organizationId), {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  if (!response.ok) throw new Error('Aktivitu se nepodařilo uložit. Zkuste to znovu.');
  return activitySchema.activityResponse.parse(await response.json());
}

export async function deleteActivity(activityId: string, organizationId?: string): Promise<void> {
  const trimmedId = activityId.trim();
  if (!trimmedId) {
    throw new Error('Chybí identifikátor aktivity.');
  }

  const response = await fetch(`${activityUrl(organizationId)}/${encodeURIComponent(trimmedId)}`, {
    method: 'DELETE',
    credentials: 'include',
  });

  if (!response.ok) {
    let message = 'Aktivitu se nepodařilo odstranit. Zkuste to prosím znovu.';
    try {
      const payload = (await response.json()) as { error?: unknown };
      if (typeof payload.error === 'string' && payload.error.trim()) {
        message = payload.error;
      }
    } catch {
      // Response body is not JSON; keep default error message.
    }
    throw new Error(message);
  }
}
