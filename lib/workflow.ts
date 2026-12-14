import type { JointworkState } from '../components/JointworkProvider';
import { createDefaultRolePermissions } from './rbac';

export function reviewQueue(state: Pick<JointworkState,'myRoles'|'rolePermissions'|'decisions'|'reports'|'tasks'|'designInbox'>, projectId = '') {
  const scope = (p: string) => !projectId || projectId === 'all' || projectId === p;
  const canReview = (p: string) => {
    const role = state.myRoles[p];
    if (!role || role === 'client' || role === 'partner') return false;
    const matrix = state.rolePermissions.find(r => r.projectId === p) ?? createDefaultRolePermissions(p);
    return scope(p) && matrix.roles[role]?.approve_changes;
  };
  const decisions = state.decisions.filter(d => d.status === 'pending_review' && canReview(d.projectId));
  const reports = state.reports.filter(r => r.status === 'pending_review' && canReview(r.projectId));
  const tasks = state.tasks.filter(t => t.status === 'pending_review' && canReview(t.projectId));
  const cases = (state.designInbox ?? []).filter(i => scope(i.projectId) && i.actionable);
  return {decisions, reports, tasks, cases, count: decisions.length + reports.length + tasks.length + cases.length};
}

export function projectDestination(pathname: string, next: string) {
  if (pathname === '/approvals') return next ? `/approvals?projectId=${next}` : '/approvals';
  if (pathname === '/') return next ? `/?projectId=${next}` : '/';
  if (['/decisions', '/reports', '/audit'].includes(pathname)) return '/projects/' + next + pathname;
  const section = pathname.split('/')[1] === 'projects' ? pathname.split('/')[3] : '';
  const list = pathname.startsWith('/reports/') ? 'reports' : section;
  return '/projects/' + next + (list && ['decisions','tasks','meetings','files','team','gantt','organization','reports','procurement','audit','bim'].includes(list) ? '/' + list : '');
}
