import { z } from 'zod';

export const tagColorSchema = z.enum(['blue', 'orange', 'green', 'red', 'purple', 'pink', 'gray']);

const createRequest = z.strictObject({
  name: z
    .string()
    .trim()
    .min(1, 'Chybějící povinné údaje')
    .max(200, 'Název může mít nejvýše 200 znaků.'),
  description: z.string().trim().max(2000, 'Popis může mít nejvýše 2 000 znaků.').optional(),
  color: tagColorSchema.default('blue'),
});

const updateRequest = createRequest.extend({ color: tagColorSchema });

const detailParams = z.object({ tagId: z.string().min(1) });

const tagResponse = z.object({
  id: z.string().min(1),
  name: z.string(),
  description: z.string().optional(),
  color: tagColorSchema,
});

const listResponse = z.object({ items: z.array(tagResponse) });

const personalListResponse = z.object({
  items: z.array(tagResponse.extend({ noteCount: z.number().int().nonnegative() })),
});

const groupListResponse = z.object({
  items: z.array(
    tagResponse.extend({ organizationId: z.string().min(1), organizationName: z.string() }),
  ),
});

export const tagSchema = {
  createRequest,
  updateRequest,
  detailParams,
  tagResponse,
  listResponse,
  personalListResponse,
  groupListResponse,
};
export type CreateTagRequest = z.input<typeof createRequest>;
export type UpdateTagRequest = z.input<typeof updateRequest>;
export type TagInput = z.output<typeof createRequest>;
export type TagResponse = z.infer<typeof tagResponse>;
export type GroupTagResponse = z.infer<typeof groupListResponse>['items'][number];
