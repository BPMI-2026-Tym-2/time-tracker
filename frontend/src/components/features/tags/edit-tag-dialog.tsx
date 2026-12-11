'use client';

import { useId, useRef, useState, type FormEvent, type RefObject } from 'react';
import { Check, Lock, Tag, Trash2, UserRound, Users, X } from 'lucide-react';
import { tagSchema, type CategoryResponse, type TagResponse } from '@time-tracker/shared';
import {
  categoryColors,
  categoryIcons,
} from '@/components/features/categories/category-appearance';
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
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import {
  duplicateTagNameMessage,
  missingRequiredTagFieldsMessage,
  updateTagErrorMessage,
  type UpdateTagInput,
} from '@/lib/api/tags';
import { tagColors } from './tag-colors';

export type EditableTag = TagResponse & {
  organizationName: string | null;
};

export type EditTagDialogProps = {
  tag: EditableTag | null;
  assignedCategories: CategoryResponse[];
  categoriesLoading?: boolean;
  onClose: () => void;
  onSave: (tag: EditableTag, input: UpdateTagInput) => Promise<void>;
  onDelete?: (tag: EditableTag) => void;
};

type EditTagFormProps = {
  tag: EditableTag;
  nameInput: RefObject<HTMLInputElement | null>;
  assignedCategories: CategoryResponse[];
  categoriesLoading?: boolean;
  saving: boolean;
  setSaving: (saving: boolean) => void;
  onClose: () => void;
  onSave: (tag: EditableTag, input: UpdateTagInput) => Promise<void>;
  onDelete?: (tag: EditableTag) => void;
};

function EditTagForm({
  tag,
  nameInput,
  assignedCategories,
  categoriesLoading = false,
  saving,
  setSaving,
  onClose,
  onSave,
  onDelete,
}: EditTagFormProps) {
  const id = useId();
  const submitting = useRef(false);

  const [name, setName] = useState(tag.name);
  const [description, setDescription] = useState(tag.description ?? '');
  const [color, setColor] = useState<TagResponse['color']>(tag.color);
  const [error, setError] = useState<string>();

  const scopeLabel = tag.organizationName ?? 'Osobní';
  const ScopeIcon = tag.organizationName ? Users : UserRound;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;

    if (!name.trim()) {
      setError(missingRequiredTagFieldsMessage);
      nameInput.current?.focus();
      return;
    }

    const parsed = tagSchema.createRequest.safeParse({
      name,
      description,
      color,
    });

    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0];
      const issueMessage =
        firstIssue?.path[0] === 'name' && !name.trim()
          ? missingRequiredTagFieldsMessage
          : (firstIssue?.message ?? updateTagErrorMessage);
      setError(issueMessage);
      if (firstIssue?.path[0] === 'name') {
        nameInput.current?.focus();
      }
      return;
    }

    submitting.current = true;
    setSaving(true);
    setError(undefined);

    try {
      await onSave(tag, {
        name: parsed.data.name,
        description: parsed.data.description || undefined,
        color,
      });
      setSaving(false);
      onClose();
    } catch (failure) {
      setError(
        failure instanceof Error && failure.message ? failure.message : updateTagErrorMessage,
      );
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  }

  const isNameInvalid =
    error === missingRequiredTagFieldsMessage || error === duplicateTagNameMessage;

  return (
    <>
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

      <form noValidate onSubmit={(event) => void handleSubmit(event)} className="space-y-4">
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
              value={name}
              onChange={(event) => {
                setName(event.currentTarget.value);
                if (error) setError(undefined);
              }}
              required
              maxLength={200}
              aria-invalid={isNameInvalid}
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
              value={description}
              onChange={(event) => {
                setDescription(event.currentTarget.value);
                if (error) setError(undefined);
              }}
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

          <div className="space-y-1.5">
            <span
              id={`${id}-categories-label`}
              className="block text-sm font-semibold text-[#1C3123]"
            >
              Přiřazené kategorie
            </span>
            <div
              aria-labelledby={`${id}-categories-label`}
              aria-describedby={`${id}-categories-hint`}
              className="overflow-hidden rounded-[10px] border border-[#ECDFCA] bg-[#F9F7F1]"
            >
              {categoriesLoading ? (
                <div className="flex items-center gap-2 px-3.5 py-3 text-sm text-[#1C3123]/65">
                  <Spinner className="size-4" />
                  <span>Načítám přiřazené kategorie…</span>
                </div>
              ) : assignedCategories.length === 0 ? (
                <div className="flex items-center justify-between px-3.5 py-3 text-sm text-[#1C3123]/60">
                  <span>Žádné přiřazené kategorie</span>
                  <Lock aria-hidden="true" className="size-4 shrink-0 text-[#1C3123]/50" />
                </div>
              ) : (
                <ul className="divide-y divide-[#ECDFCA]">
                  {assignedCategories.map((category) => {
                    const CategoryIcon = categoryIcons[category.icon].icon;
                    const colorHex = categoryColors[category.color].hex;
                    return (
                      <li
                        key={category.id}
                        className="flex items-center gap-3 px-3.5 py-2.5 text-sm"
                      >
                        <span
                          className="flex size-7 shrink-0 items-center justify-center rounded-[8px]"
                          style={{ backgroundColor: `${colorHex}26`, color: colorHex }}
                          aria-hidden="true"
                        >
                          <CategoryIcon className="size-4" />
                        </span>
                        <span className="min-w-0 flex-1 truncate font-medium text-[#1C3123]">
                          {category.name}
                        </span>
                        <Lock aria-hidden="true" className="size-4 shrink-0 text-[#1C3123]/50" />
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
            <p id={`${id}-categories-hint`} className="text-xs text-[#1C3123]/65">
              Přiřazení štítku lze změnit v nastavení příslušné kategorie.
            </p>
          </div>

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
            {error}
          </p>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <button
            type="button"
            disabled={saving}
            onClick={() => onDelete?.(tag)}
            className="inline-flex h-11 items-center justify-center gap-2 rounded-[10px] bg-[#BA3B37] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#9E2F2C] focus-visible:ring-2 focus-visible:ring-[#BA3B37]/50 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-60"
          >
            <Trash2 className="size-4" aria-hidden="true" />
            Odstranit
          </button>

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
    </>
  );
}

export function EditTagDialog({
  tag,
  assignedCategories,
  categoriesLoading = false,
  onClose,
  onSave,
  onDelete,
}: EditTagDialogProps) {
  const [saving, setSaving] = useState(false);
  const nameInput = useRef<HTMLInputElement>(null);

  return (
    <Dialog
      open={Boolean(tag)}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !saving) {
          onClose();
        }
      }}
    >
      <DialogContent
        initialFocus={nameInput}
        showCloseButton={false}
        className="font-figtree max-h-[calc(100dvh-2rem)] gap-5 overflow-y-auto rounded-[10px] border border-[#ECDFCA] bg-white p-6 text-[#1C3123] shadow-xl sm:max-w-[500px]"
      >
        {tag ? (
          <EditTagForm
            key={`${tag.organizationName ?? ''}:${tag.id}`}
            tag={tag}
            nameInput={nameInput}
            assignedCategories={assignedCategories}
            categoriesLoading={categoriesLoading}
            saving={saving}
            setSaving={setSaving}
            onClose={onClose}
            onSave={onSave}
            onDelete={onDelete}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
