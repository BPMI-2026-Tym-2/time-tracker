import { useMutation, useQueryClient } from '@tanstack/react-query';
import { transferOrganizationOwnership, type ApiError } from '@/lib/api/organizations';

export function useTransferOrganizationOwnership(organizationId: string) {
  const queryClient = useQueryClient();

  return useMutation<void, ApiError, string>({
    mutationFn: (memberId) => transferOrganizationOwnership(organizationId, memberId),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['organizations', organizationId] }),
        queryClient.invalidateQueries({ queryKey: ['organizations', organizationId, 'members'] }),
        queryClient.invalidateQueries({ queryKey: ['organizations'] }),
        queryClient.invalidateQueries({ queryKey: ['organization-settings', organizationId] }),
      ]);
    },
    onError: async (error) => {
      if (error.statusCode === 403) {
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ['organizations', organizationId] }),
          queryClient.invalidateQueries({ queryKey: ['organizations'] }),
          queryClient.invalidateQueries({ queryKey: ['organization-settings', organizationId] }),
        ]);
      }
    },
  });
}
