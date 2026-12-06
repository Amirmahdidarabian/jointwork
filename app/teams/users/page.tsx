'use client';

import React, { Suspense, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Save, ArrowRight } from 'lucide-react';
import { useJointwork } from '@/components/JointworkProvider';
import { ErrorBanner, PageHeader } from '@/components/ui/JointworkPrimitives';
import type { DisciplineKey, ProjectRole } from '@/lib/types';

function UserFormContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialProjectId = searchParams.get('projectId') || '';
  const initialUserId = searchParams.get('userId') || '';

  const { state, apiFetch, refresh, showToast } = useJointwork();

  const [mode, setMode] = useState<'new' | 'edit'>(initialUserId ? 'edit' : 'new');
  const [selectedUserId, setSelectedUserId] = useState(initialUserId);
  const [projectId, setProjectId] = useState(initialProjectId);
  const [draftOverrides, setDraftOverrides] = useState<{
    fullName?: string;
    email?: string;
    phone?: string;
    jobTitle?: string;
    primaryDiscipline?: DisciplineKey;
    teamId?: string;
    projectRole?: ProjectRole;
  }>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const activeProjectId = projectId || state?.projects[0]?.id || '';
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
  const teamId = draftOverrides.teamId ?? existingMembership?.teamId ?? projectTeams[0]?.id ?? '';
  const projectRole =
    draftOverrides.projectRole ?? existingMembership?.projectRole ?? 'team_member';

  if (!state) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!fullName.trim() || !jobTitle.trim()) {
      setError('نام کامل و عنوان شغلی تخصصی الزامی است.');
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
          jobTitle: jobTitle.trim(),
          primaryDiscipline,
          teamId: teamId || projectTeams[0]?.id || '',
          projectRole,
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error || 'خطا در ذخیره اطلاعات کاربر');
      await refresh();
      showToast('اطلاعات کاربر و عضویت پروژه ذخیره شد.');
      router.push('/teams');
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
            href="/teams"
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
                  setProjectId(e.target.value);
                  setDraftOverrides((p) => ({ ...p, teamId: undefined, projectRole: undefined }));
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
              <label htmlFor="mem-team" className="block text-xs font-semibold text-slate-700 mb-1.5">
                تیم تخصصی پروژه
              </label>
              <select
                id="mem-team"
                value={teamId}
                onChange={(e) => setDraftOverrides((p) => ({ ...p, teamId: e.target.value }))}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                {projectTeams.map((t) => (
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
                <option value="project_manager">مدیر پروژه</option>
                <option value="team_lead">سرپرست تیم</option>
                <option value="team_member">عضو تیم</option>
              </select>
            </div>
          </div>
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
