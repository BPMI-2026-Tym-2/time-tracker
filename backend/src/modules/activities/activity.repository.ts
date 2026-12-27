import { ActivityRecurrence, type Prisma } from '@prisma/client';
import type {
  CreateActivityInput,
  ListActivitiesQuery,
  UpdateActivityInput,
} from '@time-tracker/shared';
import { isPrismaError } from '../../db/prisma-errors.js';
import { prisma } from '../../db/prisma.js';
import { findScopedTagsByIds } from '../tags/tag.repository.js';

export type ActivityRecorder = { userId: string } | { organizationId: string };

const withoutOrganization = [{ organizationId: null }, { organizationId: { isSet: false } }];

function recorderFilter(recorder: ActivityRecorder): Prisma.ActivityWhereInput {
  if ('userId' in recorder) {
    return {
      userId: recorder.userId,
      OR: withoutOrganization,
    };
  }

  return {
    OR: [
      { organizationId: recorder.organizationId },
      { sharedOrganizationIds: { has: recorder.organizationId } },
    ],
  };
}

function findActivities(recorder: ActivityRecorder, query: ListActivitiesQuery) {
  return prisma.activity.findMany({
    where: {
      ...recorderFilter(recorder),
      ...(query.from && {
        AND: [
          {
            OR: [
              { endedAt: { gt: query.from } },
              ...(query.includeRecurring
                ? [
                    {
                      recurrence: {
                        in: [
                          ActivityRecurrence.daily,
                          ActivityRecurrence.weekly,
                          ActivityRecurrence.monthly,
                          ActivityRecurrence.yearly,
                        ],
                      },
                    },
                  ]
                : []),
            ],
          },
        ],
      }),
      ...(query.to && { startedAt: { lt: query.to } }),
      ...(query.categoryId && { categoryIds: { hasSome: query.categoryId } }),
      ...(query.tagId && { tagIds: { hasSome: query.tagId } }),
    },
    orderBy: [{ startedAt: 'asc' }, { id: 'asc' }],
  });
}

async function hasActivities(recorder: ActivityRecorder): Promise<boolean> {
  const activity = await prisma.activity.findFirst({
    where: recorderFilter(recorder),
    select: { id: true },
  });
  return activity !== null;
}

function createActivity(input: CreateActivityInput, userId: string, organizationId?: string) {
  return prisma.activity.create({
    data: { ...input, userId, organizationId },
  });
}

function ownedActivityFilter(
  activityId: string,
  userId: string,
  organizationId?: string,
): Prisma.ActivityWhereUniqueInput {
  return {
    ...recorderFilter(organizationId ? { organizationId } : { userId }),
    id: activityId,
    userId,
  };
}

function findOwnedActivity(activityId: string, userId: string, organizationId?: string) {
  return prisma.activity.findUnique({
    where: ownedActivityFilter(activityId, userId, organizationId),
  });
}

function findRecorderActivity(activityId: string, organizationId: string) {
  return prisma.activity.findFirst({
    where: {
      ...recorderFilter({ organizationId }),
      id: activityId,
    },
  });
}

function findActivityAuthor(userId: string) {
  return prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, name: true, surname: true },
  });
}

function findActivityCategories(ids: string[], authorId: string, organizationId: string | null) {
  if (!ids.length) return Promise.resolve([]);
  return prisma.category.findMany({
    where: {
      id: { in: ids },
      ...(organizationId ? { organizationId } : { userId: authorId, OR: withoutOrganization }),
    },
    select: { id: true, name: true, color: true },
  });
}

async function findActivityTags(ids: string[], authorId: string, organizationId: string | null) {
  if (!ids.length) return [];
  const tags = await findScopedTagsByIds(prisma, authorId, organizationId, ids);
  return tags.map(({ id, name, color }) => ({ id, name, color: color ?? undefined }));
}

