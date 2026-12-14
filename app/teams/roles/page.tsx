'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Shield, ArrowRight } from 'lucide-react';
import { useJointwork } from '@/components/JointworkProvider';
import { ErrorBanner, PageHeader, PermissionDenied } from '@/components/ui/JointworkPrimitives';
import {
  ALL_PERMISSIONS,
  PERMISSION_LABELS,
  PROJECT_ROLE_LABELS,
  createDefaultRolePermissions,
} from '@/lib/rbac';
import type { PermissionKey, ProjectRole } from '@/lib/types';

const ROLES: Exclude<ProjectRole, 'client' | 'partner'>[] = ['project_manager', 'team_lead', 'team_member'];

export default function RolesAndPermissionsPage() {
  const { state, can, apiFetch, refresh, showToast } = useJointwork();
  const selectedProjectId = useSearchParams().get('projectId');
  const router = useRouter();
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!state) return null;
  const activeProjectId = state?.projects.find(p => p.id === selectedProjectId)?.id || state.projects[0]?.id || '';
  const canManageRoles = can(activeProjectId, 'manage_roles');

  const matrix =
    state.rolePermissions.find((rp) => rp.projectId === activeProjectId) ??
    createDefaultRolePermissions(activeProjectId);

  const togglePermission = async (role: ProjectRole, perm: PermissionKey, currentVal: boolean) => {
    if (!canManageRoles) return;
    setBusyKey(`${role}:${perm}`);
    setError(null);
    try {
      const res = await apiFetch('/api/teams', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'update_role_permissions',
          projectId: activeProjectId,
          role,
          permissions: { [perm]: !currentVal },
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error || 'خطا در به‌روزرسانی دسترسی');
      await refresh();
      showToast('ماتریس دسترسی نقش در این پروژه ذخیره شد.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا');
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="نقش‌ها و دسترسی‌ها"
        subtitle="مدیریت مجوزهای سطح پروژه برای هر نقش (شامل کنترل خرید، تأیید فاکتور، BIM و سوابق فعالیت)"
        actions={
          <Link
            href={"/teams?projectId=" + activeProjectId}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 bg-white text-sm text-slate-700 hover:bg-slate-50"
          >
            <ArrowRight className="w-4 h-4" />
            <span>بازگشت به تیم‌ها</span>
          </Link>
        }
      />

      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Shield className="w-4 h-4 text-[#0E7C7B]" />
          <label htmlFor="role-proj" className="text-xs font-semibold text-slate-600">
            پروژه:
          </label>
          <select
            id="role-proj"
            value={activeProjectId}
            onChange={(e) => router.replace('/teams/roles?projectId=' + e.target.value)}
            className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
          >
            {state.projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>
        </div>
        {!canManageRoles && (
          <span className="text-xs text-amber-800 bg-amber-50 border border-amber-200 px-3 py-1 rounded-lg">
            فقط خواندنی — برای ویرایش دسترسی‌ها با نقش مدیر پروژه وارد شوید.
          </span>
        )}
      </div>

      {error && <ErrorBanner message={error} />}

      {!activeProjectId ? (
        <PermissionDenied />
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs sm:text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-3.5 px-5 font-semibold">مجوز / قابلیت در پروژه</th>
                  {ROLES.map((r) => (
                    <th key={r} className="py-3.5 px-4 font-semibold text-center">
                      {PROJECT_ROLE_LABELS[r]}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {ALL_PERMISSIONS.map((perm) => (
                  <tr key={perm} className="hover:bg-slate-50/70">
                    <td className="py-3.5 px-5 font-medium text-[#0F2537]">
                      {PERMISSION_LABELS[perm]}
                    </td>
                    {ROLES.map((role) => {
                      const val = Boolean(matrix.roles[role]?.[perm]);
                      const locked =
                        role === 'project_manager' &&
                        (perm === 'manage_roles' || perm === 'view_project');
                      const isBusy = busyKey === `${role}:${perm}`;
                      return (
                        <td key={role} className="py-3.5 px-4 text-center">
                          <input
                            type="checkbox"
                            checked={val}
                            disabled={!canManageRoles || locked || isBusy}
                            aria-label={`${PERMISSION_LABELS[perm]} برای ${PROJECT_ROLE_LABELS[role]}`}
                            onChange={() => void togglePermission(role, perm, val)}
                            className="w-4 h-4 accent-[#0E7C7B] cursor-pointer disabled:opacity-50"
                          />
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
