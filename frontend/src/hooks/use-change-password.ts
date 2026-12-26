'use client';

import { useMutation } from '@tanstack/react-query';
import { changePassword } from '@/lib/api/profile';

export function useChangePassword() {
  return useMutation({
    mutationFn: changePassword,
    gcTime: 0,
  });
}
