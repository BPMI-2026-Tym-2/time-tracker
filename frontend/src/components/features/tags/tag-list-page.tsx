'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type CreateTagRequest, type TagResponse } from '@time-tracker/shared';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { createTag, listGroupTags, listTags } from '@/lib/api/tags';
import { authClient } from '@/lib/auth-client';
import { CreateTagDialog } from './create-tag-dialog';
import { tagColors } from './tag-colors';

export function TagListPage() {
  const router = useRouter();
  const session = authClient.useSession();

  useEffect(() => {
    if (!session.isPending && !session.isRefetching && !session.data) router.replace('/login');
  }, [router, session.data, session.isPending, session.isRefetching]);

  const userId = session.data?.user.id;
  if (!userId)
    return (
      <div className="flex justify-center p-8">
        <Spinner />
      </div>
    );
  return <TagList key={userId} userId={userId} />;
}

function TagList({ userId }: { userId: string }) {
  const queryClient = useQueryClient();
  const queryKey = ['tags', userId, ''] as const;
  const tags = useQuery({ queryKey, queryFn: ({ signal }) => listTags('', signal) });
  const groupTags = useQuery({
    queryKey: ['group-tags', userId],
    queryFn: ({ signal }) => listGroupTags(signal),
  });
  const items = [
    ...(tags.data?.items.map((tag) => ({ ...tag, organizationName: null })) ?? []),
    ...(groupTags.data?.items ?? []),
  ].sort((a, b) => a.name.localeCompare(b.name, 'cs'));

  const mutation = useMutation({
    mutationFn: (input: CreateTagRequest) => createTag('', input),
  });

  async function save(input: CreateTagRequest) {
    const result = await mutation.mutateAsync(input);
    if (!result.tag) throw new Error('Štítek s tímto názvem již existuje');
    const tag = result.tag;
    await queryClient.cancelQueries({ queryKey });
    queryClient.setQueryData<{ items: TagResponse[] }>(queryKey, (current) => {
      return {
        items: [...(current?.items ?? []).filter(({ id }) => id !== tag.id), tag].sort((a, b) =>
          a.name.localeCompare(b.name, 'cs'),
        ),
      };
    });
    void queryClient.invalidateQueries({ queryKey });
  }

  return (
    <main className="w-full min-w-0 space-y-6 p-6 md:p-8">
      <h1 className="font-heading text-foreground text-3xl font-bold tracking-tight">Štítky</h1>
      <div className="flex flex-wrap items-center gap-4">
        <CreateTagDialog onCreate={save} />
        <Button
          type="button"
          className="h-11 bg-[#ecdec8] px-6 font-bold text-[#211e18] hover:bg-[#e1d0b2] disabled:opacity-100"
          disabled
        >
          Upravit
        </Button>
      </div>
      {tags.isPending || groupTags.isPending ? (
        <div role="status" className="flex justify-center p-6">
          <Spinner />
          <span className="sr-only">Načítám štítky…</span>
        </div>
      ) : tags.isError || groupTags.isError ? (
        <p role="alert" className="text-destructive text-sm">
          Štítky se nepodařilo načíst.{' '}
          <Button
            variant="link"
            onClick={() => {
              void tags.refetch();
              void groupTags.refetch();
            }}
          >
            Zkusit znovu
          </Button>
        </p>
      ) : items.length === 0 ? (
        <p className="text-muted-foreground text-sm">Zatím tu nejsou žádné štítky.</p>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {items.map((tag) => (
            <li
              key={JSON.stringify([tag.organizationName, tag.id])}
              className="border-border bg-card flex min-w-0 items-start gap-3 rounded-2xl border p-4"
            >
              <span
                className="mt-1 size-4 shrink-0 rounded-full"
                style={{ backgroundColor: tagColors[tag.color].hex }}
                role="img"
                aria-label={tagColors[tag.color].label}
              />
              <div className="min-w-0 wrap-break-word">
                <p className="font-semibold">{tag.name}</p>
                {tag.organizationName && (
                  <p className="text-muted-foreground text-sm">{tag.organizationName}</p>
                )}
                {tag.description && (
                  <p className="text-muted-foreground text-sm">{tag.description}</p>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
