'use client';

import React, { Suspense, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Save, ArrowRight } from 'lucide-react';
import { useJointwork } from '@/components/JointworkProvider';
import { ErrorBanner, PageHeader } from '@/components/ui/JointworkPrimitives';
import { getTeamParty, positionsForTeam, PROJECT_PARTIES, rolesForParty } from '@/lib/projectOrganization';
import type { ProjectParty } from '@/lib/projectOrganization';
import { PROJECT_ROLE_LABELS } from '@/lib/rbac';
import type { DisciplineKey, ProjectRole } from '@/lib/types';

function UserFormContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const projectId = searchParams.get('projectId') || '';
  const initialUserId = searchParams.get('userId') || '';

  const { state, apiFetch, refresh, showToast } = useJointwork();

  const [mode, setMode] = useState<'new' | 'edit'>(initialUserId ? 'edit' : 'new');
  const [selectedUserId, setSelectedUserId] = useState(initialUserId);
  const [draftOverrides, setDraftOverrides] = useState<{
    fullName?: string;
    email?: string;
    phone?: string;
    jobTitle?: string;
    primaryDiscipline?: DisciplineKey;
    teamId?: string;
    projectRole?: ProjectRole;
    party?: ProjectParty;
    positionTitle?: string;
  }>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [inviteUrl, setInviteUrl] = useState('');
  const [createInvite, setCreateInvite] = useState(false);

  const activeProjectId = state?.projects.find(p => p.id === projectId)?.id || state?.projects[0]?.id || '';
  const [draftProject, setDraftProject] = useState(activeProjectId);
  if (draftProject !== activeProjectId) {
    setDraftProject(activeProjectId);
    setDraftOverrides(p => ({ ...p, party: undefined, teamId: undefined, projectRole: undefined, positionTitle: undefined }));
    setInviteUrl('');
    setError(null);
  }
  const projectTeams = useMemo(
    () => state?.teams.filter((t) => t.projectId === activeProjectId) ?? [],
    [state, activeProjectId]
  );

  const effectiveSelectedUserId =
    mode === 'edit' ? selectedUserId || state?.users[0]?.id || '' : '';
  const existingUser =
    mode === 'edit'
      ? state?.users.find((item) => item.id === effectiveSelectedUserId)
      : undefined;
  const existingMembership =
    mode === 'edit' && effectiveSelectedUserId
      ? state?.memberships.find(
          (m) => m.projectId === activeProjectId && m.userId === effectiveSelectedUserId
        )
      : undefined;

  const fullName = draftOverrides.fullName ?? existingUser?.fullName ?? '';
  const email = draftOverrides.email ?? existingUser?.email ?? '';
  const phone = draftOverrides.phone ?? existingUser?.phone ?? '';
  const jobTitle = draftOverrides.jobTitle ?? existingUser?.jobTitle ?? '';
  const primaryDiscipline =
    draftOverrides.primaryDiscipline ?? existingUser?.primaryDiscipline ?? 'architecture';
  const savedTeam = projectTeams.find((team) => team.id === existingMembership?.teamId);
  const party = draftOverrides.party ?? getTeamParty(savedTeam);
  const eligibleTeams = projectTeams.filter((team) => getTeamParty(team) === party);
  const teamId = draftOverrides.teamId ??
    eligibleTeams.find((team) => team.id === existingMembership?.teamId)?.id ??
    eligibleTeams.find((team) => team.discipline === primaryDiscipline)?.id ??
    eligibleTeams[0]?.id ?? '';
  const positions = positionsForTeam(eligibleTeams.find((team) => team.id === teamId));
  const positionTitle = draftOverrides.positionTitle ?? existingMembership?.positionTitle ?? '';
  const roles = rolesForParty(party);
  const selectedRole = draftOverrides.projectRole ?? existingMembership?.projectRole;
  const projectRole = selectedRole && roles.includes(selectedRole)
    ? selectedRole : party === 'contractor' ? 'team_member' : roles[0];

  const generateInvitation = async (userId: string) => {
    const response = await apiFetch('/api/teams', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'invite_user', userId, projectId: activeProjectId }),
    });
    const result = await response.json();
    if (!response.ok || !result.path) throw new Error(result.error || 'خطا در ایجاد دعوت‌نامه');
    setInviteUrl(new URL(result.path, window.location.origin).href);
  };

  if (!state) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!fullName.trim() || !(jobTitle.trim() || positionTitle.trim()) || (activeProjectId && !teamId)) {
      setError('نام و سمت شغلی را وارد کنید و برای عضویت، تیم را انتخاب کنید.');
      return;
    }
    setSaving(true);
    try {
      const res = await apiFetch('/api/teams', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'upsert_user',
          userId: mode === 'edit' ? effectiveSelectedUserId : undefined,
          projectId: activeProjectId,
          fullName: fullName.trim(),
          email: email.trim(),
          phone: phone.trim(),
          jobTitle: jobTitle.trim() || positionTitle.trim(),
          positionTitle,
          primaryDiscipline,
          teamId,
          projectRole,
        }),
      });
      const json = (await res.json()) as { error?: string; user?: { id: string } };
      if (!res.ok) throw new Error(json.error || 'خطا در ذخیره اطلاعات کاربر');
      await refresh();
      showToast('اطلاعات کاربر و عضویت پروژه ذخیره شد.');
      if (createInvite && activeProjectId && json.user) {
        setSelectedUserId(json.user.id);
        setMode('edit');
        await generateInvitation(json.user.id);
      } else {
        router.push('/teams?projectId=' + activeProjectId);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-3xl space-y-6">
      <PageHeader
        title="افزودن و ویرایش کاربر"
        subtitle="هویت حرفه‌ای و عنوان شغلی کاربر مستقل از نقش پروژه‌ای او در هر پروژه نگهداری می‌شود."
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

      {/* Mode Switch */}
      <div className="inline-flex p-1 bg-slate-200/70 rounded-lg gap-1">
        <button
          type="button"
          onClick={() => {
            setMode('new');
            setSelectedUserId('');
            setDraftOverrides({});
          }}
          className={`px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors ${
            mode === 'new' ? 'bg-white text-[#0F2537] shadow-xs' : 'text-slate-600'
          }`}
        >
          کاربر جدید
        </button>
        <button
          type="button"
          onClick={() => {
            setMode('edit');
            setDraftOverrides({});
            if (!selectedUserId && state.users[0]) setSelectedUserId(state.users[0].id);
          }}
          className={`px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors ${
            mode === 'edit' ? 'bg-white text-[#0F2537] shadow-xs' : 'text-slate-600'
          }`}
        >
          ویرایش یا تخصیص کاربر موجود
        </button>
      </div>

      {error && <ErrorBanner message={error} />}

      <form
        onSubmit={handleSubmit}
        className="bg-white border border-slate-200 rounded-xl p-6 space-y-5"
      >
        {mode === 'edit' && (
          <div>
            <label htmlFor="usr-select" className="block text-xs font-semibold text-slate-700 mb-1.5">
              انتخاب کاربر موجود
            </label>
            <select
              id="usr-select"
              value={effectiveSelectedUserId}
              onChange={(e) => {
                setSelectedUserId(e.target.value);
                setDraftOverrides({});
              }}
              className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg bg-white"
            >
              {state.users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.fullName} — {u.jobTitle}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div>
            <label htmlFor="usr-name" className="block text-xs font-semibold text-slate-700 mb-1.5">
              نام و نام خانوادگی *
            </label>
            <input
              id="usr-name"
              type="text"
              required
              value={fullName}
              onChange={(e) => setDraftOverrides((p) => ({ ...p, fullName: e.target.value }))}
              placeholder="مثلاً: نیما حسینی"
              className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#0E7C7B]"
            />
          </div>

          <div>
            <label htmlFor="usr-job" className="block text-xs font-semibold text-slate-700 mb-1.5">
              عنوان شغلی تخصصی (مجزا از نقش پروژه) *
            </label>
            <input
              id="usr-job"
              type="text"
              required
              value={jobTitle}
              onChange={(e) => setDraftOverrides((p) => ({ ...p, jobTitle: e.target.value }))}
              placeholder="مثلاً: مهندس تأسیسات مکانیکی"
              className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#0E7C7B]"
            />
          </div>

          <div>
            <label htmlFor="usr-email" className="block text-xs font-semibold text-slate-700 mb-1.5">
              ایمیل سازمانی
            </label>
            <input
              id="usr-email"
              type="email"
              value={email}
              onChange={(e) => setDraftOverrides((p) => ({ ...p, email: e.target.value }))}
              placeholder="name@jointwork.ir"
              dir="ltr"
              className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#0E7C7B]"
            />
          </div>

          <div>
            <label htmlFor="usr-phone" className="block text-xs font-semibold text-slate-700 mb-1.5">
              شماره تماس
            </label>
            <input
              id="usr-phone"
              type="text"
              value={phone}
              onChange={(e) => setDraftOverrides((p) => ({ ...p, phone: e.target.value }))}
              placeholder="۰۹۱۲..."
              className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#0E7C7B]"
            />
          </div>

          <div>
            <label htmlFor="usr-disc" className="block text-xs font-semibold text-slate-700 mb-1.5">
              رشته تخصصی اصلی
            </label>
            <select
              id="usr-disc"
              value={primaryDiscipline}
              onChange={(e) =>
                setDraftOverrides((p) => ({
                  ...p,
                  primaryDiscipline: e.target.value as DisciplineKey,
                }))
              }
              className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg bg-white"
            >
              <option value="architecture">معماری</option>
              <option value="civil">عمران و سازه</option>
              <option value="mep">تأسیسات مکانیکی</option>
              <option value="electrical">تأسیسات برقی</option>
            </select>
          </div>
        </div>

        <div className="pt-4 border-t border-slate-100">
          <h3 className="text-sm font-bold text-[#0F2537] mb-3">عضویت، تیم و نقش در پروژه</h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label htmlFor="mem-proj" className="block text-xs font-semibold text-slate-700 mb-1.5">
                پروژه
              </label>
              <select
                id="mem-proj"
                value={activeProjectId}
                onChange={(e) => {
                  const next = new URLSearchParams(searchParams.toString());
                  next.set('projectId', e.target.value);
                  router.replace('/teams/users?' + next.toString(), { scroll: false });
                }}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                {state.projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="mem-party" className="block text-xs font-semibold text-slate-700 mb-1.5">طرف پروژه</label>
              <select id="mem-party" value={party} className="w-full rounded-lg border bg-white p-2 text-sm"
                onChange={(e) => setDraftOverrides((prev) => ({ ...prev, party: e.target.value as ProjectParty, teamId: undefined, projectRole: undefined, positionTitle: '' }))}>
                {PROJECT_PARTIES.map((entry) => <option key={entry.id} value={entry.id}>{entry.label}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="mem-team" className="block text-xs font-semibold text-slate-700 mb-1.5">
                تیم تخصصی پروژه
              </label>
              <select
                id="mem-team"
                value={teamId}
                onChange={(e) => setDraftOverrides((p) => ({ ...p, teamId: e.target.value, positionTitle: '' }))}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                {eligibleTeams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="mem-role" className="block text-xs font-semibold text-slate-700 mb-1.5">
                نقش در این پروژه
              </label>
              <select
                id="mem-role"
                value={projectRole}
                onChange={(e) =>
                  setDraftOverrides((p) => ({ ...p, projectRole: e.target.value as ProjectRole }))
                }
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                {roles.map((role) => <option key={role} value={role}>{PROJECT_ROLE_LABELS[role]}</option>)}
              </select>
            </div>
            <label className="block text-xs font-semibold text-slate-700">سمت در چارت سازمانی
              <input list="project-positions" value={positionTitle} className="mt-1 block w-full rounded-lg border p-2 text-sm"
                onChange={(e) => setDraftOverrides((prev) => ({ ...prev, positionTitle: e.target.value }))} placeholder="انتخاب یا جست‌وجوی سمت" />
              <datalist id="project-positions">{positions.map((position) => <option key={position} value={position} />)}</datalist>
            </label>
          </div>
          {activeProjectId && <label className="mt-4 flex items-center gap-2 text-sm">
            <input type="checkbox" checked={createInvite} onChange={(e) => setCreateInvite(e.target.checked)} />
            بعد از ذخیره، لینک دعوت بساز
          </label>}
          {inviteUrl && <div className="mt-3 rounded-lg bg-teal-50 p-3 text-sm">
            <label className="block">پیوند دعوت، معتبر تا ۴۸ ساعت
              <input readOnly dir="ltr" className="mt-1 w-full rounded border bg-white p-2" value={inviteUrl} onFocus={(e) => e.target.select()} />
            </label>
          </div>}
        </div>

        <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-100">
          <Link
            href="/teams"
            className="px-4 py-2 rounded-lg border border-slate-200 text-sm text-slate-700 hover:bg-slate-50"
          >
            انصراف
          </Link>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-5 py-2 rounded-lg bg-[#0E7C7B] text-white text-sm font-medium hover:bg-[#0A6261] disabled:opacity-50"
          >
            <Save className="w-4 h-4" />
            <span>{saving ? 'در حال ذخیره...' : 'ذخیره اطلاعات'}</span>
          </button>
        </div>
      </form>
    </div>
  );
}

export default function AddEditUserPage() {
  return (
    <Suspense fallback={<div className="p-6 text-sm text-slate-500">در حال بارگذاری...</div>}>
      <UserFormContent />
    </Suspense>
  );
}
