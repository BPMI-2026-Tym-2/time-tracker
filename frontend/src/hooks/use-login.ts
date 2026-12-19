'use client';

import { useMutation } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { authClient } from '@/lib/auth-client';
import { GENERIC_AUTH_ERROR } from '@/lib/errors/auth';
import { loginSchema, type LoginSchema } from '@time-tracker/shared';

export function useLogin() {
  const router = useRouter();

  const loginMutation = useMutation({
    mutationFn: async (values: LoginSchema) => {
      const parsed = loginSchema.safeParse(values);

      if (!parsed.success) {
        const errorMessages = parsed.error.issues.map((error) => error.message).join(', ');

        throw new Error(`Chyba validace: ${errorMessages}`);
      }

      let result;

      try {
        result = await authClient.signIn.email(parsed.data);
      } catch {
        throw new Error(GENERIC_AUTH_ERROR);
      }

      if (result.error) {
        const isInvalidCredentials =
          result.error.code === 'INVALID_EMAIL_OR_PASSWORD' ||
          result.error.message === 'Invalid email or password';

        throw new Error(isInvalidCredentials ? 'Nesprávný e-mail nebo heslo.' : GENERIC_AUTH_ERROR);
      }

      let session;

      try {
        session = await authClient.getSession();
      } catch {
        throw new Error(GENERIC_AUTH_ERROR);
      }

      if (session.error || !session.data) {
        throw new Error(GENERIC_AUTH_ERROR);
      }

      return result.data;
    },
    onSuccess: () => {
      router.replace('/overview');
    },
  });

  const googleMutation = useMutation({
    mutationFn: async () => {
      const frontendUrl = window.location.origin;

      try {
        const result = await authClient.signIn.social({
          provider: 'google',
          disableRedirect: true,
          callbackURL: `${frontendUrl}/overview`,
          errorCallbackURL: `${frontendUrl}/login`,
          fetchOptions: { signal: AbortSignal.timeout(15000) },
        });
        if (result.error || !result.data?.url) throw new Error();
        const target = new URL(result.data.url);
        if (target.origin !== 'https://accounts.google.com') throw new Error();
        window.location.assign(target.href);
      } catch {
        throw new Error('Přihlášení přes Google se nezdařilo. Zkuste to prosím znovu.');
      }
    },
  });

  const resetError = () => {
    loginMutation.reset();
    googleMutation.reset();
  };

  return {
    login: loginMutation.mutate,
    loginPending: loginMutation.isPending,
    loginError: loginMutation.error,
    resetError: resetError,
    loginWithGoogle: googleMutation.mutate,
    googlePending: googleMutation.isPending,
    googleError: googleMutation.error,
    isPending: loginMutation.isPending || googleMutation.isPending,
    error: loginMutation.error ?? googleMutation.error,
  };
}
