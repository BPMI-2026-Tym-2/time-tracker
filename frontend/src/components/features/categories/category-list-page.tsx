'use client';

import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { authClient } from '@/lib/auth-client';
import { listCategories } from '@/lib/api/categories';
import type { EditableCategoryResponse } from '@/lib/api/categories';
import { CategoryCard } from './category-card';
import { EditCategoryDialog } from './edit-category-dialog';

export function CategoryListPage() {
  const session = authClient.useSession();
  const queryClient = useQueryClient();
  const userId = session.data?.user.id;
  const [editingCategory, setEditingCategory] = useState<EditableCategoryResponse | null>(null);
  const categories = useQuery({
    queryKey: ['categories', userId],
    queryFn: ({ signal }) => listCategories(signal),
    enabled: Boolean(userId),
  });

  function saveCategory(updated: EditableCategoryResponse) {
    if (!userId) return;
    const categoriesKey = ['categories', userId];
    void queryClient.cancelQueries({ queryKey: categoriesKey });
    queryClient.setQueryData<{ items: EditableCategoryResponse[] }>(
      categoriesKey,
      (current) =>
        current && {
          items: current.items.map((category) => (category.id === updated.id ? updated : category)),
        },
    );
    void queryClient.invalidateQueries({ queryKey: categoriesKey });
    if (updated.organizationId) {
      void queryClient.invalidateQueries({
        queryKey: ['organizations', updated.organizationId],
      });
    }
    void queryClient.invalidateQueries({ queryKey: ['activities'] });
    setEditingCategory(null);
  }

  return (
    <>
      <main className="w-full space-y-6 p-6 md:p-8">
        <h1 className="font-heading text-foreground text-3xl font-bold tracking-tight">
          Kategorie
        </h1>
        <Button
          render={<Link href="/categories/new" />}
          nativeButton={false}
          className="h-11 gap-2"
        >
          <Plus aria-hidden="true" /> Vytvořit kategorii
        </Button>
        {!userId && !session.isPending ? (
          <p>
            <Link className="underline" href="/login">
              Přihlaste se pro zobrazení kategorií.
            </Link>
          </p>
        ) : categories.isPending ? (
          <div role="status" className="flex justify-center p-6">
            <Spinner />
            <span className="sr-only">Načítám kategorie…</span>
          </div>
        ) : categories.isError ? (
          <p role="alert" className="text-destructive text-sm">
            Kategorie se nepodařilo načíst.{' '}
            <Button variant="link" onClick={() => void categories.refetch()}>
              Zkusit znovu
            </Button>
          </p>
        ) : categories.data.items.length === 0 ? (
          <p className="text-muted-foreground text-sm">Zatím tu nejsou žádné kategorie.</p>
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {categories.data.items.map((category) => (
              <li key={category.id} className="space-y-2">
                <CategoryCard {...category} scope={category.organizationName ?? 'Osobní'} />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="w-full"
                  onClick={() => setEditingCategory(category)}
                >
                  <Pencil aria-hidden="true" />
                  Upravit
                </Button>
              </li>
            ))}
          </ul>
        )}
      </main>
      {editingCategory && userId && (
        <EditCategoryDialog
          key={editingCategory.id}
          category={editingCategory}
          userId={userId}
          onClose={() => setEditingCategory(null)}
          onSaved={saveCategory}
        />
      )}
    </>
  );
}
