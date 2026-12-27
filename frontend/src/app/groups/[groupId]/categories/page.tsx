import { Suspense } from 'react';
import { CategoryListPage } from '@/components/features/categories/category-list-page';
import { Spinner } from '@/components/ui/spinner';

type GroupCategoriesPageProps = {
  params: Promise<{ groupId: string }>;
};

async function GroupCategoriesContent({ params }: GroupCategoriesPageProps) {
  const { groupId } = await params;
  return <CategoryListPage organizationId={groupId} />;
}

export default function GroupCategoriesPage({ params }: GroupCategoriesPageProps) {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-64 flex-1 items-center justify-center p-6">
          <Spinner />
        </div>
      }
    >
      <GroupCategoriesContent params={params} />
    </Suspense>
  );
}
