'use client';

import { useId, useRef, useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Check, Info, Tag, X } from 'lucide-react';
import { tagSchema, type CreateTagRequest } from '@time-tracker/shared';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { listOwnedOrganizations } from '@/lib/api/organizations';
import { tagColors } from './tag-colors';

export function CreateTagDialog({
  userId,
  onCreate,
}: {
  userId: string;
  onCreate: (input: CreateTagRequest, organizationId: string) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);
  const submitting = useRef(false);
  const nameInput = useRef<HTMLInputElement>(null);
  const id = useId();
  const ownedGroups = useQuery({
    queryKey: ['owned-organizations', userId],
    queryFn: listOwnedOrganizations,
    enabled: open && Boolean(userId),
  });

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;

    const fields = new FormData(event.currentTarget);
    const organizationId = String(fields.get('organizationId') ?? '');
    const result = tagSchema.createRequest.safeParse({
      name: fields.get('name'),
      description: fields.get('description'),
      color: fields.get('color'),
    });

    if (!result.success) {
      setError(result.error.issues[0].message);
      if (result.error.issues[0].path[0] === 'name') nameInput.current?.focus();
      return;
    }

    submitting.current = true;
    setSaving(true);
    setError(undefined);
    try {
      await onCreate(result.data, organizationId);
      setOpen(false);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Chyba při ukládání štítku');
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (submitting.current) return;
        setError(undefined);
        setOpen(nextOpen);
      }}
    >
      <DialogTrigger
        render={
          <Button className="h-11 bg-[#ecdec8] px-6 font-bold text-[#211e18] hover:bg-[#e1d0b2]" />
        }
      >
        Přidat štítek
      </DialogTrigger>
      <DialogContent
        initialFocus={nameInput}
        showCloseButton={false}
        className="max-h-[calc(100dvh-2rem)] gap-6 overflow-y-auto overscroll-contain rounded-3xl bg-white p-6 text-[#141c2e] sm:max-w-[520px] sm:p-7"
      >
        <DialogTitle className="flex items-center gap-4 pr-10 text-2xl font-bold sm:text-3xl">
          <Tag aria-hidden="true" className="size-8 shrink-0" />
          Přidat štítek
        </DialogTitle>
        <DialogClose
          aria-label="Zavřít"
          render={
            <Button
              variant="ghost"
              size="icon"
              disabled={saving}
              className="absolute top-6 right-6"
            />
          }
        >
          <X aria-hidden="true" />
        </DialogClose>
        {open && (
          <form noValidate onSubmit={handleSubmit} className="space-y-5">
            <fieldset disabled={saving} className="space-y-5">
              <div className="space-y-2">
                <Label htmlFor={`${id}-name`} className="text-base font-bold">
                  Název štítku{' '}
                  <span aria-hidden="true" className="text-red-600">
                    *
                  </span>
                </Label>
                <Input
                  id={`${id}-name`}
                  ref={nameInput}
                  name="name"
                  required
                  maxLength={200}
                  aria-invalid={
                    error === 'Chybějící povinné údaje' ||
                    error === 'Štítek s tímto názvem již existuje'
                  }
                  className="h-12 rounded-xl border-[#d1d5df] bg-white px-4"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor={`${id}-description`} className="text-base font-bold">
                  Popis štítku
                </Label>
                <Textarea
                  id={`${id}-description`}
                  name="description"
                  maxLength={2000}
                  placeholder="Např. pracovní schůzky, úkoly pro klienty, …"
                  className="min-h-20 rounded-xl border-[#d1d5df] bg-white px-4 py-3"
                />
              </div>
              <div className="bg-muted/55 space-y-2 rounded-xl p-3">
                <Label htmlFor={`${id}-group`} className="text-base font-bold">
                  Skupina <span className="text-muted-foreground font-normal">(volitelné)</span>
                </Label>
                <select
                  id={`${id}-group`}
                  name="organizationId"
                  defaultValue=""
                  disabled={saving || ownedGroups.isPending}
                  aria-describedby={`${id}-group-help`}
                  className="h-12 w-full rounded-xl border border-[#d1d5df] bg-white px-4 text-sm text-[#141c2e] focus-visible:ring-2 focus-visible:ring-[#50775D]/40 focus-visible:outline-none disabled:opacity-60"
                >
                  <option value="">
                    {ownedGroups.isPending ? 'Načítám skupiny…' : 'Osobní štítek (bez skupiny)'}
                  </option>
                  {ownedGroups.data?.map((group) => (
                    <option key={group.id} value={group.id}>
                      {group.name}
                    </option>
                  ))}
                </select>
                <p id={`${id}-group-help`} className="text-muted-foreground flex gap-2 text-sm">
                  <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                  Pokud nevyberete žádnou skupinu, štítek se bude vztahovat jen k vašim vlastním
                  aktivitám.
                </p>
                {ownedGroups.isError ? (
                  <p role="alert" className="text-destructive text-sm">
                    Skupiny se nepodařilo načíst.{' '}
                    <Button
                      type="button"
                      variant="link"
                      className="h-auto p-0"
                      onClick={() => void ownedGroups.refetch()}
                    >
                      Zkusit znovu
                    </Button>
                  </p>
                ) : null}
              </div>
              <fieldset>
                <legend className="mb-3 text-base font-bold">Barva štítku</legend>
                <div className="flex flex-wrap gap-3.5">
                  {Object.entries(tagColors).map(([color, { label, hex }]) => (
                    <label key={color} title={label} className="relative cursor-pointer">
                      <input
                        type="radio"
                        name="color"
                        value={color}
                        defaultChecked={color === 'blue'}
                        aria-label={label}
                        className="peer sr-only"
                      />
                      <span
                        style={{ backgroundColor: hex }}
                        className="flex size-11 items-center justify-center rounded-full peer-checked:outline-3 peer-checked:outline-offset-2 peer-focus-visible:ring-4 peer-focus-visible:ring-slate-400"
                      >
                        <Check
                          aria-hidden="true"
                          className="invisible size-5 text-white [label:has(input:checked)_&]:visible"
                        />
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>
            </fieldset>
            {error && (
              <p role="alert" className="text-destructive text-sm font-medium">
                {error}
              </p>
            )}
            <div className="flex flex-wrap justify-end gap-4 pt-3">
              <DialogClose
                render={
                  <Button
                    type="button"
                    disabled={saving}
                    className="h-12 rounded-xl bg-[#ecdec8] px-7 font-bold text-[#211e18] hover:bg-[#e1d0b2]"
                  />
                }
              >
                Zrušit
              </DialogClose>
              <Button
                type="submit"
                disabled={saving}
                className="h-12 rounded-xl bg-[#163820] px-8 font-bold text-white hover:bg-[#214d2e]"
              >
                {saving ? 'Ukládám…' : 'Vytvořit'}
              </Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
