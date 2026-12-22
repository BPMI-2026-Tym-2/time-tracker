import {
  invalidActivityFieldMessage,
  type ActivityDetailResponse,
  type ActivityResponse,
  type CreateActivityInput,
  type ListActivitiesQuery,
  type ListActivitiesResponse,
  type ShareActivityInput,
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
  const added = tagIds.filter((id) => !activity.tagIds.includes(id));
  const selected = input.categoryIds ?? activity.categoryIds;
  const [categories, tagCount, organizationCount] = await Promise.all([
    input.categoryIds || added.length
      ? activityRepository.findAssignableCategories(selected, userId, scope)
      : [],
    tagIds.length && activityRepository.countAssignableTags(tagIds, userId, scope),
    sharedOrganizationIds.length &&
      activityRepository.countShareableOrganizations(sharedOrganizationIds, userId),
  ]);
  if (
    (input.categoryIds && categories.length !== categoryIds.length) ||
    added.some((id) => !categories.some((category) => category.tagIds.includes(id))) ||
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

async function deleteActivity(
  activityId: string,
  userId: string,
  organizationId?: string,
): Promise<void> {
  const deleted = await activityRepository.deleteOwnedActivity(activityId, userId, organizationId);
  if (!deleted) {
    throw new AppError('Aktivita nebyla nalezena.', 404);
  }
}

async function shareActivity(
  activityId: string,
  userId: string,
  { organizationIds, message }: ShareActivityInput,
): Promise<ActivityResponse> {
  const activity = await activityRepository.findActivityById(activityId);
  if (!activity) {
    throw new AppError('Aktivita neexistuje.', 404);
  }
  if (activity.userId !== userId) {
    throw new AppError('Aktivitu může sdílet pouze její autor.', 403);
  }

  const memberOrganizationIds = await activityRepository.findMemberOrganizationIds(
    userId,
    organizationIds,
  );
  if (organizationIds.some((id) => !memberOrganizationIds.has(id))) {
    throw new AppError('Aktivitu lze sdílet pouze se skupinami, jejichž jste členem.', 403);
  }

  const sharedActivity = await activityRepository.shareActivity(
    activityId,
    userId,
    organizationIds,
    message,
  );
  if (sharedActivity) {
    return activityMapper.toActivityResponse(sharedActivity);
  }

  const currentActivity = await activityRepository.findActivityById(activityId);
  if (!currentActivity) {
    throw new AppError('Aktivita neexistuje.', 404);
  }

  const alreadySharedOrganizationIds = organizationIds.filter(
    (id) =>
      id === currentActivity.organizationId || currentActivity.sharedOrganizationIds.includes(id),
  );
  if (alreadySharedOrganizationIds.length > 0) {
    throw new AppError('Aktivita je již sdílena.', 409, { alreadySharedOrganizationIds });
  }

  throw new AppError('Internal server error', 500);
}

export const activityService = {
  listActivities,
  createActivity,
  getActivityDetail,
  updateActivity,
  deleteActivity,
  shareActivity,
};
