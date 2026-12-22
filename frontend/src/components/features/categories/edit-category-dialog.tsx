'use client';

import { useQuery } from '@tanstack/react-query';
import { Bookmark, EllipsisVertical, LockKeyhole, Tag, Trash2, X } from 'lucide-react';
import { useRef, useState, type FormEvent } from 'react';
import { categorySchema, emptyCategoryName } from '@time-tracker/shared';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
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
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Textarea } from '@/components/ui/textarea';
import { RequiredMark } from '@/lib/form-styles';
import { listTags } from '@/lib/api/tags';
import {
  categoryUpdateError,
  listCategories,
  updateCategory,
  type EditableCategoryResponse,
} from '@/lib/api/categories';
import { CategoryAppearanceFields } from './category-appearance-fields';

interface EditCategoryDialogProps {
  category: EditableCategoryResponse;
  userId: string;
  onClose: () => void;
  onSaved: (category: EditableCategoryResponse) => void;
}

export function EditCategoryDialog({
  category,
  userId,
  onClose,
  onSaved,
}: EditCategoryDialogProps) {
  const [name, setName] = useState(category.name);
  const [description, setDescription] = useState(category.description ?? '');
  const [color, setColor] = useState(category.color);
  const [icon, setIcon] = useState(category.icon);
  const [selectedTagIds, setSelectedTagIds] = useState(category.tags.map(({ id }) => id));
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [tagPickerOpen, setTagPickerOpen] = useState(false);
  const submitting = useRef(false);
  const nameField = useRef<HTMLInputElement>(null);
  const tagScopeId = category.organizationId ?? '';
  const tags = useQuery({
    queryKey: ['tags', userId, tagScopeId],
    queryFn: ({ signal }) => listTags(tagScopeId, signal),
  });
  const categories = useQuery({
    queryKey: ['categories', userId],
    queryFn: ({ signal }) => listCategories(signal),
  });
  const assignedElsewhere = new Set(
    (categories.data?.items ?? [])
      .filter((item) => item.id !== category.id && item.organizationId === category.organizationId)
      .flatMap((item) => item.tags.map(({ id }) => id)),
  );
  const pickerTags = categories.data
    ? (tags.data?.items ?? []).filter(
        (tag) => !assignedElsewhere.has(tag.id) || category.tags.some(({ id }) => id === tag.id),
      )
    : category.tags;
  const knownTags = new Map([
    ...category.tags.map((tag) => [tag.id, tag] as const),
    ...(tags.data?.items ?? []).map((tag) => [tag.id, tag] as const),
  ]);
  const selectedTags = selectedTagIds.flatMap((id) => {
    const tag = knownTags.get(id);
    return tag ? [tag] : [];
  });

  function toggleTag(id: string, checked: boolean) {
    setSelectedTagIds((current) =>
      checked
        ? current.includes(id)
          ? current
          : [...current, id]
        : current.filter((item) => item !== id),
    );
    setError('');
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;

    if (!name.trim()) {
      setError('Název kategorie nesmí být prázdný!');
      nameField.current?.focus();
      return;
    }

    const tagIds = [...new Set(selectedTagIds)];
    if (tagIds.length > 100) {
      setError('Můžete přidat nejvýše 100 štítků.');
      return;
    }

    const input = categorySchema.createRequest.safeParse({
      name,
      color,
      icon,
      useTags: tagIds.length > 0,
      tagIds,
    });
    if (!input.success) {
      setError(input.error.issues[0].message);
      nameField.current?.focus();
      return;
    }

    submitting.current = true;
    setSaving(true);
    setError('');
    try {
      const updated = await updateCategory(category.id, {
        name: input.data.name,
        color: input.data.color,
        icon: input.data.icon,
        description: description.trim(),
        tagIds,
      });
      onSaved(updated);
      onClose();
    } catch (failure) {
      setError(failure instanceof Error && failure.message ? failure.message : categoryUpdateError);
      setSaving(false);
      submitting.current = false;
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        showCloseButton={false}
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-3xl"
      >
        <DialogHeader className="pr-10">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1.5">
              <DialogTitle className="flex items-center gap-2 text-xl font-semibold">
                <Bookmark aria-hidden="true" className="size-5" />
                Upravit kategorii
              </DialogTitle>
              <DialogDescription>Upravte údaje vybrané kategorie.</DialogDescription>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label="Další možnosti"
                    />
                  }
                >
                  <EllipsisVertical aria-hidden="true" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem
                    disabled
                    title="Odstranění kategorie není součástí této funkce."
                  >
                    <Trash2 aria-hidden="true" />
                    Odstranit kategorii
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label="Zavřít úpravu kategorie"
                onClick={onClose}
              >
                <X aria-hidden="true" />
              </Button>
            </div>
          </div>
        </DialogHeader>

        <form noValidate onSubmit={save} className="grid gap-5 sm:grid-cols-2">
          <fieldset disabled={saving} className="min-w-0 space-y-4">
            <div className="space-y-2">
              <Label htmlFor="edit-category-name">
                Název kategorie <RequiredMark />
              </Label>
              <Input
                id="edit-category-name"
                ref={nameField}
                value={name}
                required
                maxLength={200}
                aria-invalid={Boolean(error) && !name.trim()}
                onChange={(event) => {
                  setName(event.currentTarget.value);
                  setError('');
                }}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-category-description">Popis kategorie</Label>
              <Textarea
                id="edit-category-description"
                value={description}
                onChange={(event) => setDescription(event.currentTarget.value)}
                rows={3}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-category-group" className="flex items-center gap-2">
                <LockKeyhole aria-hidden="true" className="size-4" />
                Skupina
              </Label>
              <Input
                id="edit-category-group"
                value={category.organizationName ?? 'Osobní'}
                readOnly
                aria-describedby="edit-category-group-help"
                className="bg-muted"
              />
              <p id="edit-category-group-help" className="text-muted-foreground text-xs">
                Skupinu nelze změnit.
              </p>
            </div>
          </fieldset>

          <fieldset disabled={saving} className="min-w-0 space-y-4">
            <CategoryAppearanceFields
              color={color}
              icon={icon}
              onColor={setColor}
              onIcon={setIcon}
            />
            <div className="space-y-2">
              <Label className="flex items-center gap-2" htmlFor="edit-category-tags">
                <Tag aria-hidden="true" className="size-4" />
                Přiřazené tagy
              </Label>
              <Popover open={tagPickerOpen} onOpenChange={setTagPickerOpen}>
                <PopoverTrigger
                  render={
                    <Button
                      id="edit-category-tags"
                      type="button"
                      variant="outline"
                      className="h-auto min-h-10 w-full justify-start rounded-xl py-2 text-left font-normal"
                      aria-expanded={tagPickerOpen}
                      disabled={tags.isError || categories.isError}
                    />
                  }
                >
                  {selectedTags.length
                    ? `${selectedTags[0].name}${selectedTags.length > 1 ? ` +${selectedTags.length - 1}` : ''}`
                    : tags.isPending
                      ? 'Načítám tagy…'
                      : 'Vyberte tagy…'}
                </PopoverTrigger>
                <PopoverContent
                  align="start"
                  className="max-h-72 w-(--anchor-width) overflow-y-auto p-2"
                >
                  {tags.isPending || categories.isPending ? (
                    <p role="status" className="text-muted-foreground px-2 py-3">
                      Načítám dostupné štítky…
                    </p>
                  ) : tags.isError || categories.isError ? (
                    <div className="space-y-2 p-2">
                      <p role="alert" className="text-destructive text-sm">
                        Dostupné štítky se nepodařilo načíst.
                      </p>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          if (tags.isError) void tags.refetch();
                          if (categories.isError) void categories.refetch();
                        }}
                      >
                        Zkusit znovu
                      </Button>
                      {pickerTags.length > 0 && (
                        <ul className="space-y-1">
                          {pickerTags.map((tag) => (
                            <li key={tag.id}>
                              <label className="hover:bg-muted flex cursor-pointer items-center gap-2 rounded-lg px-2 py-2">
                                <Checkbox
                                  checked={selectedTagIds.includes(tag.id)}
                                  onCheckedChange={(checked) => toggleTag(tag.id, checked)}
                                />
                                <span className="min-w-0 flex-1 wrap-break-word">{tag.name}</span>
                              </label>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  ) : pickerTags.length === 0 ? (
                    <p className="text-muted-foreground px-2 py-3">Nejsou dostupné žádné tagy.</p>
                  ) : (
                    <ul className="space-y-1">
                      {pickerTags.map((tag) => (
                        <li key={tag.id}>
                          <label className="hover:bg-muted flex cursor-pointer items-center gap-2 rounded-lg px-2 py-2">
                            <Checkbox
                              checked={selectedTagIds.includes(tag.id)}
                              onCheckedChange={(checked) => toggleTag(tag.id, checked)}
                            />
                            <span className="min-w-0 flex-1 wrap-break-word">{tag.name}</span>
                          </label>
                        </li>
                      ))}
                    </ul>
                  )}
                </PopoverContent>
              </Popover>
              {(tags.isError || categories.isError) && (
                <p role="alert" className="text-destructive text-sm">
                  Dostupné štítky se nepodařilo načíst.{' '}
                  <Button
                    type="button"
                    variant="link"
                    onClick={() => {
                      if (tags.isError) void tags.refetch();
                      if (categories.isError) void categories.refetch();
                    }}
                  >
                    Zkusit znovu
                  </Button>
                </p>
              )}
            </div>
          </fieldset>

          <div className="space-y-3 sm:col-span-2">
            {error && (
              <p role="alert" className="text-destructive text-sm font-medium">
                {error === emptyCategoryName ? 'Název kategorie nesmí být prázdný!' : error}
              </p>
            )}
            <div className="border-border flex flex-wrap justify-end gap-3 border-t pt-4">
              <Button type="button" variant="outline" disabled={saving} onClick={onClose}>
                Zrušit
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? 'Ukládám…' : 'Uložit změny'}
              </Button>
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
