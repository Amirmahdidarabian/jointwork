'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  Briefcase,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  ClockAlert,
  ExternalLink,
  GanttChartSquare,
  Gauge,
  Lock,
  Search,
} from 'lucide-react';
import { useJointwork } from '@/components/JointworkProvider';
import { CaseStatus } from '@/components/design/controls';
import {
  DecisionStatusLabel,
  GanttTimelineView,
  PriorityLabel,
  TaskStatusLabel,
} from '@/components/ui/JointworkPrimitives';
import { formatJalaliShort, toPersianDigits } from '@/lib/jalali';
import { computeWorkloadSummary } from '@/lib/recommendations';
import { reviewQueue } from '@/lib/workflow';
import type { TaskPriority } from '@/lib/types';

type TaskFilterTab = 'all' | 'open' | 'overdue' | 'completed';

const PRIORITY_RANK: Record<TaskPriority, number> = {
  high: 0,
  medium: 1,
  low: 2,
};

export default function PersonalWorkspacePage() {
  const { state, getProject } = useJointwork();
  const [statusFilter, setStatusFilter] = useState<TaskFilterTab>('all');
  const [projectFilter, setProjectFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [showGantt, setShowGantt] = useState<boolean>(true);

  const me = state?.currentUser;

  const myTasks = useMemo(() => {
    if (!state || !me) return [];
    return state.tasks
      .filter((t) => t.assigneeId === me.id)
      .sort((a, b) => {
        const groupRank = (status: string) => {
          if (status === 'overdue') return 0;
          if (status === 'completed') return 2;
          return 1;
        };
        const gDiff = groupRank(a.status) - groupRank(b.status);
        if (gDiff !== 0) return gDiff;
        const dDiff = a.endDate.localeCompare(b.endDate);
        if (dDiff !== 0) return dDiff;
        return (PRIORITY_RANK[a.priority] ?? 1) - (PRIORITY_RANK[b.priority] ?? 1);
      });
  }, [state, me]);

  const myOpenTasks = useMemo(
    () => myTasks.filter((t) => t.status !== 'completed'),
    [myTasks]
  );
  const myOverdueTasks = useMemo(
    () => myTasks.filter((t) => t.status === 'overdue'),
    [myTasks]
  );
  const myCompletedTasks = useMemo(
    () => myTasks.filter((t) => t.status === 'completed'),
    [myTasks]
  );

  const taskProjectIds = useMemo(
    () => Array.from(new Set(myTasks.map((t) => t.projectId))),
    [myTasks]
  );

  const phaseTitleById = useMemo(() => {
    if (!state) return new Map<string, string>();
    return new Map(state.phases.map((ph) => [ph.id, ph.title]));
  }, [state]);

  const filteredTasks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return myTasks.filter((t) => {
      if (statusFilter === 'open' && t.status === 'completed') return false;
      if (statusFilter === 'overdue' && t.status !== 'overdue') return false;
      if (statusFilter === 'completed' && t.status !== 'completed') return false;
      if (projectFilter !== 'all' && t.projectId !== projectFilter) return false;
      if (q) {
        const projectTitle = (getProject(t.projectId)?.title ?? '').toLowerCase();
        const phaseTitle = (phaseTitleById.get(t.phaseId) ?? '').toLowerCase();
        if (
          !t.title.toLowerCase().includes(q) &&
          !projectTitle.includes(q) &&
          !phaseTitle.includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [myTasks, statusFilter, projectFilter, searchQuery, getProject, phaseTitleById]);

  const myWorkload = useMemo(() => {
    if (!state || !me) return null;
    return computeWorkloadSummary(me, state.tasks);
  }, [state, me]);

  const myPendingApprovals = useMemo(() => {
    if (!state) return { decisions: [], reports: [], tasks: [], cases: [], count: 0 };
    return reviewQueue(state);
  }, [state]);

  const myDesignCases = useMemo(() => {
    if (!state?.designInbox) return [];
    return state.designInbox.filter((item) => item.reviewer || item.assignee || item.author);
  }, [state?.designInbox]);

  const reviewRailItems = useMemo(() => {
    if (!state) return [];
    const seen = new Set<string>();
    const items: Array<{
      id: string;
      href: string;
      title: string;
      category: string;
      subtitle: string;
      accent: 'amber' | 'teal';
      caseStatus?: typeof myDesignCases[number]['status'];
    }> = [];

    const pushItem = (item: typeof items[number]) => {
      if (seen.has(item.href)) return;
      seen.add(item.href);
      items.push(item);
    };

    for (const c of myPendingApprovals.cases) {
      pushItem({
        id: `q_case_${c.id}`,
        href: `/projects/${c.projectId}/decisions/${c.id}`,
        title: c.title,
        category: 'پرونده تغییر',
        subtitle: `${getProject(c.projectId)?.title ?? ''} · منتظر بررسی شما`,
        accent: 'amber',
        caseStatus: c.status,
      });
    }
    for (const d of myPendingApprovals.decisions) {
      pushItem({
        id: `q_dec_${d.id}`,
        href: `/approvals?projectId=${d.projectId}&decisionId=${d.id}`,
        title: d.title,
        category: 'درخواست تغییر',
        subtitle: `${getProject(d.projectId)?.title ?? ''} · منتظر تصمیم`,
        accent: 'amber',
      });
    }
    for (const t of myPendingApprovals.tasks) {
      pushItem({
        id: `q_task_${t.id}`,
        href: `/projects/${t.projectId}/tasks/${t.id}`,
        title: t.title,
        category: 'تحویل کار',
        subtitle: `${getProject(t.projectId)?.title ?? ''} · منتظر تأیید`,
        accent: 'amber',
      });
    }
    for (const r of myPendingApprovals.reports) {
      pushItem({
        id: `q_rep_${r.id}`,
        href: `/approvals?projectId=${r.projectId}&reportId=${r.id}`,
        title: r.title,
        category: 'گزارش',
        subtitle: `${getProject(r.projectId)?.title ?? ''} · منتظر بررسی`,
        accent: 'amber',
      });
    }
    for (const item of myDesignCases) {
      pushItem({
        id: `in_case_${item.id}`,
        href: `/projects/${item.projectId}/decisions/${item.id}`,
        title: item.title,
        category: item.reviewer
          ? 'نظر تخصصی'
          : item.assignee
            ? 'اقدام محول‌شده'
            : 'درخواست من',
        subtitle: getProject(item.projectId)?.title ?? '',
        accent: 'teal',
        caseStatus: item.status,
      });
    }

    return items;
  }, [state, myPendingApprovals, myDesignCases, getProject]);

  if (!state || !me) return null;

  const projectNamesById = Object.fromEntries(state.projects.map((p) => [p.id, p.title]));
  const totalAllocated = myWorkload?.allocatedHours ?? 0;
  const weeklyCap = myWorkload?.weeklyCapacityHours ?? (me.weeklyCapacityHours || 40);
  const workloadPercent = weeklyCap > 0 ? Math.round((totalAllocated / weeklyCap) * 100) : 0;
  const workloadBarWidth = Math.min(100, Math.max(0, workloadPercent));

  const workloadStyle = (() => {
    switch (myWorkload?.status) {
      case 'overloaded':
        return {
          iconWrap: 'bg-rose-50 text-rose-600',
          labelText: 'text-rose-700',
          bar: 'bg-rose-500',
          pill: 'bg-rose-50 text-rose-700',
        };
      case 'limited':
        return {
          iconWrap: 'bg-amber-50 text-amber-600',
          labelText: 'text-amber-700',
          bar: 'bg-amber-500',
          pill: 'bg-amber-50 text-amber-700',
        };
      case 'unknown':
        return {
          iconWrap: 'bg-slate-100 text-slate-500',
          labelText: 'text-slate-600',
          bar: 'bg-slate-300',
          pill: 'bg-slate-100 text-slate-600',
        };
      default:
        return {
          iconWrap: 'bg-[#E6F6F3] text-[#0E7C7B]',
          labelText: 'text-[#0E7C7B]',
          bar: 'bg-[#0E7C7B]',
          pill: 'bg-[#E6F6F3] text-[#0D7A72]',
        };
    }
  })();

  const reviewBreakdownParts: string[] = [];
  if (myPendingApprovals.cases.length > 0) {
    reviewBreakdownParts.push(`${toPersianDigits(myPendingApprovals.cases.length)} پرونده`);
  }
  if (myPendingApprovals.decisions.length > 0) {
    reviewBreakdownParts.push(`${toPersianDigits(myPendingApprovals.decisions.length)} تغییر`);
  }
  if (myPendingApprovals.reports.length > 0) {
    reviewBreakdownParts.push(`${toPersianDigits(myPendingApprovals.reports.length)} گزارش`);
  }
  if (myPendingApprovals.tasks.length > 0) {
    reviewBreakdownParts.push(`${toPersianDigits(myPendingApprovals.tasks.length)} کار`);
  }
  const reviewBreakdownText = reviewBreakdownParts.join(' · ') || 'موردی در صف نیست';

  const filterTabs: Array<{ key: TaskFilterTab; label: string; count: number }> = [
    { key: 'all', label: 'همه', count: myTasks.length },
    { key: 'open', label: 'باز', count: myOpenTasks.length },
    { key: 'overdue', label: 'تأخیر', count: myOverdueTasks.length },
    { key: 'completed', label: 'تکمیل', count: myCompletedTasks.length },
  ];

  const hasActiveFilter =
    statusFilter !== 'all' || projectFilter !== 'all' || searchQuery.trim().length > 0;

  return (
    <div className="space-y-4">
      {/* Compact Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-baseline gap-2.5 min-w-0">
          <h1 className="text-xl font-extrabold text-[#0F2537] tracking-tight">کارتابل من</h1>
          <span className="text-xs font-medium text-slate-500 truncate">
            {me.fullName} · {me.jobTitle}
          </span>
        </div>
        <Link
          href="/workspace/gantt"
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#0F2537] hover:border-[#0E7C7B] hover:text-[#0E7C7B] transition-colors shrink-0"
        >
          <GanttChartSquare className="size-3.5 text-[#0E7C7B]" />
          <span>گانت شخصی کامل</span>
        </Link>
      </div>

      {/* Slim High-Density ERP KPI Strip */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => setStatusFilter('open')}
          className="text-right group bg-white border border-slate-200/90 rounded-xl px-4 py-3 flex items-center gap-3 hover:border-[#0E7C7B] transition-colors"
        >
          <span className="w-10 h-10 rounded-xl bg-sky-50 text-sky-600 flex items-center justify-center shrink-0">
            <Briefcase className="w-5 h-5" />
          </span>
          <div className="min-w-0">
            <div className="text-[11px] font-medium text-slate-500 truncate">کارهای فعال من</div>
            <div className="flex items-baseline gap-1.5 mt-0.5">
              <span className="text-xl font-extrabold text-[#0F2537] tabular-nums leading-none">
                {toPersianDigits(myOpenTasks.length)}
              </span>
              <span className="text-[11px] text-slate-400 tabular-nums">
                از {toPersianDigits(myTasks.length)} کل
              </span>
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter(myOverdueTasks.length > 0 ? 'overdue' : 'all')}
          className="text-right group bg-white border border-slate-200/90 rounded-xl px-4 py-3 flex items-center gap-3 hover:border-[#0E7C7B] transition-colors"
        >
          <span
            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
              myOverdueTasks.length > 0
                ? 'bg-rose-50 text-rose-600'
                : 'bg-emerald-50 text-emerald-600'
            }`}
          >
            {myOverdueTasks.length > 0 ? (
              <ClockAlert className="w-5 h-5" />
            ) : (
              <CheckCircle2 className="w-5 h-5" />
            )}
          </span>
          <div className="min-w-0">
            <div className="text-[11px] font-medium text-slate-500 truncate">کارهای دارای تأخیر</div>
            <div className="flex items-baseline gap-1.5 mt-0.5">
              <span className="text-xl font-extrabold text-[#0F2537] tabular-nums leading-none">
                {toPersianDigits(myOverdueTasks.length)}
              </span>
              <span
                className={`text-[10px] font-semibold truncate ${
                  myOverdueTasks.length > 0 ? 'text-rose-600' : 'text-slate-400'
                }`}
              >
                {myOverdueTasks.length > 0 ? 'نیاز به پیگیری' : 'بدون تأخیر'}
              </span>
            </div>
          </div>
        </button>

        <div className="bg-white border border-slate-200/90 rounded-xl px-4 py-3 flex items-center gap-3">
          <span
            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${workloadStyle.iconWrap}`}
          >
            <Gauge className="w-5 h-5" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-slate-500 truncate">ظرفیت هفتگی</span>
              <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full shrink-0 ${workloadStyle.pill}`}>
                {myWorkload?.statusLabel || 'کافی'}
              </span>
            </div>
            <div className="flex items-center gap-2 mt-1.5">
              <div className="h-1.5 flex-1 rounded-full bg-slate-100 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all ${workloadStyle.bar}`}
                  style={{ width: `${workloadBarWidth}%` }}
                />
              </div>
              <span className={`text-[11px] font-bold tabular-nums shrink-0 ${workloadStyle.labelText}`}>
                {toPersianDigits(workloadPercent)}٪
              </span>
            </div>
            <div className="text-[10px] text-slate-400 mt-1 tabular-nums">
              {toPersianDigits(totalAllocated)} از {toPersianDigits(weeklyCap)} ساعت
            </div>
          </div>
        </div>

        <Link
          href="/approvals"
          className="group bg-white border border-slate-200/90 rounded-xl px-4 py-3 flex items-center gap-3 hover:border-[#0E7C7B] transition-colors"
        >
          <span
            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
              myPendingApprovals.count > 0
                ? 'bg-amber-50 text-amber-600'
                : 'bg-slate-100 text-slate-500'
            }`}
          >
            <ClipboardCheck className="w-5 h-5" />
          </span>
          <div className="min-w-0">
            <div className="text-[11px] font-medium text-slate-500 truncate">در انتظار بررسی من</div>
            <div className="flex items-baseline gap-1.5 mt-0.5">
              <span className="text-xl font-extrabold text-[#0F2537] tabular-nums leading-none">
                {toPersianDigits(myPendingApprovals.count)}
              </span>
              <span className="text-[10px] text-slate-400 truncate tabular-nums">
                {reviewBreakdownText}
              </span>
            </div>
          </div>
        </Link>
      </div>

      {/* Main 2-Zone ERP Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Primary Zone: Structured Assigned Tasks Table (8 cols) */}
        <section className="lg:col-span-8 bg-white border border-slate-200/90 rounded-xl overflow-hidden">
          <div className="px-4 py-2.5 border-b border-slate-100 bg-slate-50/60 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h2 className="text-xs font-bold text-[#0F2537]">کارهای محول‌شده به من</h2>
              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-slate-200/70 text-slate-700 tabular-nums">
                {toPersianDigits(filteredTasks.length)}
              </span>
            </div>

            {myTasks.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white p-0.5 text-[11px]">
                  {filterTabs.map((tab) => {
                    const active = statusFilter === tab.key;
                    return (
                      <button
                        key={tab.key}
                        type="button"
                        onClick={() => setStatusFilter(tab.key)}
                        className={`px-2 py-1 rounded-md font-semibold transition-colors whitespace-nowrap ${
                          active
                            ? 'bg-[#0F2537] text-white'
                            : 'text-slate-600 hover:bg-slate-100'
                        }`}
                      >
                        {tab.label}{' '}
                        <span className={`tabular-nums ${active ? 'text-slate-300' : 'text-slate-400'}`}>
                          {toPersianDigits(tab.count)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {myTasks.length > 0 && (taskProjectIds.length > 1 || myTasks.length > 3) && (
            <div className="px-4 py-2 border-b border-slate-100 bg-white flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[180px]">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="جستجوی عنوان کار، فاز یا پروژه..."
                  className="w-full h-8 pr-8 pl-3 text-xs rounded-lg border border-slate-200 bg-slate-50/50 text-[#0F2537] placeholder:text-slate-400 focus:outline-none focus:border-[#0E7C7B] focus:bg-white transition-colors"
                />
              </div>
              {taskProjectIds.length > 1 && (
                <select
                  value={projectFilter}
                  onChange={(e) => setProjectFilter(e.target.value)}
                  className="h-8 px-2.5 text-xs rounded-lg border border-slate-200 bg-white text-[#0F2537] focus:outline-none focus:border-[#0E7C7B]"
                >
                  <option value="all">همه پروژه‌ها</option>
                  {taskProjectIds.map((pid) => (
                    <option key={pid} value={pid}>
                      {getProject(pid)?.title ?? pid}
                    </option>
                  ))}
                </select>
              )}
              {hasActiveFilter && (
                <button
                  type="button"
                  onClick={() => {
                    setStatusFilter('all');
                    setProjectFilter('all');
                    setSearchQuery('');
                  }}
                  className="h-8 px-2.5 text-[11px] font-semibold text-[#0E7C7B] hover:bg-[#E6F6F3] rounded-lg transition-colors"
                >
                  پاک‌کردن فیلتر
                </button>
              )}
            </div>
          )}

          {myTasks.length === 0 ? (
            <div className="flex items-center gap-2 px-4 py-6 text-xs text-slate-500">
              <CheckCircle2 className="size-4 text-emerald-600 shrink-0" />
              <span>در حال حاضر کاری به شما محول نشده است.</span>
            </div>
          ) : filteredTasks.length === 0 ? (
            <div className="px-4 py-6 text-center space-y-2">
              <p className="text-xs text-slate-500">کاری با فیلتر فعلی پیدا نشد.</p>
              <button
                type="button"
                onClick={() => {
                  setStatusFilter('all');
                  setProjectFilter('all');
                  setSearchQuery('');
                }}
                className="text-xs font-semibold text-[#0E7C7B] hover:underline"
              >
                نمایش همه کارها
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead>
                  <tr className="border-b border-slate-100 text-[11px] text-slate-400">
                    <th className="py-2 px-4 font-medium">کار و پروژه</th>
                    <th className="py-2 px-3 font-medium whitespace-nowrap">اولویت</th>
                    <th className="py-2 px-3 font-medium whitespace-nowrap">وضعیت</th>
                    <th className="py-2 px-3 font-medium whitespace-nowrap">پیشرفت</th>
                    <th className="py-2 px-3 font-medium whitespace-nowrap">موعد تحویل</th>
                    <th className="py-2 px-4 font-medium text-left whitespace-nowrap">اقدام</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredTasks.map((t) => {
                    const isLocked = t.lockType && t.lockType !== 'none';
                    const isOverdue = t.status === 'overdue';
                    const projectTitle = getProject(t.projectId)?.title ?? '';
                    const phaseTitle = phaseTitleById.get(t.phaseId);
                    const progressColor =
                      t.progress >= 100
                        ? 'bg-emerald-500'
                        : isOverdue
                          ? 'bg-rose-500'
                          : 'bg-[#0E7C7B]';
                    const rowAccent = isOverdue
                      ? 'border-r-[3px] border-r-rose-500'
                      : isLocked
                        ? 'border-r-[3px] border-r-amber-400'
                        : 'border-r-[3px] border-r-transparent';

                    return (
                      <tr
                        key={t.id}
                        className={`hover:bg-slate-50/80 transition-colors ${rowAccent}`}
                      >
                        <td className="py-2.5 px-4 min-w-[230px]">
                          <div className="flex items-start gap-1.5 flex-wrap">
                            <Link
                              href={`/projects/${t.projectId}/tasks/${t.id}`}
                              className="text-xs sm:text-[13px] font-semibold text-[#0F2537] hover:text-[#0E7C7B] leading-5"
                            >
                              {t.title}
                            </Link>
                            {isLocked && (
                              <span
                                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-semibold shrink-0"
                                title="تاریخ قفل‌شده"
                              >
                                <Lock className="w-2.5 h-2.5" />
                                قفل
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-slate-500">
                            <span className="font-medium text-[#0E7C7B]">{projectTitle}</span>
                            {phaseTitle && (
                              <>
                                <span className="text-slate-300">·</span>
                                <span className="truncate max-w-[200px]">{phaseTitle}</span>
                              </>
                            )}
                            {t.estimatedHours != null && t.estimatedHours > 0 && (
                              <>
                                <span className="text-slate-300">·</span>
                                <span className="tabular-nums text-slate-400">
                                  {toPersianDigits(t.estimatedHours)} ساعت
                                </span>
                              </>
                            )}
                          </div>
                          {t.blockerNote && (
                            <div className="mt-1 text-[10px] font-medium text-amber-800 bg-amber-50/80 px-2 py-0.5 rounded inline-block max-w-full truncate">
                              مانع: {t.blockerNote}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <PriorityLabel priority={t.priority} />
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <TaskStatusLabel status={t.status} />
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <div className="flex items-center gap-2">
                            <div className="h-1.5 w-14 rounded-full bg-slate-100 overflow-hidden">
                              <div
                                className={`h-full rounded-full ${progressColor}`}
                                style={{ width: `${Math.min(100, Math.max(0, t.progress))}%` }}
                              />
                            </div>
                            <span className="text-[11px] font-semibold text-slate-700 tabular-nums w-8 text-left">
                              {toPersianDigits(t.progress)}٪
                            </span>
                          </div>
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold tabular-nums ${
                              isOverdue
                                ? 'bg-rose-50 text-rose-700'
                                : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {formatJalaliShort(t.endDate)}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap text-left">
                          <div className="inline-flex items-center gap-1.5">
                            {(isOverdue || isLocked) && (
                              <Link
                                href={`/projects/${t.projectId}/tasks/${t.id}/delay`}
                                className="p-1.5 rounded-lg border border-rose-200 text-rose-700 hover:bg-rose-50 transition-colors"
                                title="بررسی علت تأخیر"
                              >
                                <ClockAlert className="w-3.5 h-3.5" />
                              </Link>
                            )}
                            <Link
                              href={`/projects/${t.projectId}/tasks/${t.id}`}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 bg-white text-[11px] font-semibold text-[#0F2537] hover:border-[#0E7C7B] hover:text-[#0E7C7B] transition-colors"
                            >
                              <span>جزئیات</span>
                              <ArrowLeft className="w-3 h-3" />
                            </Link>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Secondary Zone: Compact Actionable Rail (4 cols) */}
        <div className="lg:col-span-4 space-y-4">
          {/* Review Queue & Design Cases */}
          <section className="bg-white border border-slate-200/90 rounded-xl overflow-hidden">
            <div className="px-4 py-2.5 border-b border-slate-100 bg-slate-50/60 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h2 className="text-xs font-bold text-[#0F2537]">صف بررسی و پرونده‌های من</h2>
                {reviewRailItems.length > 0 && (
                  <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800 tabular-nums">
                    {toPersianDigits(reviewRailItems.length)}
                  </span>
                )}
              </div>
              <Link href="/approvals" className="text-xs font-semibold text-[#0E7C7B] hover:underline">
                کارتابل بررسی
              </Link>
            </div>
            {reviewRailItems.length === 0 ? (
              <div className="flex items-center gap-2 px-4 py-3 text-xs text-slate-500">
                <CheckCircle2 className="size-4 text-emerald-600 shrink-0" />
                <span>موردی در انتظار بررسی شما نیست.</span>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {reviewRailItems.slice(0, 5).map((item) => (
                  <Link
                    key={item.id}
                    href={item.href}
                    className={`flex items-start justify-between gap-2.5 px-4 py-2.5 hover:bg-slate-50 transition-colors border-r-[3px] ${
                      item.accent === 'amber' ? 'border-r-amber-500' : 'border-r-[#0E7C7B]'
                    }`}
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                          {item.category}
                        </span>
                        {item.caseStatus && <CaseStatus status={item.caseStatus} />}
                      </div>
                      <div className="text-xs font-semibold text-[#0F2537] line-clamp-1">
                        {item.title}
                      </div>
                      {item.subtitle && (
                        <div className="text-[11px] text-slate-500 truncate">{item.subtitle}</div>
                      )}
                    </div>
                    <ArrowLeft className="w-3.5 h-3.5 text-[#0E7C7B] shrink-0 mt-1" />
                  </Link>
                ))}
                {reviewRailItems.length > 5 && (
                  <div className="px-4 py-2 bg-slate-50/50 text-center">
                    <Link
                      href="/approvals"
                      className="text-[11px] font-semibold text-[#0E7C7B] hover:underline"
                    >
                      مشاهده {toPersianDigits(reviewRailItems.length - 5)} مورد دیگر
                    </Link>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Recent Decisions */}
          <section className="bg-white border border-slate-200/90 rounded-xl overflow-hidden">
            <div className="px-4 py-2.5 border-b border-slate-100 bg-slate-50/60 flex items-center justify-between gap-2">
              <h2 className="text-xs font-bold text-[#0F2537]">تصمیم‌های اخیر پروژه‌ها</h2>
              <Link href="/approvals" className="text-xs font-semibold text-[#0E7C7B] hover:underline">
                همه موارد
              </Link>
            </div>
            {state.decisions.length === 0 ? (
              <div className="px-4 py-3 text-xs text-slate-500">
                هنوز تصمیمی در پروژه‌ها ثبت نشده است.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {state.decisions.slice(0, 4).map((d) => (
                  <Link
                    key={d.id}
                    href={`/approvals?decisionId=${d.id}`}
                    className="block px-4 py-2.5 hover:bg-slate-50 transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-[#0E7C7B] tabular-nums">
                        {d.code}
                      </span>
                      <DecisionStatusLabel status={d.status} />
                    </div>
                    <div className="text-xs font-semibold text-[#0F2537] mt-1 line-clamp-1">
                      {d.title}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                      {getProject(d.projectId)?.title ?? d.proposedEffectLabel}
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </section>

          {/* External Portal Projects (only when present) */}
          {state.portalProjects?.length ? (
            <section className="bg-white border border-slate-200/90 rounded-xl overflow-hidden">
              <div className="px-4 py-2.5 border-b border-slate-100 bg-slate-50/60">
                <h2 className="text-xs font-bold text-[#0F2537]">پنل پروژه‌های بیرونی</h2>
              </div>
              <div className="divide-y divide-slate-100">
                {state.portalProjects.map((project) => (
                  <Link
                    key={project.id}
                    href={`/projects/${project.id}/client`}
                    className="flex items-center justify-between gap-2 px-4 py-2.5 text-xs hover:bg-slate-50 transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-[#0F2537] truncate">{project.title}</div>
                      <div className="text-[11px] text-slate-500">
                        {project.role === 'client' ? 'کارفرما' : 'بررسی تخصصی'}
                      </div>
                    </div>
                    <ExternalLink className="w-3.5 h-3.5 text-[#0E7C7B] shrink-0" />
                  </Link>
                ))}
              </div>
            </section>
          ) : null}
        </div>
      </div>

      {/* Framed Personal Gantt Summary */}
      {myTasks.length > 0 && (
        <section className="space-y-2.5 pt-1">
          <div className="flex flex-wrap items-center justify-between gap-2 px-1">
            <div className="flex items-center gap-2">
              <GanttChartSquare className="w-4 h-4 text-[#0E7C7B]" />
              <h2 className="text-xs font-bold text-[#0F2537]">خلاصه نمودار گانت شخصی</h2>
              <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-slate-200/70 text-slate-600 tabular-nums">
                {toPersianDigits(myTasks.length)} کار
              </span>
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setShowGantt((v) => !v)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-[#0F2537]"
              >
                <span>{showGantt ? 'جمع‌کردن' : 'نمایش گانت'}</span>
                {showGantt ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>
              <Link
                href="/workspace/gantt"
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#0E7C7B] hover:underline"
              >
                <span>نمایش کامل با فیلترها</span>
                <ArrowLeft className="w-3.5 h-3.5" />
              </Link>
            </div>
          </div>

          {showGantt && (
            <GanttTimelineView
              tasks={myTasks}
              users={state.users}
              projectNamesById={projectNamesById}
              compact
            />
          )}
        </section>
      )}
    </div>
  );
}
