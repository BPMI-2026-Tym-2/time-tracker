'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { authClient } from '@/lib/auth-client';
import { listCategories } from '@/lib/api/categories';
import { CategoryCard } from './category-card';

export function CategoryListPage() {
  const session = authClient.useSession();
  const userId = session.data?.user.id;
  const categories = useQuery({
    queryKey: ['categories', userId],
    queryFn: ({ signal }) => listCategories(signal),
    enabled: Boolean(userId),
  });

  return (
    <main className="w-full space-y-6 p-6 md:p-8">
      <h1 className="font-heading text-foreground text-3xl font-bold tracking-tight">Kategorie</h1>
      <Button render={<Link href="/categories/new" />} nativeButton={false} className="h-11 gap-2">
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
            <li key={category.id}>
              <CategoryCard {...category} scope={category.organizationName ?? 'Osobní'} />
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
