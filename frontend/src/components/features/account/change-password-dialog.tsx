'use client';

import { useId, useRef, useState, type FormEvent } from 'react';
import { CircleAlert, Eye, EyeOff, X } from 'lucide-react';
import { passwordSchema } from '@time-tracker/shared';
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
import { toast } from '@/components/ui/toast';
import { useChangePassword } from '@/hooks/use-change-password';
import {
  ChangePasswordApiError,
  changePasswordErrorMessage,
  passwordMismatchMessage,
  type ChangePasswordInput,
  type PasswordFieldName,
} from '@/lib/api/profile';
import { authClient } from '@/lib/auth-client';
import { cn } from '@/lib/utils';

export type ChangePasswordDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess?: () => void;
};

const emptyValues: ChangePasswordInput = {
  currentPassword: '',
  newPassword: '',
  confirmPassword: '',
};

const initialVisibility: Record<PasswordFieldName, boolean> = {
  currentPassword: false,
  newPassword: false,
  confirmPassword: false,
};

const passwordFields: {
  name: PasswordFieldName;
  label: string;
  autoComplete: string;
}[] = [
  { name: 'currentPassword', label: 'Současné heslo', autoComplete: 'current-password' },
  { name: 'newPassword', label: 'Nové heslo', autoComplete: 'new-password' },
  { name: 'confirmPassword', label: 'Potvrzení nového hesla', autoComplete: 'new-password' },
];

function validatePasswordForm(
  values: ChangePasswordInput,
): Partial<Record<PasswordFieldName, string>> {
  const errors: Partial<Record<PasswordFieldName, string>> = {};

  if (values.currentPassword.length === 0) {
    errors.currentPassword = 'Současné heslo je povinné.';
  }

  if (!/^\S*$/.test(values.newPassword)) {
    errors.newPassword = 'Mezery nejsou povoleny.';
  } else {
    const parsed = passwordSchema.safeParse(values.newPassword);
    if (!parsed.success) {
      errors.newPassword = parsed.error.issues[0]?.message ?? 'Neplatné nové heslo.';
    }
  }

  if (values.newPassword !== values.confirmPassword) {
    errors.confirmPassword = passwordMismatchMessage;
  }

  return errors;
}

