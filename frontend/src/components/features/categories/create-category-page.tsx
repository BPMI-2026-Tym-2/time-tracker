'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Info, Tag, X } from 'lucide-react';
import { useRef, useState, type FormEvent } from 'react';
import {
  assignedTagError,
  duplicateCategoryName,
  categorySaveError,
  categorySchema,
  emptyCategoryName,
  type CategoryResponse,
  type TagResponse,
} from '@time-tracker/shared';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { RequiredMark } from '@/lib/form-styles';
import { authClient } from '@/lib/auth-client';
import { createCategory, listCategories, listOwnedCategoryGroups } from '@/lib/api/categories';
import { listTags } from '@/lib/api/tags';
import { CategoryAppearanceFields } from './category-appearance-fields';
import { CategoryCard } from './category-card';

function normalizeTagName(name: string) {
  return name.normalize('NFC').toLocaleLowerCase('cs-CZ').normalize('NFC');
}

export function CreateCategoryPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialGroupId = searchParams.get('groupId') ?? '';
  const queryClient = useQueryClient();
  const session = authClient.useSession();
  const userId = session.data?.user.id;
  const [name, setName] = useState('');
  const [organizationId, setOrganizationId] = useState(initialGroupId);
  const [color, setColor] = useState<CategoryResponse['color']>('green');
  const [icon, setIcon] = useState<CategoryResponse['icon']>('folder');
  const [useTags, setUseTags] = useState(false);
  const [tags, setTags] = useState<(Omit<TagResponse, 'id'> & { id?: string })[]>([]);
  const [selectedTagId, setSelectedTagId] = useState('');
  const [tagDraft, setTagDraft] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const submitting = useRef(false);
  const nameField = useRef<HTMLInputElement>(null);
  const groups = useQuery({
    queryKey: ['owned-category-groups', userId],
    queryFn: listOwnedCategoryGroups,
    enabled: Boolean(userId),
  });

  const existingTags = useQuery({
    queryKey: ['tags', userId, organizationId],
    queryFn: ({ signal }) => listTags(organizationId, signal),
    enabled: Boolean(userId) && useTags,
  });
  const existingCategories = useQuery({
    queryKey: ['categories', userId],
    queryFn: ({ signal }) => listCategories(signal),
    enabled: Boolean(userId) && useTags,
  });
  const isTagsLoading = existingTags.isPending || existingCategories.isPending;
  const isTagsError = existingTags.isError || existingCategories.isError;
  const currentScopeId = organizationId || null;
  const assignedTags = (existingCategories.data?.items ?? [])
    .filter((category) => category.organizationId === currentScopeId)
    .flatMap((category) => category.tags);
  const assignedTagIds = new Set(assignedTags.map(({ id }) => id));
  const assignedTagNames = new Set(assignedTags.map(({ name }) => normalizeTagName(name)));
  const addedNames = new Set(tags.map(({ name }) => normalizeTagName(name)));
  const availableTags =
    !isTagsLoading && !isTagsError
      ? (existingTags.data?.items.filter(
          ({ id, name }) =>
            !assignedTagIds.has(id) &&
            !assignedTagNames.has(normalizeTagName(name)) &&
            !addedNames.has(normalizeTagName(name)),
        ) ?? [])
      : [];
  const selectedTag = availableTags.find(({ id }) => id === selectedTagId);
  const staleSelection = Boolean(selectedTagId && !selectedTag && !isTagsLoading && !isTagsError);
  const categoryTags = useTags ? (selectedTag ? [...tags, selectedTag] : tags) : [];

  function closeForm() {
    setName('');
    setOrganizationId('');
    setColor('green');
    setIcon('folder');
    setUseTags(false);
    setTags([]);
    setSelectedTagId('');
    setTagDraft('');
    setError('');
    setSaving(false);
    submitting.current = false;
    router.push(
      initialGroupId ? `/groups/${encodeURIComponent(initialGroupId)}/categories` : '/categories',
    );
  }

  function addTag() {
    const trimmedName = tagDraft.trim();
    if (!trimmedName || tags.length >= 100 || isTagsLoading || isTagsError) return;
    const normalized = normalizeTagName(trimmedName);
    if (assignedTagNames.has(normalized)) {
      setError(assignedTagError);
      return;
    }
    if (error === assignedTagError) setError('');
    if (!addedNames.has(normalized)) {
      const existingTag = availableTags.find((tag) => normalizeTagName(tag.name) === normalized);
      setTags([...tags, existingTag ?? { name: trimmedName, color: 'blue' }]);
      if (existingTag?.id === selectedTagId) setSelectedTagId('');
    }
    setTagDraft('');
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current || !userId) return;
    if (useTags && isTagsLoading) return;
    if (useTags && isTagsError) {
      setError('Štítky se nepodařilo načíst.');
      return;
    }
    if (useTags && staleSelection) {
      setError(
        assignedTagIds.has(selectedTagId) ? assignedTagError : 'Vybraný štítek již není dostupný.',
      );
      return;
    }
    if (
      useTags &&
      (assignedTagNames.has(normalizeTagName(tagDraft.trim())) ||
        categoryTags.some(
          (tag) =>
            Boolean(tag.id && assignedTagIds.has(tag.id)) ||
            assignedTagNames.has(normalizeTagName(tag.name)),
        ))
    ) {
      setError(assignedTagError);
      return;
    }
    if (categoryTags.length > 100) {
      setError('Můžete přidat nejvýše 100 štítků.');
      return;
    }
    const input = categorySchema.createRequest.safeParse({
      name,
      organizationId: organizationId || undefined,
      color,
      icon,
      useTags,
      tagIds: useTags ? categoryTags.flatMap(({ id }) => (id ? [id] : [])) : undefined,
      tagNames: useTags ? categoryTags.flatMap(({ id, name }) => (id ? [] : [name])) : undefined,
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
      const category = await createCategory(input.data);
      const categoriesKey = ['categories', userId];
      await queryClient.cancelQueries({ queryKey: categoriesKey });
      queryClient.setQueryData<{ items: CategoryResponse[] }>(
        categoriesKey,
        (current) =>
          current && { items: [category, ...current.items.filter(({ id }) => id !== category.id)] },
      );
      void queryClient.invalidateQueries({ queryKey: categoriesKey });
      if (input.data.tagNames?.length) {
        void queryClient.invalidateQueries({ queryKey: ['tags', userId] });
        void queryClient.invalidateQueries({ queryKey: ['group-tags', userId] });
      }
      if (input.data.organizationId) {
        void queryClient.invalidateQueries({
          queryKey: ['organizations', input.data.organizationId],
        });
      }
      closeForm();
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : categorySaveError;
      setError(
        [emptyCategoryName, assignedTagError, duplicateCategoryName].includes(message)
          ? message
          : categorySaveError,
      );
      if (message === assignedTagError) void existingCategories.refetch();
      setSaving(false);
      submitting.current = false;
    }
  }

  return (
    <main className="w-full min-w-0 space-y-5 p-6 md:p-8">
      <header>
        <h1 className="font-heading text-foreground text-3xl font-bold tracking-tight">
          Vytvoření kategorie
        </h1>
      </header>
      {!session.isPending && !userId ? (
        <Link className="underline" href="/login">
          Přihlaste se pro vytvoření kategorie.
        </Link>
      ) : (
        <form
          noValidate
          onSubmit={save}
          className="grid gap-5 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]"
        >
          <fieldset disabled={saving || !userId} className="min-w-0 space-y-4">
            <div className="border-border bg-card space-y-5 rounded-2xl border p-5">
              <div className="space-y-2">
                <Label htmlFor="category-name">
                  Název kategorie <RequiredMark />
                </Label>
                <Input
                  id="category-name"
                  ref={nameField}
                  value={name}
                  required
                  maxLength={200}
                  placeholder="Zadejte název kategorie..."
                  aria-invalid={error === emptyCategoryName}
                  onChange={(event) => {
                    setName(event.currentTarget.value);
                    if (error === emptyCategoryName) setError('');
                  }}
                />
              </div>
              <div className="bg-muted/55 space-y-2 rounded-xl p-3">
                <Label htmlFor="category-group">
                  Skupina <span className="text-muted-foreground font-normal">(volitelné)</span>
                </Label>
                <select
                  id="category-group"
                  value={organizationId}
                  aria-describedby="category-group-help"
                  onChange={(event) => {
                    setOrganizationId(event.currentTarget.value);
                    setSelectedTagId('');
                    setTags(tags.filter(({ id }) => !id));
                    if (error === assignedTagError) setError('');
                  }}
                  className="border-input bg-background h-10 w-full rounded-xl border px-3 text-sm"
                >
                  <option value="">Vyberte skupinu...</option>
                  {groups.data?.map((group) => (
                    <option key={group.id} value={group.id}>
                      {group.name}
                    </option>
                  ))}
                </select>
                <p id="category-group-help" className="text-muted-foreground flex gap-2 text-sm">
                  <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                  Pokud nevyberete žádnou skupinu, kategorie se bude vztahovat jen k vašim vlastním
                  aktivitám.
                </p>
                {groups.isError && (
                  <p role="alert" className="text-destructive text-sm">
                    Skupiny se nepodařilo načíst.{' '}
                    <Button type="button" variant="link" onClick={() => void groups.refetch()}>
                      Zkusit znovu
                    </Button>
                  </p>
                )}
              </div>
              <CategoryAppearanceFields
                color={color}
                icon={icon}
                onColor={setColor}
                onIcon={setIcon}
              />
            </div>
            <section
              aria-labelledby="category-tags-heading"
              className="border-border bg-card space-y-3 rounded-2xl border p-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2
                  id="category-tags-heading"
                  className="flex items-center gap-2 text-lg font-semibold"
                >
                  <Tag aria-hidden="true" className="size-5" />
                  Tagy kategorie
                </h2>
                <Label htmlFor="category-use-tags" className="flex items-center gap-2">
                  <Switch
                    id="category-use-tags"
                    checked={useTags}
                    onCheckedChange={setUseTags}
                    disabled={saving || !userId}
                  />
                  Použít tagy v této kategorii
                </Label>
              </div>
              {useTags && (
                <>
                  <div className="space-y-2">
                    <Label htmlFor="category-existing-tag">Existující štítek</Label>
                    <div className="flex items-center gap-2">
                      <NativeSelect
                        id="category-existing-tag"
                        className="min-w-0 flex-1"
                        value={selectedTagId}
                        onChange={(event) => {
                          setSelectedTagId(event.currentTarget.value);
                          setError('');
                        }}
                        disabled={!staleSelection && (!availableTags.length || tags.length >= 100)}
                      >
                        <NativeSelectOption value="">
                          {staleSelection
                            ? 'Zrušit výběr'
                            : isTagsLoading
                              ? 'Načítám štítky…'
                              : isTagsError
                                ? 'Seznam není dostupný'
                                : availableTags.length
                                  ? 'Vyberte štítek…'
                                  : 'Žádné další štítky'}
                        </NativeSelectOption>
                        {staleSelection && (
                          <NativeSelectOption value={selectedTagId} disabled>
                            Štítek není dostupný – změňte nebo zrušte výběr
                          </NativeSelectOption>
                        )}
                        {availableTags.map(({ id, name }) => (
                          <NativeSelectOption key={id} value={id}>
                            {name}
                          </NativeSelectOption>
                        ))}
                      </NativeSelect>
                      <Button
                        type="button"
                        variant="outline"
                        disabled={!selectedTag || tags.length >= 100}
                        onClick={() => {
                          if (!selectedTag || tags.length >= 100) return;
                          setTags([...tags, selectedTag]);
                          setSelectedTagId('');
                        }}
                      >
                        Přidat vybraný
                      </Button>
                    </div>
                    {isTagsError && (
                      <p role="alert" className="text-destructive text-sm">
                        Štítky se nepodařilo načíst.{' '}
                        <Button
                          type="button"
                          variant="link"
                          onClick={() => {
                            if (existingTags.isError) void existingTags.refetch();
                            if (existingCategories.isError) void existingCategories.refetch();
                          }}
                        >
                          Zkusit znovu
                        </Button>
                      </p>
                    )}
                  </div>
                  <div className="flex gap-2">
                    <Input
                      aria-label="Přidat tag"
                      placeholder="Napsat nový tag…"
                      maxLength={200}
                      value={tagDraft}
                      onChange={(event) => {
                        setTagDraft(event.currentTarget.value);
                        if (error === assignedTagError) setError('');
                      }}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                          event.preventDefault();
                          addTag();
                        }
                      }}
                    />
                    <Button
                      type="button"
                      disabled={
                        !tagDraft.trim() || tags.length >= 100 || isTagsLoading || isTagsError
                      }
                      onClick={addTag}
                    >
                      Přidat
                    </Button>
                  </div>
                  {tags.length > 0 && (
                    <ul className="flex flex-wrap gap-2">
                      {tags.map(({ name: tag }) => (
                        <li
                          key={tag}
                          className="bg-muted flex min-w-0 items-center gap-1 rounded-full py-1 pr-1 pl-3 text-sm"
                        >
                          <span className="wrap-break-word">{tag}</span>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-xs"
                            aria-label={`Odebrat tag ${tag}`}
                            onClick={() => setTags(tags.filter(({ name }) => name !== tag))}
                          >
                            <X aria-hidden="true" />
                          </Button>
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              )}
            </section>
          </fieldset>
          <div className="flex min-w-0 flex-col gap-5">
            <section
              aria-labelledby="category-preview"
              className="border-border bg-muted/60 space-y-3 rounded-2xl border p-5"
            >
              <h2 id="category-preview" className="text-lg font-semibold">
                Náhled kategorie
              </h2>
              <CategoryCard
                name={name.trim() || 'Nová kategorie'}
                color={color}
                icon={icon}
                tags={categoryTags.map((tag) => ({ ...tag, id: tag.id ?? `draft:${tag.name}` }))}
              />
            </section>
            <div className="mt-auto space-y-3">
              {error && (
                <p
                  role="alert"
                  className={
                    error === emptyCategoryName
                      ? 'text-sm font-medium text-amber-800'
                      : 'text-destructive text-sm font-medium'
                  }
                >
                  {error}
                </p>
              )}
              <div className="border-border flex flex-wrap justify-end gap-3 border-t pt-4">
                <Button type="button" variant="outline" disabled={saving} onClick={closeForm}>
                  Zrušit
                </Button>
                <Button type="submit" disabled={saving || !userId}>
                  {saving ? 'Ukládám…' : 'Uložit kategorii'}
                </Button>
              </div>
            </div>
          </div>
        </form>
      )}
    </main>
  );
}
