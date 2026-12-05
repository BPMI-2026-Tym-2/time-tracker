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
import { useDeleteActivity } from '@/hooks/use-activities';
import { authClient } from '@/lib/auth-client';
import { cn } from '@/lib/utils';

export type DeleteOwnActivityDialogProps = {
  activityId: string;
  isOwner: boolean;
  organizationId?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDeleted?: () => void;
};

export function DeleteOwnActivityDialog({
  activityId,
  isOwner,
  organizationId,
  open,
  onOpenChange,
  onDeleted,
}: DeleteOwnActivityDialogProps) {
  const { data: session } = authClient.useSession();
  const deleteMutation = useDeleteActivity(organizationId);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const canDelete = Boolean(session?.user.id) && isOwner && Boolean(activityId.trim());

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

    deleteMutation.mutate(activityId, {
      onSuccess: () => {
        onOpenChange(false);
        toast.add({
          type: 'success',
          title: 'Aktivita byla úspěšně odstraněna.',
        });
        onDeleted?.();
      },
      onError: (error) => {
        const message =
          error instanceof Error && error.message
            ? error.message
            : 'Aktivitu se nepodařilo odstranit. Zkuste to prosím znovu.';
        setErrorMessage(message);
        toast.add({
          type: 'error',
          title: 'Odstranění aktivity se nezdařilo.',
          description: message,
        });
      },
    });
  }

  if (!canDelete) {
    return null;
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="font-figtree gap-0 overflow-hidden rounded-[10px] border border-[#ECDFCA] bg-white p-0 text-[#1C3123] shadow-xl sm:max-w-[460px]"
      >
        <DialogHeader className="flex-row items-center justify-between border-b border-[#ECDFCA] bg-[#F9F7F1] px-6 py-4">
          <DialogTitle className="font-figtree text-xl leading-snug font-bold text-[#1C3123]">
            Odstranit aktivitu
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

            <div className="space-y-1">
              <p className="text-base leading-snug font-semibold text-[#1C3123]">
                Opravdu chcete tuto aktivitu smazat?
              </p>
              <DialogDescription className="text-sm leading-relaxed text-[#1C3123]/75">
                Tuto akci nelze vrátit zpět.
              </DialogDescription>
            </div>
          </div>

          {errorMessage ? (
            <p
              role="alert"
              className="rounded-[10px] border border-[#BA3B37]/30 bg-[#BA3B37]/10 px-3 py-2 text-sm text-[#BA3B37]"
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
            {deleteMutation.isPending ? 'Odstraňuji…' : 'Smazat aktivitu'}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export type DeleteOwnActivityButtonProps = {
  activityId: string;
  isOwner: boolean;
  organizationId?: string;
  onDeleted?: () => void;
  className?: string;
};

export function DeleteOwnActivityButton({
  activityId,
  isOwner,
  organizationId,
  onDeleted,
  className,
}: DeleteOwnActivityButtonProps) {
  const { data: session } = authClient.useSession();
  const [open, setOpen] = useState(false);

  if (!session?.user.id || !isOwner || !activityId.trim()) {
    return null;
  }

  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        className={cn(
          'font-figtree inline-flex w-full items-center gap-2 rounded-[10px] px-3 py-2 text-left text-sm font-medium text-[#BA3B37] transition-colors hover:bg-[#BA3B37]/10 focus-visible:ring-2 focus-visible:ring-[#BA3B37]/40 focus-visible:outline-none',
          className,
        )}
      >
        <Trash2 className="size-4 shrink-0" aria-hidden="true" />
        Odstranit
      </button>

      <DeleteOwnActivityDialog
        activityId={activityId}
        isOwner={isOwner}
        organizationId={organizationId}
        open={open}
        onOpenChange={setOpen}
        onDeleted={onDeleted}
      />
    </>
  );
}

export default DeleteOwnActivityButton;
