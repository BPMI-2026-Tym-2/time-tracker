'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { deletedTagErrorMessage, deleteTag } from '@/lib/api/tags';

export function useDeleteTag() {
  const queryClient = useQueryClient();

  async function invalidateTagQueries() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['tags'] }),
      queryClient.invalidateQueries({ queryKey: ['group-tags'] }),
      queryClient.invalidateQueries({ queryKey: ['categories'] }),
      queryClient.invalidateQueries({ queryKey: ['activities'] }),
      queryClient.invalidateQueries({ queryKey: ['activity-detail'] }),
    ]);
  }

  return useMutation({
    mutationFn: (tagId: string) => deleteTag(tagId),
    onSuccess: invalidateTagQueries,
    onError: async (error) => {
      if (error instanceof Error && error.message === deletedTagErrorMessage) {
        await invalidateTagQueries();
      }
    },
  });
}
