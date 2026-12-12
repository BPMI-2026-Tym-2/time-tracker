import { categorySchema } from '@time-tracker/shared';
import { toTagResponse } from '../tags/tag.mapper.js';

type TagRecord = Parameters<typeof toTagResponse>[0];

export function toCategoryResponse(
  category: {
    id: string;
    name: string;
    description: string | null;
    organizationId: string | null;
    organization: { name: string } | null;
    color: string | null;
    icon: string | null;
    useTags: boolean | null;
    tagIds: string[];
  },
  tags: TagRecord[],
) {
  const byId = new Map(tags.map((tag) => [tag.id, tag]));
  return categorySchema.categoryResponse.parse({
    id: category.id,
    name: category.name,
    description: category.description ?? null,
    organizationId: category.organizationId,
    organizationName: category.organization?.name ?? null,
    color: category.color ?? 'green',
    icon: category.icon ?? 'folder',
    useTags: category.useTags ?? category.tagIds.length > 0,
    tags: category.tagIds.flatMap((id) => {
      const tag = byId.get(id);
      return tag ? [toTagResponse(tag)] : [];
    }),
  });
}
