'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { deleteCategory } from '@/lib/api/categories';

type DeleteCategoryInput = {
  categoryId: string;
  organizationId: string | null;
};

export function useDeleteCategory() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ categoryId }: DeleteCategoryInput) => deleteCategory(categoryId),
    onSuccess: async (_result, { organizationId }) => {
      const refreshes = [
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
