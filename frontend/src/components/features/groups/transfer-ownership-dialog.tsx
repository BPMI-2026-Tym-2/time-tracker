'use client';

import { useState } from 'react';
import { ArrowLeftRight, TriangleAlert, X } from 'lucide-react';
import type { OrganizationMemberResponse } from '@time-tracker/shared';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { toast } from '@/components/ui/toast';
import { useTransferOrganizationOwnership } from '@/hooks/use-transfer-organization-ownership';
import { ApiError, fetchOrganizationMembers } from '@/lib/api/organizations';
import { authClient } from '@/lib/auth-client';

type SelectedMember = Pick<OrganizationMemberResponse, 'id' | 'name' | 'surname'>;

const pageSize = 100;

type TransferOwnershipDialogProps = {
  groupId: string;
  groupName: string;
};

function getTransferErrorMessage(error: ApiError): string {
  if (error.statusCode === 400) {
    return error.message || 'Předání vlastnictví se nepodařilo. Zkontrolujte vybraného člena.';
  }
  if (error.statusCode === 401) {
    return 'Vaše přihlášení vypršelo. Přihlaste se a zkuste předání znovu.';
  }
  if (error.statusCode === 403) {
    return 'Předat vlastnictví může pouze aktuální vlastník skupiny.';
  }
  if (error.statusCode === 404) {
    return 'Vybraný člen už ve skupině není. Načtěte seznam znovu a vyberte jiného člena.';
  }
  return error.message || 'Vlastnictví skupiny se nepodařilo předat. Zkuste to znovu.';
}

