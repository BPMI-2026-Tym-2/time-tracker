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
  userId: string,
  query: ListActivitiesQuery,
  organizationId?: string,
): Promise<ListActivitiesResponse> {
  const recorder: ActivityRecorder = organizationId ? { organizationId } : { userId };
  const activities = await activityRepository.findActivities(recorder, query);
  const hasFilters = Boolean(query.from || query.to || query.categoryId || query.tagId);

  return {
    items: activities.map((activity) =>
      activityMapper.toActivityResponse(activity, activity.userId === userId),
    ),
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
  return activityMapper.toActivityResponse(activity, true);
}

async function getOwnedActivity(activityId: string, userId: string, organizationId?: string) {
  const activity = await activityRepository.findOwnedActivity(activityId, userId, organizationId);
  if (!activity) {
    throw new AppError('Aktivita nebyla nalezena.', 404);
  }
  return activity;
}

async function buildActivityDetailResponse(
  activity: Awaited<ReturnType<typeof getOwnedActivity>>,
  viewerUserId: string,
): Promise<ActivityDetailResponse> {
  const isAuthor = activity.userId === viewerUserId;
  const [author, categories, tags] = await Promise.all([
    activityRepository.findActivityAuthor(activity.userId),
    activityRepository.findActivityCategories(
      activity.categoryIds,
      activity.userId,
      activity.organizationId,
    ),
    activityRepository.findActivityTags(activity.tagIds, activity.userId, activity.organizationId),
  ]);
  const categoryById = new Map(
    categories.map(({ id, name, color }) => [id, { id, name, color: color ?? undefined }]),
  );
  const tagById = new Map(tags.map((tag) => [tag.id, tag]));

  return activityMapper.toActivityDetailResponse(activity, {
    isAuthor,
    author: author ?? { id: activity.userId, name: 'Neznámý', surname: 'uživatel' },
    categories: activity.categoryIds.flatMap((id) => {
      const category = categoryById.get(id);
      return category ? [category] : [];
    }),
    tags: activity.tagIds.flatMap((id) => {
      const tag = tagById.get(id);
      return tag ? [tag] : [];
    }),
  });
}

async function getActivityDetail(
  activityId: string,
  userId: string,
  organizationId?: string,
): Promise<ActivityDetailResponse> {
  const activity = organizationId
    ? await activityRepository.findRecorderActivity(activityId, organizationId)
    : await getOwnedActivity(activityId, userId);
  if (!activity) {
    throw new AppError('Aktivita nebyla nalezena.', 404);
  }
  return buildActivityDetailResponse(activity, userId);
}

function buildTagOwnerCategoriesMap(categories: { id: string; tagIds: string[] }[]) {
  const ownersByTagId = new Map<string, Set<string>>();
  for (const category of categories) {
    for (const tagId of category.tagIds) {
      const owners = ownersByTagId.get(tagId) ?? new Set<string>();
      owners.add(category.id);
      ownersByTagId.set(tagId, owners);
    }
  }
  return ownersByTagId;
}

function isTagAllowedForCategories(
  tagId: string,
  categoryIdSet: Set<string>,
  ownersByTagId: Map<string, Set<string>>,
) {
  const owners = ownersByTagId.get(tagId);
  if (!owners || owners.size === 0) return true;
  for (const ownerCategoryId of owners) {
    if (categoryIdSet.has(ownerCategoryId)) return true;
  }
  return false;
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
  const effectiveCategoryIds = input.categoryIds ?? activity.categoryIds;
  const tagsToCheckForCategory =
    input.tagIds !== undefined
      ? input.tagIds
      : input.categoryIds !== undefined
        ? activity.tagIds
        : [];

  const [categoryCount, tagCount, organizationCount, categoriesOwningTags] = await Promise.all([
    categoryIds.length && activityRepository.countAssignableCategories(categoryIds, userId, scope),
    tagIds.length && activityRepository.countAssignableTags(tagIds, userId, scope),
    sharedOrganizationIds.length &&
      activityRepository.countShareableOrganizations(sharedOrganizationIds, userId),
    tagsToCheckForCategory.length
      ? activityRepository.findCategoriesForTags(tagsToCheckForCategory, userId, scope)
      : [],
  ]);
  if (categoryCount !== categoryIds.length || organizationCount !== sharedOrganizationIds.length) {
    throw new AppError(invalidActivityFieldMessage, 400);
  }
  if (tagCount !== tagIds.length) {
    throw new AppError('Vybraný štítek již neexistuje nebo byl odstraněn.', 409);
  }

  let updateInput = input;
  if (categoriesOwningTags.length > 0) {
    const ownersByTagId = buildTagOwnerCategoriesMap(categoriesOwningTags);
    const effectiveCategoryIdSet = new Set(effectiveCategoryIds);

    if (input.tagIds !== undefined) {
      const hasDisallowedTag = input.tagIds.some(
        (tagId) => !isTagAllowedForCategories(tagId, effectiveCategoryIdSet, ownersByTagId),
      );
      if (hasDisallowedTag) {
        throw new AppError(
          'Vybraný štítek lze přiřadit pouze k aktivitě s příslušnou kategorií.',
          400,
        );
      }
    } else if (input.categoryIds !== undefined) {
      const prunedTagIds = activity.tagIds.filter((tagId) =>
        isTagAllowedForCategories(tagId, effectiveCategoryIdSet, ownersByTagId),
      );
      if (prunedTagIds.length !== activity.tagIds.length) {
        updateInput = { ...input, tagIds: prunedTagIds };
      }
    }
  }

  const updated = await activityRepository.updateOwnedActivity(
    activityId,
    updateInput,
    userId,
    organizationId,
  );
  if (!updated) {
    await getOwnedActivity(activityId, userId, organizationId);
    throw new AppError(invalidActivityFieldMessage, 400);
  }

  return buildActivityDetailResponse(updated, userId);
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
    return activityMapper.toActivityResponse(sharedActivity, true);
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
