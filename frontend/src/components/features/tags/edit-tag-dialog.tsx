'use client';

import { useId, useRef, useState, type FormEvent } from 'react';
import { Check, Lock, Tag, Trash2, UserRound, Users, X } from 'lucide-react';
import { tagSchema, type TagResponse } from '@time-tracker/shared';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useUpdateTag } from '@/hooks/use-update-tag';
import {
  duplicateTagNameMessage,
  updateTagErrorMessage,
  type PersonalTagResponse,
} from '@/lib/api/tags';
import { cn } from '@/lib/utils';
import { DeleteTagDialog } from './delete-tag-dialog';
import { TagAssignedCategories } from './tag-assigned-categories';
import { tagColors } from './tag-colors';

type GroupTagResponse = ReturnType<typeof tagSchema.groupListResponse.parse>['items'][number];
export type EditableTag =
  | GroupTagResponse
  | ((TagResponse | PersonalTagResponse) & {
      noteCount?: number;
      organizationId: null;
      organizationName: null;
    });

export function EditTagDialog({
  tag,
  userId,
  onClose,
  onDelete,
}: {
  tag: EditableTag;
  userId: string;
  onClose: () => void;
  onDelete?: (tag: EditableTag) => void;
}) {
  const id = useId();
  const nameInput = useRef<HTMLInputElement>(null);
  const [color, setColor] = useState(tag.color);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [error, setError] = useState<{ message: string; field?: PropertyKey }>();
  const mutation = useUpdateTag(tag.id, tag.organizationId);
  const saving = mutation.isPending;
  const isPersonalTag = tag.organizationId === null;
  const scopeLabel = tag.organizationName ?? 'Osobní';
  const ScopeIcon = isPersonalTag ? UserRound : Users;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;

    const fields = new FormData(event.currentTarget);
    const parsed = tagSchema.updateRequest.safeParse({
      name: fields.get('name'),
      description: fields.get('description'),
      color: fields.get('color'),
    });

    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      setError({ field: issue.path[0], message: issue.message });
      if (issue.path[0] === 'name') nameInput.current?.focus();
      return;
    }

    setError(undefined);
    try {
      await mutation.mutateAsync(parsed.data);
      onClose();
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : updateTagErrorMessage;
      const isDuplicate = message === duplicateTagNameMessage;
      setError({ message, field: isDuplicate ? 'name' : undefined });
      if (isDuplicate) nameInput.current?.focus();
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !saving && !deleteOpen) onClose();
      }}
    >
      <DialogContent
        initialFocus={nameInput}
        showCloseButton={false}
        className="font-figtree max-h-[calc(100dvh-2rem)] gap-5 overflow-y-auto rounded-[10px] border border-[#ECDFCA] bg-white p-6 text-[#1C3123] shadow-xl sm:max-w-[500px]"
      >
        <DialogHeader className="gap-1 pr-10">
          <DialogTitle className="font-figtree flex items-center gap-3 text-2xl leading-tight font-bold text-[#1C3123]">
            <Tag aria-hidden="true" className="size-6 shrink-0 text-[#1C3123]" />
            Upravit štítek
          </DialogTitle>
          <DialogDescription className="text-sm text-[#1C3123]/70">
            Upravte údaje vybraného štítku.
          </DialogDescription>
        </DialogHeader>

        <DialogClose
          render={
            <button
              type="button"
              aria-label="Zavřít"
              disabled={saving}
              className="absolute top-5 right-5 inline-flex size-8 items-center justify-center rounded-[10px] text-[#1C3123] transition-colors hover:bg-[#ECDFCA]/70 focus-visible:ring-2 focus-visible:ring-[#50775D] focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50"
            />
          }
        >
          <X className="size-5" aria-hidden="true" />
        </DialogClose>

        <form
          noValidate
          onSubmit={(event) => void handleSubmit(event)}
          onChange={() => setError(undefined)}
          className="space-y-4"
        >
          <fieldset disabled={saving} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor={`${id}-name`} className="text-sm font-semibold text-[#1C3123]">
                Název štítku{' '}
                <span aria-hidden="true" className="text-[#BA3B37]">
                  *
                </span>
              </Label>
              <Input
                id={`${id}-name`}
                ref={nameInput}
                name="name"
                defaultValue={tag.name}
                required
                maxLength={200}
                aria-invalid={error?.field === 'name'}
                className="h-11 rounded-[10px] border-[#D8CBB5] bg-white px-3.5 text-[#1C3123] focus-visible:border-[#50775D] focus-visible:ring-[#50775D]/30"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor={`${id}-description`} className="text-sm font-semibold text-[#1C3123]">
                Popis štítku
              </Label>
              <Textarea
                id={`${id}-description`}
                name="description"
                defaultValue={tag.description ?? ''}
                aria-invalid={error?.field === 'description'}
                maxLength={2000}
                placeholder="Např. pracovní schůzky, úkoly pro klienty, …"
                className="min-h-20 rounded-[10px] border-[#D8CBB5] bg-white px-3.5 py-2.5 text-[#1C3123] focus-visible:border-[#50775D] focus-visible:ring-[#50775D]/30"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor={`${id}-group`} className="text-sm font-semibold text-[#1C3123]">
                Skupina
              </Label>
              <div className="relative">
                <ScopeIcon
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-[#1C3123]/60"
                />
                <input
                  id={`${id}-group`}
                  type="text"
                  readOnly
                  value={scopeLabel}
                  aria-describedby={`${id}-group-hint`}
                  className="h-11 w-full cursor-default rounded-[10px] border border-[#ECDFCA] bg-[#F9F7F1] pr-10 pl-10 text-sm font-medium text-[#1C3123]/80 outline-none"
                />
                <Lock
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1/2 right-3.5 size-4 -translate-y-1/2 text-[#1C3123]/50"
                />
              </div>
              <p id={`${id}-group-hint`} className="text-xs text-[#1C3123]/65">
                Skupinu štítku nelze změnit.
              </p>
            </div>

            <TagAssignedCategories
              userId={userId}
              organizationId={tag.organizationId}
              tagId={tag.id}
            />

            <fieldset>
              <legend className="mb-2.5 text-sm font-semibold text-[#1C3123]">Barva štítku</legend>
              <div className="flex flex-wrap gap-3">
                {(
                  Object.entries(tagColors) as [
                    TagResponse['color'],
                    { label: string; hex: string },
                  ][]
                ).map(([colorKey, { label, hex }]) => {
                  const isSelected = color === colorKey;
                  return (
                    <label key={colorKey} title={label} className="relative cursor-pointer">
                      <input
                        type="radio"
                        name="color"
                        value={colorKey}
                        checked={isSelected}
                        onChange={() => setColor(colorKey)}
                        aria-label={label}
                        className="peer sr-only"
                      />
                      <span
                        style={{ backgroundColor: hex }}
                        className="flex size-10 items-center justify-center rounded-full transition-transform peer-checked:outline-3 peer-checked:outline-offset-2 peer-checked:outline-[#1C3123] peer-focus-visible:ring-3 peer-focus-visible:ring-[#50775D]/50"
                      >
                        {isSelected ? (
                          <Check aria-hidden="true" className="size-5 text-white" />
                        ) : null}
                      </span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
          </fieldset>

          {error ? (
            <p
              role="alert"
              className="rounded-[10px] border border-[#BA3B37]/30 bg-[#BA3B37]/10 px-3.5 py-2.5 text-sm font-medium text-[#BA3B37]"
            >
              {error.message}
            </p>
          ) : null}

          <div
            className={cn(
              'flex flex-wrap items-center gap-3 pt-2',
              isPersonalTag ? 'justify-between' : 'justify-end',
            )}
          >
            {isPersonalTag ? (
              <button
                type="button"
                aria-haspopup={onDelete ? undefined : 'dialog'}
                disabled={saving}
                onClick={() => {
                  if (onDelete) {
                    onDelete(tag);
                  } else {
                    setDeleteOpen(true);
                  }
                }}
                className="inline-flex h-11 items-center justify-center gap-2 rounded-[10px] bg-[#BA3B37] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#9E2F2C] focus-visible:ring-2 focus-visible:ring-[#BA3B37]/50 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-60"
              >
                <Trash2 className="size-4" aria-hidden="true" />
                Odstranit
              </button>
            ) : null}

            <div className="flex flex-wrap items-center gap-2.5">
              <DialogClose
                render={
                  <button
                    type="button"
                    disabled={saving}
                    className="inline-flex h-11 items-center justify-center rounded-[10px] border border-[#D8CBB5] bg-[#F9F7F1] px-5 text-sm font-semibold text-[#1C3123] transition-colors hover:bg-[#ECDFCA] focus-visible:ring-2 focus-visible:ring-[#50775D] focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50"
                  />
                }
              >
                Zrušit
              </DialogClose>

              <button
                type="submit"
                disabled={saving}
                className="inline-flex h-11 items-center justify-center rounded-[10px] bg-[#1C3123] px-6 text-sm font-semibold text-white transition-colors hover:bg-[#2A4733] focus-visible:ring-2 focus-visible:ring-[#50775D] focus-visible:outline-none disabled:pointer-events-none disabled:opacity-60"
              >
                {saving ? 'Ukládám…' : 'Uložit změny'}
              </button>
            </div>
          </div>
        </form>
      </DialogContent>
      {isPersonalTag && !onDelete ? (
        <DeleteTagDialog
          tagId={tag.id}
          tagName={tag.name}
          noteCount={tag.noteCount ?? 0}
          isPersonalTag={isPersonalTag}
          open={deleteOpen}
          onOpenChange={setDeleteOpen}
          onDeleted={onClose}
        />
      ) : null}
    </Dialog>
  );
}
