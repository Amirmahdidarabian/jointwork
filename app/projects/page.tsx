'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { Plus, Search, ShoppingCart, Box, GanttChartSquare, Trash2 } from 'lucide-react';
import { useJointwork } from '@/components/JointworkProvider';
import {
  EmptyState,
  PageHeader,
  ProjectStatusLabel,
} from '@/components/ui/JointworkPrimitives';
import { formatJalaliShort, toPersianDigits } from '@/lib/jalali';
import type { ProjectStatus } from '@/lib/types';

export default function ProjectsListPage() {
  const { state, getUser, can, apiFetch, refresh, showToast } = useJointwork();
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | ProjectStatus>('all');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const projects = useMemo(() => {
    if (!state) return [];
    return state.projects.filter((p) => {
      if (statusFilter !== 'all') {
        if (statusFilter === 'delayed') {
          const hasOverdueTask = state.tasks.some(
            (t) => t.projectId === p.id && t.status === 'overdue'
          );
          if (p.status !== 'delayed' && !(p.status !== 'completed' && hasOverdueTask)) {
            return false;
          }
        } else if (p.status !== statusFilter) {
          return false;
        }
      }
      if (query.trim()) {
        const q = query.trim().toLowerCase();
        if (
          !p.title.toLowerCase().includes(q) &&
          !p.projectType.toLowerCase().includes(q) &&
          !p.description.toLowerCase().includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [state, query, statusFilter]);

  if (!state) return null;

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
    <div className="space-y-6">
      <PageHeader
        title="فهرست پروژه‌ها"
        subtitle="جستجو و پایش پروژه‌های قابل دسترس شما همراه با درصد پیشرفت، وضعیت اجرا و دسترسی سریع به گانت، خرید و BIM"
        actions={
          <Link
            href="/projects/new"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0E7C7B] text-white text-sm font-medium hover:bg-[#0A6261]"
          >
            <Plus className="w-4 h-4" />
            <span>ایجاد پروژه جدید</span>
          </Link>
        }
      />

      {/* Search & Status Filter */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="جستجو بر اساس عنوان یا نوع پروژه..."
            aria-label="جستجوی پروژه‌ها"
            className="w-full pr-9 pl-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#0E7C7B]"
          />
        </div>
        <select
          aria-label="فیلتر وضعیت پروژه"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'all' | ProjectStatus)}
          className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
        >
          <option value="all">همه وضعیت‌ها</option>
          <option value="active">فعال</option>
          <option value="pending_start">در انتظار شروع</option>
          <option value="delayed">دارای تأخیر</option>
          <option value="paused">متوقف</option>
          <option value="completed">تکمیل‌شده</option>
          <option value="draft">پیش‌نویس</option>
        </select>
      </div>

      {projects.length === 0 ? (
        <EmptyState
          title={
            state.projects.length === 0
              ? 'هنوز پروژه‌ای در پنل شما ثبت نشده است'
              : 'پروژه‌ای با این فیلتر یافت نشد'
          }
          description={
            state.projects.length === 0
              ? 'برای شروع کار، اولین پروژه ساختمانی خود را تعریف کنید.'
              : 'فیلتر جستجو را تغییر دهید یا پروژه جدیدی ثبت کنید.'
          }
          action={
            <Link
              href="/projects/new"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0E7C7B] text-white text-sm font-semibold hover:bg-[#0A6261]"
            >
              <Plus className="w-4 h-4" />
              <span>ایجاد پروژه جدید</span>
            </Link>
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {projects.map((p) => {
            const pTasks = state.tasks.filter((t) => t.projectId === p.id);
            const avgProgress =
              pTasks.length > 0
                ? Math.round(pTasks.reduce((s, t) => s + t.progress, 0) / pTasks.length)
                : 0;
            const manager = getUser(p.managerId);
            const openDisc = state.procurementDiscrepancies.filter(
              (d) => d.projectId === p.id && d.status !== 'resolved'
            ).length;
            const canDelete = can(p.id, 'manage_roles');

            return (
              <div
                key={p.id}
                className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4 hover:border-[#0E7C7B]/60 transition-colors"
              >
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <Link
                        href={`/projects/${p.id}`}
                        className="text-base font-bold text-[#0F2537] hover:text-[#0E7C7B]"
                      >
                        {p.title}
                      </Link>
                      <div className="text-xs text-slate-500 mt-0.5">{p.projectType}</div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <ProjectStatusLabel status={p.status} />
                      {canDelete && confirmDeleteId !== p.id && (
                        <button
                          type="button"
                          aria-label={`حذف پروژه ${p.title}`}
                          onClick={() => setConfirmDeleteId(p.id)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>

                  {confirmDeleteId === p.id && (
                    <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 flex flex-wrap items-center justify-between gap-2 text-xs">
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
                  )}

                  <p className="text-xs text-slate-600 leading-relaxed line-clamp-2">
                    {p.description || '—'}
                  </p>

                  <div className="grid grid-cols-2 gap-2 text-xs text-slate-500 pt-1">
                    <div>
                      مدیر پروژه: <strong className="text-slate-700">{manager?.fullName || '—'}</strong>
                    </div>
                    <div className="tabular-nums">
                      موعد هدف: <strong className="text-slate-700">{formatJalaliShort(p.endDate)}</strong>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 pt-1">
                    <div className="flex-1 h-2 rounded-full bg-slate-100 overflow-hidden">
                      <div
                        style={{ width: `${avgProgress}%` }}
                        className="h-full bg-[#0E7C7B] rounded-full"
                      />
                    </div>
                    <span className="text-xs font-bold text-[#0F2537] tabular-nums">
                      {toPersianDigits(avgProgress)}٪
                    </span>
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Link
                      href={`/projects/${p.id}/gantt`}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 text-slate-700 font-medium hover:bg-slate-200"
                    >
                      <GanttChartSquare className="w-3.5 h-3.5" />
                      <span>گانت</span>
                    </Link>
                    {(can(p.id,'manage_procurement') || can(p.id,'verify_invoices')) && <Link
                      href={`/projects/${p.id}/procurement`}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#E6F6F3] text-[#0D7A72] font-semibold hover:bg-[#d2f0ea]"
                    >
                      <ShoppingCart className="w-3.5 h-3.5" />
                      <span>خرید{openDisc > 0 ? ` (${toPersianDigits(openDisc)})` : ''}</span>
                    </Link>}
                    <Link
                      href={`/projects/${p.id}/bim`}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-sky-50 text-sky-700 font-semibold hover:bg-sky-100"
                    >
                      <Box className="w-3.5 h-3.5" />
                      <span>BIM</span>
                    </Link>
                  </div>
                  <Link
                    href={`/projects/${p.id}`}
                    className="font-bold text-[#0E7C7B] hover:underline"
                  >
                    ورود به پروژه
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
