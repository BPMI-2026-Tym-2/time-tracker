import { useRef, useState } from 'react';
import {
  activitySchema,
  type ActivityResponse,
  type CreateActivityRequest,
} from '@time-tracker/shared';
import { useCreateActivity } from '@/hooks/use-activities';
import { listActivities } from '@/lib/api/activities';

export function useActivitySubmission(
  userId: string,
  organizationId: string | undefined,
  onSaved: (activity: ActivityResponse) => void,
) {
  const locked = useRef(false);
  const [error, setError] = useState<string>();
  const [checkingOverlap, setCheckingOverlap] = useState(false);
  const [overlappingActivity, setOverlappingActivity] = useState<CreateActivityRequest>();
  const { mutateAsync, isPending } = useCreateActivity(userId, organizationId);

  async function saveActivity(input: CreateActivityRequest) {
    try {
      const activity = await mutateAsync(input);
      onSaved(activity);
    } catch {
      setError('Aktivitu se nepodařilo uložit. Zkuste to znovu.');
    }
  }

  async function submit(input: unknown) {
    if (locked.current || overlappingActivity) return;

    const validation = activitySchema.createRequest.safeParse(input);
    if (!validation.success) {
      setError(validation.error.issues[0]?.message ?? 'Zkontrolujte údaje aktivity.');
      return;
    }

    const { startedAt, endedAt, ...fields } = validation.data;
    const start = startedAt.toISOString();
    const end = endedAt.toISOString();
    const request = { ...fields, startedAt: start, endedAt: end };
    locked.current = true;
    setError(undefined);
    setCheckingOverlap(true);
    try {
      const { items } = await listActivities(start, end, undefined, organizationId);
      if (items.length > 0) {
        setOverlappingActivity(request);
      } else {
        await saveActivity(request);
      }
    } catch {
      setError('Překrývání aktivit se nepodařilo ověřit. Zkuste to znovu.');
    } finally {
      setCheckingOverlap(false);
      locked.current = false;
    }
  }

  async function confirmOverlap() {
    if (locked.current || !overlappingActivity) return;
    locked.current = true;
    setOverlappingActivity(undefined);
    try {
      await saveActivity(overlappingActivity);
    } finally {
      locked.current = false;
    }
  }

  return {
    error,
    setError,
    checkingOverlap,
    isPending,
    busy: checkingOverlap || isPending,
    overlappingActivity,
    dismissOverlap: () => setOverlappingActivity(undefined),
    submit,
    confirmOverlap,
  };
}
