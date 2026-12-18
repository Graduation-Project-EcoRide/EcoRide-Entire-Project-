import { useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../../api/queryKeys';

/** After a Super Admin action: the lists of admins, settings and the audit log (every action writes a row there) may have changed. */
export function useRefreshSuper() {
  const queryClient = useQueryClient();
  return async () => {
    await Promise.all([queryKeys.admins, queryKeys.settings, queryKeys.auditLog].map((queryKey) => queryClient.invalidateQueries({ queryKey })));
  };
}
