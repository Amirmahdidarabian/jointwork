'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { UserPlus, Award, Shield, Users } from 'lucide-react';
import { useJointwork } from '@/components/JointworkProvider';
import { EmptyState, PageHeader } from '@/components/ui/JointworkPrimitives';
import { PROJECT_ROLE_LABELS } from '@/lib/rbac';
import { computeWorkloadSummary } from '@/lib/recommendations';
import { toPersianDigits } from '@/lib/jalali';
import type { ProjectRole } from '@/lib/types';

export default function TeamsAndMembersPage() {
  const { state, getUser, can, apiFetch, refresh, showToast } = useJointwork();
  const [selectedProjectId, setSelectedProjectId] = useState<string>('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const activeProjectId = selectedProjectId || state?.projects[0]?.id || '';

  const teams = useMemo(
    () => state?.teams.filter((t) => t.projectId === activeProjectId) ?? [],
    [state, activeProjectId]
  );

  const memberships = useMemo(
    () => state?.memberships.filter((m) => m.projectId === activeProjectId) ?? [],
    [state, activeProjectId]
  );

  if (!state) return null;

  const canManage = can(activeProjectId, 'manage_members');

  const handleChangeRole = async (userId: string, teamId: string, projectRole: ProjectRole) => {
    setBusyId(userId);
    try {
      const res = await apiFetch('/api/teams', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'update_membership',
          projectId: activeProjectId,
          userId,
          teamId,
          projectRole,
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error || 'خطا در تغییر نقش');
      await refresh();
      showToast('نقش عضو در پروژه به‌روزرسانی شد.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'خطا', 'error');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="مدیریت تیم‌ها و اعضا"
        subtitle="مرور تیم‌های تخصصی معماری، عمران، برق و تأسیسات در هر پروژه و مدیریت عضویت، نقش و ارزیابی مهارت‌ها"
        actions={
          <>
            <Link
              href={`/teams/users?projectId=${activeProjectId}`}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0E7C7B] text-white text-sm font-medium hover:bg-[#0A6261]"
            >
              <UserPlus className="w-4 h-4" />
              <span>افزودن / ویرایش کاربر</span>
            </Link>
            <Link
              href="/teams/skills"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 bg-white text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              <Award className="w-4 h-4 text-[#0E7C7B]" />
              <span>ارزیابی مهارت و عملکرد</span>
            </Link>
            <Link
              href="/teams/roles"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 bg-white text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              <Shield className="w-4 h-4 text-[#0E7C7B]" />
              <span>نقش‌ها و دسترسی‌ها</span>
            </Link>
          </>
        }
      />

      {/* Project Selector */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <label htmlFor="team-proj" className="text-xs font-semibold text-slate-600">
            پروژه فعال:
          </label>
          <select
            id="team-proj"
            value={activeProjectId}
            onChange={(e) => setSelectedProjectId(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
          >
            {state.projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>
        </div>
        <div className="text-xs text-slate-500 tabular-nums">
          {toPersianDigits(teams.length)} تیم تخصصی · {toPersianDigits(memberships.length)} عضو فعال
        </div>
      </div>

      {teams.length === 0 ? (
        <EmptyState title="تیمی برای این پروژه تعریف نشده است" />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {teams.map((team) => {
            const teamMembers = memberships.filter((m) => m.teamId === team.id);
            return (
              <section
                key={team.id}
                className="bg-white border border-slate-200 rounded-xl overflow-hidden"
              >
                <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                  <div className="flex items-center gap-2 font-bold text-sm text-[#0F2537]">
                    <Users className="w-4 h-4 text-[#0E7C7B]" />
                    <span>{team.name}</span>
                  </div>
                  <span className="text-xs text-slate-500 tabular-nums">
                    {toPersianDigits(teamMembers.length)} عضو
                  </span>
                </div>

                <div className="divide-y divide-slate-100">
                  {teamMembers.length === 0 ? (
                    <div className="p-5 text-xs text-slate-500">عضوی در این تیم تخصیص داده نشده است.</div>
                  ) : (
                    teamMembers.map((mem) => {
                      const u = getUser(mem.userId);
                      if (!u) return null;
                      const assessment = state.skillAssessments.find(
                        (a) => a.userId === u.id && a.discipline === team.discipline
                      );
                      const workload = computeWorkloadSummary(u, state.tasks);
                      return (
                        <div
                          key={mem.id}
                          className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div
                              style={{ backgroundColor: u.avatarColor }}
                              className="w-9 h-9 rounded-full text-white text-xs font-bold flex items-center justify-center shrink-0"
                            >
                              {u.avatarInitials}
                            </div>
                            <div className="min-w-0">
                              <div className="text-sm font-bold text-[#0F2537] truncate">
                                {u.fullName}
                              </div>
                              <div className="text-xs text-slate-500 truncate">
                                {u.jobTitle}
                                {assessment && (
                                  <span className="text-[#0D7A72] font-semibold">
                                    {' '}
                                    · امتیاز مهارت: {toPersianDigits(assessment.overallScore)}/۱۰۰
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                                بار کاری: {toPersianDigits(workload.activeTaskCount)} کار فعال (
                                {workload.statusLabel})
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            {canManage ? (
                              <select
                                aria-label={`نقش ${u.fullName}`}
                                value={mem.projectRole}
                                disabled={busyId === u.id}
                                onChange={(e) =>
                                  void handleChangeRole(
                                    u.id,
                                    mem.teamId,
                                    e.target.value as ProjectRole
                                  )
                                }
                                className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                              >
                                <option value="project_manager">مدیر پروژه</option>
                                <option value="team_lead">سرپرست تیم</option>
                                <option value="team_member">عضو تیم</option>
                              </select>
                            ) : (
                              <span className="px-2.5 py-1 rounded-md bg-slate-100 text-slate-700 text-xs font-semibold">
                                {PROJECT_ROLE_LABELS[mem.projectRole]}
                              </span>
                            )}
                            <Link
                              href={`/teams/users?projectId=${activeProjectId}&userId=${u.id}`}
                              className="text-xs font-semibold text-[#0E7C7B] hover:underline"
                            >
                              ویرایش
                            </Link>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
