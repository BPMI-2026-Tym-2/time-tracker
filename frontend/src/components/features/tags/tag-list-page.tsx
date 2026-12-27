'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Trash2 } from 'lucide-react';
import { type CreateTagRequest } from '@time-tracker/shared';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { getOrganization } from '@/lib/api/organizations';
import { createTag, listPersonalTags, listTags, type PersonalTagResponse } from '@/lib/api/tags';
import { authClient } from '@/lib/auth-client';
import { CreateTagDialog } from './create-tag-dialog';
import { DeleteTagDialog } from './delete-tag-dialog';
import { EditTagDialog, type EditableTag } from './edit-tag-dialog';
import { tagColors } from './tag-colors';

export type TagListPageProps = {
  organizationId?: string;
  onDeleteTag?: (tag: EditableTag) => void;
};

export function TagListPage({ organizationId, onDeleteTag }: TagListPageProps = {}) {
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
  return (
    <TagList
      key={`${userId}:${organizationId ?? 'personal'}`}
      userId={userId}
      organizationId={organizationId}
      onDeleteTag={onDeleteTag}
    />
  );
}

function TagList({
  userId,
  organizationId,
  onDeleteTag,
}: {
  userId: string;
  organizationId?: string;
  onDeleteTag?: (tag: EditableTag) => void;
}) {
  const queryClient = useQueryClient();
  const [editingTag, setEditingTag] = useState<EditableTag | null>(null);
  const [deletingTag, setDeletingTag] = useState<EditableTag | null>(null);

  const personalQueryKey = ['tags', userId, '', 'personal'] as const;
  const groupTagsQueryKey = ['tags', userId, organizationId ?? '', 'group'] as const;

  const personalTags = useQuery({
    queryKey: personalQueryKey,
    queryFn: ({ signal }) => listPersonalTags(signal),
    enabled: !organizationId,
  });
  const groupTags = useQuery({
    queryKey: groupTagsQueryKey,
    queryFn: ({ signal }) => listTags(organizationId!, signal),
    enabled: Boolean(organizationId),
  });
  const organization = useQuery({
    queryKey: ['organizations', organizationId],
    queryFn: () => getOrganization(organizationId!),
    enabled: Boolean(organizationId),
    retry: false,
  });

  const isGroupOwner = Boolean(organizationId && organization.data?.currentUserRole === 'owner');
  const canManage = !organizationId || isGroupOwner;

  const items: EditableTag[] = organizationId
    ? (groupTags.data?.items ?? [])
        .map((tag) => ({
          ...tag,
          organizationId,
          organizationName: organization.data?.name ?? '',
        }))
        .sort((a, b) => a.name.localeCompare(b.name, 'cs'))
    : (personalTags.data?.items ?? [])
        .map((tag) => ({ ...tag, organizationId: null, organizationName: null }))
        .sort((a, b) => a.name.localeCompare(b.name, 'cs'));

  const createMutation = useMutation({
    mutationFn: ({
      input,
      targetOrganizationId,
    }: {
      input: CreateTagRequest;
      targetOrganizationId: string;
    }) => createTag(targetOrganizationId, input),
  });

  async function save(input: CreateTagRequest, targetOrganizationId: string) {
    const result = await createMutation.mutateAsync({ input, targetOrganizationId });
    if (!result.tag) throw new Error('Štítek s tímto názvem již existuje');

    if (targetOrganizationId) {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['tags'] }),
        queryClient.invalidateQueries({ queryKey: ['group-tags', userId] }),
        queryClient.invalidateQueries({ queryKey: ['organizations', targetOrganizationId] }),
      ]);
      return;
    }

    const tag: PersonalTagResponse = { ...result.tag, noteCount: 0 };
    await queryClient.cancelQueries({ queryKey: personalQueryKey });
    queryClient.setQueryData<{ items: PersonalTagResponse[] }>(personalQueryKey, (current) => ({
      items: [...(current?.items ?? []).filter(({ id }) => id !== tag.id), tag].sort((a, b) =>
        a.name.localeCompare(b.name, 'cs'),
      ),
    }));
    void queryClient.invalidateQueries({ queryKey: ['tags'] });
  }

  const isPending = organizationId
    ? groupTags.isPending || organization.isPending
    : personalTags.isPending;
  const isError = organizationId ? groupTags.isError : personalTags.isError;

  return (
    <main className="w-full min-w-0 space-y-6 p-6 md:p-8">
      <div className="space-y-1">
        <h1 className="font-heading text-foreground text-3xl font-bold tracking-tight">Štítky</h1>
        {organizationId && organization.data ? (
          <p className="text-muted-foreground text-sm">Skupina: {organization.data.name}</p>
        ) : null}
      </div>
      {canManage ? <CreateTagDialog organizationId={organizationId} onCreate={save} /> : null}
      {organizationId && organization.isError ? (
        <p role="alert" className="text-destructive text-sm">
          {organization.error.message || 'Skupinu se nepodařilo načíst.'}{' '}
          <Button variant="link" onClick={() => void organization.refetch()}>
            Zkusit znovu
          </Button>
        </p>
      ) : isPending ? (
        <div role="status" className="flex justify-center p-6">
          <Spinner />
          <span className="sr-only">Načítám štítky…</span>
        </div>
      ) : isError ? (
        <p role="alert" className="text-destructive text-sm">
          Štítky se nepodařilo načíst.{' '}
          <Button
            variant="link"
            onClick={() => {
              void (organizationId ? groupTags.refetch() : personalTags.refetch());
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
            <li key={JSON.stringify([tag.organizationId, tag.id])} className="min-w-0 space-y-2">
              <div className="border-border bg-card flex min-w-0 items-start gap-3 rounded-[10px] border p-4">
                <span
                  className="mt-1 size-4 shrink-0 rounded-full"
                  style={{ backgroundColor: tagColors[tag.color].hex }}
                  role="img"
                  aria-label={tagColors[tag.color].label}
                />
                <div className="min-w-0 flex-1 wrap-break-word">
                  <p className="font-semibold">{tag.name}</p>
                  {tag.description && (
                    <p className="text-muted-foreground text-sm">{tag.description}</p>
                  )}
                </div>
                {canManage ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Odstranit štítek ${tag.name}`}
                    className="text-destructive hover:bg-destructive/10 ml-auto"
                    onClick={() => (onDeleteTag ? onDeleteTag(tag) : setDeletingTag(tag))}
                  >
                    <Trash2 aria-hidden="true" />
                  </Button>
                ) : null}
              </div>
              {canManage ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="w-full"
                  aria-label={`Upravit štítek ${tag.name}`}
                  aria-haspopup="dialog"
                  onClick={() => setEditingTag(tag)}
                >
                  <Pencil aria-hidden="true" /> Upravit
                </Button>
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
        />
      ) : null}

      {deletingTag && canManage ? (
        <DeleteTagDialog
          key={JSON.stringify([deletingTag.organizationId, deletingTag.id])}
          tagId={deletingTag.id}
          tagName={deletingTag.name}
          noteCount={deletingTag.organizationId === null ? (deletingTag.noteCount ?? 0) : undefined}
          isPersonalTag={deletingTag.organizationId === null}
          organizationId={deletingTag.organizationId}
          canDelete={canManage}
          open
          onOpenChange={(open) => {
            if (!open) setDeletingTag(null);
          }}
        />
      ) : null}
    </main>
  );
}
