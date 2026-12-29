'use client';

import React, { Suspense, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ClipboardCheck,
  ExternalLink,
  FileText,
  Filter,
  GitPullRequest,
  Inbox,
  Layers,
  RefreshCw,
  RotateCcw,
  XCircle,
} from 'lucide-react';
import { useJointwork } from '@/components/JointworkProvider';
import { CaseStatus } from '@/components/design/controls';
import { ErpProcessStepper } from '@/components/ui/ErpProcessStepper';
import {
  DecisionStatusLabel,
  ErrorBanner,
  GanttTimelineView,
  ReportStatusLabel,
} from '@/components/ui/JointworkPrimitives';
import { formatJalaliShort, toPersianDigits } from '@/lib/jalali';
import { canExecuteTask } from '@/lib/rbac';
import { reviewQueue } from '@/lib/workflow';

type ApprovalsTab = 'queue' | 'decisions' | 'reports';

function ApprovalsInboxContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const urlProjectId = searchParams.get('projectId') || '';
  const initialDecisionId = searchParams.get('decisionId') || '';
  const initialReportId = searchParams.get('reportId') || '';

  const { state, getUser, getProject, can, apiFetch, refresh, showToast } = useJointwork();

  const projectFilter = urlProjectId || 'all';
  const [selectedTab, setTab] = useState<ApprovalsTab | null>(
    initialDecisionId ? 'decisions' : initialReportId ? 'reports' : null
  );
  const [selectedDecisionId, setSelectedDecisionId] = useState(initialDecisionId);
  const [selectedReportId, setSelectedReportId] = useState(initialReportId);

  const [assigneeOverrides, setAssigneeOverrides] = useState<Record<string, string>>({});
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const decisions = (state?.decisions ?? []).filter((d) =>
    projectFilter === 'all' ? true : d.projectId === projectFilter
  );
  const reports = (state?.reports ?? []).filter((r) =>
    projectFilter === 'all' ? true : r.projectId === projectFilter
  );

  const activeDecision =
    decisions.find((d) => d.id === selectedDecisionId) ??
    decisions.find((d) => d.status === 'pending_review') ??
    decisions[0];

  const activeReport =
    reports.find((r) => r.id === selectedReportId) ??
    reports.find((r) => r.status === 'pending_review') ??
    reports[0];

  const assigneeOverride = activeDecision
    ? (assigneeOverrides[activeDecision.id] ?? activeDecision.proposedAssigneeId ?? '')
    : '';

  if (!state) return null;

  const queue = reviewQueue(state, projectFilter);
  const casesAndTasksCount = queue.cases.length + queue.tasks.length;

  const tab: ApprovalsTab =
    selectedTab ??
    (queue.count > 0 && queue.decisions.length === 0 && queue.reports.length === 0
      ? 'queue'
      : queue.decisions.length > 0 || decisions.length > 0
        ? 'decisions'
        : queue.reports.length > 0 || reports.length > 0
          ? 'reports'
          : 'queue');

  const current = tab === 'decisions' ? activeDecision : tab === 'reports' ? activeReport : undefined;
  const key = [state.currentUser.id, current?.projectId, tab, current?.id].join(':');
  const reasonText = reasons[key] || '';
  const setReasonText = (value: string) => setReasons((prev) => ({ ...prev, [key]: value }));
  const usersMap = new Map(state.users.map((u) => [u.id, u.fullName]));

  const refreshDecisionPreview = async (decisionId: string, projectId: string) => {
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch('/api/decisions', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: decisionId, projectId, action: 'preview' }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error || 'خطا در به‌روزرسانی پیش‌نمایش گانت');
      await refresh();
      showToast('پیش‌نمایش قطعی گانت با نسخه فعلی برنامه به‌روزرسانی شد.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا');
    } finally {
      setBusy(false);
    }
  };

  const handleDecisionReview = async (action: 'approved' | 'rejected' | 'needs_revision') => {
    if (!activeDecision) return;
    setError(null);
    if ((action === 'rejected' || action === 'needs_revision') && reasonText.trim().length < 3) {
      setError('ثبت دلیل برای رد کردن یا درخواست اصلاح الزامی است.');
      return;
    }
    setBusy(true);
    try {
      const res = await apiFetch('/api/decisions', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: activeDecision.id,
          projectId: activeDecision.projectId,
          action,
          reason: reasonText.trim() || undefined,
          assigneeId: assigneeOverride || undefined,
          expectedScheduleVersion: activeDecision.lastPreview?.baseScheduleVersion,
          idempotencyKey: `approve:${activeDecision.id}:v${activeDecision.lastPreview?.baseScheduleVersion ?? 0}`,
        }),
      });
      const json = (await res.json()) as {
        error?: string;
        code?: string;
        idempotentReplay?: boolean;
      };
      if (!res.ok) {
        throw new Error(json.error || 'خطا در ثبت تصمیم');
      }
      setReasonText('');
      await refresh();
      if (action === 'approved') {
        showToast(
          json.idempotentReplay
            ? 'این تغییر پیش‌تر تأیید و اعمال شده بود (بدون ثبت تکراری).'
            : !activeDecision.scheduleSpec
              ? 'تصمیم بدون تغییر برنامه تأیید شد.'
              : 'تغییر تأیید شد، کار و تاریخ‌های جدید در گانت اعمال گردید و اعلان ارسال شد.'
        );
      } else {
        showToast(
          action === 'rejected'
            ? 'درخواست تغییر با دلیل ثبت‌شده رد شد.'
            : 'درخواست اصلاح ثبت و به ثبت‌کننده اعلام شد.'
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا');
    } finally {
      setBusy(false);
    }
  };

  const handleReportReview = async (action: 'approved' | 'rejected' | 'needs_revision') => {
    if (!activeReport) return;
    setError(null);
    if ((action === 'rejected' || action === 'needs_revision') && reasonText.trim().length < 3) {
      setError('ثبت دلیل برای رد کردن یا درخواست اصلاح گزارش الزامی است.');
      return;
    }
    setBusy(true);
    try {
      const res = await apiFetch('/api/reports', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: activeReport.id,
          projectId: activeReport.projectId,
          action: 'review',
          reviewAction: action,
          reason: reasonText.trim() || undefined,
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error || 'خطا در بررسی گزارش');
      setReasonText('');
      await refresh();
      showToast(
        action === 'approved'
          ? 'گزارش تأیید شد.'
          : action === 'rejected'
            ? 'گزارش رد شد.'
            : 'گزارش با دلیل مشخص‌شده جهت اصلاح بازگشت داده شد.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا');
    } finally {
      setBusy(false);
    }
  };

  const activeDecisionProject = activeDecision ? getProject(activeDecision.projectId) : undefined;
  const activeDecisionTasks = activeDecision
    ? state.tasks.filter((t) => t.projectId === activeDecision.projectId)
    : [];
  const activeDecisionPhases = activeDecision
    ? state.phases.filter((ph) => ph.projectId === activeDecision.projectId)
    : [];
  const activeLinkedEstimate = activeDecision
    ? state.costEstimates.find(
        (est) => est.id === activeDecision.linkedEstimateId || est.decisionId === activeDecision.id
      )
    : undefined;
  const isStalePreview =
    activeDecision &&
    activeDecisionProject &&
    activeDecision.lastPreview &&
    activeDecision.lastPreview.baseScheduleVersion !== activeDecisionProject.scheduleVersion;

  const filteredProjectObj = projectFilter !== 'all' ? getProject(projectFilter) : undefined;

  const navTabs: Array<{ key: ApprovalsTab; label: string; count: number; highlight?: boolean }> = [
    { key: 'queue', label: 'در انتظار اقدام من', count: queue.count, highlight: queue.count > 0 },
    {
      key: 'decisions',
      label: 'تصمیم‌ها',
      count: decisions.length,
      highlight: queue.decisions.length > 0,
    },
    {
      key: 'reports',
      label: 'گزارش‌ها',
      count: reports.length,
      highlight: queue.reports.length > 0,
    },
  ];

  return (
    <div className="space-y-4">
      {/* Compact Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-baseline gap-2.5 min-w-0">
          <h1 className="text-xl font-extrabold text-[#0F2537] tracking-tight">
            کارتابل بررسی و تأیید
          </h1>
          {filteredProjectObj && (
            <span className="text-xs font-medium text-slate-500 truncate">
              {filteredProjectObj.title}
            </span>
          )}
        </div>
        <div className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1">
          <Filter className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          <select
            aria-label="فیلتر پروژه در کارتابل بررسی"
            value={projectFilter}
            onChange={(e) => {
              const next = e.target.value;
              setSelectedDecisionId('');
              setSelectedReportId('');
              router.replace(next === 'all' ? '/approvals' : `/approvals?projectId=${next}`);
            }}
            className="bg-transparent text-xs font-semibold text-[#0F2537] focus:outline-none py-0.5"
          >
            <option value="all">همه پروژه‌ها ({toPersianDigits(state.projects.length)})</option>
            {state.projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Slim 4-Tile ERP KPI Strip */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => setTab('queue')}
          className={`text-right bg-white border rounded-xl px-4 py-3 flex items-center gap-3 transition-colors ${
            tab === 'queue' ? 'border-[#0E7C7B]' : 'border-slate-200/90 hover:border-[#0E7C7B]/60'
          }`}
        >
          <span
            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
              queue.count > 0 ? 'bg-amber-50 text-amber-600' : 'bg-emerald-50 text-emerald-600'
            }`}
          >
            {queue.count > 0 ? (
              <ClipboardCheck className="w-5 h-5" />
            ) : (
              <CheckCircle2 className="w-5 h-5" />
            )}
          </span>
          <div className="min-w-0">
            <div className="text-[11px] font-medium text-slate-500 truncate">در انتظار اقدام من</div>
            <div className="flex items-baseline gap-1.5 mt-0.5">
              <span className="text-xl font-extrabold text-[#0F2537] tabular-nums leading-none">
                {toPersianDigits(queue.count)}
              </span>
              <span className="text-[11px] text-slate-400 truncate">
                {queue.count > 0 ? 'نیاز به رسیدگی' : 'همه بررسی‌شده'}
              </span>
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setTab('queue')}
          className="text-right bg-white border border-slate-200/90 rounded-xl px-4 py-3 flex items-center gap-3 hover:border-[#0E7C7B]/60 transition-colors"
        >
          <span
            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
              casesAndTasksCount > 0 ? 'bg-[#E6F6F3] text-[#0E7C7B]' : 'bg-slate-100 text-slate-500'
            }`}
          >
            <Layers className="w-5 h-5" />
          </span>
          <div className="min-w-0">
            <div className="text-[11px] font-medium text-slate-500 truncate">پرونده و تحویل کار</div>
            <div className="flex items-baseline gap-1.5 mt-0.5">
              <span className="text-xl font-extrabold text-[#0F2537] tabular-nums leading-none">
                {toPersianDigits(casesAndTasksCount)}
              </span>
              <span className="text-[10px] text-slate-400 truncate tabular-nums">
                {toPersianDigits(queue.cases.length)} پرونده · {toPersianDigits(queue.tasks.length)} کار
              </span>
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setTab('decisions')}
          className={`text-right bg-white border rounded-xl px-4 py-3 flex items-center gap-3 transition-colors ${
            tab === 'decisions'
              ? 'border-[#0E7C7B]'
              : 'border-slate-200/90 hover:border-[#0E7C7B]/60'
          }`}
        >
          <span className="w-10 h-10 rounded-xl bg-sky-50 text-sky-600 flex items-center justify-center shrink-0">
            <GitPullRequest className="w-5 h-5" />
          </span>
          <div className="min-w-0">
            <div className="text-[11px] font-medium text-slate-500 truncate">تصمیم‌ها و تغییرها</div>
            <div className="flex items-baseline gap-1.5 mt-0.5">
              <span className="text-xl font-extrabold text-[#0F2537] tabular-nums leading-none">
                {toPersianDigits(decisions.length)}
              </span>
              {queue.decisions.length > 0 ? (
                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-amber-50 text-amber-800 tabular-nums">
                  {toPersianDigits(queue.decisions.length)} منتظر
                </span>
              ) : (
                <span className="text-[11px] text-slate-400">ثبت‌شده</span>
              )}
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setTab('reports')}
          className={`text-right bg-white border rounded-xl px-4 py-3 flex items-center gap-3 transition-colors ${
            tab === 'reports' ? 'border-[#0E7C7B]' : 'border-slate-200/90 hover:border-[#0E7C7B]/60'
          }`}
        >
          <span className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
            <FileText className="w-5 h-5" />
          </span>
          <div className="min-w-0">
            <div className="text-[11px] font-medium text-slate-500 truncate">گزارش‌ها</div>
            <div className="flex items-baseline gap-1.5 mt-0.5">
              <span className="text-xl font-extrabold text-[#0F2537] tabular-nums leading-none">
                {toPersianDigits(reports.length)}
              </span>
              {queue.reports.length > 0 ? (
                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-amber-50 text-amber-800 tabular-nums">
                  {toPersianDigits(queue.reports.length)} منتظر
                </span>
              ) : (
                <span className="text-[11px] text-slate-400">ثبت‌شده</span>
              )}
            </div>
          </div>
        </button>
      </div>

      {/* Unified Tab Bar */}
      <div
        id="review-detail"
        className="scroll-mt-20 bg-white border border-slate-200/90 rounded-xl overflow-hidden"
      >
        <div className="px-4 py-2 border-b border-slate-100 bg-slate-50/60 flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white p-0.5 text-xs overflow-x-auto max-w-full">
            {navTabs.map((t) => {
              const active = tab === t.key;
              return (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => {
                    setTab(t.key);
                    setError(null);
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-semibold transition-colors whitespace-nowrap ${
                    active ? 'bg-[#0F2537] text-white' : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  <span>{t.label}</span>
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold tabular-nums leading-none ${
                      active
                        ? 'bg-white/20 text-white'
                        : t.highlight
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-slate-100 text-slate-500'
                    }`}
                  >
                    {toPersianDigits(t.count)}
                  </span>
                </button>
              );
            })}
          </div>

          {filteredProjectObj && (
            <button
              type="button"
              onClick={() => router.replace('/approvals')}
              className="text-[11px] font-semibold text-[#0E7C7B] hover:underline"
            >
              نمایش همه پروژه‌ها
            </button>
          )}
        </div>

        {error && (
          <div className="px-4 pt-4">
            <ErrorBanner message={error} />
          </div>
        )}

        {/* Tab 1: Unified Action Queue */}
        {tab === 'queue' && (
          <div>
            {queue.count === 0 ? (
              <div className="px-4 py-10 text-center space-y-2">
                <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto" />
                <div className="text-sm font-bold text-[#0F2537]">
                  موردی در انتظار اقدام شما نیست
                </div>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  درخواست‌های تغییر، پرونده‌های تخصصی، تحویل کارها و گزارش‌های نیازمند تأیید در این صف قرار می‌گیرند.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {queue.cases.map((item) => (
                  <Link
                    key={`case_${item.id}`}
                    href={`/projects/${item.projectId}/decisions/${item.id}`}
                    className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-slate-50 transition-colors border-r-[3px] border-r-amber-500"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-50 text-amber-800">
                          پرونده تغییر
                        </span>
                        <span className="text-xs sm:text-[13px] font-bold text-[#0F2537] truncate">
                          {item.title}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
                        <span className="font-medium text-[#0E7C7B]">
                          {getProject(item.projectId)?.title}
                        </span>
                        <span className="text-slate-300">·</span>
                        <span>منتظر اقدام یا رفع ابهام شما</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2.5 shrink-0">
                      <CaseStatus status={item.status} />
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#0E7C7B]">
                        <span className="hidden sm:inline">بررسی</span>
                        <ArrowLeft className="w-3.5 h-3.5" />
                      </span>
                    </div>
                  </Link>
                ))}

                {queue.tasks.map((t) => (
                  <Link
                    key={`task_${t.id}`}
                    href={`/projects/${t.projectId}/tasks/${t.id}`}
                    className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-slate-50 transition-colors border-r-[3px] border-r-[#0E7C7B]"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#E6F6F3] text-[#0D7A72]">
                          تأیید تحویل کار
                        </span>
                        <span className="text-xs sm:text-[13px] font-bold text-[#0F2537] truncate">
                          {t.title}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
                        <span className="font-medium text-[#0E7C7B]">
                          {getProject(t.projectId)?.title}
                        </span>
                        <span className="text-slate-300">·</span>
                        <span>مجری: {getUser(t.assigneeId)?.fullName || '—'}</span>
                      </div>
                    </div>
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#0E7C7B] shrink-0">
                      <span className="hidden sm:inline">بررسی</span>
                      <ArrowLeft className="w-3.5 h-3.5" />
                    </span>
                  </Link>
                ))}

                {queue.decisions.map((d) => (
                  <button
                    key={`dec_${d.id}`}
                    type="button"
                    onClick={() => {
                      setTab('decisions');
                      setSelectedDecisionId(d.id);
                    }}
                    className="w-full text-right flex items-center justify-between gap-3 px-4 py-3 hover:bg-slate-50 transition-colors border-r-[3px] border-r-sky-500"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-sky-50 text-sky-700">
                          تصمیم ({d.code})
                        </span>
                        <span className="text-xs sm:text-[13px] font-bold text-[#0F2537] truncate">
                          {d.title}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
                        <span className="font-medium text-[#0E7C7B]">
                          {getProject(d.projectId)?.title}
                        </span>
                        <span className="text-slate-300">·</span>
                        <span>اثر پیشنهادی: {d.proposedEffectLabel}</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2.5 shrink-0">
                      <DecisionStatusLabel status={d.status} />
                      <ArrowLeft className="w-3.5 h-3.5 text-[#0E7C7B]" />
                    </div>
                  </button>
                ))}

                {queue.reports.map((r) => (
                  <button
                    key={`rep_${r.id}`}
                    type="button"
                    onClick={() => {
                      setTab('reports');
                      setSelectedReportId(r.id);
                    }}
                    className="w-full text-right flex items-center justify-between gap-3 px-4 py-3 hover:bg-slate-50 transition-colors border-r-[3px] border-r-indigo-500"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700">
                          گزارش
                        </span>
                        <span className="text-xs sm:text-[13px] font-bold text-[#0F2537] truncate">
                          {r.title}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
                        <span className="font-medium text-[#0E7C7B]">
                          {getProject(r.projectId)?.title}
                        </span>
                        <span className="text-slate-300">·</span>
                        <span>ثبت‌کننده: {getUser(r.authorId)?.fullName || '—'}</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2.5 shrink-0">
                      <ReportStatusLabel status={r.status} />
                      <ArrowLeft className="w-3.5 h-3.5 text-[#0E7C7B]" />
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Tab 2: Decisions Split View */}
        {tab === 'decisions' &&
          (decisions.length === 0 ? (
            <div className="px-4 py-10 text-center space-y-2.5">
              <Inbox className="w-8 h-8 text-slate-300 mx-auto" />
              <div className="text-sm font-bold text-[#0F2537]">
                {filteredProjectObj
                  ? `درخواست تغییری برای پروژه «${filteredProjectObj.title}» ثبت نشده است`
                  : 'تصمیمی برای بررسی در این بخش ثبت نشده است'}
              </div>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                درخواست‌های تغییر ثبت‌شده از جلسات، گزارش‌ها یا بخش تصمیم‌های پروژه در اینجا نمایش داده می‌شوند.
              </p>
              <div className="pt-1 flex flex-wrap items-center justify-center gap-2">
                {queue.count > 0 && (
                  <button
                    type="button"
                    onClick={() => setTab('queue')}
                    className="px-3 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs font-semibold hover:bg-amber-100"
                  >
                    مشاهده {toPersianDigits(queue.count)} مورد در انتظار اقدام شما
                  </button>
                )}
                {filteredProjectObj && (
                  <>
                    <Link
                      href={`/projects/${filteredProjectObj.id}/decisions`}
                      className="px-3 py-1.5 rounded-lg bg-[#0E7C7B] text-white text-xs font-semibold hover:bg-[#0A6261]"
                    >
                      ثبت درخواست تغییر در این پروژه
                    </Link>
                    <button
                      type="button"
                      onClick={() => router.replace('/approvals')}
                      className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50"
                    >
                      همه پروژه‌ها
                    </button>
                  </>
                )}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x lg:divide-x-reverse divide-slate-100">
              {/* Queue List */}
              <div className="lg:col-span-4 divide-y divide-slate-100 bg-white">
                {decisions.map((d) => {
                  const selected = activeDecision?.id === d.id;
                  const proj = getProject(d.projectId);
                  const hasBimEst = state.costEstimates.some(
                    (e) => e.id === d.linkedEstimateId || e.decisionId === d.id
                  );
                  return (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => {
                        setSelectedDecisionId(d.id);
                        setError(null);
                      }}
                      className={`w-full px-4 py-3 text-right transition-colors border-r-[3px] ${
                        selected
                          ? 'border-r-[#0E7C7B] bg-[#E6F6F3]/50'
                          : 'border-r-transparent hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[11px] font-bold text-[#0E7C7B] tabular-nums">
                            {d.code}
                          </span>
                          {hasBimEst && (
                            <span className="px-1.5 py-0.5 rounded bg-[#E6F6F3] text-[#0D7A72] text-[10px] font-semibold">
                              برآورد BIM
                            </span>
                          )}
                        </div>
                        <DecisionStatusLabel status={d.status} />
                      </div>
                      <div className="text-xs sm:text-[13px] font-bold text-[#0F2537] mt-1 line-clamp-1">
                        {d.title}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                        {proj?.title} · اثر: {d.proposedEffectLabel}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Active Decision Detail */}
              {activeDecision && activeDecisionProject && (
                <div className="lg:col-span-8 p-4 sm:p-5 space-y-4 bg-white">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="text-[11px] font-bold text-[#0E7C7B]">
                        {activeDecision.code} · {activeDecisionProject.title}
                      </div>
                      <h2 className="text-base sm:text-lg font-bold text-[#0F2537]">
                        {activeDecision.title}
                      </h2>
                      <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                        {activeDecision.reason}
                      </p>
                    </div>
                    <DecisionStatusLabel status={activeDecision.status} />
                  </div>

                  {/* Source traceability */}
                  <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 pt-2 border-t border-slate-100">
                    <span>ثبت‌کننده: {getUser(activeDecision.createdBy)?.fullName || '—'}</span>
                    {activeDecision.reportId && (
                      <Link
                        href={`/reports/${activeDecision.reportId}`}
                        className="inline-flex items-center gap-1 text-[#0E7C7B] font-semibold hover:underline"
                      >
                        <span>مشاهده گزارش منبع</span>
                        <ExternalLink className="w-3 h-3" />
                      </Link>
                    )}
                    {activeDecision.sourceMeetingId && (
                      <Link
                        href={`/projects/${activeDecision.projectId}/meetings/${activeDecision.sourceMeetingId}`}
                        className="inline-flex items-center gap-1 text-[#0E7C7B] font-semibold hover:underline"
                      >
                        <span>مشاهده صورت‌جلسه منبع</span>
                        <ExternalLink className="w-3 h-3" />
                      </Link>
                    )}
                  </div>

                  {activeDecision.scheduleSpec && (
                    <div className="bg-slate-50/80 border border-slate-200 rounded-xl p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-xs sm:text-sm font-bold text-[#0F2537]">
                          پیش‌نمایش قطعی اثر روی برنامه زمان‌بندی (گانت)
                        </h3>
                        <button
                          type="button"
                          onClick={() =>
                            void refreshDecisionPreview(activeDecision.id, activeDecision.projectId)
                          }
                          disabled={busy}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-semibold text-slate-700 hover:border-[#0E7C7B]"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          <span>به‌روزرسانی پیش‌نمایش</span>
                        </button>
                      </div>

                      {isStalePreview && activeDecision.status === 'pending_review' && (
                        <div className="bg-amber-50 border border-amber-200 rounded-lg p-2.5 text-xs text-amber-900 flex items-center gap-2">
                          <AlertTriangle className="w-4 h-4 shrink-0" />
                          <span>
                            برنامه زمان‌بندی پروژه پس از آخرین پیش‌نمایش تغییر کرده است. قبل از تأیید، روی «به‌روزرسانی پیش‌نمایش» کلیک کنید.
                          </span>
                        </div>
                      )}

                      {activeDecision.lastPreview ? (
                        <div className="space-y-3">
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                            <div className="bg-white p-3 rounded-lg border border-slate-200">
                              <div className="text-[11px] text-slate-500">پایان فعلی پروژه</div>
                              <div className="font-bold text-[#0F2537] mt-0.5 tabular-nums">
                                {formatJalaliShort(activeDecision.lastPreview.projectEndBefore)}
                              </div>
                            </div>
                            <div className="bg-white p-3 rounded-lg border border-slate-200">
                              <div className="text-[11px] text-slate-500">پایان پس از اعمال تغییر</div>
                              <div className="font-bold text-amber-800 mt-0.5 tabular-nums">
                                {formatJalaliShort(activeDecision.lastPreview.projectEndAfter)}
                              </div>
                            </div>
                            <div className="bg-white p-3 rounded-lg border border-slate-200">
                              <div className="text-[11px] text-slate-500">تغییر کل / فعالیت‌های متأثر</div>
                              <div className="font-bold text-[#0E7C7B] mt-0.5 tabular-nums">
                                {activeDecision.lastPreview.projectEndDeltaDays >= 0 ? '+' : ''}
                                {toPersianDigits(activeDecision.lastPreview.projectEndDeltaDays)} روز کاری ·{' '}
                                {toPersianDigits(activeDecision.lastPreview.affectedTasks.length)} کار
                              </div>
                            </div>
                          </div>

                          {activeDecision.lastPreview.affectedTasks.length > 0 && (
                            <div className="overflow-x-auto bg-white border border-slate-200 rounded-lg">
                              <table className="w-full text-right text-xs">
                                <thead className="bg-slate-50 text-[11px] text-slate-500 border-b border-slate-200">
                                  <tr>
                                    <th className="py-2 px-3 font-medium">فعالیت</th>
                                    <th className="py-2 px-3 font-medium">نقش</th>
                                    <th className="py-2 px-3 font-medium">قبل</th>
                                    <th className="py-2 px-3 font-medium">بعد</th>
                                    <th className="py-2 px-3 font-medium">اختلاف</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                  {activeDecision.lastPreview.affectedTasks.map((diff) => (
                                    <tr key={diff.taskId}>
                                      <td className="py-2 px-3 font-semibold text-[#0F2537]">
                                        {diff.title}
                                      </td>
                                      <td className="py-2 px-3 text-slate-500">
                                        {diff.isNew
                                          ? 'کار جدید'
                                          : diff.isSuccessor
                                            ? 'وابسته بعدی'
                                            : 'کار اصلی'}
                                      </td>
                                      <td className="py-2 px-3 tabular-nums text-slate-500">
                                        {formatJalaliShort(diff.beforeStart)} تا{' '}
                                        {formatJalaliShort(diff.beforeEnd)}
                                      </td>
                                      <td className="py-2 px-3 tabular-nums font-semibold text-[#0E7C7B]">
                                        {formatJalaliShort(diff.afterStart)} تا{' '}
                                        {formatJalaliShort(diff.afterEnd)}
                                      </td>
                                      <td className="py-2 px-3 tabular-nums font-bold text-amber-700">
                                        {diff.deltaDays >= 0
                                          ? `+${toPersianDigits(diff.deltaDays)}`
                                          : toPersianDigits(diff.deltaDays)}{' '}
                                        روز
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          )}
                        </div>
                      ) : null}
                    </div>
                  )}

                  {/* Linked BIM Cost Estimate */}
                  {activeLinkedEstimate && (
                    <div className="bg-[#F0FAF8] border border-[#99DDD6] rounded-xl p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h3 className="text-xs sm:text-sm font-bold text-[#0B5D56]">
                            برآورد هزینه تغییر مرتبط (متره BIM و فهرست‌بها)
                          </h3>
                          <p className="text-[11px] text-slate-600 mt-0.5">
                            {activeLinkedEstimate.title}
                          </p>
                        </div>
                        <Link
                          href={`/projects/${activeDecision.projectId}/bim`}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-[#0E7C7B]/30 text-xs font-semibold text-[#0D7A72] hover:bg-[#E6F6F3]"
                        >
                          <span>باز کردن در BIM</span>
                          <ExternalLink className="w-3.5 h-3.5" />
                        </Link>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                        <div className="bg-white rounded-lg border border-slate-200 p-3">
                          <div className="text-[11px] text-slate-500">مرحله اجرا</div>
                          <div className="font-bold text-[#0F2537] mt-0.5">
                            {activeLinkedEstimate.constructionStage === 'unstarted'
                              ? 'پیش از اجرا'
                              : activeLinkedEstimate.constructionStage === 'in_progress'
                                ? 'در حال اجرا'
                                : 'اجرا شده (تخریب + بازسازی)'}
                          </div>
                        </div>
                        <div className="bg-white rounded-lg border border-slate-200 p-3">
                          <div className="text-[11px] text-slate-500">خالص برآورد هزینه</div>
                          <div className="font-bold text-rose-700 mt-0.5 tabular-nums">
                            {toPersianDigits(
                              Math.round(activeLinkedEstimate.netCostRial / 10).toLocaleString(
                                'en-US'
                              )
                            )}{' '}
                            تومان
                          </div>
                        </div>
                        <div className="bg-white rounded-lg border border-slate-200 p-3">
                          <div className="text-[11px] text-slate-500">تعداد اقلام فهرست‌بها</div>
                          <div className="font-bold text-[#0E7C7B] mt-0.5 tabular-nums">
                            {toPersianDigits(activeLinkedEstimate.lines.length)} ردیف (نسخه{' '}
                            {toPersianDigits(activeLinkedEstimate.version)})
                          </div>
                        </div>
                      </div>
                      {activeLinkedEstimate.lines.length > 0 && (
                        <div className="bg-white/90 rounded-lg border border-slate-200/80 p-2.5 space-y-1 text-[11px]">
                          {activeLinkedEstimate.lines.slice(0, 4).map((line) => (
                            <div
                              key={line.id}
                              className="flex items-center justify-between gap-2 text-slate-700"
                            >
                              <span className="truncate">
                                {line.operation} ({line.rateCode}) — {toPersianDigits(line.quantity)}{' '}
                                {line.unit}
                              </span>
                              <span className="font-semibold tabular-nums shrink-0">
                                {toPersianDigits(
                                  Math.round(line.amountRial / 10).toLocaleString('en-US')
                                )}{' '}
                                تومان
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                      <p className="text-[11px] text-slate-600">
                        مبنای نرخ‌گذاری:{' '}
                        <strong className="text-[#0F2537]">
                          {activeLinkedEstimate.isSamplePricing
                            ? 'داده نمونه (نرخ‌های آموزشی — نیازمند تأیید فهرست‌بهای رسمی)'
                            : 'فهرست‌بهای رسمی پروژه'}
                        </strong>
                      </p>
                    </div>
                  )}

                  {/* Manager Decision Controls */}
                  {activeDecision.status === 'pending_review' &&
                    can(activeDecision.projectId, 'approve_changes') && (
                      <div className="pt-3 border-t border-slate-100 space-y-3">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          {activeDecision.scheduleSpec && (
                            <div>
                              <label
                                htmlFor="appr-assignee"
                                className="block text-xs font-semibold text-slate-700 mb-1"
                              >
                                مسئول نهایی اجرای کار پس از تأیید
                              </label>
                              <select
                                id="appr-assignee"
                                value={assigneeOverride}
                                onChange={(e) =>
                                  setAssigneeOverrides((prev) => ({
                                    ...prev,
                                    [activeDecision.id]: e.target.value,
                                  }))
                                }
                                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                              >
                                <option value="">انتخاب مجری</option>
                                {state.users
                                  .filter((u) =>
                                    canExecuteTask(state, u.id, activeDecision.projectId)
                                  )
                                  .map((u) => (
                                    <option key={u.id} value={u.id}>
                                      {u.fullName} — {u.jobTitle}
                                    </option>
                                  ))}
                              </select>
                            </div>
                          )}
                          <div>
                            <label
                              htmlFor="appr-reason"
                              className="block text-xs font-semibold text-slate-700 mb-1"
                            >
                              دلیل رد یا درخواست اصلاح (در صورت عدم تأیید الزامی است)
                            </label>
                            <input
                              id="appr-reason"
                              type="text"
                              key={key}
                              value={reasonText}
                              onChange={(e) => setReasonText(e.target.value)}
                              placeholder="توضیح یا دلیل برای ثبت در تاریخچه..."
                              className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                            />
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleDecisionReview('approved')}
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0E7C7B] text-white text-xs font-semibold hover:bg-[#0A6261] disabled:opacity-50"
                          >
                            <CheckCircle2 className="w-4 h-4" />
                            <span>
                              {activeDecision.scheduleSpec
                                ? 'تأیید و اعمال در گانت'
                                : 'تأیید بدون تغییر گانت'}
                            </span>
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleDecisionReview('needs_revision')}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-amber-300 bg-amber-50 text-amber-800 text-xs font-semibold hover:bg-amber-100 disabled:opacity-50"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>درخواست اصلاح</span>
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleDecisionReview('rejected')}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-rose-300 bg-rose-50 text-rose-800 text-xs font-semibold hover:bg-rose-100 disabled:opacity-50"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            <span>رد تغییر</span>
                          </button>
                        </div>
                      </div>
                    )}

                  {activeDecision.status === 'pending_review' &&
                    !can(activeDecision.projectId, 'approve_changes') && (
                      <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-3">
                        نقش فعلی شما در پروژه «{activeDecisionProject.title}» مجوز تأیید تغییرات ندارد. برای تأیید، با حساب مدیر پروژه وارد شوید.
                      </div>
                    )}

                  {/* Collapsible Process Stepper & Gantt */}
                  <div className="pt-3 border-t border-slate-100 space-y-3">
                    <details>
                      <summary className="cursor-pointer text-xs font-bold text-[#0E7C7B]">
                        مراحل بررسی تصمیم
                      </summary>
                      <div className="mt-2">
                        <ErpProcessStepper
                          steps={[
                            {
                              id: 'receive',
                              label: 'دریافت درخواست و مستندات',
                              subtitle: `${toPersianDigits(decisions.length + reports.length)} پرونده ثبت‌شده`,
                              status:
                                decisions.length + reports.length > 0 ? 'completed' : 'current',
                            },
                            {
                              id: 'impact',
                              label: 'بررسی اثر روی گانت و هزینه',
                              subtitle: activeDecision.lastPreview
                                ? `تغییر پایان پروژه: ${activeDecision.lastPreview.projectEndDeltaDays >= 0 ? '+' : ''}${toPersianDigits(activeDecision.lastPreview.projectEndDeltaDays)} روز`
                                : 'مقایسه خط مبنا و مسیر بحرانی',
                              status:
                                activeDecision.status === 'pending_review'
                                  ? 'current'
                                  : 'completed',
                            },
                            {
                              id: 'decide',
                              label: 'ثبت تصمیم نهایی و ابلاغ',
                              subtitle:
                                activeDecision.status === 'approved'
                                  ? activeDecision.scheduleSpec
                                    ? 'تأیید و روی گانت اعمال شد'
                                    : 'تأیید بدون تغییر گانت'
                                  : activeDecision.status === 'rejected'
                                    ? 'رد شده با دلیل مستند'
                                    : 'تأیید یکتا / رد / اصلاح',
                              status:
                                activeDecision.status !== 'pending_review'
                                  ? 'completed'
                                  : 'upcoming',
                            },
                          ]}
                        />
                      </div>
                    </details>

                    <details
                      key={activeDecision.id}
                      open={
                        activeDecision.status === 'pending_review' && !!activeDecision.scheduleSpec
                      }
                    >
                      <summary className="cursor-pointer text-xs font-bold text-teal-800">
                        برنامهٔ زمانی پروژه و اثر تصمیم
                      </summary>
                      <div className="mt-2">
                        <GanttTimelineView
                          tasks={activeDecisionTasks}
                          phases={activeDecisionPhases}
                          users={state.users}
                          usersMap={usersMap}
                          conflicts={state.scheduleConflictsByProject[activeDecision.projectId] ?? []}
                          preview={
                            activeDecision.status === 'pending_review'
                              ? activeDecision.lastPreview
                              : null
                          }
                          compact
                        />
                      </div>
                    </details>
                  </div>
                </div>
              )}
            </div>
          ))}

        {/* Tab 3: Reports Split View */}
        {tab === 'reports' &&
          (reports.length === 0 ? (
            <div className="px-4 py-10 text-center space-y-2.5">
              <FileText className="w-8 h-8 text-slate-300 mx-auto" />
              <div className="text-sm font-bold text-[#0F2537]">
                گزارشی برای این بخش ثبت نشده است
              </div>
              {queue.count > 0 && (
                <button
                  type="button"
                  onClick={() => setTab('queue')}
                  className="px-3 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs font-semibold hover:bg-amber-100"
                >
                  مشاهده {toPersianDigits(queue.count)} مورد در انتظار اقدام شما
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x lg:divide-x-reverse divide-slate-100">
              <div className="lg:col-span-4 divide-y divide-slate-100 bg-white">
                {reports.map((rep) => {
                  const selected = activeReport?.id === rep.id;
                  return (
                    <button
                      key={rep.id}
                      type="button"
                      onClick={() => setSelectedReportId(rep.id)}
                      className={`w-full px-4 py-3 text-right transition-colors border-r-[3px] ${
                        selected
                          ? 'border-r-[#0E7C7B] bg-[#E6F6F3]/50'
                          : 'border-r-transparent hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] text-slate-500 tabular-nums">
                          نسخه {toPersianDigits(rep.version)} · {rep.reportType}
                        </span>
                        <ReportStatusLabel status={rep.status} />
                      </div>
                      <div className="text-xs sm:text-[13px] font-bold text-[#0F2537] mt-1 line-clamp-1">
                        {rep.title}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                        {getProject(rep.projectId)?.title} · {getUser(rep.authorId)?.fullName}
                      </div>
                    </button>
                  );
                })}
              </div>

              {activeReport && (
                <div className="lg:col-span-8 p-4 sm:p-5 space-y-4 bg-white">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="text-[11px] text-slate-500 tabular-nums">
                        {getProject(activeReport.projectId)?.title} · نسخه{' '}
                        {toPersianDigits(activeReport.version)}
                      </div>
                      <h2 className="text-base sm:text-lg font-bold text-[#0F2537] mt-1">
                        {activeReport.title}
                      </h2>
                    </div>
                    <ReportStatusLabel status={activeReport.status} />
                  </div>

                  <p className="text-xs sm:text-sm text-slate-700 leading-relaxed bg-slate-50/80 p-4 rounded-xl border border-slate-100">
                    {activeReport.summary}
                  </p>

                  {state.decisions.filter((d) => d.reportId === activeReport.id).length > 0 && (
                    <div className="space-y-2">
                      <div className="text-xs font-bold text-slate-600">
                        تصمیم‌ها و درخواست‌های تغییر متصل به این گزارش:
                      </div>
                      {state.decisions
                        .filter((d) => d.reportId === activeReport.id)
                        .map((d) => (
                          <div
                            key={d.id}
                            className="p-3 rounded-lg border border-slate-200 flex items-center justify-between gap-3 text-xs"
                          >
                            <div>
                              <span className="font-bold text-[#0E7C7B]">{d.code}: </span>
                              <span className="font-semibold text-[#0F2537]">{d.title}</span>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedDecisionId(d.id);
                                setTab('decisions');
                              }}
                              className="text-[#0E7C7B] font-semibold hover:underline whitespace-nowrap"
                            >
                              بررسی اثر گانت و تأیید جداگانه
                            </button>
                          </div>
                        ))}
                    </div>
                  )}

                  {can(activeReport.projectId, 'approve_changes') && (
                    <div className="pt-3 border-t border-slate-100 space-y-3">
                      <div>
                        <label
                          htmlFor="rep-rev-reason"
                          className="block text-xs font-semibold text-slate-700 mb-1"
                        >
                          دلیل رد یا درخواست اصلاح گزارش (برای رد یا اصلاح الزامی است)
                        </label>
                        <input
                          id="rep-rev-reason"
                          type="text"
                          key={key}
                          value={reasonText}
                          onChange={(e) => setReasonText(e.target.value)}
                          placeholder="مثلاً: لطفاً جزئیات مقطع سقف راهرو را به گزارش اضافه کنید..."
                          className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                        />
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleReportReview('approved')}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0E7C7B] text-white text-xs font-semibold hover:bg-[#0A6261]"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          <span>تأیید گزارش</span>
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleReportReview('needs_revision')}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-amber-300 bg-amber-50 text-amber-800 text-xs font-semibold hover:bg-amber-100"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>درخواست اصلاح</span>
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleReportReview('rejected')}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-rose-300 bg-rose-50 text-rose-800 text-xs font-semibold hover:bg-rose-100"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>رد گزارش</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          ))}
      </div>
    </div>
  );
}

export default function ApprovalsInboxPage() {
  return (
    <Suspense fallback={<div className="p-6 text-sm text-slate-500">در حال بارگذاری...</div>}>
      <ApprovalsInboxContent />
    </Suspense>
  );
}
