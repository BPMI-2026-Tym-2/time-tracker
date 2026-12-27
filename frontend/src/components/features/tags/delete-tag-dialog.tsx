'use client';

import { useState } from 'react';
import { Trash2, X } from 'lucide-react';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { toast } from '@/components/ui/toast';
import { useDeleteTag } from '@/hooks/use-delete-tag';
import { deletedTagErrorMessage, deleteTagErrorMessage } from '@/lib/api/tags';
import { authClient } from '@/lib/auth-client';

function formatActivityCountPhrase(rawCount: number) {
  const count = Math.max(0, Math.trunc(rawCount));
  const preposition =
    /^[2347]/.test(String(count)) ||
    count === 12 ||
    count === 13 ||
    count === 14 ||
    count === 17 ||
    (count >= 100 && count < 200)
      ? 'ze'
      : 'z';
  const noun = count === 1 ? 'aktivity' : 'aktivit';
  return { preposition, countLabel: `${count} ${noun}` };
}

export type DeleteTagDialogProps = {
  tagId: string;
  tagName: string;
  noteCount?: number;
  isPersonalTag: boolean;
  organizationId?: string | null;
  canDelete?: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDeleted?: () => void;
};

export function DeleteTagDialog({
  tagId,
  tagName,
  noteCount,
  isPersonalTag,
  organizationId = null,
  canDelete: canDeleteProp,
  open,
  onOpenChange,
  onDeleted,
}: DeleteTagDialogProps) {
  const { data: session } = authClient.useSession();
  const deleteMutation = useDeleteTag();
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const canDelete =
    Boolean(session?.user.id) && (canDeleteProp ?? isPersonalTag) && Boolean(tagId.trim());
  const { preposition, countLabel } = formatActivityCountPhrase(noteCount ?? 0);

  function handleOpenChange(nextOpen: boolean) {
    if (deleteMutation.isPending) return;
    if (!nextOpen) {
      setErrorMessage(null);
      deleteMutation.reset();
    }
    onOpenChange(nextOpen);
  }

  function handleConfirmDelete() {
    if (!canDelete || deleteMutation.isPending) return;
    setErrorMessage(null);

    deleteMutation.mutate(
      { tagId, organizationId },
      {
        onSuccess: () => {
          onOpenChange(false);
          toast.add({
            type: 'success',
            title: 'Štítek byl úspěšně odstraněn.',
          });
          onDeleted?.();
        },
        onError: (error) => {
          const message =
            error instanceof Error && error.message ? error.message : deleteTagErrorMessage;
          if (message === deletedTagErrorMessage) {
            onOpenChange(false);
            toast.add({
              type: 'error',
              title: deletedTagErrorMessage,
            });
            onDeleted?.();
            return;
          }
          setErrorMessage(message);
          toast.add({
            type: 'error',
            title: 'Odstranění štítku se nezdařilo.',
            description: message,
          });
        },
      },
    );
  }

  if (!canDelete) {
    return null;
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="font-figtree gap-0 overflow-hidden rounded-[10px] border border-[#ECDFCA] bg-white p-0 text-[#1C3123] shadow-xl sm:max-w-115"
      >
        <DialogHeader className="flex-row items-center justify-between border-b border-[#ECDFCA] bg-[#F9F7F1] px-6 py-4">
          <DialogTitle className="font-figtree text-xl leading-snug font-bold text-[#1C3123]">
            Odstranit štítek?
          </DialogTitle>
          <DialogClose
            render={
              <button
                type="button"
                aria-label="Zavřít"
                disabled={deleteMutation.isPending}
                className="inline-flex size-8 items-center justify-center rounded-[10px] text-[#1C3123] transition-colors hover:bg-[#ECDFCA]/70 focus-visible:ring-2 focus-visible:ring-[#50775D] focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50"
              />
            }
          >
            <X className="size-5" aria-hidden="true" />
          </DialogClose>
        </DialogHeader>

        <div className="space-y-4 bg-white px-6 py-5">
          <div className="flex items-start gap-4">
            <div
              className="flex size-12 shrink-0 items-center justify-center rounded-[10px] bg-[#BA3B37]/12 text-[#BA3B37]"
              aria-hidden="true"
            >
              <Trash2 className="size-6" />
            </div>

            <div className="min-w-0 space-y-1.5">
              <p className="text-base leading-snug text-[#1C3123]">
                {isPersonalTag ? (
                  <>
                    Štítek <span className="font-bold wrap-break-word">{tagName}</span> bude
                    odstraněn {preposition} <span className="font-bold">{countLabel}</span>.
                  </>
                ) : (
                  <>
                    Štítek <span className="font-bold wrap-break-word">{tagName}</span> bude
                    odstraněn ze skupiny a ze všech souvisejících aktivit.
                  </>
                )}
              </p>
              <DialogDescription className="text-sm leading-relaxed text-[#1C3123]/75">
                Samotné aktivity zůstanou zachovány. Tuto akci nelze vrátit zpět.
              </DialogDescription>
            </div>
          </div>

          {errorMessage ? (
            <p
              role="alert"
              className="rounded-[10px] border border-[#BA3B37]/30 bg-[#BA3B37]/10 px-3.5 py-2.5 text-sm font-medium text-[#BA3B37]"
            >
              {errorMessage}
            </p>
          ) : null}
        </div>

        <DialogFooter className="border-t border-[#ECDFCA] bg-white px-6 py-4 sm:flex-row sm:justify-end sm:gap-3">
          <DialogClose
            render={
              <button
                type="button"
                disabled={deleteMutation.isPending}
                className="inline-flex h-10 items-center justify-center rounded-[10px] border border-[#D8CBB5] bg-[#F9F7F1] px-5 text-sm font-semibold text-[#1C3123] transition-colors hover:bg-[#ECDFCA] focus-visible:ring-2 focus-visible:ring-[#50775D] focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50"
              />
            }
          >
            Zrušit
          </DialogClose>

          <button
            type="button"
            disabled={deleteMutation.isPending}
            onClick={handleConfirmDelete}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-[10px] bg-[#BA3B37] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#9E2F2C] focus-visible:ring-2 focus-visible:ring-[#BA3B37]/50 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-60"
          >
            <Trash2 className="size-4" aria-hidden="true" />
            {deleteMutation.isPending ? 'Odstraňuji…' : 'Odstranit'}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
