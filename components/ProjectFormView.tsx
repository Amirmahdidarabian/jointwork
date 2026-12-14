'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  ArrowRight,
  Loader2,
  RotateCcw,
  Save,
  Sparkles,
  UserPlus,
  Users,
  Wand2,
  X,
} from 'lucide-react';
import { useJointwork } from './JointworkProvider';
import { PageHeader, ErrorBanner } from './ui/JointworkPrimitives';
import { ORGANIZATION_UNITS, rolesForParty } from '@/lib/projectOrganization';
import { PROJECT_ROLE_LABELS } from '@/lib/rbac';
import { getTodayISODate } from '@/lib/jalali';
import type { Project, ProjectRole, ProjectStatus } from '@/lib/types';

export function ProjectFormView({ existing }: { existing?: Project }) {
  const router = useRouter();
  const { state, apiFetch, refresh, showToast } = useJointwork();
  const [title, setTitle] = useState(existing?.title || '');
  const [projectType, setProjectType] = useState(existing?.projectType || 'مسکونی');
  const [startDate, setStartDate] = useState(existing?.startDate || getTodayISODate());
  const [targetDurationDays, setTargetDurationDays] = useState(existing?.targetDurationDays || 120);
  const [managerId, setManagerId] = useState(
    existing?.managerId || state?.currentUser.id || ''
  );
  const [status, setStatus] = useState<ProjectStatus>(existing?.status || 'active');
  const [description, setDescription] = useState(existing?.description || '');
  const [previousDescription, setPreviousDescription] = useState<string | null>(null);
  const [scopeImprovements, setScopeImprovements] = useState<string[]>([]);
  const [polishingScope, setPolishingScope] = useState(false);

  // Optional initial team assignment from Organization People Bank (for new projects)
  const [initialMembers, setInitialMembers] = useState<
    Array<{ userId: string; projectRole: ProjectRole; unitId:string; positionTitle:string }>
  >([]);
  const [pickUserId, setPickUserId] = useState('');
  const [unitId,setUnitId] = useState('architecture');
  const [position,setPosition] = useState('');
  const unit = ORGANIZATION_UNITS.find(u => u.id === unitId)!;
  const [pickRole, setPickRole] = useState<ProjectRole>('team_member');

  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [aiSuggestions, setAiSuggestions] = useState<string[]>([]);
  const [loadingAi, setLoadingAi] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErr(null);
    try {
      const res = await apiFetch('/api/projects', {
        method: existing ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: existing?.id,
          title,
          projectType,
          startDate,
          targetDurationDays: Number(targetDurationDays),
          managerId,
          status,
          description,
          ...(existing ? {} : { initialMembers }),
        }),
      });
      const data = (await res.json()) as { project?: Project; error?: string };
      if (!res.ok || !data.project) {
        throw new Error(data.error || 'خطا در ذخیره اطلاعات پروژه');
      }
      await refresh();
      showToast(existing ? 'اطلاعات پروژه به‌روزرسانی شد.' : 'پروژه جدید با موفقیت ایجاد شد.');
      router.push(`/projects/${data.project.id}`);
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'خطای ذخیره پروژه');
    } finally {
      setSaving(false);
    }
  };

  const handleAutocomplete = async () => {
    if (!title.trim()) return;
    setLoadingAi(true);
    setErr(null);
    try {
      const res = await apiFetch('/api/ai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'autocomplete', kind: 'project', query: title }),
      });
      const data = (await res.json()) as { suggestions?: string[]; error?: string };
      if (!res.ok) throw new Error(data.error || 'سرویس هوش مصنوعی در دسترس نیست.');
      setAiSuggestions(data.suggestions ?? []);
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'خطا در پیشنهاد عنوان');
    } finally {
      setLoadingAi(false);
    }
  };

  const handlePolishScope = async () => {
    if (!description.trim()) {
      setErr('لطفاً ابتدا شرح اولیه پروژه را در کادر توضیحات وارد کنید تا هوش مصنوعی آن را اصلاح کند.');
      return;
    }
    setPolishingScope(true);
    setErr(null);
    try {
      const res = await apiFetch('/api/ai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'polish_project_scope',
          title,
          projectType,
          description,
        }),
      });
      const data = (await res.json()) as {
        polishedText?: string;
        improvements?: string[];
        error?: string;
      };
      if (!res.ok || !data.polishedText) {
        throw new Error(data.error || 'سرویس هوش مصنوعی در حال حاضر در دسترس نیست.');
      }
      setPreviousDescription(description);
      setDescription(data.polishedText);
      setScopeImprovements(data.improvements ?? []);
      showToast('متن توضیحات با زبان تخصصی معماری و نگارش استاندارد اصلاح شد.');
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'خطا در ویرایش هوشمند توضیحات');
    } finally {
      setPolishingScope(false);
    }
  };

  const availableBankUsers = (state?.users ?? []).filter(
    (u) => u.id !== managerId && !initialMembers.some((m) => m.userId === u.id)
  );

  const handleAddInitialMember = () => {
    if (!pickUserId) return;
    setInitialMembers((prev) => [...prev, { userId: pickUserId, projectRole: pickRole, unitId, positionTitle:position }]);
    setPickUserId('');
  };

  return (
    <div className="max-w-4xl mx-auto">
      <PageHeader
        title={existing ? 'ویرایش پروژه' : 'ایجاد پروژه جدید'}
        actions={
          <Link
            href={existing ? `/projects/${existing.id}` : '/projects'}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <ArrowRight className="w-4 h-4" />
            <span>بازگشت</span>
          </Link>
        }
      />

      {err && (
        <div className="mb-4">
          <ErrorBanner message={err} />
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-5"
      >
        <h2 className="font-bold text-base">مشخصات پروژه</h2>
        <div className="space-y-1.5">
          <label htmlFor="project-title-input" className="block text-xs font-semibold text-slate-700">
            عنوان پروژه
          </label>
          <div className="flex gap-2">
            <input
              id="project-title-input"
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="مثلاً: برج مسکونی نگین"
              className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#0E7C7B] focus:outline-none"
            />
            <button
              type="button"
              disabled={loadingAi || !title.trim()}
              onClick={() => void handleAutocomplete()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
            >
              <Sparkles className="w-4 h-4 text-[#0E7C7B]" />
              <span>پیشنهاد عنوان</span>
            </button>
          </div>
          {aiSuggestions.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {aiSuggestions.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => {
                    setTitle(s);
                    setAiSuggestions([]);
                  }}
                  className="text-xs px-2.5 py-1 rounded-lg bg-[#E6F6F3] text-[#0D7A72] hover:bg-[#d1efe9]"
                >
                  {s}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label htmlFor="project-type-select" className="block text-xs font-semibold text-slate-700">
              نوع پروژه
            </label>
            <select
              id="project-type-select"
              value={projectType}
              onChange={(e) => setProjectType(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white focus:border-[#0E7C7B] focus:outline-none"
            >
              <option value="مسکونی">مسکونی</option>
              <option value="اداری و تجاری">اداری و تجاری</option>
              <option value="ویلایی">ویلایی</option>
              <option value="صنعتی و کارگاهی">صنعتی و کارگاهی</option>
              <option value="درمانی و آموزشی">درمانی و آموزشی</option>
              <option value="بازسازی و طراحی داخلی">بازسازی و طراحی داخلی</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="project-manager-select" className="block text-xs font-semibold text-slate-700">
              مدیر پروژه
            </label>
            <select
              id="project-manager-select"
              value={managerId}
              onChange={(e) => setManagerId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white focus:border-[#0E7C7B] focus:outline-none"
            >
              {(state?.users ?? []).map((u) => (
                <option key={u.id} value={u.id}>
                  {u.fullName} ({u.jobTitle})
                </option>
              ))}
            </select>
          </div>

        </div>
        <h2 className="font-bold text-base border-t border-slate-200 pt-4">زمان‌بندی</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label htmlFor="project-start-input" className="block text-xs font-semibold text-slate-700">
              تاریخ شروع
            </label>
            <input
              id="project-start-input"
              type="date"
              required
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#0E7C7B] focus:outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="project-duration-input" className="block text-xs font-semibold text-slate-700">
              مدت هدف (روز کاری)
            </label>
            <input
              id="project-duration-input"
              type="number"
              min={10}
              max={2000}
              required
              value={targetDurationDays}
              onChange={(e) => setTargetDurationDays(Number(e.target.value))}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#0E7C7B] focus:outline-none"
            />
          </div>

          {existing && (
            <div className="space-y-1.5 sm:col-span-2">
              <label htmlFor="project-status-select" className="block text-xs font-semibold text-slate-700">
                وضعیت پروژه
              </label>
              <select
                id="project-status-select"
                value={status}
                onChange={(e) => setStatus(e.target.value as ProjectStatus)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white focus:border-[#0E7C7B] focus:outline-none"
              >
                <option value="active">فعال</option>
                <option value="pending_start">در انتظار شروع</option>
                <option value="delayed">دارای تأخیر</option>
                <option value="paused">متوقف</option>
                <option value="completed">تکمیل‌شده</option>
                <option value="draft">پیش‌نویس</option>
              </select>
            </div>
          )}
        </div>

        {/* Scope & Architectural AI Polish */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor="project-scope-textarea"
              className="block text-xs font-semibold text-slate-700"
            >
              توضیحات و محدوده پروژه
            </label>
            <div className="flex items-center gap-2">
              {previousDescription !== null && (
                <button
                  type="button"
                  onClick={() => {
                    setDescription(previousDescription);
                    setPreviousDescription(null);
                    setScopeImprovements([]);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-[11px] font-medium text-slate-600 hover:bg-slate-50"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>بازگشت به متن قبلی</span>
                </button>
              )}
              <button
                type="button"
                data-testid="ai-polish-scope-btn"
                disabled={polishingScope || !description.trim()}
                onClick={() => void handlePolishScope()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#99DDD6] bg-[#E6F6F3] text-[#0B5D56] text-xs font-semibold hover:bg-[#d2f0ea] disabled:opacity-50 transition-colors"
              >
                {polishingScope ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Wand2 className="w-3.5 h-3.5" />
                )}
                <span>
                  {polishingScope
                    ? 'در حال ویرایش معماری...'
                    : 'ویرایش با هوش مصنوعی'}
                </span>
              </button>
            </div>
          </div>

          <textarea
            id="project-scope-textarea"
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="موقعیت، زیربنا، کاربری و اهداف پروژه…"
            className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm leading-relaxed focus:border-[#0E7C7B] focus:outline-none"
          />

          {scopeImprovements.length > 0 && (
            <div className="rounded-lg bg-[#E6F6F3]/60 border border-[#99DDD6] px-3.5 py-2.5 text-[11px] text-[#0B5D56] space-y-1">
              <div className="font-bold flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5" />
                <span>اصلاحات اعمال‌شده توسط هوش مصنوعی:</span>
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-slate-700">
                {scopeImprovements.map((imp, idx) => (
                  <span key={idx}>• {imp}</span>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Initial Team Assignment from Organization People Bank (New Project only) */}
        {!existing && (
          <details className="border-t border-slate-200 pt-4 space-y-3">
            <summary className="cursor-pointer text-sm font-bold text-[#0E7C7B]">اعضای اولیه پروژه · {initialMembers.length ? initialMembers.length + ' نفر' : 'اختیاری'}</summary>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-[#0E7C7B]" />
                <div>
                  <div className="text-xs font-bold text-[#0F2537]">
                    انتخاب از بانک افراد
                  </div>
                  <div className="text-[11px] text-slate-500">
                    بعداً هم می‌توانید از بخش «اعضای پروژه» همکار اضافه کنید.
                  </div>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <select
                aria-label="انتخاب فرد از بانک افراد"
                value={pickUserId}
                onChange={(e) => setPickUserId(e.target.value)}
                className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
              >
                <option value="">— انتخاب فرد از بانک افراد سازمان —</option>
                {availableBankUsers.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.fullName} — {u.jobTitle}
                  </option>
                ))}
              </select>
              <select aria-label="واحد پروژه" value={unitId} className="min-w-0 rounded-lg border bg-white p-2 text-xs"
                onChange={e => {
                  const next = ORGANIZATION_UNITS.find(u => u.id === e.target.value)!;
                  setUnitId(next.id); setPosition('');
                  setPickRole(next.party === 'contractor' ? 'team_member' : rolesForParty(next.party)[0]);
                }}>
                {ORGANIZATION_UNITS.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
              </select>
              <input className="min-w-0 rounded-lg border p-2 text-xs" list="initial-positions" value={position} onChange={e=>setPosition(e.target.value)} aria-label="سمت در واحد" placeholder="سمت در واحد"/>
              <datalist id="initial-positions">{unit.positions.map(p => <option key={p} value={p}/>)}</datalist>
              <select
                aria-label="نقش فرد در پروژه"
                value={pickRole}
                onChange={(e) => setPickRole(e.target.value as ProjectRole)}
                className="sm:w-44 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
              >
                {rolesForParty(unit.party).map((roleKey) => (
                  <option key={roleKey} value={roleKey}>
                    {PROJECT_ROLE_LABELS[roleKey]}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={!pickUserId}
                onClick={handleAddInitialMember}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-slate-50 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
              >
                <UserPlus className="w-3.5 h-3.5 text-[#0E7C7B]" />
                <span>افزودن</span>
              </button>
            </div>

            {initialMembers.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {initialMembers.map((m) => {
                  const u = state?.users.find((x) => x.id === m.userId);
                  if (!u) return null;
                  return (
                    <div
                      key={m.userId}
                      className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs"
                    >
                      <span className="font-semibold text-[#0F2537]">{u.fullName}</span>
                      <span className="text-slate-500">{ORGANIZATION_UNITS.find(u => u.id === m.unitId)?.name} · {m.positionTitle || u.jobTitle} ({PROJECT_ROLE_LABELS[m.projectRole]})</span>
                      <button
                        type="button"
                        aria-label={`حذف ${u.fullName}`}
                        onClick={() =>
                          setInitialMembers((prev) => prev.filter((x) => x.userId !== m.userId))
                        }
                        className="text-slate-400 hover:text-rose-600"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </details>
        )}

        <div className="flex items-center justify-end gap-3 pt-2">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#0E7C7B] text-white text-sm font-semibold hover:bg-[#0A6261] disabled:opacity-60"
          >
            <Save className="w-4 h-4" />
            <span>{saving ? 'در حال ذخیره...' : existing ? 'ذخیره تغییرات' : 'ایجاد پروژه'}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
