import { z } from 'zod';
import { tagSchema } from './tag.schema.js';

export const emptyCategoryName = 'Pole pro název kategorie je prázdné.';
export const categorySaveError = 'Při ukládání kategorie nastala chyba.';

const id = z.string().min(1);
const color = z.enum(['green', 'sage', 'sand', 'gold', 'blue', 'purple', 'pink', 'red', 'gray']);
const icon = z.enum([
  'folder',
  'calendar',
  'dumbbell',
  'briefcase',
  'education',
  'ball',
  'computer',
]);
const name = z
  .string()
  .trim()
  .min(1, emptyCategoryName)
  .max(200, 'Název může mít nejvýše 200 znaků.');

const createRequest = z.strictObject({
  name,
  organizationId: id.optional(),
  color,
  icon,
  useTags: z.boolean().optional(),
  tagNames: z.array(z.string().trim().min(1).max(200)).max(100).optional(),
  tagIds: z.array(id).max(100, 'Můžete přidat nejvýše 100 štítků.').optional(),
});

const categoryResponse = z.object({
  id,
  name: z.string(),
  organizationId: id.nullable(),
  organizationName: z.string().nullable(),
  color,
  icon,
  useTags: z.boolean(),
  tags: z.array(tagSchema.tagResponse),
});

const listResponse = z.object({ items: z.array(categoryResponse) });
const detailParams = z.object({ categoryId: id });

export const categorySchema = {
  color,
  icon,
  createRequest,
  categoryResponse,
  listResponse,
  detailParams,
};
export type CreateCategoryRequest = z.infer<typeof createRequest>;
export type CategoryResponse = z.infer<typeof categoryResponse>;