export function TransferOwnershipDialog({ groupId, groupName }: TransferOwnershipDialogProps) {
  const session = authClient.useSession();
  const userId = session.data?.user.id;
  const [isOpen, setIsOpen] = useState(false);
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const [selectedMember, setSelectedMember] = useState<SelectedMember | null>(null);
  const [selectionError, setSelectionError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const transferMutation = useTransferOrganizationOwnership(groupId);
  const membersQuery = useQuery({
    queryKey: ['organizations', groupId, 'ownership-transfer-members', userId, page],
    queryFn: ({ signal }) =>
      fetchOrganizationMembers(
        groupId,
        {
          role: 'member',
          sort: 'newest',
          page,
          pageSize,
        },
        signal,
      ),
    enabled: isOpen && Boolean(userId),
    retry: false,
  });

  const total = membersQuery.data?.pageInfo.total ?? 0;
  const lastPage = Math.max(1, Math.ceil(total / pageSize));
  const selectedMemberName = selectedMember
    ? `${selectedMember.name} ${selectedMember.surname}`.trim()
    : '';
  const transferError = transferMutation.error
    ? getTransferErrorMessage(transferMutation.error)
    : null;

  function handleOpenChange(open: boolean) {
    if (transferMutation.isPending) return;
    setIsOpen(open);
    if (open) {
      transferMutation.reset();
    } else {
      setIsConfirmOpen(false);
      setSelectedMember(null);
      setSelectionError(null);
      setPage(1);
      transferMutation.reset();
    }
  }

  function handleFormSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedMember) {
      setSelectionError('Vyberte člena, kterému chcete předat vlastnictví.');
      return;
    }
    setSelectionError(null);
    transferMutation.reset();
    setIsConfirmOpen(true);
  }

  function handleConfirmTransfer() {
    if (!selectedMember || transferMutation.isPending) return;

    transferMutation.mutate(selectedMember.id, {
      onSuccess: () => {
        setIsConfirmOpen(false);
        setIsOpen(false);
        setSelectedMember(null);
        setSelectionError(null);
        setPage(1);
        toast.add({
          type: 'success',
          title: 'Vlastnictví skupiny bylo předáno.',
          description: `${selectedMemberName} je novým vlastníkem skupiny ${groupName}.`,
        });
      },
    });
  }

  function handleBackToSelection() {
    if (transferMutation.isPending) return;
    setIsConfirmOpen(false);
    transferMutation.reset();
  }

  function handleReloadMembers() {
    setIsConfirmOpen(false);
    setSelectedMember(null);
    setSelectionError(null);
    void membersQuery.refetch();
  }

  return (
    <Dialog open={isOpen} onOpenChange={handleOpenChange}>
      <DialogTrigger
        render={
          <Button type="button" variant="outline">
            Předat vlastnictví
          </Button>
        }
      />
      <DialogContent
        showCloseButton={false}
        className="max-h-[calc(100dvh-2rem)] gap-5 overflow-y-auto sm:max-w-md"
      >
        <DialogClose
          aria-label="Zavřít"
          disabled={transferMutation.isPending}
          className="absolute top-4 right-4 inline-flex size-8 items-center justify-center rounded-full border border-black bg-transparent text-black transition-colors hover:bg-neutral-200 focus-visible:ring-2 focus-visible:ring-black focus-visible:outline-none active:bg-neutral-300 disabled:pointer-events-none disabled:opacity-50"
        >
          <X className="size-4" aria-hidden="true" />
        </DialogClose>
        {isConfirmOpen ? (
          <>
            <DialogHeader className="items-center text-center">
              <span
                aria-hidden="true"
                className="bg-muted inline-flex size-12 items-center justify-center rounded-full"
              >
                <TriangleAlert className="size-6" />
              </span>
              <DialogTitle className="text-xl font-bold">Opravdu předat?</DialogTitle>
              <DialogDescription>
                {selectedMemberName} se stane vlastníkem skupiny {groupName} a vy se stanete běžným
                členem. Tuto akci nelze vrátit zpět.
              </DialogDescription>
            </DialogHeader>

            {transferMutation.error ? (
              <div className="space-y-2">
                <p className="text-destructive text-sm" role="alert">
                  {transferError || 'Vlastnictví skupiny se nepodařilo předat. Zkuste to znovu.'}
                </p>
                {transferMutation.error instanceof ApiError &&
                transferMutation.error.statusCode === 404 ? (
                  <Button type="button" variant="outline" onClick={handleReloadMembers}>
                    Načíst seznam členů znovu
                  </Button>
                ) : null}
              </div>
            ) : null}

            <DialogFooter className="flex-row justify-center gap-3 sm:justify-center">
              <Button
                type="button"
                variant="outline"
                disabled={transferMutation.isPending}
                onClick={handleBackToSelection}
              >
                Zpět
              </Button>
              <Button
                type="button"
                disabled={transferMutation.isPending || !selectedMember}
                onClick={handleConfirmTransfer}
              >
                {transferMutation.isPending ? 'Předávám…' : 'Potvrdit'}
              </Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <DialogHeader className="items-center text-center">
              <span
                aria-hidden="true"
                className="bg-muted inline-flex size-12 items-center justify-center rounded-full"
              >
                <ArrowLeftRight className="size-6" />
              </span>
              <DialogTitle className="text-xl font-bold">Předat vlastnictví?</DialogTitle>
              <DialogDescription>
                Vyberte člena, který se stane novým vlastníkem skupiny. Vy se stanete běžným členem.
              </DialogDescription>
            </DialogHeader>

            <form className="space-y-4" onSubmit={handleFormSubmit} noValidate>
              <div className="space-y-1.5">
                <label htmlFor={`transfer-group-${groupId}`} className="text-sm font-medium">
                  Skupina
                </label>
                <Input id={`transfer-group-${groupId}`} value={groupName} readOnly />
              </div>

              {session.isPending || (isOpen && userId && membersQuery.isPending) ? (
                <div
                  className="text-muted-foreground flex min-h-20 items-center justify-center text-sm"
                  role="status"
                >
                  Načítám členy skupiny…
                </div>
              ) : !userId ? (
                <p className="text-destructive text-sm" role="alert">
                  Pro předání vlastnictví se přihlaste.
                </p>
              ) : membersQuery.isError ? (
                <div className="space-y-2" role="alert">
                  <p className="text-destructive text-sm">
                    Seznam členů se nepodařilo načíst. {membersQuery.error.message}
                  </p>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => void membersQuery.refetch()}
                  >
                    Zkusit znovu
                  </Button>
                </div>
              ) : (
                <>
                  <fieldset
                    className="space-y-2"
                    aria-describedby={
                      selectionError ? `transfer-selection-error-${groupId}` : undefined
                    }
                  >
                    <legend className="text-sm font-medium">Nový vlastník</legend>
                    <div className="border-border max-h-56 overflow-y-auto rounded-lg border">
                      {membersQuery.data?.items.map((member) => {
                        const memberName = `${member.name} ${member.surname}`.trim();
                        return (
                          <label
                            key={member.id}
                            className="border-border hover:bg-muted/60 flex cursor-pointer items-center gap-3 border-b px-3 py-2.5 last:border-b-0"
                          >
                            <input
                              type="radio"
                              name={`transfer-member-${groupId}`}
                              value={member.id}
                              checked={selectedMember?.id === member.id}
                              aria-describedby={
                                selectionError ? `transfer-selection-error-${groupId}` : undefined
                              }
                              required
                              className="accent-primary size-4 shrink-0"
                              onChange={() => {
                                setSelectedMember({
                                  id: member.id,
                                  name: member.name,
                                  surname: member.surname,
                                });
                                setSelectionError(null);
                              }}
                            />
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-sm font-medium">
                                {memberName}
                              </span>
                              {member.email ? (
                                <span className="text-muted-foreground block truncate text-xs">
                                  {member.email}
                                </span>
                              ) : null}
                            </span>
                          </label>
                        );
                      })}
                      {!membersQuery.data?.items.length ? (
                        <p className="text-muted-foreground px-3 py-5 text-center text-sm">
                          Skupina nemá žádné členy, kterým lze vlastnictví předat.
                        </p>
                      ) : null}
                    </div>
                  </fieldset>

                  {selectionError ? (
                    <p
                      id={`transfer-selection-error-${groupId}`}
                      className="text-destructive text-sm"
                      role="alert"
                    >
                      {selectionError}
                    </p>
                  ) : null}

                  {selectedMember ? (
                    <p className="text-muted-foreground text-sm" aria-live="polite">
                      Vybrán:{' '}
                      <span className="text-foreground font-medium">{selectedMemberName}</span>
                    </p>
                  ) : null}

                  {lastPage > 1 ? (
                    <div className="flex items-center justify-between gap-3 text-sm">
                      <span aria-live="polite">
                        Stránka {Math.min(page, lastPage)} z {lastPage} ({total} členů)
                      </span>
                      <div className="flex gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={page <= 1 || membersQuery.isFetching}
                          onClick={() => setPage((current) => current - 1)}
                        >
                          Předchozí
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={page >= lastPage || membersQuery.isFetching}
                          onClick={() => setPage((current) => current + 1)}
                        >
                          Další
                        </Button>
                      </div>
                    </div>
                  ) : null}
                </>
              )}

              <DialogFooter className="flex-row justify-center gap-3 sm:justify-center">
                <Button
                  type="button"
                  variant="outline"
                  className="min-w-24"
                  disabled={transferMutation.isPending}
                  onClick={() => handleOpenChange(false)}
                >
                  Zrušit
                </Button>
                <Button
                  type="submit"
                  className="min-w-40"
                  disabled={
                    transferMutation.isPending ||
                    session.isPending ||
                    !userId ||
                    membersQuery.isPending ||
                    membersQuery.isError
                  }
                >
                  {transferMutation.isPending ? 'Předávám…' : 'Předat vlastnictví'}
                </Button>
              </DialogFooter>
            </form>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
