'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Settings } from 'lucide-react';
import { type CreateTagRequest } from '@time-tracker/shared';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import {
  createTag,
  listGroupTags,
  listPersonalTags,
  type PersonalTagResponse,
} from '@/lib/api/tags';
import { authClient } from '@/lib/auth-client';
import { cn } from '@/lib/utils';
import { CreateTagDialog } from './create-tag-dialog';
import { DeleteTagDialog } from './delete-tag-dialog';
import { EditTagDialog, type EditableTag } from './edit-tag-dialog';
import { tagColors } from './tag-colors';

export type TagListPageProps = {
  onDeleteTag?: (tag: EditableTag) => void;
};

export function TagListPage({ onDeleteTag }: TagListPageProps = {}) {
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
  return <TagList key={userId} userId={userId} onDeleteTag={onDeleteTag} />;
}

function TagList({
  userId,
  onDeleteTag,
}: {
  userId: string;
  onDeleteTag?: (tag: EditableTag) => void;
}) {
  const queryClient = useQueryClient();
  const [isEditing, setIsEditing] = useState(false);
  const [editingTag, setEditingTag] = useState<EditableTag | null>(null);
  const [deletingTag, setDeletingTag] = useState<EditableTag | null>(null);

  const personalQueryKey = ['tags', userId, '', 'personal'] as const;
  const groupQueryKey = ['group-tags', userId] as const;

  const tags = useQuery({
    queryKey: personalQueryKey,
    queryFn: ({ signal }) => listPersonalTags(signal),
  });
  const groupTags = useQuery({
    queryKey: groupQueryKey,
    queryFn: ({ signal }) => listGroupTags(signal),
  });

  const items: EditableTag[] = [
    ...(tags.data?.items.map((tag) => ({ ...tag, organizationId: null, organizationName: null })) ??
      []),
    ...(groupTags.data?.items ?? []),
  ].sort((a, b) => a.name.localeCompare(b.name, 'cs'));

  const createMutation = useMutation({
    mutationFn: (input: CreateTagRequest) => createTag('', input),
  });

  async function save(input: CreateTagRequest) {
    const result = await createMutation.mutateAsync(input);
    if (!result.tag) throw new Error('Štítek s tímto názvem již existuje');
    const tag: PersonalTagResponse = { ...result.tag, noteCount: 0 };
    await queryClient.cancelQueries({ queryKey: personalQueryKey });
    queryClient.setQueryData<{ items: PersonalTagResponse[] }>(personalQueryKey, (current) => {
      return {
        items: [...(current?.items ?? []).filter(({ id }) => id !== tag.id), tag].sort((a, b) =>
          a.name.localeCompare(b.name, 'cs'),
        ),
      };
    });
    void queryClient.invalidateQueries({ queryKey: ['tags', userId] });
  }

  const isListUnavailable =
    tags.isPending || groupTags.isPending || tags.isError || groupTags.isError;
  const canToggleEdit = isEditing || (!isListUnavailable && items.length > 0);

  return (
    <main className="w-full min-w-0 space-y-6 p-6 md:p-8">
      <h1 className="font-heading text-foreground text-3xl font-bold tracking-tight">Štítky</h1>
      <div className="flex flex-wrap items-center gap-4">
        <CreateTagDialog onCreate={save} />
        <Button
          type="button"
          aria-pressed={isEditing}
          disabled={!canToggleEdit}
          onClick={() => {
            if (isEditing) {
              setEditingTag(null);
              setDeletingTag(null);
              setIsEditing(false);
            } else {
              setIsEditing(true);
            }
          }}
          className={cn(
            'h-11 rounded-[10px] px-6 font-bold transition-colors',
            isEditing
              ? 'bg-[#1C3123] text-white hover:bg-[#2A4733]'
              : 'bg-[#ecdec8] text-[#211e18] hover:bg-[#e1d0b2]',
          )}
        >
          {isEditing ? 'Hotovo' : 'Upravit'}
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
              key={JSON.stringify([tag.organizationId, tag.id])}
              className="border-border bg-card flex min-w-0 items-start gap-3 rounded-[10px] border p-4"
            >
              <span
                className="mt-1 size-4 shrink-0 rounded-full"
                style={{ backgroundColor: tagColors[tag.color].hex }}
                role="img"
                aria-label={tagColors[tag.color].label}
              />
              <div className="min-w-0 flex-1 wrap-break-word">
                <p className="font-semibold">{tag.name}</p>
                {tag.organizationName && (
                  <p className="text-muted-foreground text-sm">{tag.organizationName}</p>
                )}
                {tag.description && (
                  <p className="text-muted-foreground text-sm">{tag.description}</p>
                )}
              </div>
              {isEditing ? (
                <button
                  type="button"
                  aria-label={`Upravit štítek ${tag.name}`}
                  title={`Upravit štítek ${tag.name}`}
                  onClick={() => setEditingTag(tag)}
                  className="inline-flex size-8 shrink-0 items-center justify-center rounded-[10px] text-[#1C3123]/70 transition-colors hover:bg-[#ECDFCA]/70 hover:text-[#1C3123] focus-visible:ring-2 focus-visible:ring-[#50775D] focus-visible:outline-none"
                >
                  <Settings className="size-4" aria-hidden="true" />
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      {editingTag ? (
        <EditTagDialog
          key={JSON.stringify([editingTag.organizationId, editingTag.id])}
          tag={editingTag}
          userId={userId}
          onClose={() => setEditingTag(null)}
          onDelete={
            editingTag.organizationId === null
              ? (tagToDelete) => {
                  if (onDeleteTag) {
                    onDeleteTag(tagToDelete);
                  } else {
                    setEditingTag(null);
                    setDeletingTag(tagToDelete);
                  }
                }
              : undefined
          }
        />
      ) : null}

      {deletingTag && deletingTag.organizationId === null ? (
        <DeleteTagDialog
          key={deletingTag.id}
          tagId={deletingTag.id}
          tagName={deletingTag.name}
          noteCount={deletingTag.noteCount ?? 0}
          isPersonalTag
          open
          onOpenChange={(open) => {
            if (!open) setDeletingTag(null);
          }}
        />
      ) : null}
    </main>
  );
}
