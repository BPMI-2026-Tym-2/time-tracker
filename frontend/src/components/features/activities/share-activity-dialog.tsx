'use client';

import { useId, useMemo, useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { UsersRound, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { toast } from '@/components/ui/toast';
import { useShareActivity } from '@/hooks/use-activities';
import { ActivityApiError } from '@/lib/api/activities';
import { fetchAllOrganizations } from '@/lib/api/organizations';

type ShareActivityDialogProps = {
  activityId: string;
  activityName: string;
  homeOrganizationId: string | null;
  sharedOrganizationIds: string[];
  recorderOrganizationId?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

type ConflictState = {
  alreadySharedIds: string[];
  remainingIds: string[];
};

export function ShareActivityDialog({
  activityId,
  activityName,
  homeOrganizationId,
  sharedOrganizationIds,
  recorderOrganizationId,
  open,
  onOpenChange,
}: ShareActivityDialogProps) {
  const id = useId();
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [message, setMessage] = useState('');
  const [error, setError] = useState<string>();
  const [conflict, setConflict] = useState<ConflictState>();
  const shareMutation = useShareActivity(recorderOrganizationId);

  const organizationsQuery = useQuery({
    queryKey: ['activity-share-organizations'],
    queryFn: fetchAllOrganizations,
    enabled: open,
    retry: false,
  });

  const alreadyRelated = useMemo(() => {
    const ids = new Set(sharedOrganizationIds);
    if (homeOrganizationId) ids.add(homeOrganizationId);
    return ids;
  }, [homeOrganizationId, sharedOrganizationIds]);

  const organizations = useMemo(() => organizationsQuery.data ?? [], [organizationsQuery.data]);
  const organizationNameById = useMemo(
    () => new Map(organizations.map((org) => [org.id, org.name])),
    [organizations],
  );
  const hasShareableOrganizations = organizations.some((org) => !alreadyRelated.has(org.id));

  function resetForm() {
    setSelectedIds([]);
    setMessage('');
    setError(undefined);
    setConflict(undefined);
  }

  function handleOpenChange(nextOpen: boolean) {
    if (!nextOpen && shareMutation.isPending) return;
    if (!nextOpen) resetForm();
    onOpenChange(nextOpen);
  }

  function toggleOrganization(orgId: string, checked: boolean) {
    setSelectedIds((prev) =>
      checked ? [...new Set([...prev, orgId])] : prev.filter((item) => item !== orgId),
    );
    setError(undefined);
    setConflict(undefined);
  }

  async function submitShare(targetIds: string[]) {
    if (targetIds.length === 0) {
      setError('Není vybrána žádná skupina.');
      return;
    }

    const trimmedMessage = message.trim();
    setError(undefined);
    setConflict(undefined);

    try {
      await shareMutation.mutateAsync({
        activityId,
        organizationIds: targetIds,
        message: trimmedMessage || undefined,
      });
      toast.add({
        type: 'success',
        title:
          targetIds.length === 1
            ? 'Aktivita byla nasdílena se skupinou.'
            : 'Aktivita byla nasdílena se skupinami.',
      });
      resetForm();
      onOpenChange(false);
    } catch (failure) {
      if (failure instanceof ActivityApiError && failure.statusCode === 409) {
        const alreadySharedIds = failure.details?.alreadySharedOrganizationIds ?? [];
        const conflictSet = new Set(alreadySharedIds);
        const remainingIds = targetIds.filter((item) => !conflictSet.has(item));
        setConflict({ alreadySharedIds, remainingIds });
        return;
      }
      setError(
        failure instanceof Error && failure.message
          ? failure.message
          : 'Aktivitu se nepodařilo sdílet.',
      );
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (shareMutation.isPending) return;
    void submitShare(selectedIds);
  }

  const conflictNames = conflict
    ? conflict.alreadySharedIds.map((orgId) => organizationNameById.get(orgId) ?? `ID ${orgId}`)
    : [];

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="max-h-[calc(100dvh-2rem)] gap-5 overflow-y-auto overscroll-contain rounded-2xl p-6 sm:max-w-120"
      >
        <DialogHeader className="gap-1 pr-10">
          <DialogTitle className="flex items-center gap-2 text-lg leading-tight font-semibold">
            <UsersRound aria-hidden="true" className="size-5 shrink-0" />
            Sdílet aktivitu
          </DialogTitle>
          <DialogDescription className="wrap-break-word">
            Vyberte skupiny, se kterými chcete sdílet aktivitu „{activityName}“.
          </DialogDescription>
        </DialogHeader>

        <DialogClose
          render={
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              disabled={shareMutation.isPending}
              aria-label="Zavřít dialog sdílení"
              className="absolute top-4 right-4"
            />
          }
        >
          <X aria-hidden="true" />
        </DialogClose>

        <form onSubmit={handleSubmit} className="grid gap-4">
          <fieldset disabled={shareMutation.isPending} className="grid gap-4">
            <div className="space-y-2">
              <span className="text-sm font-medium">Skupiny</span>
              {organizationsQuery.isPending ? (
                <p role="status" className="text-muted-foreground flex items-center gap-2 text-sm">
                  <Spinner />
                  Načítám skupiny…
                </p>
              ) : organizationsQuery.isError ? (
                <div role="alert" className="space-y-2 text-sm">
                  <p className="text-destructive">
                    {organizationsQuery.error.message || 'Skupiny se nepodařilo načíst.'}
                  </p>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void organizationsQuery.refetch()}
                  >
                    Zkusit znovu
                  </Button>
                </div>
              ) : organizations.length === 0 ? (
                <p className="text-muted-foreground text-sm">
                  Nejste členem žádné skupiny, se kterou by šlo aktivitu sdílet.
                </p>
              ) : (
                <ul className="border-border max-h-56 divide-y overflow-y-auto rounded-xl border">
                  {organizations.map((org) => {
                    const isHome = org.id === homeOrganizationId;
                    const isAlreadyShared = !isHome && alreadyRelated.has(org.id);
                    const isDisabled = isHome || isAlreadyShared;
                    return (
                      <li key={org.id}>
                        <label
                          className={
                            isDisabled
                              ? 'text-muted-foreground flex cursor-not-allowed items-center justify-between gap-3 px-3 py-2.5 text-sm'
                              : 'hover:bg-muted flex cursor-pointer items-center justify-between gap-3 px-3 py-2.5 text-sm'
                          }
                        >
                          <span className="flex min-w-0 items-center gap-2.5">
                            <Checkbox
                              checked={isDisabled || selectedIds.includes(org.id)}
                              disabled={isDisabled || shareMutation.isPending}
                              onCheckedChange={(checked) =>
                                toggleOrganization(org.id, Boolean(checked))
                              }
                            />
                            <span className="truncate">{org.name}</span>
                          </span>
                          {isHome ? (
                            <span className="bg-muted shrink-0 rounded-full px-2 py-0.5 text-xs">
                              Domovská skupina
                            </span>
                          ) : isAlreadyShared ? (
                            <span className="bg-muted shrink-0 rounded-full px-2 py-0.5 text-xs">
                              Již sdíleno
                            </span>
                          ) : null}
                        </label>
                      </li>
                    );
                  })}
                </ul>
              )}
              {!organizationsQuery.isPending &&
              !organizationsQuery.isError &&
              organizations.length > 0 &&
              !hasShareableOrganizations ? (
                <p className="text-muted-foreground text-sm">
                  Aktivita je již dostupná ve všech vašich skupinách.
                </p>
              ) : null}
            </div>

            <div className="space-y-2">
              <Label htmlFor={`${id}-message`}>
                Zpráva pro členy skupiny{' '}
                <span className="text-muted-foreground font-normal">(volitelné)</span>
              </Label>
              <Textarea
                id={`${id}-message`}
                name="message"
                value={message}
                maxLength={2000}
                autoComplete="off"
                placeholder="Krátký komentář ke sdílené aktivitě…"
                disabled={shareMutation.isPending || !hasShareableOrganizations}
                onChange={(event) => setMessage(event.currentTarget.value)}
                className="min-h-20 resize-y rounded-lg"
              />
            </div>
          </fieldset>

          {conflict ? (
            <div
              role="alert"
              className="space-y-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-950"
            >
              <p>
                Aktivita je již sdílena se skupinou:{' '}
                <span className="font-medium">{conflictNames.join(', ')}</span>.
              </p>
              {conflict.remainingIds.length > 0 ? (
                <Button
                  type="button"
                  size="sm"
                  disabled={shareMutation.isPending}
                  onClick={() => void submitShare(conflict.remainingIds)}
                >
                  Pokračovat se zbývajícími skupinami
                </Button>
              ) : null}
            </div>
          ) : null}

          {error ? (
            <p role="alert" className="text-destructive text-sm font-medium">
              {error}
            </p>
          ) : null}

          <div className="flex flex-wrap justify-end gap-2 pt-1">
            <DialogClose
              render={
                <Button type="button" variant="outline" disabled={shareMutation.isPending}>
                  Zrušit
                </Button>
              }
            />
            <Button
              type="submit"
              disabled={
                shareMutation.isPending ||
                organizationsQuery.isPending ||
                organizationsQuery.isError ||
                !hasShareableOrganizations
              }
            >
              {shareMutation.isPending ? 'Sdílím…' : 'Sdílet'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
