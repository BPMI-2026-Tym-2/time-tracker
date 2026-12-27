import type { Activity } from '@prisma/client';
import type { ActivityDetailResponse, ActivityResponse } from '@time-tracker/shared';

function toActivityResponse(activity: Activity, isAuthor: boolean): ActivityResponse {
  return {
    id: activity.id,
    name: activity.name,
    ...(isAuthor && activity.description != null && { description: activity.description }),
    recurrence: activity.recurrence ?? undefined,
    startedAt: activity.startedAt,
    endedAt: activity.endedAt,
    categoryIds: activity.categoryIds,
    tagIds: activity.tagIds,
  };
}

type ActivityDetailContext = Pick<
  ActivityDetailResponse,
  'isAuthor' | 'author' | 'categories' | 'tags'
>;

function toActivityDetailResponse(
  activity: Activity,
  context: ActivityDetailContext,
): ActivityDetailResponse {
  return {
    ...toActivityResponse(activity, context.isAuthor),
    organizationId: activity.organizationId,
    sharedOrganizationIds: activity.sharedOrganizationIds,
    isAuthor: context.isAuthor,
    author: context.author,
    categories: context.categories,
    tags: context.tags,
  };
}

export const activityMapper = { toActivityResponse, toActivityDetailResponse };
