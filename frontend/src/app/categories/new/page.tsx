import { Suspense } from 'react';
import { CreateCategoryPage } from '@/components/features/categories/create-category-page';
import { Spinner } from '@/components/ui/spinner';

export default function NewCategoryPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-64 flex-1 items-center justify-center p-6">
          <Spinner />
        </div>
      }
    >
      <CreateCategoryPage />
    </Suspense>
  );
}
