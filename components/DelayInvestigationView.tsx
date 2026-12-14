'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ClockAlert,
  Lock,
  Sparkles,
  CheckCircle2,
  GitBranch,
  FileText,
  Activity,
  AlertTriangle,
  ArrowRight,
} from 'lucide-react';
import { useJointwork } from './JointworkProvider';
import {
  EmptyState,
  ErrorBanner,
  PageHeader,
  PermissionDenied,
  ProjectSubNav,
} from './ui/JointworkPrimitives';
import { formatJalaliShort, toPersianDigits } from '@/lib/jalali';
import type { ActivitySource } from '@/lib/types';

const SOURCE_LABELS: Record<ActivitySource, { label: string; className: string }> = {
  server_observed: { label: 'مشاهده‌شده توسط سرور', className: 'bg-[#E6F6F3] text-[#0D7A72]' },
  browser_observed: { label: 'مشاهده‌شده در مرورگر', className: 'bg-sky-50 text-sky-700' },
  user_reported: { label: 'گزارش‌شده توسط کاربر', className: 'bg-amber-100 text-amber-900' },
};

export function DelayInvestigationView({
  initialProjectId,
  initialTaskId,
}: {
  initialProjectId?: string;
  initialTaskId?: string;
}) {
  const { state, getUser, getProject, can, apiFetch, refresh, showToast } = useJointwork();

  const [links, setLinks] = useState<Record<string,string[]>>({});
  const [selectedTaskId, setSelectedTaskId] = useState(initialTaskId || '');
  const [causeSummary, setCauseSummary] = useState('');
  const [responsibleUserId, setResponsibleUserId] = useState('');
  const [isUnknownCause, setIsUnknownCause] = useState(false);
  const [initializedForTask, setInitializedForTask] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const candidateTasks = useMemo(() => {
    if (!state) return [];
    const list = initialProjectId
      ? state.tasks.filter((t) => t.projectId === initialProjectId)
      : state.tasks.filter(t => can(t.projectId, 'view_activity_logs'));
    // Prioritize locked, conflicted, overdue, or already-investigated tasks
    const investigatedIds = new Set(state.delayInvestigations.map((d) => d.taskId));
    return [...list].sort((a, b) => {
      const score = (t: typeof a) =>
        (investigatedIds.has(t.id) ? 4 : 0) +
        (t.lockType && t.lockType !== 'none' ? 3 : 0) +
        (t.status === 'overdue' ? 2 : 0) +
        (t.blockerNote ? 1 : 0);
      return score(b) - score(a);
    });
  }, [state, initialProjectId, can]);

  const effectiveTask = useMemo(() => {
    if (selectedTaskId) {
      const found = candidateTasks.find((t) => t.id === selectedTaskId);
      if (found) return found;
    }
    return candidateTasks[0] || null;
  }, [candidateTasks, selectedTaskId]);

  const investigation = useMemo(() => {
    if (!state || !effectiveTask) return undefined;
    return state.delayInvestigations.find(
      (d) => d.taskId === effectiveTask.id && d.projectId === effectiveTask.projectId
    );
  }, [state, effectiveTask]);

  if (!state) return null;

  // Sync local form draft when switching tasks without synchronous setState in useEffect
  const activeSummary =
    initializedForTask === effectiveTask?.id
      ? causeSummary
      : investigation?.causeSummary || '';
  const activeResponsible =
    initializedForTask === effectiveTask?.id
      ? responsibleUserId
      : investigation?.responsibleUserId || '';
  const activeUnknown =
    initializedForTask === effectiveTask?.id
      ? isUnknownCause
      : investigation?.isUnknownCause ?? false;

  if (!effectiveTask) {
    return (
      <EmptyState
        title="فعالیتی برای بررسی علت تأخیر یافت نشد"
        description="پس از ثبت کارها در برنامه زمان‌بندی پروژه، می‌توانید شواهد تأخیر را در این صفحه بررسی کنید."
      />
    );
  }

  const projectId = effectiveTask.projectId;
  const project = getProject(projectId);
  if (!can(projectId, 'view_activity_logs')) {
    return (
      <PermissionDenied message="مشاهده شواهد و صفحه بررسی علت تأخیر فقط برای مدیران و سرپرستان مجاز پروژه در دسترس است." />
    );
  }

  const projectConflicts = (state.scheduleConflictsByProject[projectId] ?? []).filter(
    (c) => c.lockedTaskId === effectiveTask.id || c.predecessorTaskId === effectiveTask.id
  );

  // Dependency chain (predecessors & successors)
  const predecessors = effectiveTask.dependencyIds
    .map((id) => state.tasks.find((t) => t.id === id))
    .filter(Boolean) as typeof state.tasks;
  const successors = state.tasks.filter(
    (t) => t.projectId === projectId && t.dependencyIds.includes(effectiveTask.id)
  );

  // Related reports & observed app events
  const confirmed = links[effectiveTask.id] ?? investigation?.linkedReportIds ?? [];
  const reports = state.reports.filter(r => r.projectId === projectId);
  const relatedReports = reports.filter(r => r.id === effectiveTask.sourceReportId ||
    state.decisions.some(d => d.projectId === projectId && d.reportId === r.id && d.appliedTaskId === effectiveTask.id));
  const relatedEvents = state.activityEvents.filter(
    (ev) =>
      ev.projectId === projectId &&
      (ev.referenceId === effectiveTask.id ||
        predecessors.some((p) => p.id === ev.referenceId || p.assigneeId === ev.userId) ||
        ev.userId === effectiveTask.assigneeId ||
        investigation?.linkedActivityIds.includes(ev.id))
  );

  const projectMembers = state.memberships
    .filter((m) => m.projectId === projectId)
    .map((m) => getUser(m.userId))
    .filter(Boolean);

  const handleSummarizeWithAi = async () => {
    setAiBusy(true);
    setErr(null);
    try {
      const res = await apiFetch('/api/ai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'summarize_delay',
          projectId,
          taskId: effectiveTask.id,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'خطا در خلاصه‌سازی هوشمند');
      await refresh();
      showToast('خلاصه شواهد توسط هوش مصنوعی تولید و ذخیره شد.');
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'خطای سرویس هوش مصنوعی');
    } finally {
      setAiBusy(false);
    }
  };

  const handleSaveInvestigation = async (confirm: boolean) => {
    setBusy(true);
    setErr(null);
    try {
      const res = await apiFetch('/api/delay', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId,
          taskId: effectiveTask.id,
          causeSummary: activeUnknown
            ? activeSummary || 'علت نامشخص — شواهد کافی برای تعیین مسئولیت قطعی وجود ندارد.'
            : activeSummary,
          responsibleUserId: activeUnknown ? null : activeResponsible || null,
          isUnknownCause: activeUnknown,
          confirm,
          linkedReportIds: confirmed,
          linkedActivityIds: relatedEvents.map((e) => e.id),
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'خطا در ذخیره بررسی علت تأخیر');
      await refresh();
      showToast(
        confirm
          ? 'علت و مسئولیت تأخیر رسماً توسط مدیر تأیید و ثبت شد.'
          : 'یادداشت بررسی علت تأخیر ذخیره شد.'
      );
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'خطا در ذخیره');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      {initialProjectId && <ProjectSubNav projectId={initialProjectId} />}

      <PageHeader
        title="بررسی علت تأخیر"
        subtitle={`تحلیل مبتنی بر شواهد (زنجیره وابستگی، تاریخ قفل‌شده، گزارش‌ها و رویدادهای ثبت‌شده سامانه) — ${project?.title || ''}`}
        badge={
          investigation?.status === 'confirmed' ? (
            <span className="px-2.5 py-1 rounded-md bg-emerald-100 text-emerald-800 text-xs font-semibold">
              تأییدشده توسط مدیر
            </span>
          ) : (
            <span className="px-2.5 py-1 rounded-md bg-amber-100 text-amber-900 text-xs font-semibold">
              در دست بررسی
            </span>
          )
        }
        actions={
          <div className="flex items-center gap-2">
            <select
              value={effectiveTask.id}
              onChange={(e) => {
                setSelectedTaskId(e.target.value);
                setInitializedForTask(null);
              }}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-[#0F2537]"
            >
              {candidateTasks.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title} {t.lockType && t.lockType !== 'none' ? '(قفل‌شده)' : ''}
                </option>
              ))}
            </select>
            <Link
              href={`/projects/${projectId}/tasks/${effectiveTask.id}`}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <ArrowRight className="w-4 h-4" />
              <span>جزئیات کار</span>
            </Link>
          </div>
        }
      />

      {err && (
        <div className="mb-4">
          <ErrorBanner message={err} />
        </div>
      )}

      {/* Locked-Date Conflict Alert Strip */}
      {projectConflicts.length > 0 && (
        <div className="mb-5 bg-rose-50 border border-rose-200 rounded-xl p-4 space-y-2">
          {projectConflicts.map((c) => (
            <div key={`${c.lockedTaskId}-${c.predecessorTaskId}`} className="flex items-start gap-2.5 text-xs text-rose-950">
              <Lock className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="font-bold">
                  {c.severity === 'conflict' ? 'تداخل قطعی با تاریخ قفل‌شده' : 'هشدار زودهنگام نزدیک‌شدن به تاریخ قفل‌شده'}
                </div>
                <p>{c.message}</p>
                <div className="text-[11px] text-rose-800 font-medium">
                  آخرین مهلت مجاز پیش‌نیاز ({c.predecessorTaskTitle}):{' '}
                  <span className="font-bold tabular-nums">
                    {formatJalaliShort(c.latestFeasiblePredecessorDeadline.slice(0, 10))} ساعت{' '}
                    {toPersianDigits(c.latestFeasiblePredecessorDeadline.slice(11, 16))}
                  </span>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Right Column: Evidence Timeline (Dependency Chain, Dates, Blockers, Reports, App Events) */}
        <div className="lg:col-span-7 space-y-4">
          {/* Planned vs Actual Summary */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <h2 className="text-sm font-bold text-[#0F2537] flex items-center gap-2">
              <ClockAlert className="w-4 h-4 text-[#0E7C7B]" />
              <span>مقایسه تاریخ برنامه‌ای، جاری و قید قفل‌شده: {effectiveTask.title}</span>
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="rounded-lg bg-slate-50 border border-slate-200 p-3">
                <span className="text-slate-500 block text-[11px]">برنامه مبنا</span>
                <span className="font-bold tabular-nums text-[#0F2537]">
                  {formatJalaliShort(effectiveTask.baselineStartDate)} تا {formatJalaliShort(effectiveTask.baselineEndDate)}
                </span>
              </div>
              <div className="rounded-lg bg-slate-50 border border-slate-200 p-3">
                <span className="text-slate-500 block text-[11px]">برنامه جاری / پیش‌بینی</span>
                <span className="font-bold tabular-nums text-[#0F2537]">
                  {formatJalaliShort(effectiveTask.startDate)} تا {formatJalaliShort(effectiveTask.endDate)}
                </span>
              </div>
              <div className="rounded-lg bg-amber-50 border border-amber-200 p-3">
                <span className="text-amber-900 block text-[11px]">وضعیت قفل تاریخ</span>
                <span className="font-bold text-amber-950 tabular-nums">
                  {effectiveTask.lockType && effectiveTask.lockType !== 'none' && effectiveTask.lockedDateTime
                    ? `${effectiveTask.lockType === 'start' ? 'قفل شروع' : 'قفل پایان'}: ${formatJalaliShort(
                        effectiveTask.lockedDateTime.slice(0, 10)
                      )} (${toPersianDigits(effectiveTask.lockedDateTime.slice(11, 16))})`
                    : 'بدون قفل'}
                </span>
              </div>
              <div className="rounded-lg bg-slate-50 border border-slate-200 p-3">
                <span className="text-slate-500 block text-[11px]">مسئول فعالیت</span>
                <span className="font-bold text-[#0F2537]">
                  {getUser(effectiveTask.assigneeId)?.fullName || 'تعیین‌نشده'}
                </span>
              </div>
            </div>

            {effectiveTask.blockerNote && (
              <div className="rounded-lg bg-amber-50/70 border border-amber-200 p-3 text-xs text-amber-950">
                <span className="font-bold">مانع ثبت‌شده روی کار: </span>
                <span>{effectiveTask.blockerNote}</span>
              </div>
            )}
          </div>

          {/* Dependency Chain */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <h3 className="text-sm font-bold text-[#0F2537] flex items-center gap-2">
              <GitBranch className="w-4 h-4 text-[#0E7C7B]" />
              <span>زنجیره وابستگی‌ها (پیش‌نیازها و فعالیت‌های متأثر)</span>
            </h3>
            <div className="space-y-2 text-xs">
              {predecessors.length === 0 ? (
                <div className="text-slate-500">این کار پیش‌نیاز ثبت‌شده‌ای ندارد.</div>
              ) : (
                predecessors.map((pred) => (
                  <div
                    key={pred.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5"
                  >
                    <div>
                      <Link
                        href={`/projects/${projectId}/tasks/${pred.id}`}
                        className="font-bold text-[#0F2537] hover:text-[#0E7C7B]"
                      >
                        پیش‌نیاز: {pred.title}
                      </Link>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        مسئول: {getUser(pred.assigneeId)?.fullName || '—'} · پایان پیش‌بینی‌شده:{' '}
                        <span className="font-semibold text-rose-700 tabular-nums">
                          {formatJalaliShort(pred.endDate)} ساعت {toPersianDigits(pred.scheduledEndTime || '16:00')}
                        </span>
                      </div>
                    </div>
                    {pred.blockerNote && (
                      <span className="text-[11px] bg-amber-100 text-amber-900 px-2 py-0.5 rounded">
                        {pred.blockerNote}
                      </span>
                    )}
                  </div>
                ))
              )}

              {successors.length > 0 && (
                <div className="pt-2 border-t border-slate-100">
                  <div className="text-[11px] font-semibold text-slate-500 mb-1.5">فعالیت‌های وابسته بعدی:</div>
                  <div className="flex flex-wrap gap-2">
                    {successors.map((suc) => (
                      <Link
                        key={suc.id}
                        href={`/projects/${projectId}/tasks/${suc.id}`}
                        className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200 text-xs font-medium"
                      >
                        {suc.title}
                      </Link>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Observed App Events & Reports */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#0F2537] flex items-center gap-2">
                <Activity className="w-4 h-4 text-[#0E7C7B]" />
                <span>رویدادهای ثبت‌شده سامانه و گزارش‌های مرتبط</span>
              </h3>
              <Link href="/activity" className="text-xs font-semibold text-[#0E7C7B] hover:underline">
                مشاهده کامل سوابق فعالیت
              </Link>
            </div>

            {relatedEvents.length === 0 ? (
              <div className="text-xs text-slate-500">رویداد سیستمی مرتبطی ثبت نشده است.</div>
            ) : (
              <div className="space-y-2">
                {relatedEvents.map((ev) => {
                  const sMeta = SOURCE_LABELS[ev.source];
                  return (
                    <div
                      key={ev.id}
                      className="rounded-lg border border-slate-200 p-3 text-xs space-y-1"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-[#0F2537]">{ev.actionLabel}</span>
                        <div className="flex items-center gap-1.5">
                          <span className={`px-2 py-0.5 rounded text-[10px] font-semibold ${sMeta.className}`}>
                            {sMeta.label}
                          </span>
                          {ev.verificationStatus === 'unknown' && (
                            <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-slate-100 text-slate-700">
                              وضعیت تأیید: نامشخص
                            </span>
                          )}
                        </div>
                      </div>
                      <p className="text-slate-600">{ev.detail}</p>
                      <div className="text-[11px] text-slate-400 tabular-nums">
                        {getUser(ev.userId)?.fullName || 'کاربر'} · {formatJalaliShort(ev.createdAt)}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <details className="mt-3 space-y-2 text-sm">
              <summary className="cursor-pointer py-2">شواهد احتمالی · {confirmed.length} گزارش انتخابی بازبین</summary>
              {reports.filter(r => !relatedReports.includes(r)).map(r => <div key={r.id} className="flex gap-2">
                <input type="checkbox" aria-label={'تأیید ارتباط ' + r.title} checked={confirmed.includes(r.id)}
                  onChange={e => setLinks({...links, [effectiveTask.id]:e.target.checked ? [...confirmed,r.id] : confirmed.filter(id => id !== r.id)})}/>
                <Link className="text-teal-800 underline" href={`/reports/${r.id}`} target="_blank">{r.title}</Link>
              </div>)}
              <p className="text-xs">ارتباط گزارش‌های انتخابی با ذخیرهٔ بررسی ثبت می‌شود.</p>
            </details>
            {relatedReports.length > 0 && (
              <div className="pt-2 border-t border-slate-100 space-y-1.5">
                <div className="text-[11px] font-bold text-slate-600 flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5" />
                  <span>گزارش‌های دارای پیوند مستقیم</span>
                </div>
                {relatedReports.map((rep) => (
                  <Link
                    key={rep.id}
                    href={`/reports/${rep.id}`}
                    className="block rounded-lg bg-slate-50 hover:bg-slate-100 px-3 py-2 text-xs"
                  >
                    <span className="font-semibold text-[#0F2537]">{rep.title}</span>
                    <span className="text-slate-500 mr-2">({formatJalaliShort(rep.updatedAt)})</span>
                  </Link>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Left Column: AI Evidence Summary + Manager Cause & Responsibility Confirmation */}
        <div className="lg:col-span-5 space-y-4">
          {/* AI Evidence Summary Box */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[#0F2537] flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-[#0E7C7B]" />
                <span>خلاصه‌سازی شواهد با هوش مصنوعی</span>
              </h3>
              <button
                type="button"
                disabled={aiBusy}
                onClick={() => void handleSummarizeWithAi()}
                className="px-3 py-1.5 rounded-lg bg-[#E6F6F3] text-[#0D7A72] text-xs font-semibold hover:bg-[#d2f0ea] disabled:opacity-50"
              >
                {aiBusy ? 'در حال تحلیل...' : 'تحلیل شواهد'}
              </button>
            </div>
            <p className="text-[11px] text-slate-500">
              هوش مصنوعی صرفاً به شواهد ثبت‌شده استناد می‌کند و در صورت نبود مدرک کافی، نتیجه را «علت نامشخص» اعلام می‌نماید.
            </p>
            {investigation?.aiSummary && (
              <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 text-xs space-y-2">
                <p className="text-slate-800 leading-relaxed">{investigation.aiSummary.summary}</p>
                {investigation.aiSummary.evidenceCitations.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {investigation.aiSummary.evidenceCitations.map((c, idx) => (
                      <span
                        key={idx}
                        className="px-2 py-0.5 rounded bg-white border border-slate-200 text-[10px] text-slate-600"
                      >
                        منبع: {c.label}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Manager Confirmation Form */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <h3 className="text-sm font-bold text-[#0F2537]">تأیید و ثبت نهایی علت و مسئولیت تأخیر</h3>
            <p className="text-[11px] text-slate-500">
              تأخیرها تنها پس از بررسی شواهد و تأیید رسمی مدیر پروژه می‌توانند در ارزیابی عملکرد افراد لحاظ شوند.
            </p>

            <label className="flex items-center gap-2 text-xs font-semibold text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 cursor-pointer">
              <input
                type="checkbox"
                checked={activeUnknown}
                onChange={(e) => {
                  setInitializedForTask(effectiveTask.id);
                  setIsUnknownCause(e.target.checked);
                  setCauseSummary(activeSummary);
                  setResponsibleUserId(activeResponsible);
                }}
              />
              <span>علت نامشخص (شواهد کافی برای انتساب مسئولیت موجود نیست)</span>
            </label>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700">شرح علت تأخیر بر اساس شواهد</label>
              <textarea
                rows={4}
                value={activeSummary}
                onChange={(e) => {
                  setInitializedForTask(effectiveTask.id);
                  setCauseSummary(e.target.value);
                  setResponsibleUserId(activeResponsible);
                  setIsUnknownCause(activeUnknown);
                }}
                placeholder="علت تأخیر را با اشاره به پیش‌نیازها، گزارش‌ها یا رویدادهای سامانه ثبت کنید..."
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>

            {!activeUnknown && (
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700">
                  مسئول یا واحد مرتبط با تأخیر (اختیاری)
                </label>
                <select
                  value={activeResponsible}
                  onChange={(e) => {
                    setInitializedForTask(effectiveTask.id);
                    setResponsibleUserId(e.target.value);
                    setCauseSummary(activeSummary);
                    setIsUnknownCause(activeUnknown);
                  }}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                >
                  <option value="">عامل خارجی / کارگاهی (بدون انتساب فردی)</option>
                  {projectMembers.map((u) => (
                    <option key={u!.id} value={u!.id}>
                      {u!.fullName} ({u!.jobTitle})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {investigation?.confirmedAt && (
              <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-3 text-[11px] text-emerald-900 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-700" />
                <span>
                  تأییدشده توسط {getUser(investigation.confirmedBy)?.fullName || 'مدیر پروژه'} در{' '}
                  {formatJalaliShort(investigation.confirmedAt)}
                </span>
              </div>
            )}

            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleSaveInvestigation(false)}
                className="flex-1 py-2 rounded-lg border border-slate-300 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50"
              >
                ذخیره پیش‌نویس
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleSaveInvestigation(true)}
                className="flex-1 py-2 rounded-lg bg-[#0E7C7B] text-white text-xs font-bold hover:bg-[#0A6261] flex items-center justify-center gap-1.5"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>تأیید رسمی علت تأخیر</span>
              </button>
            </div>

            <div className="text-[11px] text-slate-500 flex items-start gap-1.5 pt-1">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
              <span>
                گزارش‌های قطعی اینترنت کاربر که توسط سرور یا مرورگر تأیید نشده‌اند به‌صورت «نامشخص» نمایش داده می‌شوند و هیچ‌گاه به‌عنوان تخلف ثبت نمی‌گردند.
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
