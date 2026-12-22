import { useMutation, useQueryClient } from '@tanstack/react-query';
import { transferOrganizationOwnership, type ApiError } from '@/lib/api/organizations';

export function useTransferOrganizationOwnership(
  organizationId: string,
  onTransferred: () => void,
) {
  const queryClient = useQueryClient();

  function refreshOrganizations() {
    return Promise.all([
      queryClient.invalidateQueries({ queryKey: ['organizations'] }),
      queryClient.invalidateQueries({ queryKey: ['organization-settings', organizationId] }),
    ]);
  }

  return useMutation<void, ApiError, string>({
    mutationFn: (memberId) => transferOrganizationOwnership(organizationId, memberId),
    onSuccess: async () => {
      // Refreshing the role can unmount the owner-only dialog.
      onTransferred();
      await refreshOrganizations();
    },
    onError: async (error) => {
      if (error.statusCode === 403) await refreshOrganizations();
    },
  });
}
