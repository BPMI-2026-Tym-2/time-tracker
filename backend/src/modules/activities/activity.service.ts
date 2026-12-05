import {
  activityCalendarDate,
  pastActivityDateMessage,
  type ActivityResponse,
  type CreateActivityInput,
  type ListActivitiesQuery,
  type ListActivitiesResponse,
  type ShareActivityInput,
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

export const activityService = { listActivities, createActivity, shareActivity };
