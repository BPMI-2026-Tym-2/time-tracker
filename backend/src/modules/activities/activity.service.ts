import {
  activityCalendarDate,
  invalidActivityFieldMessage,
  pastActivityDateMessage,
  type ActivityDetailResponse,
  type ActivityResponse,
  type CreateActivityInput,
  type ListActivitiesQuery,
  type ListActivitiesResponse,
  type UpdateActivityInput,
} from '@time-tracker/shared';
import { AppError } from '../../shared/errors/app-error.js';
import { activityMapper } from './activity.mapper.js';
import { activityRepository, type ActivityRecorder } from './activity.repository.js';

async function listActivities(
  recorder: ActivityRecorder,
  query: ListActivitiesQuery,
): Promise<ListActivitiesResponse> {
  const activities = await activityRepository.findActivities(recorder, query);
  const hasFilters = Boolean(query.from || query.to || query.categoryId || query.tagId);

  return {
    items: activities.map(activityMapper.toActivityResponse),
    hasActivities:
      activities.length > 0 || (hasFilters && (await activityRepository.hasActivities(recorder))),
  };
}

async function createActivity(
  input: CreateActivityInput,
  userId: string,
  organizationId?: string,
): Promise<ActivityResponse> {
  if (activityCalendarDate(input.startedAt) < activityCalendarDate()) {
    throw new AppError(pastActivityDateMessage, 400);
  }

  const activity = await activityRepository.createActivity(input, userId, organizationId);
  return activityMapper.toActivityResponse(activity);
}

async function getOwnedActivity(activityId: string, userId: string, organizationId?: string) {
  const activity = await activityRepository.findOwnedActivity(activityId, userId, organizationId);
  if (!activity) {
    throw new AppError('Aktivita nebyla nalezena.', 404);
  }
  return activity;
}

async function getActivityDetail(
  activityId: string,
  userId: string,
  organizationId?: string,
): Promise<ActivityDetailResponse> {
  const activity = await getOwnedActivity(activityId, userId, organizationId);
  return activityMapper.toActivityDetailResponse(activity);
}

async function updateActivity(
  activityId: string,
  input: UpdateActivityInput,
  userId: string,
  organizationId?: string,
): Promise<ActivityDetailResponse> {
  const activity = await getOwnedActivity(activityId, userId, organizationId);
  const { categoryIds = [], tagIds = [], sharedOrganizationIds = [] } = input;
  const scope = activity.organizationId;
  const [categoryCount, tagCount, organizationCount] = await Promise.all([
    categoryIds.length && activityRepository.countAssignableCategories(categoryIds, userId, scope),
    tagIds.length && activityRepository.countAssignableTags(tagIds, userId, scope),
    sharedOrganizationIds.length &&
      activityRepository.countShareableOrganizations(sharedOrganizationIds, userId),
  ]);
  if (
    categoryCount !== categoryIds.length ||
    tagCount !== tagIds.length ||
    organizationCount !== sharedOrganizationIds.length
  ) {
    throw new AppError(invalidActivityFieldMessage, 400);
  }

  const updated = await activityRepository.updateOwnedActivity(
    activityId,
    input,
    userId,
    organizationId,
  );
  if (!updated) {
    await getOwnedActivity(activityId, userId, organizationId);
    throw new AppError(invalidActivityFieldMessage, 400);
  }

  return activityMapper.toActivityDetailResponse(updated);
}

export const activityService = {
  listActivities,
  createActivity,
  getActivityDetail,
  updateActivity,
};