export function ChangePasswordDialog({ open, onOpenChange, onSuccess }: ChangePasswordDialogProps) {
  const id = useId();
  const { data: session } = authClient.useSession();
  const mutation = useChangePassword();
  const currentInputRef = useRef<HTMLInputElement>(null);
  const newInputRef = useRef<HTMLInputElement>(null);
  const confirmInputRef = useRef<HTMLInputElement>(null);
  const [values, setValues] = useState<ChangePasswordInput>(emptyValues);
  const [visible, setVisible] = useState<Record<PasswordFieldName, boolean>>(initialVisibility);
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<PasswordFieldName, string>>>({});
  const [generalError, setGeneralError] = useState<string | null>(null);
  const saving = mutation.isPending;

  const fieldRefs: Record<PasswordFieldName, React.RefObject<HTMLInputElement | null>> = {
    currentPassword: currentInputRef,
    newPassword: newInputRef,
    confirmPassword: confirmInputRef,
  };

  function resetForm() {
    setValues(emptyValues);
    setVisible(initialVisibility);
    setFieldErrors({});
    setGeneralError(null);
    mutation.reset();
  }

  function handleOpenChange(nextOpen: boolean) {
    if (saving) return;
    if (!nextOpen) {
      resetForm();
    }
    onOpenChange(nextOpen);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    event.stopPropagation();
    if (saving) return;

    const errors = validatePasswordForm(values);
    const firstInvalidField = passwordFields.find(({ name }) => Boolean(errors[name]))?.name;
    if (firstInvalidField) {
      setFieldErrors(errors);
      setGeneralError(null);
      fieldRefs[firstInvalidField].current?.focus();
      return;
    }

    setFieldErrors({});
    setGeneralError(null);

    mutation.mutate(values, {
      onSuccess: (result) => {
        resetForm();
        onOpenChange(false);
        toast.add({
          type: 'success',
          title: result.message,
        });
        onSuccess?.();
      },
      onError: (failure) => {
        if (failure instanceof ChangePasswordApiError && failure.field) {
          setFieldErrors({ [failure.field]: failure.message });
          fieldRefs[failure.field].current?.focus();
          return;
        }
        setGeneralError(
          failure instanceof Error && failure.message
            ? failure.message
            : changePasswordErrorMessage,
        );
      },
    });
  }

  if (!session?.user.id) {
    return null;
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        initialFocus={currentInputRef}
        showCloseButton={false}
        className="font-figtree max-h-[calc(100dvh-2rem)] gap-5 overflow-y-auto rounded-[10px] border border-[#ECDFCA] bg-white p-6 text-[#1C3123] shadow-xl sm:max-w-[460px]"
      >
        <DialogHeader className="gap-1 pr-10">
          <DialogTitle className="font-figtree text-2xl leading-tight font-bold text-[#1C3123]">
            Změna uživatelského hesla
          </DialogTitle>
          <DialogDescription className="sr-only">
            Zadejte své současné heslo a nastavte nové heslo.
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

        <form noValidate onSubmit={handleSubmit} className="space-y-4">
          <fieldset disabled={saving} className="space-y-4">
            {passwordFields.map(({ name, label, autoComplete }) => {
              const inputId = `${id}-${name}`;
              const errorId = `${id}-${name}-error`;
              const fieldError = fieldErrors[name];
              const isVisible = visible[name];

              return (
                <div key={name} className="space-y-1.5">
                  <Label htmlFor={inputId} className="text-sm font-semibold text-[#1C3123]">
                    {label}
                  </Label>
                  <div className="relative">
                    <Input
                      id={inputId}
                      ref={fieldRefs[name]}
                      name={name}
                      type={isVisible ? 'text' : 'password'}
                      autoComplete={autoComplete}
                      value={values[name]}
                      aria-invalid={Boolean(fieldError)}
                      aria-describedby={fieldError ? errorId : undefined}
                      onChange={(event) => {
                        const nextValue = event.currentTarget.value;
                        setValues((previous) => ({ ...previous, [name]: nextValue }));
                        setFieldErrors((previous) => {
                          if (!previous[name]) return previous;
                          const next = { ...previous };
                          delete next[name];
                          return next;
                        });
                        setGeneralError(null);
                      }}
                      className={cn(
                        'h-11 rounded-[10px] pr-11 pl-3.5 text-[#1C3123]',
                        fieldError
                          ? 'border-[#BA3B37] bg-[#BA3B37]/5 focus-visible:border-[#BA3B37] focus-visible:ring-[#BA3B37]/25'
                          : 'border-[#D8CBB5] bg-white focus-visible:border-[#50775D] focus-visible:ring-[#50775D]/30',
                      )}
                    />
                    <button
                      type="button"
                      disabled={saving}
                      aria-label={isVisible ? 'Skrýt heslo' : 'Zobrazit heslo'}
                      aria-pressed={isVisible}
                      onClick={() =>
                        setVisible((previous) => ({ ...previous, [name]: !previous[name] }))
                      }
                      className="absolute top-1/2 right-1.5 inline-flex size-8 -translate-y-1/2 items-center justify-center rounded-[10px] text-[#1C3123]/65 transition-colors hover:bg-[#ECDFCA]/70 hover:text-[#1C3123] focus-visible:ring-2 focus-visible:ring-[#50775D] focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50"
                    >
                      {isVisible ? (
                        <EyeOff className="size-4" aria-hidden="true" />
                      ) : (
                        <Eye className="size-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                  {fieldError ? (
                    <p
                      id={errorId}
                      role="alert"
                      className="flex items-start gap-1.5 text-xs font-semibold text-[#BA3B37]"
                    >
                      <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                      <span>{fieldError}</span>
                    </p>
                  ) : null}
                </div>
              );
            })}
          </fieldset>

          {generalError ? (
            <p
              role="alert"
              className="rounded-[10px] border border-[#BA3B37]/30 bg-[#BA3B37]/10 px-3.5 py-2.5 text-sm font-medium text-[#BA3B37]"
            >
              {generalError}
            </p>
          ) : null}

          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2">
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
        </form>
      </DialogContent>
    </Dialog>
  );
}
