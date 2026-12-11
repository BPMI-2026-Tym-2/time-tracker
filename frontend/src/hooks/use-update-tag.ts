'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { UpdateTagRequest } from '@time-tracker/shared';
import { updateTag } from '@/lib/api/tags';

export function useUpdateTag(tagId: string, organizationId: string | null) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: UpdateTagRequest) => updateTag(organizationId, tagId, input),
    onSuccess: async () => {
      const refreshes = [
        queryClient.invalidateQueries({ queryKey: ['tags'] }),
        queryClient.invalidateQueries({ queryKey: ['group-tags'] }),
        queryClient.invalidateQueries({ queryKey: ['categories'] }),
        queryClient.invalidateQueries({ queryKey: ['activities'] }),
        queryClient.invalidateQueries({ queryKey: ['activity-detail'] }),
      ];
      if (organizationId !== null) {
        refreshes.push(
          queryClient.invalidateQueries({
            queryKey: ['organizations', organizationId],
            exact: true,
          }),
        );
      }
      await Promise.all(refreshes);
    },
  });
}
