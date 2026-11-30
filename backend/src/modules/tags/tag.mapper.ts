import { tagSchema } from '@time-tracker/shared';

export function toTagResponse(tag: {
  id: string;
  name: string;
  description: string | null;
  color: string | null;
}) {
  return tagSchema.tagResponse.parse({
    id: tag.id,
    name: tag.name,
    description: tag.description ?? undefined,
    color: tag.color ?? 'blue',
  });
}
