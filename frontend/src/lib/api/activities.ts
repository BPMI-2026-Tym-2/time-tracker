import { activitySchema, type CreateActivityRequest } from '@time-tracker/shared';
import { publicEnv } from '@/lib/env';
import { activityOccurrences } from './activity-occurrences';

function activityUrl(organizationId?: string): string {
  const path = organizationId
    ? `/api/organizations/${encodeURIComponent(organizationId)}/activities`
    : '/api/users/activities';
  return `${publicEnv.apiUrl.replace(/\/+$/, '')}${path}`;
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
