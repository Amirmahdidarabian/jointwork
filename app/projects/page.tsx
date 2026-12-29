'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowLeft,
  Box,
  CheckCircle2,
  ClockAlert,
  FolderKanban,
  GanttChartSquare,
  LayoutGrid,
  List,
  Plus,
  Search,
  ShoppingCart,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import { useJointwork } from '@/components/JointworkProvider';
import { ProjectStatusLabel } from '@/components/ui/JointworkPrimitives';
import { formatJalaliShort, toPersianDigits } from '@/lib/jalali';
import type { ProjectStatus } from '@/lib/types';

type FilterTab = 'all' | 'active' | 'delayed' | 'pending_start' | 'completed';
type ViewMode = 'table' | 'cards';

export default function ProjectsListPage() {
  const { state, getUser, can, apiFetch, refresh, showToast } = useJointwork();
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | ProjectStatus>('all');
  const [viewMode, setViewMode] = useState<ViewMode>('table');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const projectMetrics = useMemo(() => {
    const map = new Map<
      string,
      {
        totalTasks: number;
        openTasks: number;
        overdueTasks: number;
        avgProgress: number;
        openDiscrepancies: number;
        conflictsCount: number;
      }
    >();
    if (!state) return map;

    for (const p of state.projects) {
      const pTasks = state.tasks.filter((t) => t.projectId === p.id);
      const openTasks = pTasks.filter((t) => t.status !== 'completed').length;
      const overdueTasks = pTasks.filter((t) => t.status === 'overdue').length;
      const avgProgress =
        pTasks.length > 0
          ? Math.round(pTasks.reduce((s, t) => s + t.progress, 0) / pTasks.length)
          : 0;
      const openDiscrepancies = state.procurementDiscrepancies.filter(
        (d) => d.projectId === p.id && d.status !== 'resolved'
      ).length;
      const conflictsCount = (state.scheduleConflictsByProject[p.id] ?? []).length;

      map.set(p.id, {
        totalTasks: pTasks.length,
        openTasks,
        overdueTasks,
        avgProgress,
        openDiscrepancies,
        conflictsCount,
      });
    }
    return map;
  }, [state]);

  const projects = useMemo(() => {
    if (!state) return [];
    const q = query.trim().toLowerCase();
    return state.projects.filter((p) => {
      if (statusFilter !== 'all') {
        if (statusFilter === 'delayed') {
          const hasOverdueTask = (projectMetrics.get(p.id)?.overdueTasks ?? 0) > 0;
          if (p.status !== 'delayed' && !(p.status !== 'completed' && hasOverdueTask)) {
            return false;
          }
        } else if (p.status !== statusFilter) {
          return false;
        }
      }
      if (q) {
        const managerName = (getUser(p.managerId)?.fullName ?? '').toLowerCase();
        if (
          !p.title.toLowerCase().includes(q) &&
          !p.projectType.toLowerCase().includes(q) &&
          !p.description.toLowerCase().includes(q) &&
          !managerName.includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [state, query, statusFilter, projectMetrics, getUser]);

  if (!state) return null;

  const activeCount = state.projects.filter((p) => p.status === 'active').length;
  const delayedCount = state.projects.filter((p) => {
    const hasOverdue = (projectMetrics.get(p.id)?.overdueTasks ?? 0) > 0;
    return p.status === 'delayed' || (p.status !== 'completed' && hasOverdue);
  }).length;
  const pendingCount = state.projects.filter((p) => p.status === 'pending_start').length;
  const completedCount = state.projects.filter((p) => p.status === 'completed').length;

  const totalOpenTasks = Array.from(projectMetrics.values()).reduce(
    (sum, m) => sum + m.openTasks,
    0
  );
  const totalOverdueTasks = Array.from(projectMetrics.values()).reduce(
    (sum, m) => sum + m.overdueTasks,
    0
  );
  const totalAlerts = Array.from(projectMetrics.values()).reduce(
    (sum, m) => sum + m.openDiscrepancies + m.conflictsCount,
    0
  );
  const overallAvgProgress =
    state.projects.length > 0
      ? Math.round(
          Array.from(projectMetrics.values()).reduce((sum, m) => sum + m.avgProgress, 0) /
            state.projects.length
        )
      : 0;

  const quickTabs: Array<{ key: FilterTab; label: string; count: number }> = [
    { key: 'all', label: 'همه', count: state.projects.length },
    { key: 'active', label: 'فعال', count: activeCount },
    { key: 'delayed', label: 'تأخیر', count: delayedCount },
    { key: 'pending_start', label: 'در انتظار', count: pendingCount },
    { key: 'completed', label: 'تکمیل', count: completedCount },
  ];

  const hasFilter = statusFilter !== 'all' || query.trim().length > 0;

  const handleDeleteProject = async (projectId: string, title: string) => {
    setDeletingId(projectId);
    try {
      const res = await apiFetch(`/api/projects?id=${encodeURIComponent(projectId)}`, {
        method: 'DELETE',
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(json.error || 'خطا در حذف پروژه');
      setConfirmDeleteId(null);
      await refresh();
      showToast(`پروژه «${title}» با موفقیت حذف شد.`, 'info');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'خطا در حذف پروژه', 'error');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-4">
      {/* Compact Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-baseline gap-2.5">
          <h1 className="text-xl font-extrabold text-[#0F2537] tracking-tight">پروژه‌ها</h1>
          <span className="text-xs font-medium text-slate-500 tabular-nums">
            {toPersianDigits(state.projects.length)} پروژه ثبت‌شده
          </span>
        </div>
        <Link
          href="/projects/new"
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#0E7C7B] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0A6261] transition-colors shrink-0"
        >
          <Plus className="size-3.5" />
          <span>پروژه جدید</span>
        </Link>
      </div>

      {/* Slim ERP KPI Strip */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => setStatusFilter('active')}
          className="text-right bg-white border border-slate-200/90 rounded-xl px-4 py-3 flex items-center gap-3 hover:border-[#0E7C7B] transition-colors"
        >
          <span className="w-10 h-10 rounded-xl bg-[#E6F6F3] text-[#0E7C7B] flex items-center justify-center shrink-0">
            <FolderKanban className="w-5 h-5" />
          </span>
          <div className="min-w-0">
            <div className="text-[11px] font-medium text-slate-500 truncate">پروژه‌های فعال</div>
            <div className="flex items-baseline gap-1.5 mt-0.5">
              <span className="text-xl font-extrabold text-[#0F2537] tabular-nums leading-none">
                {toPersianDigits(activeCount)}
              </span>
              <span className="text-[11px] text-slate-400 tabular-nums">
                از {toPersianDigits(state.projects.length)}
              </span>
            </div>
          </div>
        </button>

        <div className="bg-white border border-slate-200/90 rounded-xl px-4 py-3 flex items-center gap-3">
          <span className="w-10 h-10 rounded-xl bg-sky-50 text-sky-600 flex items-center justify-center shrink-0">
            <TrendingUp className="w-5 h-5" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-slate-500 truncate">میانگین پیشرفت</span>
              <span className="text-xs font-extrabold text-[#0F2537] tabular-nums">
                {toPersianDigits(overallAvgProgress)}٪
              </span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden mt-2">
              <div
                className="h-full rounded-full bg-[#0E7C7B] transition-all"
                style={{ width: `${overallAvgProgress}%` }}
              />
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setStatusFilter(totalOverdueTasks > 0 ? 'delayed' : 'all')}
          className="text-right bg-white border border-slate-200/90 rounded-xl px-4 py-3 flex items-center gap-3 hover:border-[#0E7C7B] transition-colors"
        >
          <span
            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
              totalOverdueTasks > 0
                ? 'bg-rose-50 text-rose-600'
                : 'bg-sky-50 text-sky-600'
            }`}
          >
            <ClockAlert className="w-5 h-5" />
          </span>
          <div className="min-w-0">
            <div className="text-[11px] font-medium text-slate-500 truncate">کارهای باز سبد</div>
            <div className="flex items-baseline gap-1.5 mt-0.5">
              <span className="text-xl font-extrabold text-[#0F2537] tabular-nums leading-none">
                {toPersianDigits(totalOpenTasks)}
              </span>
              {totalOverdueTasks > 0 ? (
                <span className="text-[10px] font-bold text-rose-700 bg-rose-50 px-1.5 py-0.5 rounded-full tabular-nums">
                  {toPersianDigits(totalOverdueTasks)} تأخیر
                </span>
              ) : (
                <span className="text-[11px] text-slate-400">بدون تأخیر</span>
              )}
            </div>
          </div>
        </button>

        <div className="bg-white border border-slate-200/90 rounded-xl px-4 py-3 flex items-center gap-3">
          <span
            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
              totalAlerts > 0
                ? 'bg-amber-50 text-amber-600'
                : 'bg-emerald-50 text-emerald-600'
            }`}
          >
            {totalAlerts > 0 ? (
              <AlertTriangle className="w-5 h-5" />
            ) : (
              <CheckCircle2 className="w-5 h-5" />
            )}
          </span>
          <div className="min-w-0">
            <div className="text-[11px] font-medium text-slate-500 truncate">مغایرت و تداخل</div>
            <div className="flex items-baseline gap-1.5 mt-0.5">
              <span className="text-xl font-extrabold text-[#0F2537] tabular-nums leading-none">
                {toPersianDigits(totalAlerts)}
              </span>
              <span className="text-[11px] text-slate-400 truncate">
                {totalAlerts > 0 ? 'نیاز به بررسی' : 'وضعیت سالم'}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Unified Portfolio Surface (Toolbar + Table/Cards) */}
      <section className="bg-white border border-slate-200/90 rounded-xl overflow-hidden">
        {/* Compact Toolbar */}
        <div className="px-4 py-2.5 border-b border-slate-100 bg-slate-50/60 flex flex-wrap items-center justify-between gap-2.5">
          {/* Status Tabs */}
          <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white p-0.5 text-[11px] overflow-x-auto max-w-full">
            {quickTabs.map((tab) => {
              const active = statusFilter === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setStatusFilter(tab.key)}
                  className={`px-2.5 py-1 rounded-md font-semibold transition-colors whitespace-nowrap ${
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

          {/* Search + Advanced Status + View Switch */}
          <div className="flex items-center gap-2 flex-1 sm:flex-initial justify-end min-w-[220px]">
            <div className="relative flex-1 sm:w-56">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="جستجوی پروژه یا مدیر..."
                aria-label="جستجوی پروژه‌ها"
                className="w-full h-8 pr-8 pl-3 text-xs border border-slate-200 rounded-lg bg-white text-[#0F2537] placeholder:text-slate-400 focus:outline-none focus:border-[#0E7C7B]"
              />
            </div>

            <select
              aria-label="فیلتر وضعیت پروژه"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | ProjectStatus)}
              className="hidden md:block h-8 px-2 text-xs border border-slate-200 rounded-lg bg-white text-slate-700 focus:outline-none focus:border-[#0E7C7B]"
            >
              <option value="all">همه وضعیت‌ها</option>
              <option value="active">فعال</option>
              <option value="pending_start">در انتظار شروع</option>
              <option value="delayed">دارای تأخیر</option>
              <option value="paused">متوقف</option>
              <option value="completed">تکمیل‌شده</option>
              <option value="draft">پیش‌نویس</option>
            </select>

            <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white p-0.5 shrink-0">
              <button
                type="button"
                onClick={() => setViewMode('table')}
                aria-label="نمایش جدولی"
                title="نمایش جدولی"
                className={`p-1.5 rounded-md transition-colors ${
                  viewMode === 'table'
                    ? 'bg-[#E6F6F3] text-[#0E7C7B]'
                    : 'text-slate-400 hover:text-slate-700'
                }`}
              >
                <List className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode('cards')}
                aria-label="نمایش کارتی"
                title="نمایش کارتی"
                className={`p-1.5 rounded-md transition-colors ${
                  viewMode === 'cards'
                    ? 'bg-[#E6F6F3] text-[#0E7C7B]'
                    : 'text-slate-400 hover:text-slate-700'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>

        {/* Empty State */}
        {projects.length === 0 ? (
          <div className="px-4 py-10 text-center space-y-2.5">
            <FolderKanban className="w-8 h-8 text-slate-300 mx-auto" />
            <div className="text-sm font-bold text-[#0F2537]">
              {state.projects.length === 0
                ? 'هنوز پروژه‌ای در پنل شما ثبت نشده است'
                : 'پروژه‌ای با فیلتر فعلی یافت نشد'}
            </div>
            <p className="text-xs text-slate-500">
              {state.projects.length === 0
                ? 'برای شروع کار، اولین پروژه ساختمانی خود را تعریف کنید.'
                : 'عبارت جستجو یا وضعیت را تغییر دهید.'}
            </p>
            <div className="pt-1 flex items-center justify-center gap-2">
              {hasFilter && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery('');
                    setStatusFilter('all');
                  }}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:border-[#0E7C7B] hover:text-[#0E7C7B]"
                >
                  پاک‌کردن فیلتر
                </button>
              )}
              <Link
                href="/projects/new"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0E7C7B] text-white text-xs font-semibold hover:bg-[#0A6261]"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>ایجاد پروژه جدید</span>
              </Link>
            </div>
          </div>
        ) : viewMode === 'table' ? (
          /* Crisp ERP Portfolio Table */
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead>
                <tr className="border-b border-slate-100 text-[11px] text-slate-400">
                  <th className="py-2 px-4 font-medium">پروژه</th>
                  <th className="py-2 px-3 font-medium whitespace-nowrap">مدیر پروژه</th>
                  <th className="py-2 px-3 font-medium whitespace-nowrap">وضعیت</th>
                  <th className="py-2 px-3 font-medium whitespace-nowrap">پیشرفت</th>
                  <th className="py-2 px-3 font-medium whitespace-nowrap">کارها</th>
                  <th className="py-2 px-3 font-medium whitespace-nowrap">تحویل هدف</th>
                  <th className="py-2 px-4 font-medium text-left whitespace-nowrap">ابزارها</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {projects.map((p) => {
                  const m = projectMetrics.get(p.id) ?? {
                    totalTasks: 0,
                    openTasks: 0,
                    overdueTasks: 0,
                    avgProgress: 0,
                    openDiscrepancies: 0,
                    conflictsCount: 0,
                  };
                  const manager = getUser(p.managerId);
                  const canDelete = can(p.id, 'manage_roles');
                  const canProcurement =
                    can(p.id, 'manage_procurement') || can(p.id, 'verify_invoices');

                  return (
                    <React.Fragment key={p.id}>
                      <tr className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-2.5 px-4 min-w-[220px]">
                          <div className="flex items-center gap-2 flex-wrap">
                            <Link
                              href={`/projects/${p.id}`}
                              className="text-[13px] font-bold text-[#0F2537] hover:text-[#0E7C7B]"
                            >
                              {p.title}
                            </Link>
                            <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                              {p.projectType}
                            </span>
                          </div>
                          {p.description && (
                            <p className="text-[11px] text-slate-500 mt-0.5 line-clamp-1 max-w-[340px]">
                              {p.description}
                            </p>
                          )}
                        </td>

                        <td className="py-2.5 px-3 whitespace-nowrap">
                          {manager ? (
                            <div className="inline-flex items-center gap-2">
                              <span
                                className="w-6 h-6 rounded-full text-[10px] font-bold text-white flex items-center justify-center shrink-0"
                                style={{ backgroundColor: manager.avatarColor || '#0E7C7B' }}
                              >
                                {manager.avatarInitials || manager.fullName.slice(0, 1)}
                              </span>
                              <span className="font-medium text-slate-700">{manager.fullName}</span>
                            </div>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>

                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <ProjectStatusLabel status={p.status} />
                            {m.conflictsCount > 0 && (
                              <span
                                className="w-2 h-2 rounded-full bg-rose-500 shrink-0"
                                title={`${toPersianDigits(m.conflictsCount)} تداخل زمانی`}
                              />
                            )}
                          </div>
                        </td>

                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <div className="flex items-center gap-2">
                            <div className="h-1.5 w-16 rounded-full bg-slate-100 overflow-hidden">
                              <div
                                className={`h-full rounded-full ${
                                  m.avgProgress >= 100
                                    ? 'bg-emerald-500'
                                    : m.overdueTasks > 0
                                      ? 'bg-amber-500'
                                      : 'bg-[#0E7C7B]'
                                }`}
                                style={{ width: `${m.avgProgress}%` }}
                              />
                            </div>
                            <span className="text-[11px] font-bold text-[#0F2537] tabular-nums w-8 text-left">
                              {toPersianDigits(m.avgProgress)}٪
                            </span>
                          </div>
                        </td>

                        <td className="py-2.5 px-3 whitespace-nowrap tabular-nums">
                          <div className="inline-flex items-center gap-1.5">
                            <span className="text-slate-700 font-semibold">
                              {toPersianDigits(m.openTasks)} باز
                            </span>
                            {m.overdueTasks > 0 && (
                              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-rose-50 text-rose-700">
                                {toPersianDigits(m.overdueTasks)} تأخیر
                              </span>
                            )}
                          </div>
                        </td>

                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[11px] font-semibold tabular-nums">
                            {formatJalaliShort(p.endDate)}
                          </span>
                        </td>

                        <td className="py-2.5 px-4 whitespace-nowrap text-left">
                          <div className="inline-flex items-center gap-1">
                            <Link
                              href={`/projects/${p.id}/gantt`}
                              className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-[#0F2537] transition-colors"
                              title="نمودار گانت"
                              aria-label={`گانت ${p.title}`}
                            >
                              <GanttChartSquare className="w-3.5 h-3.5" />
                            </Link>
                            {canProcurement && (
                              <Link
                                href={`/projects/${p.id}/procurement`}
                                className="relative p-1.5 rounded-lg text-[#0D7A72] hover:bg-[#E6F6F3] transition-colors"
                                title="تدارکات و خرید"
                                aria-label={`خرید ${p.title}`}
                              >
                                <ShoppingCart className="w-3.5 h-3.5" />
                                {m.openDiscrepancies > 0 && (
                                  <span className="absolute -top-0.5 -left-0.5 min-w-[14px] h-[14px] px-0.5 rounded-full bg-rose-600 text-white text-[9px] font-bold flex items-center justify-center tabular-nums">
                                    {toPersianDigits(m.openDiscrepancies)}
                                  </span>
                                )}
                              </Link>
                            )}
                            <Link
                              href={`/projects/${p.id}/bim`}
                              className="p-1.5 rounded-lg text-sky-700 hover:bg-sky-50 transition-colors"
                              title="مدل BIM"
                              aria-label={`BIM ${p.title}`}
                            >
                              <Box className="w-3.5 h-3.5" />
                            </Link>
                            {canDelete && (
                              <button
                                type="button"
                                aria-label={`حذف پروژه ${p.title}`}
                                title="حذف پروژه"
                                onClick={() =>
                                  setConfirmDeleteId(confirmDeleteId === p.id ? null : p.id)
                                }
                                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                            <Link
                              href={`/projects/${p.id}`}
                              className="mr-1 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-[11px] font-semibold text-[#0F2537] hover:border-[#0E7C7B] hover:text-[#0E7C7B] transition-colors"
                            >
                              <span>ورود</span>
                              <ArrowLeft className="w-3 h-3" />
                            </Link>
                          </div>
                        </td>
                      </tr>

                      {confirmDeleteId === p.id && (
                        <tr className="bg-rose-50/90">
                          <td colSpan={7} className="px-4 py-2.5">
                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                              <span className="font-semibold text-rose-800">
                                آیا از حذف کامل پروژه «{p.title}» مطمئن هستید؟
                              </span>
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  disabled={deletingId === p.id}
                                  onClick={() => void handleDeleteProject(p.id, p.title)}
                                  className="px-2.5 py-1 rounded-md bg-rose-600 text-white font-semibold hover:bg-rose-700 disabled:opacity-60"
                                >
                                  {deletingId === p.id ? 'در حال حذف...' : 'بله، حذف شود'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="px-2.5 py-1 rounded-md border border-slate-300 bg-white text-slate-700 font-medium hover:bg-slate-50"
                                >
                                  انصراف
                                </button>
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          /* Compact 3-Column ERP Cards View */
          <div className="p-4 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5 bg-slate-50/40">
            {projects.map((p) => {
              const m = projectMetrics.get(p.id) ?? {
                totalTasks: 0,
                openTasks: 0,
                overdueTasks: 0,
                avgProgress: 0,
                openDiscrepancies: 0,
                conflictsCount: 0,
              };
              const manager = getUser(p.managerId);
              const canDelete = can(p.id, 'manage_roles');
              const canProcurement =
                can(p.id, 'manage_procurement') || can(p.id, 'verify_invoices');

              return (
                <div
                  key={p.id}
                  className="bg-white border border-slate-200/90 rounded-xl p-4 flex flex-col justify-between gap-3 hover:border-[#0E7C7B]/70 transition-colors"
                >
                  <div className="space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <Link
                          href={`/projects/${p.id}`}
                          className="text-sm font-bold text-[#0F2537] hover:text-[#0E7C7B] line-clamp-1"
                        >
                          {p.title}
                        </Link>
                        <div className="text-[11px] text-slate-500 mt-0.5">{p.projectType}</div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <ProjectStatusLabel status={p.status} />
                        {canDelete && confirmDeleteId !== p.id && (
                          <button
                            type="button"
                            aria-label={`حذف پروژه ${p.title}`}
                            onClick={() => setConfirmDeleteId(p.id)}
                            className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {confirmDeleteId === p.id && (
                      <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 space-y-2 text-xs">
                        <div className="font-semibold text-rose-800">
                          حذف کامل پروژه «{p.title}»؟
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={deletingId === p.id}
                            onClick={() => void handleDeleteProject(p.id, p.title)}
                            className="px-2.5 py-1 rounded-md bg-rose-600 text-white font-semibold hover:bg-rose-700 disabled:opacity-60"
                          >
                            {deletingId === p.id ? 'در حال حذف...' : 'بله، حذف شود'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2.5 py-1 rounded-md border border-slate-300 bg-white text-slate-700 font-medium hover:bg-slate-50"
                          >
                            انصراف
                          </button>
                        </div>
                      </div>
                    )}

                    <p className="text-[11px] text-slate-500 leading-relaxed line-clamp-1">
                      {p.description || 'بدون توضیح'}
                    </p>

                    <div className="grid grid-cols-3 gap-2 pt-1 text-[11px]">
                      <div className="rounded-lg bg-slate-50 px-2 py-1.5 min-w-0">
                        <div className="text-[10px] text-slate-400">مدیر پروژه</div>
                        <div className="font-semibold text-slate-700 truncate mt-0.5">
                          {manager?.fullName || '—'}
                        </div>
                      </div>
                      <div className="rounded-lg bg-slate-50 px-2 py-1.5">
                        <div className="text-[10px] text-slate-400">تحویل هدف</div>
                        <div className="font-semibold text-slate-700 tabular-nums mt-0.5 truncate">
                          {formatJalaliShort(p.endDate)}
                        </div>
                      </div>
                      <div className="rounded-lg bg-slate-50 px-2 py-1.5">
                        <div className="text-[10px] text-slate-400">کارهای باز</div>
                        <div className="font-semibold text-slate-700 tabular-nums mt-0.5">
                          {toPersianDigits(m.openTasks)}
                          {m.overdueTasks > 0 && (
                            <span className="text-rose-600 mr-1 text-[10px]">
                              ({toPersianDigits(m.overdueTasks)})
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2.5">
                      <div className="flex-1 h-1.5 rounded-full bg-slate-100 overflow-hidden">
                        <div
                          style={{ width: `${m.avgProgress}%` }}
                          className="h-full bg-[#0E7C7B] rounded-full"
                        />
                      </div>
                      <span className="text-[11px] font-bold text-[#0F2537] tabular-nums">
                        {toPersianDigits(m.avgProgress)}٪
                      </span>
                    </div>
                  </div>

                  <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2 text-[11px]">
                    <div className="flex items-center gap-1">
                      <Link
                        href={`/projects/${p.id}/gantt`}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-slate-100 text-slate-700 font-medium hover:bg-slate-200"
                      >
                        <GanttChartSquare className="w-3 h-3" />
                        <span>گانت</span>
                      </Link>
                      {canProcurement && (
                        <Link
                          href={`/projects/${p.id}/procurement`}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#E6F6F3] text-[#0D7A72] font-semibold hover:bg-[#d2f0ea]"
                        >
                          <ShoppingCart className="w-3 h-3" />
                          <span>خرید{m.openDiscrepancies > 0 ? ` (${toPersianDigits(m.openDiscrepancies)})` : ''}</span>
                        </Link>
                      )}
                      <Link
                        href={`/projects/${p.id}/bim`}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-sky-50 text-sky-700 font-semibold hover:bg-sky-100"
                      >
                        <Box className="w-3 h-3" />
                        <span>BIM</span>
                      </Link>
                    </div>
                    <Link
                      href={`/projects/${p.id}`}
                      className="inline-flex items-center gap-0.5 font-bold text-[#0E7C7B] hover:underline shrink-0"
                    >
                      <span>ورود</span>
                      <ArrowLeft className="w-3 h-3" />
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
