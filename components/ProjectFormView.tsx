'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  ArrowRight,
  Building2,
  CalendarClock,
  ChevronDown,
  Clock,
  Layers,
  Loader2,
  RefreshCw,
  RotateCcw,
  Save,
  Sparkles,
  UserCheck,
  UserPlus,
  Users,
  Wand2,
  X,
} from 'lucide-react';
import { useJointwork } from './JointworkProvider';
import { PageHeader, ErrorBanner } from './ui/JointworkPrimitives';
import { JalaliDatePicker } from './ui/JalaliDatePicker';
import { ORGANIZATION_UNITS, rolesForParty } from '@/lib/projectOrganization';
import { PROJECT_ROLE_LABELS } from '@/lib/rbac';
import { getTodayISODate, toPersianDigits } from '@/lib/jalali';
import type { Project, ProjectRole, ProjectStatus } from '@/lib/types';

function isProjectManagerJobTitle(jobTitle: string | undefined): boolean {
  if (!jobTitle) return false;
  const normalized = jobTitle
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/[\u200c\u200f\u0654]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return /مدیر\s*پروژه/.test(normalized);
}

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
  const [seenSuggestions, setSeenSuggestions] = useState<string[]>([]);
  const [namingHint, setNamingHint] = useState('');
  const [lastAiQuery, setLastAiQuery] = useState('');
  const [aiDropdownOpen, setAiDropdownOpen] = useState(false);
  const [aiDropdownMessage, setAiDropdownMessage] = useState<string | null>(null);
  const [loadingAi, setLoadingAi] = useState(false);
  const titleFieldRef = useRef<HTMLDivElement>(null);
  const aiAbortRef = useRef<AbortController | null>(null);

  const cancelAiRequest = () => {
    if (aiAbortRef.current) {
      aiAbortRef.current.abort();
      aiAbortRef.current = null;
    }
    setLoadingAi(false);
  };

  useEffect(() => {
    return () => {
      if (aiAbortRef.current) aiAbortRef.current.abort();
    };
  }, []);

  useEffect(() => {
    if (!aiDropdownOpen) return;
    const handleOutside = (event: MouseEvent) => {
      if (titleFieldRef.current && !titleFieldRef.current.contains(event.target as Node)) {
        setAiDropdownOpen(false);
        cancelAiRequest();
      }
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setAiDropdownOpen(false);
        cancelAiRequest();
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [aiDropdownOpen]);

  const projectManagerCandidates = (state?.users ?? []).filter(
    (u) => isProjectManagerJobTitle(u.jobTitle) || (existing?.managerId ? u.id === existing.managerId : false)
  );
  const resolvedManagerId = projectManagerCandidates.some((u) => u.id === managerId)
    ? managerId
    : projectManagerCandidates[0]?.id || '';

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
          managerId: resolvedManagerId,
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

  const handleAutocomplete = async (options?: { reload?: boolean }) => {
    const query = title.trim();
    if (!query) return;
    const hint = namingHint.trim();
    const queryKey = `${query}|||${hint}`;
    if (aiAbortRef.current) aiAbortRef.current.abort();
    const controller = new AbortController();
    aiAbortRef.current = controller;
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 28_000);

    const isSameQuery = queryKey === lastAiQuery;
    const excludeList = options?.reload && isSameQuery ? seenSuggestions : [];
    setLoadingAi(true);
    setAiDropdownOpen(true);
    setAiDropdownMessage(null);
    setErr(null);
    if (!options?.reload || !isSameQuery) {
      setAiSuggestions([]);
    }
    try {
      const res = await apiFetch('/api/ai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          action: 'autocomplete',
          kind: 'project',
          projectType,
          query,
          ...(hint ? { namingHint: hint } : {}),
          exclude: excludeList,
        }),
      });
      if (aiAbortRef.current !== controller) return;
      const data = (await res.json()) as {
        suggestions?: string[];
        message?: string;
        error?: string;
      };
      if (!res.ok) {
        setAiSuggestions([]);
        setAiDropdownMessage(data.error || 'سرویس هوش مصنوعی در دسترس نیست.');
        return;
      }
      const list = Array.isArray(data.suggestions) ? data.suggestions : [];
      setLastAiQuery(queryKey);
      setAiSuggestions(list);
      if (list.length === 0) {
        setAiDropdownMessage(
          data.message ||
            'این بخش فقط برای پیشنهاد عنوان‌های مرتبط با پروژه است؛ عبارت یا ایدهٔ مرتبط‌تری وارد کنید.'
        );
      } else {
        setSeenSuggestions((prev) => {
          const base = isSameQuery ? prev : [];
          return Array.from(new Set([...base, ...list])).slice(-20);
        });
      }
    } catch (error) {
      if (timedOut) {
        setAiSuggestions([]);
        setAiDropdownMessage('زمان پاسخ سرویس هوش مصنوعی به پایان رسید؛ دوباره تلاش کنید.');
      } else if (error instanceof Error && error.name === 'AbortError') {
        return;
      } else {
        setAiSuggestions([]);
        setAiDropdownMessage(error instanceof Error ? error.message : 'خطا در پیشنهاد عنوان');
      }
    } finally {
      clearTimeout(timer);
      if (aiAbortRef.current === controller) {
        aiAbortRef.current = null;
        setLoadingAi(false);
      }
    }
  };

  const handlePolishScope = async () => {
    if (!description.trim()) {
      setErr('لطفاً ابتدا شرح اولیه پروژه را در کادر توضیحات وارد کنید تا هوش مصنوعی آن را اصلاح کند.');
      return;
    }
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 32_000);
    setPolishingScope(true);
    setErr(null);
    try {
      const res = await apiFetch('/api/ai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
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
      setErr(
        timedOut
          ? 'زمان پاسخ سرویس هوش مصنوعی به پایان رسید؛ دوباره تلاش کنید.'
          : error instanceof Error
          ? error.message
          : 'خطا در ویرایش هوشمند توضیحات'
      );
    } finally {
      clearTimeout(timer);
      setPolishingScope(false);
    }
  };

  const availableBankUsers = (state?.users ?? []).filter(
    (u) => u.id !== resolvedManagerId && !initialMembers.some((m) => m.userId === u.id)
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
        className="bg-white border border-slate-200/90 rounded-2xl shadow-sm p-5 sm:p-7 space-y-6"
      >
        <div className="flex items-center gap-2.5 pb-1">
          <span className="w-8 h-8 rounded-xl bg-[#E6F6F3] text-[#0E7C7B] flex items-center justify-center shrink-0">
            <Building2 className="w-4 h-4" />
          </span>
          <h2 className="font-bold text-base text-[#0F2537]">مشخصات پروژه</h2>
        </div>

        <div ref={titleFieldRef} className="relative space-y-1.5">
          <label htmlFor="project-title-input" className="block text-xs font-semibold text-slate-700">
            عنوان پروژه
          </label>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              id="project-title-input"
              type="text"
              required
              maxLength={80}
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                if (aiDropdownOpen) setAiDropdownMessage(null);
              }}
              placeholder="مثلاً: برج مسکونی نگین"
              className="min-w-0 flex-1 h-11 rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 text-sm text-slate-800 placeholder:text-slate-400 transition-all hover:border-slate-300 focus:bg-white focus:border-[#0E7C7B] focus:ring-4 focus:ring-[#0E7C7B]/10 focus:outline-none"
            />
            <button
              type="button"
              disabled={loadingAi || !title.trim()}
              onClick={() =>
                void handleAutocomplete({
                  reload: aiDropdownOpen && `${title.trim()}|||${namingHint.trim()}` === lastAiQuery,
                })
              }
              className="h-11 shrink-0 inline-flex items-center justify-center gap-1.5 px-4 rounded-xl border border-[#99DDD6] bg-[#E6F6F3]/80 text-xs font-semibold text-[#0B5D56] transition-all hover:bg-[#d2f0ea] hover:border-[#0E7C7B]/50 disabled:opacity-50 disabled:border-slate-200 disabled:bg-slate-50 disabled:text-slate-400 disabled:cursor-not-allowed"
            >
              {loadingAi ? (
                <Loader2 className="w-4 h-4 text-[#0E7C7B] animate-spin" />
              ) : (
                <Sparkles className="w-4 h-4 text-[#0E7C7B]" />
              )}
              <span>پیشنهاد عنوان</span>
            </button>
          </div>
          {aiDropdownOpen && (
            <div
              role="listbox"
              aria-label="عنوان‌های پیشنهادی پروژه"
              className="absolute right-0 left-0 top-full mt-1.5 z-30 rounded-xl border border-slate-200 bg-white shadow-lg overflow-hidden"
            >
              <div className="flex items-center justify-between gap-2 px-3 py-2 bg-slate-50 border-b border-slate-100">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                  <Sparkles className="w-3.5 h-3.5 text-[#0E7C7B]" />
                  <span>عنوان‌های پیشنهادی</span>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={loadingAi || !title.trim()}
                    onClick={() => void handleAutocomplete({ reload: true })}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium text-[#0D7A72] hover:bg-[#E6F6F3] disabled:opacity-50"
                    title="تولید ۵ عنوان جدید"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loadingAi ? 'animate-spin' : ''}`} />
                    <span>عنوان‌های جدید</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAiDropdownOpen(false);
                      cancelAiRequest();
                    }}
                    className="p-1 rounded-md text-slate-400 hover:text-slate-600 hover:bg-slate-100"
                    aria-label="بستن فهرست پیشنهادها"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="px-3 py-2 bg-white border-b border-slate-100 space-y-1">
                <label
                  htmlFor="project-title-hint-input"
                  className="block text-[11px] font-medium text-slate-600"
                >
                  ایده یا حال‌وهوای اسم (اختیاری)
                </label>
                <div className="flex gap-1.5">
                  <input
                    id="project-title-hint-input"
                    type="text"
                    maxLength={100}
                    value={namingHint}
                    onChange={(e) => {
                      setNamingHint(e.target.value);
                      if (aiDropdownMessage) setAiDropdownMessage(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        if (!loadingAi && title.trim()) {
                          void handleAutocomplete({ reload: true });
                        }
                      }
                    }}
                    placeholder="مثلاً: الهام از بزرگان یونان، نام‌های اصیل ایرانی، مدرن و کوتاه…"
                    className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-800 placeholder:text-slate-400 focus:bg-white focus:border-[#0E7C7B] focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={loadingAi || !title.trim()}
                    onClick={() => void handleAutocomplete({ reload: true })}
                    className="shrink-0 rounded-lg bg-[#0E7C7B] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-[#0A6261] disabled:opacity-50"
                  >
                    اعمال
                  </button>
                </div>
              </div>

              {loadingAi && aiSuggestions.length === 0 ? (
                <div className="flex items-center justify-center gap-2 py-5 text-xs text-slate-500">
                  <Loader2 className="w-4 h-4 text-[#0E7C7B] animate-spin" />
                  <span>در حال پیشنهاد ۵ عنوان مرتبط...</span>
                </div>
              ) : aiDropdownMessage ? (
                <div className="px-3.5 py-3 text-xs text-amber-800 bg-amber-50/70">
                  {aiDropdownMessage}
                </div>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {aiSuggestions.map((s, idx) => (
                    <li key={s}>
                      <button
                        type="button"
                        role="option"
                        aria-selected={title === s}
                        disabled={loadingAi}
                        onClick={() => {
                          setTitle(s);
                          setAiDropdownOpen(false);
                        }}
                        className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-right text-sm text-slate-700 hover:bg-[#E6F6F3] hover:text-[#0B5D56] transition-colors disabled:opacity-60"
                      >
                        <span className="w-5 h-5 shrink-0 rounded-full bg-slate-100 text-slate-500 text-[11px] font-semibold flex items-center justify-center">
                          {idx + 1}
                        </span>
                        <span className="truncate">{s}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label htmlFor="project-type-select" className="block text-xs font-semibold text-slate-700">
              نوع پروژه
            </label>
            <div className="relative">
              <Layers className="w-4 h-4 text-slate-400 pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2" />
              <select
                id="project-type-select"
                value={projectType}
                onChange={(e) => setProjectType(e.target.value)}
                className="w-full h-11 appearance-none rounded-xl border border-slate-200 bg-slate-50/60 pr-10 pl-9 text-sm text-slate-800 transition-all hover:border-slate-300 focus:bg-white focus:border-[#0E7C7B] focus:ring-4 focus:ring-[#0E7C7B]/10 focus:outline-none cursor-pointer"
              >
                <option value="مسکونی">مسکونی</option>
                <option value="اداری و تجاری">اداری و تجاری</option>
                <option value="ویلایی">ویلایی</option>
                <option value="صنعتی و کارگاهی">صنعتی و کارگاهی</option>
                <option value="درمانی و آموزشی">درمانی و آموزشی</option>
                <option value="بازسازی و طراحی داخلی">بازسازی و طراحی داخلی</option>
              </select>
              <ChevronDown className="w-4 h-4 text-slate-400 pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" />
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="project-manager-select" className="block text-xs font-semibold text-slate-700">
              مدیر پروژه
            </label>
            <div className="relative">
              <UserCheck className="w-4 h-4 text-slate-400 pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2" />
              <select
                id="project-manager-select"
                value={resolvedManagerId}
                onChange={(e) => setManagerId(e.target.value)}
                disabled={projectManagerCandidates.length === 0}
                className="w-full h-11 appearance-none rounded-xl border border-slate-200 bg-slate-50/60 pr-10 pl-9 text-sm text-slate-800 transition-all hover:border-slate-300 focus:bg-white focus:border-[#0E7C7B] focus:ring-4 focus:ring-[#0E7C7B]/10 focus:outline-none cursor-pointer disabled:bg-slate-50 disabled:text-slate-400 disabled:cursor-not-allowed"
              >
                {projectManagerCandidates.length === 0 ? (
                  <option value="">کاربری با سمت «مدیر پروژه» یافت نشد</option>
                ) : (
                  projectManagerCandidates.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.fullName} ({u.jobTitle})
                    </option>
                  ))
                )}
              </select>
              <ChevronDown className="w-4 h-4 text-slate-400 pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" />
            </div>
          </div>
        </div>

        <div className="border-t border-slate-100 pt-5 flex items-center gap-2.5">
          <span className="w-8 h-8 rounded-xl bg-[#E6F6F3] text-[#0E7C7B] flex items-center justify-center shrink-0">
            <CalendarClock className="w-4 h-4" />
          </span>
          <h2 className="font-bold text-base text-[#0F2537]">زمان‌بندی</h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label htmlFor="project-start-input" className="block text-xs font-semibold text-slate-700">
              تاریخ شروع
            </label>
            <JalaliDatePicker
              id="project-start-input"
              required
              value={startDate}
              onChange={setStartDate}
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="project-duration-input" className="block text-xs font-semibold text-slate-700">
              مدت هدف
            </label>
            <div className="relative">
              <Clock className="w-4 h-4 text-slate-400 pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2" />
              <input
                id="project-duration-input"
                type="number"
                min={10}
                max={2000}
                required
                value={targetDurationDays}
                onChange={(e) => setTargetDurationDays(Number(e.target.value))}
                className="w-full h-11 rounded-xl border border-slate-200 bg-slate-50/60 pr-10 pl-20 text-sm text-slate-800 tabular-nums transition-all hover:border-slate-300 focus:bg-white focus:border-[#0E7C7B] focus:ring-4 focus:ring-[#0E7C7B]/10 focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
              />
              <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-xs font-medium text-slate-400">
                روز کاری
              </span>
            </div>
          </div>

          {existing && (
            <div className="space-y-1.5 sm:col-span-2">
              <label htmlFor="project-status-select" className="block text-xs font-semibold text-slate-700">
                وضعیت پروژه
              </label>
              <div className="relative">
                <select
                  id="project-status-select"
                  value={status}
                  onChange={(e) => setStatus(e.target.value as ProjectStatus)}
                  className="w-full h-11 appearance-none rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 pl-9 text-sm text-slate-800 transition-all hover:border-slate-300 focus:bg-white focus:border-[#0E7C7B] focus:ring-4 focus:ring-[#0E7C7B]/10 focus:outline-none cursor-pointer"
                >
                  <option value="active">فعال</option>
                  <option value="pending_start">در انتظار شروع</option>
                  <option value="delayed">دارای تأخیر</option>
                  <option value="paused">متوقف</option>
                  <option value="completed">تکمیل‌شده</option>
                  <option value="draft">پیش‌نویس</option>
                </select>
                <ChevronDown className="w-4 h-4 text-slate-400 pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" />
              </div>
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

          <div className="relative">
            <textarea
              id="project-scope-textarea"
              rows={4}
              maxLength={2000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="موقعیت، زیربنا، کاربری و اهداف پروژه…"
              className="w-full rounded-xl border border-slate-200 bg-slate-50/60 px-4 py-3 pb-7 text-sm leading-relaxed text-slate-800 placeholder:text-slate-400 resize-y transition-all hover:border-slate-300 focus:bg-white focus:border-[#0E7C7B] focus:ring-4 focus:ring-[#0E7C7B]/10 focus:outline-none"
            />
            <span className="pointer-events-none absolute left-3 bottom-2.5 text-[11px] tabular-nums text-slate-400">
              {toPersianDigits(description.length)} / {toPersianDigits(2000)}
            </span>
          </div>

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
            className="inline-flex items-center gap-2 h-11 px-6 rounded-xl bg-[#0E7C7B] text-white text-sm font-semibold shadow-sm shadow-[#0E7C7B]/20 transition-all hover:bg-[#0A6261] hover:shadow-md active:scale-[0.99] disabled:opacity-60"
          >
            <Save className="w-4 h-4" />
            <span>{saving ? 'در حال ذخیره...' : existing ? 'ذخیره تغییرات' : 'ایجاد پروژه'}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
