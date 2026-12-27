import { z } from 'zod';

const activityDateFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Prague',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function activityCalendarDate(date = new Date()) {
  return activityDateFormatter.format(date);
}

export const invalidActivityFieldMessage = 'Špatně vyplněné pole.';

const id = z.string().min(1);
const filterId = z.string().trim().min(1);
const filterIds = z
  .union([filterId, z.array(filterId).min(1)])
  .transform((value) => [value].flat());
const dateTime = z.iso.datetime({ offset: true }).pipe(z.coerce.date());

const listQuery = z
  .strictObject({
    from: dateTime.optional(),
    to: dateTime.optional(),
    includeRecurring: z.literal('true').optional(),
    categoryId: filterIds.optional(),
    tagId: filterIds.optional(),
  })
  .refine(({ from, to }) => !from || !to || from < to, {
    path: ['to'],
    message: 'Konec období musí být po jeho začátku',
  });

const recurrence = z.enum(['none', 'daily', 'weekly', 'monthly', 'yearly']);
const name = z.string().trim().min(1, 'Zadejte název aktivity.').max(200);
const description = z.string().trim().max(2000);

const createRequest = z
  .strictObject({
    name,
    description: description.optional(),
    recurrence: recurrence.optional(),
    startedAt: dateTime,
    endedAt: dateTime,
  })
  .refine(({ startedAt, endedAt }) => startedAt < endedAt, {
    path: ['endedAt'],
    message: 'Konec aktivity musí být po jejím začátku.',
  });

const selectionIds = z.array(filterId).transform((ids) => [...new Set(ids)]);

const updateRequest = z
  .strictObject({
    name: name.optional(),
    description: description.optional(),
    startedAt: dateTime.optional(),
    endedAt: dateTime.optional(),
    categoryIds: selectionIds.optional(),
    tagIds: selectionIds.optional(),
    sharedOrganizationIds: selectionIds.optional(),
  })
  .refine((input) => Object.keys(input).length > 0)
  .refine(({ startedAt, endedAt }) => !startedAt || !endedAt || startedAt < endedAt, {
    path: ['endedAt'],
    message: 'Konec aktivity musí být po jejím začátku.',
  });

const shareParams = z.strictObject({ activityId: z.uuid('Neplatné ID aktivity.') });

const shareRequest = z.strictObject({
  organizationIds: z
    .array(z.uuid('Neplatné ID skupiny.'))
    .min(1, 'Není vybrána žádná skupina.')
    .transform((ids) => [...new Set(ids)]),
  message: description.optional(),
});

const activityResponse = z.object({
  id,
  name: z.string(),
  description: description.optional(),
  recurrence: recurrence.optional(),
  startedAt: z.coerce.date(),
  endedAt: z.coerce.date(),
  categoryIds: z.array(id),
  tagIds: z.array(id),
});

const detailAuthor = z.object({
  id,
  name: z.string(),
  surname: z.string(),
});

const detailCategory = z.object({
  id,
  name: z.string(),
  color: z.string().optional(),
});

const detailTag = z.object({
  id,
  name: z.string(),
  color: z.string().optional(),
});

const detailParams = z.object({ activityId: id });

const detailResponse = activityResponse.extend({
  organizationId: id.nullable(),
  sharedOrganizationIds: z.array(id),
  isAuthor: z.boolean(),
  author: detailAuthor,
  categories: z.array(detailCategory),
  tags: z.array(detailTag),
});

const listResponse = z.object({
  items: z.array(activityResponse),
  hasActivities: z.boolean(),
});

export const activitySchema = {
  listQuery,
  createRequest,
  updateRequest,
  activityResponse,
  detailParams,
  detailResponse,
  shareParams,
  shareRequest,
  listResponse,
};

export type CreateActivityRequest = z.input<typeof createRequest>;
export type CreateActivityInput = z.output<typeof createRequest>;
export type UpdateActivityRequest = z.input<typeof updateRequest>;
export type UpdateActivityInput = z.output<typeof updateRequest>;
export type ShareActivityInput = z.output<typeof shareRequest>;
export type ActivityResponse = z.infer<typeof activityResponse>;
export type ActivityDetailResponse = z.infer<typeof detailResponse>;
export type ListActivitiesQuery = z.infer<typeof listQuery>;
export type ListActivitiesResponse = z.infer<typeof listResponse>;
