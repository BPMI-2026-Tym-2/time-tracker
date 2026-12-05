import type { Activity } from '@prisma/client';
import type { ActivityDetailResponse, ActivityResponse } from '@time-tracker/shared';

function toActivityResponse(activity: Activity): ActivityResponse {
  return {
    id: activity.id,
    name: activity.name,
    description: activity.description ?? undefined,
    recurrence: activity.recurrence ?? undefined,
    startedAt: activity.startedAt,
    endedAt: activity.endedAt,
    categoryIds: activity.categoryIds,
    tagIds: activity.tagIds,
  };
}

function toActivityDetailResponse(activity: Activity): ActivityDetailResponse {
  return {
    ...toActivityResponse(activity),
    organizationId: activity.organizationId,
    sharedOrganizationIds: activity.sharedOrganizationIds,
  };
}

export const activityMapper = { toActivityResponse, toActivityDetailResponse };
