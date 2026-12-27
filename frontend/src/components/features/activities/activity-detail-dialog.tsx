'use client';

import {
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from 'react';
import { useQuery } from '@tanstack/react-query';
import { addDays, differenceInCalendarDays, format } from 'date-fns';
import { CalendarDays, Clock3, MoreVertical, Tag, UsersRound, X } from 'lucide-react';
import type { ActivityResponse, UpdateActivityRequest } from '@time-tracker/shared';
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { useActivityDetail, useUpdateActivity } from '@/hooks/use-activities';
import { listCategories } from '@/lib/api/categories';
import { fetchAllOrganizations } from '@/lib/api/organizations';
import { listTags } from '@/lib/api/tags';
import { CategoryColorDot } from '@/components/features/categories/category-color-dot';
import { DeleteOwnActivityDialog } from './delete-own-activity-button';
import { ShareActivityDialog } from './share-activity-dialog';

type ActivityDetailDialogProps = {
  activity: ActivityResponse;
  userId: string;
  organizationId?: string;
  onClose: () => void;
};

type ActivityDraft = {
  name: string;
  description: string;
  date: string;
  startedAt: string;
  endedAt: string;
  categoryIds: string[];
  tagIds: string[];
};

type SelectionOption = { id: string; label: string };

function activityDraft(activity: ActivityResponse): ActivityDraft {
  return {
    name: activity.name,
    description: activity.description ?? '',
    date: format(activity.startedAt, 'yyyy-MM-dd'),
    startedAt: format(activity.startedAt, 'HH:mm'),
    endedAt: format(activity.endedAt, 'HH:mm'),
    categoryIds: activity.categoryIds,
    tagIds: activity.tagIds,
  };
}

function parseLocalDateTime(date: string, time: string): Date | undefined {
  if (!date || !time) return undefined;
  const result = new Date(`${date}T${time}:00`);
  if (
    !Number.isFinite(result.getTime()) ||
    format(result, "yyyy-MM-dd'T'HH:mm") !== `${date}T${time}`
  ) {
    return undefined;
  }
  return result;
}

function getErrorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

function sameIds(a: string[], b: string[]) {
  return a.length === b.length && a.every((id, index) => id === b[index]);
}

function ActivityMultiSelect({
  label,
  icon,
  options,
  selectedIds,
  selectedLabels,
  disabled,
  onSelectionChange,
  onClose,
}: {
  label: string;
  icon: ReactNode;
  options: SelectionOption[];
  selectedIds: string[];
  selectedLabels: string[];
  disabled: boolean;
  onSelectionChange: (ids: string[]) => void;
  onClose: () => void;
}) {
  const [open, setOpen] = useState(false);
  const selected = new Set(selectedIds);
  const optionIds = new Set(options.map(({ id }) => id));
  const mergedOptions = [
    ...options,
    ...selectedIds
      .filter((id) => !optionIds.has(id))
      .map((id) => ({ id, label: `Neznámá položka (${id})` })),
  ];
  const orderedOptions = [...mergedOptions].sort(
    (a, b) => Number(selected.has(b.id)) - Number(selected.has(a.id)),
  );

  return (
    <Popover
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen);
        if (!nextOpen) onClose();
      }}
    >
      <PopoverTrigger
        render={
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={disabled}
            className="h-auto min-h-9 max-w-full justify-start gap-2 rounded-xl px-2.5 py-1.5"
          />
        }
      >
        {icon}
        <span className="truncate">
          {selectedLabels.length ? selectedLabels.join(', ') : label}
        </span>
      </PopoverTrigger>
      <PopoverContent align="start" className="max-h-72 overflow-y-auto">
        <PopoverTitle>{label}</PopoverTitle>
        {mergedOptions.length ? (
          <ul className="grid gap-1">
            {orderedOptions.map((option) => (
              <li key={option.id}>
                <label className="hover:bg-muted flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5">
                  <Checkbox
                    checked={selectedIds.includes(option.id)}
                    disabled={disabled}
                    onCheckedChange={(checked) =>
                      onSelectionChange(
                        checked
                          ? [...new Set([...selectedIds, option.id])]
                          : selectedIds.filter((id) => id !== option.id),
                      )
                    }
                  />
                  <span className="min-w-0 truncate">{option.label}</span>
                </label>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground text-sm">Nejsou dostupné žádné položky.</p>
        )}
      </PopoverContent>
    </Popover>
  );
}

export function ActivityDetailDialog({
  activity,
  userId,
  organizationId,
  onClose,
}: ActivityDetailDialogProps) {
  const nameInput = useRef<HTMLInputElement>(null);
  const [draftOverride, setDraftOverride] = useState<ActivityDraft>();
  const [warningMessage, setWarningMessage] = useState<string>();
  const [errorMessage, setErrorMessage] = useState<string>();
  const [shareOpen, setShareOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const detailQuery = useActivityDetail(activity.id, userId, organizationId);
  const updateMutation = useUpdateActivity(userId, organizationId);
  const activityDetail = detailQuery.data;
  const activityScopeId = activityDetail ? activityDetail.organizationId : (organizationId ?? null);
  const currentActivity: ActivityResponse = activityDetail ?? activity;
  const draft = draftOverride ?? activityDraft(currentActivity);
  const setDraft: Dispatch<SetStateAction<ActivityDraft>> = (update) => {
    setDraftOverride((previous) =>
      typeof update === 'function' ? update(previous ?? activityDraft(currentActivity)) : update,
    );
  };
  const isAuthor = Boolean(activityDetail);
  const canEdit = isAuthor;

  const categoriesQuery = useQuery({
    queryKey: ['categories', userId],
    queryFn: ({ signal }) => listCategories(signal),
    retry: false,
  });
  const tagsQuery = useQuery({
    queryKey: ['tags', activityScopeId],
    queryFn: ({ signal }) => listTags(activityScopeId ?? '', signal),
    retry: false,
  });
  const organizationsQuery = useQuery({
    queryKey: ['activity-detail-organizations'],
    queryFn: fetchAllOrganizations,
    enabled: Boolean(
      activityDetail?.organizationId || activityDetail?.sharedOrganizationIds.length,
    ),
    retry: false,
  });

  const categoryOptions = useMemo(
    () =>
      (categoriesQuery.data?.items ?? [])
        .filter((category) => category.organizationId === activityScopeId)
        .map((category) => ({
          id: category.id,
          label: category.organizationName
            ? `${category.name} · ${category.organizationName}`
            : category.name,
          color: category.color,
        })),
    [activityScopeId, categoriesQuery.data],
  );
  const tagOptions = useMemo(() => {
    return (tagsQuery.data?.items ?? []).map((tag) => ({
      id: tag.id,
      label: tag.name,
    }));
  }, [tagsQuery.data]);
  const categoryById = useMemo(
    () => new Map(categoryOptions.map((category) => [category.id, category])),
    [categoryOptions],
  );
  const tagNameById = useMemo(
    () => new Map(tagOptions.map(({ id, label }) => [id, label])),
    [tagOptions],
  );
  const organizationNameById = useMemo(
    () => new Map((organizationsQuery.data ?? []).map(({ id, name }) => [id, name])),
    [organizationsQuery.data],
  );
  const relatedOrganizationIds = activityDetail
    ? [
        ...new Set(
          [activityDetail.organizationId, ...activityDetail.sharedOrganizationIds].filter(
            (id): id is string => Boolean(id),
          ),
        ),
      ]
    : [];
  const fieldsDisabled =
    !canEdit || detailQuery.isPending || detailQuery.isError || updateMutation.isPending;

  async function save(input: UpdateActivityRequest) {
    if (!canEdit || detailQuery.isError || updateMutation.isPending) return;
    setWarningMessage(undefined);
    setErrorMessage(undefined);
    try {
      const updated = await updateMutation.mutateAsync({ activityId: activity.id, input });
      setDraft(activityDraft(updated));
    } catch (error) {
      setDraft(activityDraft(currentActivity));
      setErrorMessage(getErrorMessage(error, 'Špatně vyplněné pole.'));
    }
  }

  function warnRequiredField(field: string) {
    setWarningMessage(`Pozor, pole ${field} je prázdné!`);
    setErrorMessage(undefined);
    setDraft(activityDraft(currentActivity));
  }

  function showInvalidField() {
    setWarningMessage(undefined);
    setErrorMessage('Špatně vyplněné pole.');
    setDraft(activityDraft(currentActivity));
  }

  async function saveName() {
    const name = draft.name.trim();
    if (!name) {
      warnRequiredField('Název aktivity');
      return;
    }
    if (name !== currentActivity.name) await save({ name });
  }

  async function saveDescription() {
    const description = draft.description.trim();
    const savedDescription = currentActivity.description ?? '';
    if (description === savedDescription) return;
    await save({ description });
  }

  async function saveDateAndTime() {
    if (!draft.date) {
      warnRequiredField('Datum aktivity');
      return;
    }
    if (!draft.startedAt) {
      warnRequiredField('Začátek aktivity');
      return;
    }
    if (!draft.endedAt) {
      warnRequiredField('Konec aktivity');
      return;
    }

    const startedAt = parseLocalDateTime(draft.date, draft.startedAt);
    const dayOffset = Math.max(
      differenceInCalendarDays(currentActivity.endedAt, currentActivity.startedAt),
      draft.endedAt < draft.startedAt ? 1 : 0,
    );
    const endDate = format(addDays(new Date(`${draft.date}T12:00:00`), dayOffset), 'yyyy-MM-dd');
    const endedAt = parseLocalDateTime(endDate, draft.endedAt);
    if (!startedAt || !endedAt || startedAt >= endedAt) {
      showInvalidField();
      return;
    }
    if (
      startedAt.getTime() === currentActivity.startedAt.getTime() &&
      endedAt.getTime() === currentActivity.endedAt.getTime()
    ) {
      return;
    }
    await save({ startedAt: startedAt.toISOString(), endedAt: endedAt.toISOString() });
  }

  async function saveSelection(field: 'categoryIds' | 'tagIds') {
    const ids = draft[field];
    const savedIds = currentActivity[field];
    if (sameIds(ids, savedIds)) return;
    await save({ [field]: ids });
  }

  async function removeCategory(categoryId: string) {
    const nextCategoryIds = draft.categoryIds.filter((id) => id !== categoryId);
    setDraft((value) => ({ ...value, categoryIds: nextCategoryIds }));
    await save({ categoryIds: nextCategoryIds });
  }

  async function unshareOrganization(targetOrganizationId: string) {
    if (!activityDetail) return;
    const nextSharedIds = activityDetail.sharedOrganizationIds.filter(
      (id) => id !== targetOrganizationId,
    );
    setWarningMessage(undefined);
    setErrorMessage(undefined);
    try {
      const updated = await updateMutation.mutateAsync({
        activityId: activity.id,
        input: { sharedOrganizationIds: nextSharedIds },
      });
      setDraft(activityDraft(updated));
      if (
        organizationId === targetOrganizationId &&
        activityDetail.organizationId !== targetOrganizationId
      ) {
        onClose();
      }
    } catch (error) {
      setErrorMessage(getErrorMessage(error, 'Sdílení aktivity se nepodařilo zrušit.'));
    }
  }

  async function handleOpenChange(open: boolean) {
    if (open || updateMutation.isPending) return;
    if (canEdit && !detailQuery.isError) {
      const patch: UpdateActivityRequest = {};
      if (!sameIds(draft.categoryIds, currentActivity.categoryIds)) {
        patch.categoryIds = draft.categoryIds;
      }
      if (!sameIds(draft.tagIds, currentActivity.tagIds)) {
        patch.tagIds = draft.tagIds;
      }
      if (Object.keys(patch).length > 0) {
        setWarningMessage(undefined);
        setErrorMessage(undefined);
        try {
          const updated = await updateMutation.mutateAsync({
            activityId: activity.id,
            input: patch,
          });
          setDraft(activityDraft(updated));
        } catch (error) {
          setDraft(activityDraft(currentActivity));
          setErrorMessage(getErrorMessage(error, 'Špatně vyplněné pole.'));
          return;
        }
      }
    }
    onClose();
  }

  return (
    <>
      <Dialog open onOpenChange={(open) => void handleOpenChange(open)}>
        <DialogContent
          showCloseButton={false}
          initialFocus={nameInput}
          className="max-h-[calc(100dvh-2rem)] gap-3 overflow-y-auto overscroll-contain rounded-xl p-4 sm:max-w-130"
        >
          <DialogHeader className="flex-row items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <DialogTitle className="sr-only">Detail aktivity</DialogTitle>
              <DialogDescription className="sr-only">
                Informace a dostupné akce pro vybranou aktivitu.
              </DialogDescription>
              <Label htmlFor={`activity-name-${activity.id}`} className="sr-only">
                Název aktivity
              </Label>
              <Input
                ref={nameInput}
                id={`activity-name-${activity.id}`}
                value={draft.name}
                disabled={fieldsDisabled}
                maxLength={200}
                onChange={(event) => {
                  const name = event.currentTarget.value;
                  setDraft((value) => ({ ...value, name }));
                  setWarningMessage(undefined);
                  setErrorMessage(undefined);
                }}
                onBlur={() => void saveName()}
                className="h-10 rounded-lg text-lg font-semibold"
              />
            </div>
            <div className="flex shrink-0 items-center gap-1">
              {canEdit && (
                <DropdownMenu>
                  <DropdownMenuTrigger
                    render={
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label="Možnosti aktivity"
                      >
                        <MoreVertical aria-hidden="true" />
                      </Button>
                    }
                  />
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem
                      disabled={detailQuery.isPending || detailQuery.isError}
                      onClick={() => setShareOpen(true)}
                    >
                      <UsersRound aria-hidden="true" />
                      Sdílet
                    </DropdownMenuItem>
                    <DropdownMenuItem variant="destructive" onClick={() => setDeleteOpen(true)}>
                      Odstranit
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
              <DialogClose
                render={
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Zavřít detail aktivity"
                  />
                }
              >
                <X aria-hidden="true" />
              </DialogClose>
            </div>
          </DialogHeader>

          {detailQuery.isPending ? (
            <p role="status" className="text-muted-foreground flex items-center gap-2 text-sm">
              <Spinner />
              Načítám úplný detail…
            </p>
          ) : null}

          {updateMutation.isPending ? (
            <p role="status" className="text-muted-foreground flex items-center gap-2 text-sm">
              <Spinner />
              Ukládám změny…
            </p>
          ) : null}

          {detailQuery.isError ? (
            <p role="alert" className="text-destructive text-sm">
              {detailQuery.error.message || 'Detail aktivity se nepodařilo načíst.'}
            </p>
          ) : null}

          {warningMessage ? (
            <p role="status" className="rounded-lg bg-amber-50 p-2 text-sm text-amber-950">
              {warningMessage}
            </p>
          ) : null}
          {errorMessage ? (
            <p role="alert" className="text-destructive rounded-lg bg-red-50 p-2 text-sm">
              {errorMessage}
            </p>
          ) : null}

          <div className="grid gap-2">
            <Label htmlFor={`activity-description-${activity.id}`} className="sr-only">
              Popis aktivity
            </Label>
            <Textarea
              id={`activity-description-${activity.id}`}
              value={draft.description}
              placeholder="Popis aktivity"
              disabled={fieldsDisabled}
              maxLength={2000}
              onChange={(event) => {
                const description = event.currentTarget.value;
                setDraft((value) => ({ ...value, description }));
                setWarningMessage(undefined);
                setErrorMessage(undefined);
              }}
              onBlur={() => void saveDescription()}
              className="min-h-16 resize-y rounded-lg"
            />
            <div className="grid grid-cols-2 gap-2">
              <div className="flex min-w-0 items-center gap-2 rounded-lg border px-2.5 py-2">
                <CalendarDays aria-hidden="true" className="size-4 shrink-0" />
                <Label htmlFor={`activity-date-${activity.id}`} className="sr-only">
                  Datum aktivity
                </Label>
                <Input
                  id={`activity-date-${activity.id}`}
                  type="date"
                  value={draft.date}
                  disabled={fieldsDisabled}
                  onChange={(event) => {
                    const date = event.currentTarget.value;
                    setDraft((value) => ({ ...value, date }));
                  }}
                  onBlur={() => void saveDateAndTime()}
                  className="h-8 min-w-0 border-0 p-0 shadow-none focus-visible:ring-0"
                />
              </div>
              <div className="flex min-w-0 items-center gap-2 rounded-lg border px-2.5 py-2">
                <Clock3 aria-hidden="true" className="size-4 shrink-0" />
                <Label htmlFor={`activity-start-${activity.id}`} className="sr-only">
                  Začátek aktivity
                </Label>
                <Input
                  id={`activity-start-${activity.id}`}
                  type="time"
                  value={draft.startedAt}
                  disabled={fieldsDisabled}
                  onChange={(event) => {
                    const startedAt = event.currentTarget.value;
                    setDraft((value) => ({ ...value, startedAt }));
                  }}
                  onBlur={() => void saveDateAndTime()}
                  className="h-8 min-w-0 border-0 p-0 shadow-none focus-visible:ring-0"
                />
                <span aria-hidden="true">–</span>
                <Label htmlFor={`activity-end-${activity.id}`} className="sr-only">
                  Konec aktivity
                </Label>
                <Input
                  id={`activity-end-${activity.id}`}
                  type="time"
                  value={draft.endedAt}
                  disabled={fieldsDisabled}
                  onChange={(event) => {
                    const endedAt = event.currentTarget.value;
                    setDraft((value) => ({ ...value, endedAt }));
                  }}
                  onBlur={() => void saveDateAndTime()}
                  className="h-8 min-w-0 border-0 p-0 shadow-none focus-visible:ring-0"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <ActivityMultiSelect
                label="Kategorie"
                icon={<Tag aria-hidden="true" className="size-4 shrink-0" />}
                options={categoryOptions}
                selectedIds={draft.categoryIds}
                selectedLabels={draft.categoryIds.map(
                  (id) => categoryById.get(id)?.label ?? `ID ${id}`,
                )}
                disabled={fieldsDisabled || categoriesQuery.isPending || categoriesQuery.isError}
                onSelectionChange={(categoryIds) =>
                  setDraft((value) => ({ ...value, categoryIds }))
                }
                onClose={() => void saveSelection('categoryIds')}
              />
              <ActivityMultiSelect
                label="Štítky"
                icon={<Tag aria-hidden="true" className="size-4 shrink-0" />}
                options={tagOptions}
                selectedIds={draft.tagIds}
                selectedLabels={draft.tagIds.map((id) => tagNameById.get(id) ?? `ID ${id}`)}
                disabled={fieldsDisabled || tagsQuery.isPending || tagsQuery.isError}
                onSelectionChange={(tagIds) => setDraft((value) => ({ ...value, tagIds }))}
                onClose={() => void saveSelection('tagIds')}
              />
            </div>
            {draft.categoryIds.length > 0 ? (
              <ul aria-label="Přiřazené kategorie" className="flex flex-wrap gap-2">
                {draft.categoryIds.map((categoryId) => {
                  const category = categoryById.get(categoryId);
                  const label = category?.label ?? `Neznámá kategorie (${categoryId})`;
                  return (
                    <li
                      key={categoryId}
                      className="bg-muted flex max-w-full min-w-0 items-center gap-1.5 rounded-full py-1 pr-1 pl-2.5 text-sm"
                    >
                      <CategoryColorDot color={category?.color} />
                      <span className="truncate">{label}</span>
                      {canEdit ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          disabled={fieldsDisabled}
                          aria-label={`Odebrat kategorii ${label}`}
                          onClick={() => void removeCategory(categoryId)}
                          className="shrink-0 rounded-full focus-visible:ring-2"
                        >
                          <X aria-hidden="true" className="size-3.5" />
                        </Button>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            ) : null}
          </div>

          {categoriesQuery.isError || tagsQuery.isError ? (
            <p role="alert" className="text-destructive text-sm">
              {categoriesQuery.error?.message ||
                tagsQuery.error?.message ||
                'Kategorie nebo štítky se nepodařilo načíst.'}
            </p>
          ) : null}

          <section aria-label="Skupiny, ve kterých je aktivita sdílena" className="grid gap-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-sm font-medium">
                <UsersRound aria-hidden="true" className="size-4" />
                Skupiny
              </h3>
              {canEdit && activityDetail ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={fieldsDisabled}
                  onClick={() => setShareOpen(true)}
                >
                  Sdílet
                </Button>
              ) : null}
            </div>
            {activityDetail ? (
              relatedOrganizationIds.length === 0 ? (
                <p className="text-muted-foreground text-sm">Aktivita není sdílena ve skupině.</p>
              ) : organizationsQuery.isPending ? (
                <p role="status" className="text-muted-foreground text-sm">
                  Načítám skupiny…
                </p>
              ) : organizationsQuery.isError ? (
                <p role="alert" className="text-destructive text-sm">
                  {organizationsQuery.error.message || 'Skupiny se nepodařilo načíst.'}
                </p>
              ) : (
                <ul className="flex flex-wrap gap-2">
                  {relatedOrganizationIds.map((id) => {
                    const orgName = organizationNameById.get(id) ?? `ID skupiny ${id}`;
                    const isShared =
                      id !== activityDetail.organizationId &&
                      activityDetail.sharedOrganizationIds.includes(id);
                    return (
                      <li
                        key={id}
                        className="flex max-w-full min-w-0 items-center gap-1 rounded-full border py-1 pr-1.5 pl-2.5 text-sm"
                      >
                        <span className="truncate">{orgName}</span>
                        {canEdit && isShared ? (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-xs"
                            disabled={fieldsDisabled}
                            aria-label={`Zrušit sdílení se skupinou ${orgName}`}
                            onClick={() => void unshareOrganization(id)}
                            className="shrink-0 rounded-full focus-visible:ring-2"
                          >
                            <X aria-hidden="true" className="size-3.5" />
                          </Button>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              )
            ) : null}
          </section>
        </DialogContent>
      </Dialog>
      {activityDetail ? (
        <ShareActivityDialog
          activityId={activity.id}
          activityName={currentActivity.name}
          homeOrganizationId={activityDetail.organizationId}
          sharedOrganizationIds={activityDetail.sharedOrganizationIds}
          recorderOrganizationId={organizationId}
          open={shareOpen}
          onOpenChange={setShareOpen}
        />
      ) : null}
      <DeleteOwnActivityDialog
        activityId={activity.id}
        isOwner={canEdit}
        organizationId={organizationId}
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        onDeleted={onClose}
      />
    </>
  );
}
