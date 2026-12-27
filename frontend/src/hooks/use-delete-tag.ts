'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { deletedTagErrorMessage, deleteTag } from '@/lib/api/tags';

export function useDeleteTag() {
  const queryClient = useQueryClient();

  async function invalidateTagQueries(organizationId?: string | null) {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['tags'] }),
      queryClient.invalidateQueries({ queryKey: ['group-tags'] }),
      queryClient.invalidateQueries({ queryKey: ['categories'] }),
      queryClient.invalidateQueries({ queryKey: ['activities'] }),
      queryClient.invalidateQueries({ queryKey: ['activity-detail'] }),
      ...(organizationId
        ? [queryClient.invalidateQueries({ queryKey: ['organizations', organizationId] })]
        : []),
    ]);
  }

  return useMutation({
    mutationFn: ({ tagId, organizationId }: { tagId: string; organizationId?: string | null }) =>
      deleteTag(tagId, organizationId),
    onSuccess: (_result, { organizationId }) => invalidateTagQueries(organizationId),
    onError: async (error, { organizationId }) => {
      if (error instanceof Error && error.message === deletedTagErrorMessage) {
        await invalidateTagQueries(organizationId);
      }
    },
  });
}
