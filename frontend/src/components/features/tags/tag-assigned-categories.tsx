import { useId } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Lock } from 'lucide-react';
import {
  categoryColors,
  categoryIcons,
} from '@/components/features/categories/category-appearance';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { listCategories } from '@/lib/api/categories';

export function TagAssignedCategories({
  userId,
  organizationId,
  tagId,
}: {
  userId: string;
  organizationId: string | null;
  tagId: string;
}) {
  const id = useId();
  const categories = useQuery({
    queryKey: ['categories', userId],
    queryFn: ({ signal }) => listCategories(signal),
  });
  const assignedCategories =
    categories.data?.items.filter(
      (category) =>
        category.organizationId === organizationId && category.tags.some((tag) => tag.id === tagId),
    ) ?? [];

  return (
    <div className="space-y-1.5">
      <span id={`${id}-categories-label`} className="block text-sm font-semibold text-[#1C3123]">
        Přiřazené kategorie
      </span>
      <div
        aria-labelledby={`${id}-categories-label`}
        aria-describedby={`${id}-categories-hint`}
        className="overflow-hidden rounded-[10px] border border-[#ECDFCA] bg-[#F9F7F1]"
      >
        {categories.isError ? (
          <div role="alert" className="px-3.5 py-3 text-sm text-[#BA3B37]">
            Přiřazené kategorie se nepodařilo načíst.{' '}
            <Button type="button" variant="link" onClick={() => void categories.refetch()}>
              Zkusit znovu
            </Button>
          </div>
        ) : categories.isPending ? (
          <div className="flex items-center gap-2 px-3.5 py-3 text-sm text-[#1C3123]/65">
            <Spinner className="size-4" />
            <span>Načítám přiřazené kategorie…</span>
          </div>
        ) : assignedCategories.length === 0 ? (
          <div className="flex items-center justify-between px-3.5 py-3 text-sm text-[#1C3123]/60">
            <span>Žádné přiřazené kategorie</span>
            <Lock aria-hidden="true" className="size-4 shrink-0 text-[#1C3123]/50" />
          </div>
        ) : (
          <ul className="divide-y divide-[#ECDFCA]">
            {assignedCategories.map((category) => {
              const CategoryIcon = categoryIcons[category.icon].icon;
              const colorHex = categoryColors[category.color].hex;
              return (
                <li key={category.id} className="flex items-center gap-3 px-3.5 py-2.5 text-sm">
                  <span
                    className="flex size-7 shrink-0 items-center justify-center rounded-[8px]"
                    style={{ backgroundColor: `${colorHex}26`, color: colorHex }}
                    aria-hidden="true"
                  >
                    <CategoryIcon className="size-4" />
                  </span>
                  <span className="min-w-0 flex-1 truncate font-medium text-[#1C3123]">
                    {category.name}
                  </span>
                  <Lock aria-hidden="true" className="size-4 shrink-0 text-[#1C3123]/50" />
                </li>
              );
            })}
          </ul>
        )}
      </div>
      <p id={`${id}-categories-hint`} className="text-xs text-[#1C3123]/65">
        Přiřazení štítku lze změnit v nastavení příslušné kategorie.
      </p>
    </div>
  );
}
