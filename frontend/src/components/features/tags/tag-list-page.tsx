'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Settings } from 'lucide-react';
import { type CreateTagRequest, type TagResponse } from '@time-tracker/shared';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { listCategories } from '@/lib/api/categories';
import { fetchAllOrganizations } from '@/lib/api/organizations';
import {
  createTag,
  listGroupTags,
  listTags,
  resolveGroupTagOrganizationId,
  updateTag,
  type UpdateTagInput,
} from '@/lib/api/tags';
import { authClient } from '@/lib/auth-client';
import { cn } from '@/lib/utils';
import { CreateTagDialog } from './create-tag-dialog';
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

  const queryKey = ['tags', userId, ''] as const;
  const groupQueryKey = ['group-tags', userId] as const;

  const tags = useQuery({ queryKey, queryFn: ({ signal }) => listTags('', signal) });
  const groupTags = useQuery({
    queryKey: groupQueryKey,
    queryFn: ({ signal }) => listGroupTags(signal),
  });

  const categories = useQuery({
    queryKey: ['categories', userId],
    queryFn: ({ signal }) => listCategories(signal),
    enabled: isEditing || Boolean(editingTag),
  });

  const organizations = useQuery({
    queryKey: ['organizations', 'all', userId],
    queryFn: () => fetchAllOrganizations(),
    enabled: isEditing || Boolean(editingTag),
  });

  const items: EditableTag[] = [
    ...(tags.data?.items.map((tag) => ({ ...tag, organizationName: null })) ?? []),
    ...(groupTags.data?.items ?? []),
  ].sort((a, b) => a.name.localeCompare(b.name, 'cs'));

  const createMutation = useMutation({
    mutationFn: (input: CreateTagRequest) => createTag('', input),
  });

  const updateMutation = useMutation({
    mutationFn: async ({ tag, input }: { tag: EditableTag; input: UpdateTagInput }) => {
      const organizationId = tag.organizationName
        ? await resolveGroupTagOrganizationId(tag.id, tag.organizationName, organizations.data)
        : '';
      return updateTag(organizationId, tag.id, input);
    },
  });

  async function save(input: CreateTagRequest) {
    const result = await createMutation.mutateAsync(input);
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

  async function saveUpdatedTag(tag: EditableTag, input: UpdateTagInput) {
    const updated = await updateMutation.mutateAsync({ tag, input });

    if (tag.organizationName === null) {
      await queryClient.cancelQueries({ queryKey });
      queryClient.setQueryData<{ items: TagResponse[] }>(queryKey, (current) => ({
        items: [...(current?.items ?? []).filter(({ id }) => id !== updated.id), updated].sort(
          (a, b) => a.name.localeCompare(b.name, 'cs'),
        ),
      }));
    } else {
      const organizationName = tag.organizationName;
      await queryClient.cancelQueries({ queryKey: groupQueryKey });
      queryClient.setQueryData<{ items: (TagResponse & { organizationName: string })[] }>(
        groupQueryKey,
        (current) => ({
          items: [
            ...(current?.items ?? []).filter(
              (item) => !(item.id === updated.id && item.organizationName === organizationName),
            ),
            { ...updated, organizationName },
          ].sort((a, b) => a.name.localeCompare(b.name, 'cs')),
        }),
      );
      void queryClient.invalidateQueries({ queryKey: ['organization'] });
      void queryClient.invalidateQueries({ queryKey: ['organizations'] });
    }

    void queryClient.invalidateQueries({ queryKey: ['tags'] });
    void queryClient.invalidateQueries({ queryKey: ['group-tags'] });
    void queryClient.invalidateQueries({ queryKey: ['categories'] });
    void queryClient.invalidateQueries({ queryKey: ['activities'] });
  }

  const assignedCategories = editingTag
    ? (categories.data?.items ?? []).filter(
        (category) =>
          (editingTag.organizationName === null
            ? category.organizationId === null
            : category.organizationName === editingTag.organizationName) &&
          category.tags.some((categoryTag) => categoryTag.id === editingTag.id),
      )
    : [];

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
              key={JSON.stringify([tag.organizationName, tag.id])}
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

      <EditTagDialog
        tag={editingTag}
        assignedCategories={assignedCategories}
        categoriesLoading={categories.isPending}
        onClose={() => setEditingTag(null)}
        onSave={saveUpdatedTag}
        onDelete={onDeleteTag}
      />
    </main>
  );
}
