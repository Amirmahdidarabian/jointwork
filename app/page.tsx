'use client';

import React from 'react';
import Link from 'next/link';
import {
  FolderKanban,
  AlertTriangle,
  ClipboardCheck,
  ClockAlert,
  Plus,
  ShoppingCart,
  Box,
  ArrowLeft,
  Lock,
} from 'lucide-react';
import { useJointwork } from '@/components/JointworkProvider';
import {
  DecisionStatusLabel,
  PageHeader,
  ProjectStatusLabel,
  TaskStatusLabel,
} from '@/components/ui/JointworkPrimitives';
import { formatJalaliShort, toPersianDigits } from '@/lib/jalali';

export default function ManagerDashboardPage() {
  const { state, getUser, getProject } = useJointwork();
  if (!state) return null;

  const activeProjects = state.projects.filter((p) => p.status === 'active');
  const openTasks = state.tasks.filter((t) => t.status !== 'completed');
  const overdueTasks = state.tasks.filter((t) => t.status === 'overdue');
  const pendingDecisions = state.decisions.filter((d) => d.status === 'pending_review');
  const pendingReports = state.reports.filter((r) => r.status === 'pending_review');
  const awaitingReviewCount = pendingDecisions.length + pendingReports.length;

  const openDiscrepancies = state.procurementDiscrepancies.filter((d) => d.status !== 'resolved');
  const allConflicts = Object.values(state.scheduleConflictsByProject).flat();

  return (
    <div className="space-y-6">
      <PageHeader
        title="داشبورد مدیر پروژه"
        subtitle="نمای یکپارچه پروژه‌های فعال، کارهای باز و دارای تأخیر، موارد در انتظار بررسی، مغایرت‌های خرید و هشدارهای تاریخ قفل‌شده"
        actions={
          <>
            <Link
              href="/projects/new"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0E7C7B] text-white text-sm font-medium hover:bg-[#0A6261]"
            >
              <Plus className="w-4 h-4" />
              <span>پروژه جدید</span>
            </Link>
            <Link
              href="/approvals"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 bg-white text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              <ClipboardCheck className="w-4 h-4 text-[#0E7C7B]" />
              <span>کارتابل بررسی ({toPersianDigits(awaitingReviewCount)})</span>
            </Link>
          </>
        }
      />

      {/* Top KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Link
          href="/projects"
          className="bg-white border border-slate-200 rounded-xl p-5 hover:border-[#0E7C7B] transition-colors"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">پروژه‌های فعال</span>
            <span className="w-9 h-9 rounded-lg bg-[#E6F6F3] text-[#0D7A72] flex items-center justify-center">
              <FolderKanban className="w-4 h-4" />
            </span>
          </div>
          <div className="text-2xl font-extrabold text-[#0F2537] mt-2 tabular-nums">
            {toPersianDigits(activeProjects.length)}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            از مجموع {toPersianDigits(state.projects.length)} پروژه قابل دسترس
          </div>
        </Link>

        <Link
          href={state.projects[0] ? `/projects/${state.projects[0].id}/tasks` : '/workspace'}
          className="bg-white border border-slate-200 rounded-xl p-5 hover:border-[#0E7C7B] transition-colors"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">کارهای باز / دارای تأخیر</span>
            <span className="w-9 h-9 rounded-lg bg-rose-50 text-rose-600 flex items-center justify-center">
              <ClockAlert className="w-4 h-4" />
            </span>
          </div>
          <div className="text-2xl font-extrabold text-[#0F2537] mt-2 tabular-nums">
            {toPersianDigits(openTasks.length)}{' '}
            <span className="text-sm font-bold text-rose-600">
              ({toPersianDigits(overdueTasks.length)} تأخیر)
            </span>
          </div>
          <div className="text-xs text-slate-500 mt-1">مشاهده کارهای پروژه و پیگیری تأخیرها</div>
        </Link>

        <Link
          href="/approvals"
          className="bg-white border border-slate-200 rounded-xl p-5 hover:border-[#0E7C7B] transition-colors"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">در انتظار بررسی و تأیید</span>
            <span className="w-9 h-9 rounded-lg bg-amber-50 text-amber-700 flex items-center justify-center">
              <ClipboardCheck className="w-4 h-4" />
            </span>
          </div>
          <div className="text-2xl font-extrabold text-[#0F2537] mt-2 tabular-nums">
            {toPersianDigits(awaitingReviewCount)}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            {toPersianDigits(pendingDecisions.length)} تغییر · {toPersianDigits(pendingReports.length)} گزارش
          </div>
        </Link>

        <Link
          href={state.projects[0] ? `/projects/${state.projects[0].id}/procurement` : '/projects'}
          className="bg-white border border-slate-200 rounded-xl p-5 hover:border-[#0E7C7B] transition-colors"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">مغایرت‌های خرید و هشدار قفل</span>
            <span className="w-9 h-9 rounded-lg bg-amber-50 text-amber-800 flex items-center justify-center">
              <AlertTriangle className="w-4 h-4" />
            </span>
          </div>
          <div className="text-2xl font-extrabold text-[#0F2537] mt-2 tabular-nums">
            {toPersianDigits(openDiscrepancies.length + allConflicts.length)}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            {toPersianDigits(openDiscrepancies.length)} مغایرت خرید · {toPersianDigits(allConflicts.length)} تداخل زمان‌بندی
          </div>
        </Link>
      </div>

      {/* Urgent Locked-Date Conflicts Banner */}
      {allConflicts.length > 0 && (
        <div className="bg-rose-50 border border-rose-200 rounded-xl p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-rose-800 text-sm font-bold">
              <Lock className="w-4 h-4 shrink-0" />
              <span>هشدار تداخل تاریخ قفل‌شده (نیازمند تصمیم مدیر)</span>
            </div>
            <Link
              href="/delay"
              className="text-xs font-semibold text-rose-800 hover:underline inline-flex items-center gap-1"
            >
              <span>بررسی علت تأخیر</span>
              <ArrowLeft className="w-3.5 h-3.5" />
            </Link>
          </div>
          {allConflicts.slice(0, 2).map((c) => {
            const lockedTask = state.tasks.find((t) => t.id === c.lockedTaskId);
            return (
              <div
                key={`${c.lockedTaskId}-${c.predecessorTaskId}`}
                className="bg-white/90 border border-rose-200 rounded-lg p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-rose-900"
              >
                <span>{c.message}</span>
                {lockedTask && (
                  <Link
                    href={`/projects/${lockedTask.projectId}/tasks/${lockedTask.id}/delay`}
                    className="px-3 py-1.5 rounded-lg bg-rose-600 text-white font-semibold shrink-0 hover:bg-rose-700"
                  >
                    مشاهده شواهد تأخیر
                  </Link>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Main Grid: Active Projects + Awaiting Review */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
            <h2 className="text-sm font-bold text-[#0F2537]">پروژه‌های در حال اجرا</h2>
            <Link href="/projects" className="text-xs font-semibold text-[#0E7C7B] hover:underline">
              مشاهده همه پروژه‌ها
            </Link>
          </div>
          <div className="divide-y divide-slate-100">
            {state.projects.map((p) => {
              const pTasks = state.tasks.filter((t) => t.projectId === p.id);
              const avgProgress =
                pTasks.length > 0
                  ? Math.round(pTasks.reduce((s, t) => s + t.progress, 0) / pTasks.length)
                  : 0;
              const pOverdue = pTasks.filter((t) => t.status === 'overdue').length;
              const manager = getUser(p.managerId);
              return (
                <div key={p.id} className="p-5 hover:bg-slate-50/70 transition-colors space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <Link
                        href={`/projects/${p.id}`}
                        className="text-sm font-bold text-[#0F2537] hover:text-[#0E7C7B]"
                      >
                        {p.title}
                      </Link>
                      <div className="text-xs text-slate-500 mt-0.5">
                        {p.projectType} · مدیر پروژه: {manager?.fullName || '—'} · موعد هدف:{' '}
                        <span className="tabular-nums">{formatJalaliShort(p.endDate)}</span>
                      </div>
                    </div>
                    <ProjectStatusLabel status={p.status} />
                  </div>

                  <div className="flex items-center gap-3">
                    <div className="flex-1 h-2 rounded-full bg-slate-100 overflow-hidden">
                      <div
                        style={{ width: `${avgProgress}%` }}
                        className="h-full bg-[#0E7C7B] rounded-full"
                      />
                    </div>
                    <span className="text-xs font-bold text-[#0F2537] tabular-nums w-10 text-left">
                      {toPersianDigits(avgProgress)}٪
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <Link
                      href={`/projects/${p.id}/tasks`}
                      className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 font-medium hover:bg-slate-200"
                    >
                      کارها ({toPersianDigits(pTasks.length)})
                    </Link>
                    <Link
                      href={`/projects/${p.id}/gantt`}
                      className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 font-medium hover:bg-slate-200"
                    >
                      گانت
                    </Link>
                    <Link
                      href={`/projects/${p.id}/procurement`}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#E6F6F3] text-[#0D7A72] font-semibold hover:bg-[#d2f0ea]"
                    >
                      <ShoppingCart className="w-3.5 h-3.5" />
                      <span>کنترل خرید و مصالح</span>
                    </Link>
                    <Link
                      href={`/projects/${p.id}/bim`}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-50 text-sky-700 font-semibold hover:bg-sky-100"
                    >
                      <Box className="w-3.5 h-3.5" />
                      <span>نمایشگر BIM</span>
                    </Link>
                    {pOverdue > 0 && (
                      <span className="text-rose-700 font-semibold">
                        {toPersianDigits(pOverdue)} کار دارای تأخیر
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <div className="lg:col-span-5 space-y-6">
          {/* Pending Decisions & Approvals */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <h2 className="text-sm font-bold text-[#0F2537]">تصمیم‌ها و تغییرات در انتظار بررسی</h2>
              <Link href="/approvals" className="text-xs font-semibold text-[#0E7C7B] hover:underline">
                همه موارد
              </Link>
            </div>
            <div className="divide-y divide-slate-100">
              {state.decisions.slice(0, 4).map((d) => (
                <Link
                  key={d.id}
                  href={`/approvals?decisionId=${d.id}`}
                  className="block p-4 hover:bg-slate-50 transition-colors"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#0E7C7B]">{d.code}</span>
                    <DecisionStatusLabel status={d.status} />
                  </div>
                  <div className="text-xs sm:text-sm font-bold text-[#0F2537] mt-1">{d.title}</div>
                  <div className="text-[11px] text-slate-500 mt-1">
                    {getProject(d.projectId)?.title} · {d.proposedEffectLabel}
                  </div>
                </Link>
              ))}
            </div>
          </section>

          {/* Overdue & Critical Tasks */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <h2 className="text-sm font-bold text-[#0F2537]">کارهای اولویت‌دار و دارای تأخیر</h2>
              <Link href="/workspace" className="text-xs font-semibold text-[#0E7C7B] hover:underline">
                کارتابل شخصی
              </Link>
            </div>
            <div className="divide-y divide-slate-100">
              {openTasks.slice(0, 5).map((t) => (
                <Link
                  key={t.id}
                  href={`/projects/${t.projectId}/tasks/${t.id}`}
                  className="block p-3.5 hover:bg-slate-50 transition-colors"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#0F2537] truncate">{t.title}</span>
                    <TaskStatusLabel status={t.status} />
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1 flex items-center justify-between">
                    <span>
                      {getProject(t.projectId)?.title} · {getUser(t.assigneeId)?.fullName || 'بدون مسئول'}
                    </span>
                    <span className="tabular-nums">{formatJalaliShort(t.endDate)}</span>
                  </div>
                </Link>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