function countAssignableCategories(ids: string[], userId: string, organizationId: string | null) {
  return prisma.category.count({
    where: {
      id: { in: ids },
      ...(organizationId ? { organizationId } : { userId, OR: withoutOrganization }),
    },
  });
}

async function countAssignableTags(ids: string[], userId: string, organizationId: string | null) {
  const tags = await findScopedTagsByIds(prisma, userId, organizationId, ids);
  return tags.length;
}

function findCategoriesForTags(tagIds: string[], userId: string, organizationId: string | null) {
  if (!tagIds.length) return Promise.resolve([]);
  return prisma.category.findMany({
    where: {
      ...(organizationId ? { organizationId } : { userId, OR: withoutOrganization }),
      tagIds: { hasSome: tagIds },
    },
    select: { id: true, tagIds: true },
  });
}

function countShareableOrganizations(ids: string[], userId: string) {
  return prisma.organization.count({
    where: {
      id: { in: ids },
      members: { some: { userId, role: { in: ['owner', 'member'] } } },
    },
  });
}

async function updateOwnedActivity(
  activityId: string,
  input: UpdateActivityInput,
  userId: string,
  organizationId?: string,
) {
  const { startedAt, endedAt, sharedOrganizationIds } = input;
  try {
    return await prisma.activity.update({
      where: {
        ...ownedActivityFilter(activityId, userId, organizationId),
        // Check a single changed endpoint against the other endpoint at write time.
        ...(startedAt && !endedAt && { endedAt: { gt: startedAt } }),
        ...(endedAt && !startedAt && { startedAt: { lt: endedAt } }),
      },
      data: {
        ...input,
        ...(sharedOrganizationIds && {
          shareMessages: {
            deleteMany: {
              where: { organizationId: { notIn: sharedOrganizationIds } },
            },
          },
        }),
      },
    });
  } catch (error) {
    if (isPrismaError(error) && error.code === 'P2025') {
      return null;
    }
    throw error;
  }
}

async function deleteOwnedActivity(activityId: string, userId: string, organizationId?: string) {
  try {
    await prisma.activity.delete({
      where: ownedActivityFilter(activityId, userId, organizationId),
    });
    return true;
  } catch (error) {
    if (isPrismaError(error) && error.code === 'P2025') {
      return false;
    }
    throw error;
  }
}

function findActivityById(id: string) {
  return prisma.activity.findUnique({ where: { id } });
}

async function findMemberOrganizationIds(userId: string, organizationIds: string[]) {
  const members = await prisma.member.findMany({
    where: { userId, organizationId: { in: organizationIds } },
    select: { organizationId: true },
  });
  return new Set(members.map(({ organizationId }) => organizationId));
}

async function shareActivity(
  id: string,
  userId: string,
  organizationIds: string[],
  message?: string,
) {
  try {
    return await prisma.activity.update({
      where: {
        id,
        userId,
        OR: [
          { organizationId: null },
          { organizationId: { isSet: false } },
          { organizationId: { notIn: organizationIds } },
        ],
        NOT: { sharedOrganizationIds: { hasSome: organizationIds } },
      },
      data: {
        sharedOrganizationIds: { push: organizationIds },
        ...(message && {
          shareMessages: {
            push: organizationIds.map((organizationId) => ({ organizationId, message })),
          },
        }),
      },
    });
  } catch (error) {
    if (isPrismaError(error) && error.code === 'P2025') {
      return null;
    }
    throw error;
  }
}

export const activityRepository = {
  findActivities,
  hasActivities,
  createActivity,
  findOwnedActivity,
  findRecorderActivity,
  findActivityAuthor,
  findActivityCategories,
  findActivityTags,
  countAssignableCategories,
  countAssignableTags,
  findCategoriesForTags,
  countShareableOrganizations,
  updateOwnedActivity,
  deleteOwnedActivity,
  findActivityById,
  findMemberOrganizationIds,
  shareActivity,
};
