'use client';

import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { LoginForm } from '@/components/features/auth/login-form';
import { useLogin } from '@/hooks/use-login';
import { loginSchema, type LoginSchema } from '@time-tracker/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm, type SubmitHandler } from 'react-hook-form';

export default function LoginPage() {
  return (
    <Suspense>
      <Login />
    </Suspense>
  );
}

function Login() {
  const params = useSearchParams();
  const callbackError = params.has('error')
    ? 'Přihlášení přes Google nebylo dokončeno. Zkuste to prosím znovu.'
    : undefined;
  const form = useForm<LoginSchema>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      email: '',
      password: '',
    },
    mode: 'onChange',
    reValidateMode: 'onChange',
  });

  const { login, loginPending, googlePending, loginWithGoogle, isPending, error, resetError } =
    useLogin();

  const onSubmit: SubmitHandler<LoginSchema> = (data) => {
    resetError();
    login(data);
  };

  return (
    <LoginForm
      form={form}
      onSubmit={onSubmit}
      loginPending={loginPending}
      googlePending={googlePending}
      isPending={isPending}
      errorMessage={error instanceof Error ? error.message : callbackError}
      onGoogleLogin={() => {
        resetError();
        loginWithGoogle();
      }}
    />
  );
}
