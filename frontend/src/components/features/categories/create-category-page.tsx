'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Info } from 'lucide-react';
import { useRef, useState, type FormEvent } from 'react';
import {
  categorySaveError,
  categorySchema,
  emptyCategoryName,
  type CategoryResponse,
} from '@time-tracker/shared';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RequiredMark } from '@/lib/form-styles';
import { authClient } from '@/lib/auth-client';
import { createCategory, listOwnedCategoryGroups } from '@/lib/api/categories';
import { CategoryAppearanceFields } from './category-appearance-fields';
import { CategoryCard } from './category-card';

export function CreateCategoryPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const session = authClient.useSession();
  const userId = session.data?.user.id;
  const [name, setName] = useState('');
  const [organizationId, setOrganizationId] = useState('');
  const [color, setColor] = useState<CategoryResponse['color']>('green');
  const [icon, setIcon] = useState<CategoryResponse['icon']>('folder');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const submitting = useRef(false);
  const nameField = useRef<HTMLInputElement>(null);
  const groups = useQuery({
    queryKey: ['owned-category-groups', userId],
    queryFn: listOwnedCategoryGroups,
    enabled: Boolean(userId),
  });

  function closeForm() {
    setName('');
    setOrganizationId('');
    setColor('green');
    setIcon('folder');
    setError('');
    setSaving(false);
    submitting.current = false;
    router.push('/categories');
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current || !userId) return;
    const input = categorySchema.createRequest.safeParse({
      name,
      organizationId: organizationId || undefined,
      color,
      icon,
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
      await createCategory(input.data);
      void queryClient.invalidateQueries({ queryKey: ['categories', userId] });
      if (input.data.organizationId) {
        void queryClient.invalidateQueries({
          queryKey: ['organizations', input.data.organizationId],
        });
      }
      closeForm();
    } catch (failure) {
      setError(
        failure instanceof Error && failure.message === emptyCategoryName
          ? emptyCategoryName
          : categorySaveError,
      );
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
                  onChange={(event) => setOrganizationId(event.currentTarget.value)}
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
          </fieldset>
          <div className="flex min-w-0 flex-col gap-5">
            <section
              aria-labelledby="category-preview"
              className="border-border bg-muted/60 space-y-3 rounded-2xl border p-5"
            >
              <h2 id="category-preview" className="text-lg font-semibold">
                Náhled kategorie
              </h2>
              <CategoryCard name={name.trim() || 'Nová kategorie'} color={color} icon={icon} />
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
