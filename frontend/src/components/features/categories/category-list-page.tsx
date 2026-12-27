'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, Trash2, X } from 'lucide-react';
import type { CategoryResponse } from '@time-tracker/shared';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { authClient } from '@/lib/auth-client';
import type { EditableCategoryResponse } from '@/lib/api/categories';
import { listCategories } from '@/lib/api/categories';
import { getOrganization } from '@/lib/api/organizations';
import { useDeleteCategory } from '@/hooks/use-delete-category';
import { CategoryCard } from './category-card';
import { EditCategoryDialog } from './edit-category-dialog';

export function CategoryListPage({ organizationId }: { organizationId?: string } = {}) {
  const session = authClient.useSession();
  const queryClient = useQueryClient();
  const userId = session.data?.user.id;
  const [editingCategory, setEditingCategory] = useState<EditableCategoryResponse | null>(null);
  const [selectedCategory, setSelectedCategory] = useState<CategoryResponse | null>(null);
  const categories = useQuery({
    queryKey: ['categories', userId],
    queryFn: ({ signal }) => listCategories(signal),
    enabled: Boolean(userId),
  });
  const organization = useQuery({
    queryKey: ['organizations', organizationId],
    queryFn: () => getOrganization(organizationId!),
    enabled: Boolean(userId && organizationId),
    retry: false,
  });
  const deleteCategory = useDeleteCategory();
  const isGroupOwner = Boolean(organizationId && organization.data?.currentUserRole === 'owner');
  const canManage = !organizationId || isGroupOwner;
  const createHref = organizationId
    ? `/categories/new?groupId=${encodeURIComponent(organizationId)}`
    : '/categories/new';
  const visibleCategories = (categories.data?.items ?? []).filter((category) =>
    organizationId ? category.organizationId === organizationId : category.organizationId === null,
  );

  function closeDeleteDialog(open: boolean) {
    if (deleteCategory.isPending) return;
    if (!open) {
      setSelectedCategory(null);
      deleteCategory.reset();
    }
  }

  function confirmDelete() {
    if (!selectedCategory || deleteCategory.isPending) return;
    deleteCategory.mutate(
      {
        categoryId: selectedCategory.id,
        organizationId: selectedCategory.organizationId,
      },
      { onSuccess: () => setSelectedCategory(null) },
    );
  }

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
    <main className="w-full space-y-6 p-6 md:p-8">
      <div className="space-y-1">
        <h1 className="font-heading text-foreground text-3xl font-bold tracking-tight">
          Kategorie
        </h1>
        {organizationId && organization.data ? (
          <p className="text-muted-foreground text-sm">Skupina: {organization.data.name}</p>
        ) : null}
      </div>
      {canManage ? (
        <Button render={<Link href={createHref} />} nativeButton={false} className="h-11 gap-2">
          <Plus aria-hidden="true" /> Vytvořit kategorii
        </Button>
      ) : null}
      {!userId && !session.isPending ? (
        <p>
          <Link className="underline" href="/login">
            Přihlaste se pro zobrazení kategorií.
          </Link>
        </p>
      ) : organizationId && organization.isError ? (
        <p role="alert" className="text-destructive text-sm">
          {organization.error.message || 'Skupinu se nepodařilo načíst.'}{' '}
          <Button variant="link" onClick={() => void organization.refetch()}>
            Zkusit znovu
          </Button>
        </p>
      ) : categories.isPending || (Boolean(organizationId) && organization.isPending) ? (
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
      ) : visibleCategories.length === 0 ? (
        <p className="text-muted-foreground text-sm">Zatím tu nejsou žádné kategorie.</p>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {visibleCategories.map((category) => (
            <li key={category.id} className="space-y-2">
              <CategoryCard
                {...category}
                scope={category.organizationName ?? 'Osobní'}
                onDelete={
                  canManage
                    ? () => {
                        deleteCategory.reset();
                        setSelectedCategory(category);
                      }
                    : undefined
                }
              />
              {canManage ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="w-full"
                  onClick={() => setEditingCategory(category)}
                >
                  <Pencil aria-hidden="true" /> Upravit
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      <AlertDialog open={selectedCategory !== null} onOpenChange={closeDeleteDialog}>
        <AlertDialogContent size="sm" className="data-[size=sm]:max-w-2xl">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="absolute top-3 right-3"
            aria-label="Zavřít potvrzovací dialog"
            disabled={deleteCategory.isPending}
            onClick={() => closeDeleteDialog(false)}
          >
            <X aria-hidden="true" />
          </Button>
          <AlertDialogHeader className="place-items-center text-center">
            <AlertDialogMedia className="bg-destructive/10 text-destructive dark:bg-destructive/20">
              <Trash2 aria-hidden="true" />
            </AlertDialogMedia>
            <AlertDialogTitle className="text-2xl font-bold">Odstranit kategorii?</AlertDialogTitle>
            {selectedCategory && (
              <>
                <AlertDialogDescription className="text-base">
                  Opravdu chcete odstranit kategorii „{selectedCategory.name}“?
                </AlertDialogDescription>
                <AlertDialogDescription className="text-base">
                  Aktivity přiřazené k této kategorii zůstanou zachovány, ale již nebudou mít žádnou
                  kategorii.
                </AlertDialogDescription>
              </>
            )}
          </AlertDialogHeader>
          {deleteCategory.isError && (
            <p role="alert" className="text-destructive text-center text-sm">
              {deleteCategory.error.message}
            </p>
          )}
          <AlertDialogFooter className="sm:justify-between">
            <AlertDialogCancel
              variant="secondary"
              disabled={deleteCategory.isPending}
              className="bg-muted text-foreground hover:bg-muted/80 sm:flex-1"
            >
              Zrušit
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={deleteCategory.isPending}
              onClick={confirmDelete}
              className="bg-destructive hover:bg-destructive/90 text-white sm:flex-1"
            >
              {deleteCategory.isPending ? 'Odstraňuji…' : 'Odstranit'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {editingCategory && userId && (
        <EditCategoryDialog
          key={editingCategory.id}
          category={editingCategory}
          userId={userId}
          onClose={() => setEditingCategory(null)}
          onSaved={saveCategory}
        />
      )}
    </main>
  );
}
