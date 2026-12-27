import { Suspense } from 'react';
import { TagListPage } from '@/components/features/tags/tag-list-page';
import { Spinner } from '@/components/ui/spinner';

type GroupTagsPageProps = {
  params: Promise<{ groupId: string }>;
};

async function GroupTagsContent({ params }: GroupTagsPageProps) {
  const { groupId } = await params;
  return <TagListPage organizationId={groupId} />;
}

export default function GroupTagsPage({ params }: GroupTagsPageProps) {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-64 flex-1 items-center justify-center p-6">
          <Spinner />
        </div>
      }
    >
      <GroupTagsContent params={params} />
    </Suspense>
  );
}
