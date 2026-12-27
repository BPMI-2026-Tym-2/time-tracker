import { z } from 'zod';
import { tagSchema } from './tag.schema.js';

export const emptyCategoryName = 'Pole pro název kategorie je prázdné.';
export const categorySaveError = 'Při ukládání kategorie nastala chyba.';
export const blankCategoryEditName = 'Název kategorie nesmí být prázdný.';
export const missingCategoryEditData = 'Chybějící povinné údaje.';
export const assignedTagError = 'Vybraný štítek je již přiřazen k jiné kategorii.';
export const duplicateCategoryName = 'Kategorie s tímto názvem již ve skupině existuje.';
export const categoryEditSaveError = 'Chyba při ukládání změn kategorie.';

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
const name = z.string().trim().max(200, 'Název může mít nejvýše 200 znaků.');
const tagIds = z.array(id).max(100, 'Můžete přidat nejvýše 100 štítků.');

const createRequest = z.strictObject({
  name: name.min(1, emptyCategoryName),
  organizationId: id.optional(),
  color,
  icon,
  useTags: z.boolean().optional(),
  tagNames: z.array(z.string().trim().min(1).max(200)).max(100).optional(),
  tagIds: tagIds.optional(),
});

const updateRequest = z
  .strictObject({
    name: name.min(1, blankCategoryEditName).optional(),
    description: z
      .string()
      .trim()
      .max(2000, 'Popis může mít nejvýše 2 000 znaků.')
      .nullable()
      .optional(),
    color: color.optional(),
    icon: icon.nullable().optional(),
    tagIds: tagIds.optional(),
  })
  .refine((fields) => Object.values(fields).some((value) => value !== undefined), {
    message: missingCategoryEditData,
  });

const detailParams = z.object({ categoryId: id });

const categoryResponse = z.object({
  id,
  name: z.string(),
  description: z.string().nullable(),
  organizationId: id.nullable(),
  organizationName: z.string().nullable(),
  color,
  icon,
  useTags: z.boolean(),
  tags: z.array(tagSchema.tagResponse),
});

const listResponse = z.object({ items: z.array(categoryResponse) });

export const categorySchema = {
  color,
  icon,
  createRequest,
  updateRequest,
  detailParams,
  categoryResponse,
  listResponse,
};
export type CreateCategoryRequest = z.infer<typeof createRequest>;
export type UpdateCategoryRequest = z.infer<typeof updateRequest>;
export type CategoryResponse = z.infer<typeof categoryResponse>;
