'use client';

import { useMutation } from '@tanstack/react-query';
import { changePassword, type ChangePasswordInput } from '@/lib/api/profile';

export function useChangePassword() {
  return useMutation({
    mutationFn: (input: ChangePasswordInput) => changePassword(input),
  });
}
