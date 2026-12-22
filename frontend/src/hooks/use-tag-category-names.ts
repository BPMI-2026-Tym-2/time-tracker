import { useQuery } from '@tanstack/react-query';
import { listCategories } from '@/lib/api/categories';

export function useTagCategoryNames(userId: string | undefined) {
  const categories = useQuery({
    queryKey: ['categories', userId],
    queryFn: ({ signal }) => listCategories(signal),
    enabled: Boolean(userId),
  });
  return new Map(
    categories.data?.items.flatMap((category) =>
      category.tags.map((tag) => [tag.id, category.name] as const),
    ),
  );
}
