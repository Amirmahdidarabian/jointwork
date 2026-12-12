import type {
  DatabaseState,
  PermissionKey,
  Project,
  ProjectMembership,
  ProjectRole,
  ProjectRolePermissions,
} from './types';
import { isPortalRole } from './projectOrganization';

export const PROJECT_ROLE_LABELS: Record<ProjectRole, string> = {
  project_manager: 'مدیر پروژه',
  team_lead: 'سرپرست تیم',
  team_member: 'عضو تیم',
  client: 'کارفرما / نمایندهٔ مجاز',
  partner: 'همکار بیرونی / ناظر',
};

export const PERMISSION_LABELS: Record<PermissionKey, string> = {
  view_project: 'مشاهده پروژه و داشبورد',
  manage_members: 'مدیریت تیم‌ها، اعضا و ارزیابی مهارت',
  assign_tasks: 'تعریف و تخصیص کارها و قفل تاریخ',
  update_progress: 'ثبت پیشرفت و ارسال تکمیل کار',
  approve_changes: 'بررسی و تأیید گزارش‌ها و تغییرات گانت',
  manage_files: 'بارگذاری و مدیریت مستندات پروژه',
  access_meetings: 'دسترسی به جلسات، صوت و پیاده‌سازی',
  manage_roles: 'مدیریت نقش‌ها و دسترسی‌های پروژه',
  manage_procurement: 'ثبت خرید، تحویل و مصرف مصالح',
  verify_invoices: 'بررسی و استعلام فاکتور و نهایی‌کردن خرید',
  manage_bim: 'مدیریت مدل‌های IFC، فهرست‌بها و برآورد هزینه',
  view_activity_logs: 'مشاهده سوابق فعالیت کاربر و بررسی تأخیر',
};

export const ALL_PERMISSION_KEYS: PermissionKey[] = [
  'view_project',
  'manage_members',
  'assign_tasks',
  'update_progress',
  'approve_changes',
  'manage_files',
  'access_meetings',
  'manage_roles',
  'manage_procurement',
  'verify_invoices',
  'manage_bim',
  'view_activity_logs',
];

export const ALL_PERMISSIONS = ALL_PERMISSION_KEYS;

export function createDefaultRolePermissions(projectId: string): ProjectRolePermissions {
  return {
    projectId,
    roles: {
      project_manager: {
        view_project: true,
        manage_members: true,
        assign_tasks: true,
        update_progress: true,
        approve_changes: true,
        manage_files: true,
        access_meetings: true,
        manage_roles: true,
        manage_procurement: true,
        verify_invoices: true,
        manage_bim: true,
        view_activity_logs: true,
      },
      team_lead: {
        view_project: true,
        manage_members: false,
        assign_tasks: true,
        update_progress: true,
        approve_changes: false,
        manage_files: true,
        access_meetings: true,
        manage_roles: false,
        manage_procurement: true,
        verify_invoices: false,
        manage_bim: true,
        view_activity_logs: true,
      },
      team_member: {
        view_project: true,
        manage_members: false,
        assign_tasks: false,
        update_progress: true,
        approve_changes: false,
        manage_files: false,
        access_meetings: true,
        manage_roles: false,
        manage_procurement: false,
        verify_invoices: false,
        manage_bim: false,
        view_activity_logs: false,
      },
    },
  };
}

export function getUserMembership(
  db: DatabaseState,
  userId: string,
  projectId: string
): ProjectMembership | undefined {
  return db.memberships.find((m) => m.userId === userId && m.projectId === projectId);
}

export function getUserProjectRole(
  db: DatabaseState,
  userId: string,
  projectId: string
): ProjectRole | null {
  return getUserMembership(db, userId, projectId)?.projectRole ?? null;
}

export function hasProjectPermission(
  db: DatabaseState,
  userId: string,
  projectId: string,
  permission: PermissionKey
): boolean {
  const role = getUserProjectRole(db, userId, projectId);
  if (!role || isPortalRole(role)) return false;
  if (permission === 'verify_invoices') {
    const user = db.users.find((u) => u.id === userId);
    if (user?.isFinanceReviewer) return true;
  }
  const matrix =
    db.rolePermissions.find((rp) => rp.projectId === projectId) ??
    createDefaultRolePermissions(projectId);
  return Boolean(matrix.roles[role]?.[permission]);
}

export function isSystemAdminUser(db: DatabaseState, userId: string): boolean {
  const user = db.users.find((u) => u.id === userId);
  if (!user) return false;
  if (user.isSystemAdmin === true) return true;
  const hasExplicitAdmin = db.users.some((u) => u.isSystemAdmin === true);
  return !hasExplicitAdmin && db.users[0]?.id === userId;
}

export function getAccessibleProjects(db: DatabaseState, userId: string): Project[] {
  const allowedIds = new Set(
    db.memberships
      .filter(
        (m) => m.userId === userId && hasProjectPermission(db, userId, m.projectId, 'view_project')
      )
      .map((m) => m.projectId)
  );
  return db.projects.filter((p) => allowedIds.has(p.id));
}

export function getEligibleReportRecipients(
  db: DatabaseState,
  projectId: string,
  excludeUserId?: string
): Array<{ userId: string; fullName: string; roleLabel: string; jobTitle: string }> {
  const members = db.memberships.filter((m) => m.projectId === projectId);
  const results: Array<{ userId: string; fullName: string; roleLabel: string; jobTitle: string }> =
    [];

  for (const m of members) {
    if (excludeUserId && m.userId === excludeUserId) continue;
    const canApprove = hasProjectPermission(db, m.userId, projectId, 'approve_changes');
    if (canApprove) {
      const user = db.users.find((u) => u.id === m.userId);
      if (user) {
        results.push({
          userId: user.id,
          fullName: user.fullName,
          roleLabel: PROJECT_ROLE_LABELS[m.projectRole],
          jobTitle: user.jobTitle,
        });
      }
    }
  }
  return results;
}
