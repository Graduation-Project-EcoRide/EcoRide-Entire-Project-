import type { ReactNode } from 'react';
import { canOpen, type ModuleId } from '../../app/modules';
import { NoAccessPage } from '../../pages/NoAccessPage';
import { useAuth } from './AuthContext';

/**
 * The guard of a module's page (roadmap A2, step 4): a page of another role shows "No access" in place. This is for the screen only;
 * the server refuses the calls of a wrong role anyway (F40, roadmap A-2.2).
 */
export function RequireModule({ id, children }: { id: ModuleId; children: ReactNode }) {
  const { state } = useAuth();
  if (state.status !== 'signedIn' || !canOpen(state.admin.role, id)) return <NoAccessPage />;
  return <>{children}</>;
}
