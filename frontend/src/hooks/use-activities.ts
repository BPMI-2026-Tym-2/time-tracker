'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CreateActivityRequest, UpdateActivityRequest } from '@time-tracker/shared';
import {
  createActivity,
  deleteActivity,
  getActivityDetail,
  listActivities,
  shareActivity,
  updateActivity,
} from '@/lib/api/activities';

function recorderKey(userId: string | undefined, organizationId?: string) {
  return ['activities', userId, organizationId] as const;
}

function activityDetailKey(activityId: string, organizationId?: string) {
  return ['activity-detail', organizationId, activityId] as const;
}

export function useActivities(
  userId: string | undefined,
  from: Date,
  to: Date,
  organizationId?: string,
) {
  const start = from.toISOString();
  const end = to.toISOString();

  return useQuery({
    queryKey: [...recorderKey(userId, organizationId), start, end],
    queryFn: ({ signal }) => listActivities(start, end, signal, organizationId),
    enabled: Boolean(userId),
  });
}

export function useActivityDetail(
  activityId: string,
  userId: string | undefined,
  organizationId?: string,
) {
  return useQuery({
    queryKey: [...activityDetailKey(activityId, organizationId), userId],
    queryFn: ({ signal }) => getActivityDetail(activityId, signal, organizationId),
    enabled: Boolean(activityId && userId),
    retry: false,
  });
}

export function useCreateActivity(userId: string, organizationId?: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: CreateActivityRequest) => createActivity(input, organizationId),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: recorderKey(userId, organizationId) }),
  });
}

export function useUpdateActivity(userId: string, organizationId?: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ activityId, input }: { activityId: string; input: UpdateActivityRequest }) =>
      updateActivity(activityId, input, organizationId),
    onSuccess: async (activity) => {
      queryClient.setQueryData(
        [...activityDetailKey(activity.id, organizationId), userId],
        activity,
      );
      await queryClient.invalidateQueries({ queryKey: ['activities'] });
    },
  });
}

export function useShareActivity(organizationId?: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      activityId,
      organizationIds,
      message,
    }: {
      activityId: string;
      organizationIds: string[];
      message?: string;
    }) => shareActivity(activityId, { organizationIds, ...(message ? { message } : {}) }),
    onSuccess: async (_activity, { activityId }) => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: activityDetailKey(activityId, organizationId),
        }),
        queryClient.invalidateQueries({ queryKey: ['activities'] }),
      ]);
    },
  });
}

export function useDeleteActivity(organizationId?: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (activityId: string) => deleteActivity(activityId, organizationId),
    onSuccess: async (_result, activityId) => {
      queryClient.removeQueries({
        queryKey: activityDetailKey(activityId, organizationId),
      });
      await queryClient.invalidateQueries({ queryKey: ['activities'] });
    },
  });
}
