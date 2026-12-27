'use client';
import { reviewQueue } from '@/lib/workflow';

import React from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  Edit3,
  Plus,
  ShoppingCart,
  Box,
  GanttChartSquare,
  AlertTriangle,
  Lock,
} from 'lucide-react';
import { useJointwork } from '@/components/JointworkProvider';
import {
  DecisionStatusLabel,
  PageHeader,
  PermissionDenied,
  ProjectStatusLabel,
  TaskStatusLabel,
} from '@/components/ui/JointworkPrimitives';
import { ErpProcessStepper, type ErpProcessStep } from '@/components/ui/ErpProcessStepper';
import { formatJalaliShort, toPersianDigits } from '@/lib/jalali';

export default function ProjectDashboardPage() {
  const params = useParams();
  const projectId = String(params?.id || '');
  const { state, getUser, can } = useJointwork();

  if (!state) return null;
  const project = state.projects.find((p) => p.id === projectId);
  if (!project) return <PermissionDenied />;

  const phases = state.phases
    .filter((ph) => ph.projectId === projectId)
    .sort((a, b) => a.order - b.order);
  const tasks = state.tasks.filter((t) => t.projectId === projectId);
  const decisions = state.decisions.filter((d) => d.projectId === projectId);
  const purchases = state.purchases.filter((p) => p.projectId === projectId);
  const openDiscrepancies = state.procurementDiscrepancies.filter(
    (d) => d.projectId === projectId && d.status !== 'resolved'
  );
  const ifcModels = state.bimVersions.filter((m) => m.projectId === projectId);
  const conflicts = state.scheduleConflictsByProject[projectId] ?? [];

  const avgProgress =
    tasks.length > 0 ? Math.round(tasks.reduce((s, t) => s + t.progress, 0) / tasks.length) : 0;
  const manager = getUser(project.managerId);

  return (
    <div className="space-y-6">
      <PageHeader
        title={project.title}
        subtitle={`${project.projectType} · مدیر پروژه: ${manager?.fullName || '—'} · شروع: ${formatJalaliShort(project.startDate)} · هدف پایان: ${formatJalaliShort(project.endDate)}`}
        badge={<ProjectStatusLabel status={project.status} />}
        actions={
          <>
            {can(projectId, 'assign_tasks') && <Link
              href={`/projects/${projectId}/tasks/new`}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0E7C7B] text-white text-sm font-medium hover:bg-[#0A6261]"
            >
              <Plus className="w-4 h-4" />
              <span>ثبت کار جدید</span>
            </Link>}
            {can(projectId, 'manage_roles') && <Link
              href={`/projects/${projectId}/edit`}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 bg-white text-sm text-slate-700 hover:bg-slate-50"
            >
              <Edit3 className="w-4 h-4" />
              <span>ویرایش پروژه</span>
            </Link>}
          </>
        }
      />



      {/* 5-Stage Guided Project Lifecycle Stepper */}
      {(() => {
        const pendingDecs = reviewQueue(state, projectId);
        const projectMembersCount = state.memberships.filter((m) => m.projectId === projectId).length;
        const teamCompleted = projectMembersCount > 1;
        const tasksCompleted = tasks.length > 0;
        const lifecycleSteps: ErpProcessStep[] = [
          {
            id: 'team',
            label: 'تیم و اعضای پروژه',
            subtitle: `${toPersianDigits(projectMembersCount)} عضو از بانک افراد`,
            status: teamCompleted ? 'completed' : 'current',
            href: `/projects/${projectId}/team`,
          },
          {
            id: 'tasks',
            label: 'فازها و فعالیت‌ها',
            subtitle:
              tasksCompleted
                ? `${toPersianDigits(phases.length)} فاز · ${toPersianDigits(tasks.length)} کار`
                : teamCompleted
                  ? `${toPersianDigits(phases.length)} فاز آماده ثبت کار`
                  : `${toPersianDigits(phases.length)} فاز · هنوز کاری ثبت نشده`,
            status: tasksCompleted ? 'completed' : teamCompleted ? 'current' : 'upcoming',
            href: `/projects/${projectId}/tasks`,
          },
          {
            id: 'schedule',
            label: 'برنامه گانت و CPM',
            subtitle:
              conflicts.length > 0
                ? `${toPersianDigits(conflicts.length)} تداخل قفل`
                : tasks.length > 0
                  ? `نسخه ${toPersianDigits(project.scheduleVersion)}`
                  : 'در انتظار تعریف کارها',
            status: conflicts.length > 0 ? 'current' : tasks.length > 0 ? 'completed' : 'upcoming',
            href: `/projects/${projectId}/gantt`,
          },
          {
            id: 'bim',
            label: 'مدل BIM و متره',
            subtitle: `${toPersianDigits(ifcModels.length)} نسخه IFC`,
            status: ifcModels.length > 0 ? 'completed' : 'upcoming',
            href: `/projects/${projectId}/bim`,
          },
          {
            id: 'approvals',
            label: 'بررسی و تأیید',
            subtitle:
              pendingDecs.count > 0
                ? `${toPersianDigits(pendingDecs.count)} مورد در انتظار`
                : openDiscrepancies.length > 0
                  ? `${toPersianDigits(openDiscrepancies.length)} مغایرت خرید`
                  : 'بدون مورد باز',
            status:
              project.status === 'completed'
                ? 'completed'
                : pendingDecs.count > 0 || openDiscrepancies.length > 0
                  ? 'current'
                  : 'upcoming',
            href: `/approvals?projectId=${projectId}`,
          },
        ];

        const nextStep =
          pendingDecs.count ? {label:'بررسی موارد منتظر اقدام',description:'تصمیم‌ها، گزارش‌ها و تحویل‌های این پروژه',href:`/approvals?projectId=${projectId}`} :
          !can(projectId,'assign_tasks') ? {label:'مشاهدهٔ کارهای من',description:'کارهای واگذارشده را بررسی و پیشرفت را ثبت کنید.',href:`/?projectId=${projectId}`} :
          projectMembersCount <= 1 && can(projectId,'manage_members')
            ? {
                label: 'افزودن اعضای تیم',
                description: 'ابتدا اعضای کلیدی معماری، سازه و تدارکات این پروژه را به پروژه اضافه کنید.',
                href: `/projects/${projectId}/team`,
              }
            : tasks.length === 0
              ? {
                  label: 'تعریف اولین کار',
                  description: 'فازهای پروژه را سفارشی‌سازی کنید و اولین کارها و زیرکارها را تعریف نمایید.',
                  href: `/projects/${projectId}/tasks`,
                }
              : conflicts.length > 0
                ? {
                    label: 'باز کردن نمودار گانت',
                    description: 'تاریخ‌های قفل‌شده با برنامه تداخل دارند. مسیر بحرانی را بررسی کنید.',
                    href: `/projects/${projectId}/gantt`,
                  }
                : openDiscrepancies.length > 0 && (can(projectId,'manage_procurement') || can(projectId,'verify_invoices'))
                  ? {
                      label: 'رسیدگی به مغایرت خرید',
                      description: `${toPersianDigits(openDiscrepancies.length)} مغایرت تدارکات منتظر بررسی و تایید است.`,
                      href: `/projects/${projectId}/procurement`,
                    }
                  : tasks.every(t => t.status === 'completed')
                  ? {
                      label: 'مشاهدهٔ گزارش‌ها',
                      description: 'همهٔ کارهای ثبت‌شده انجام شده‌اند. گزارش‌های پروژه را مرور کنید.',
                      href: '/projects/' + projectId + '/reports',
                    }
                  : {
                      label: 'به‌روزرسانی پیشرفت کارها',
                      description: 'کارهای جاری را بررسی و درصد پیشرفت مرحله فعلی را ثبت کنید.',
                      href: `/projects/${projectId}/tasks`,
                    };

        return <section className="rounded-xl border border-slate-200 bg-white px-4 sm:px-5">
          <div className="flex flex-wrap items-center justify-between gap-3 py-4">
            <div className="min-w-0">
              <h2 className="font-bold text-base">گام بعدی</h2>
              <p className="mt-1 text-sm text-slate-600">{nextStep.description}</p>
            </div>
            <Link href={nextStep.href} className="rounded-lg bg-[#0E7C7B] px-4 py-2 text-sm font-bold text-white hover:bg-[#0A6261]">{nextStep.label}</Link>
          </div>
          <details className="border-t border-slate-100 py-3">
            <summary className="cursor-pointer text-sm font-bold text-[#0E7C7B]">وضعیت مراحل پروژه</summary>
            <div className="mt-3"><ErpProcessStepper steps={lifecycleSteps} /></div>
          </details>
        </section>;
      })()}

      {/* Project Summary Cards */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs text-slate-500 font-semibold">پیشرفت کل پروژه</div>
          <div className="text-2xl font-extrabold text-[#0E7C7B] mt-2 tabular-nums">
            {toPersianDigits(avgProgress)}٪
          </div>
          <div className="h-2 rounded-full bg-slate-100 mt-3 overflow-hidden">
            <div style={{ width: `${avgProgress}%` }} className="h-full bg-[#0E7C7B] rounded-full" />
          </div>
        </div>

        {(can(projectId,'manage_procurement') || can(projectId,'verify_invoices')) && <Link
          href={`/projects/${projectId}/procurement`}
          className="bg-white border border-slate-200 rounded-xl p-5 hover:border-[#0E7C7B] transition-colors"
        >
          <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
            <span>کنترل خرید و مصالح</span>
            <ShoppingCart className="w-4 h-4 text-[#0E7C7B]" />
          </div>
          <div className="text-xl font-extrabold text-[#0F2537] mt-2 tabular-nums">
            {toPersianDigits(purchases.length)} خرید
          </div>
          <div className="text-xs text-amber-700 mt-1 font-medium">
            {toPersianDigits(openDiscrepancies.length)} مغایرت در انتظار بررسی
          </div>
        </Link>}

        <Link
          href={`/projects/${projectId}/bim`}
          className="bg-white border border-slate-200 rounded-xl p-5 hover:border-[#0E7C7B] transition-colors"
        >
          <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
            <span>نمایشگر BIM و متره</span>
            <Box className="w-4 h-4 text-sky-600" />
          </div>
          <div className="text-xl font-extrabold text-[#0F2537] mt-2 tabular-nums">
            {toPersianDigits(ifcModels.length)} نسخه IFC
          </div>
          <div className="text-xs text-slate-500 mt-1">مقایسه نسخه‌ها، فهرست‌بها و برآورد هزینه</div>
        </Link>

        <Link
          href={`/projects/${projectId}/gantt`}
          className="bg-white border border-slate-200 rounded-xl p-5 hover:border-[#0E7C7B] transition-colors"
        >
          <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
            <span>زمان‌بندی و تاریخ قفل‌شده</span>
            <GanttChartSquare className="w-4 h-4 text-[#0E7C7B]" />
          </div>
          <div className="text-xl font-extrabold text-[#0F2537] mt-2 tabular-nums">
            نسخه {toPersianDigits(project.scheduleVersion)}
          </div>
          <div className={`text-xs mt-1 font-medium ${conflicts.length > 0 ? 'text-rose-700' : 'text-slate-500'}`}>
            {conflicts.length > 0
              ? `${toPersianDigits(conflicts.length)} تداخل تاریخ قفل‌شده`
              : 'بدون تداخل زمانی'}
          </div>
        </Link>
      </div>

      {/* Conflicts Strip */}
      {conflicts.length > 0 && (
        <div className="bg-rose-50 border border-rose-200 rounded-xl p-4 space-y-2">
          <div className="flex items-center gap-2 text-rose-800 text-xs font-bold">
            <AlertTriangle className="w-4 h-4" />
            <span>هشدارهای تداخل زمان‌بندی قفل‌شده در این پروژه</span>
          </div>
          {conflicts.map((c) => (
            <div
              key={`${c.lockedTaskId}-${c.predecessorTaskId}`}
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-rose-900 bg-white rounded-lg p-3 border border-rose-200"
            >
              <span>{c.message}</span>
              <Link
                href={`/projects/${projectId}/tasks/${c.lockedTaskId}/delay`}
                className="px-3 py-1 rounded-lg bg-rose-600 text-white font-semibold shrink-0"
              >
                بررسی علت تأخیر
              </Link>
            </div>
          ))}
        </div>
      )}

      {/* Phase Timeline & Recent Decisions */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-[#0F2537]">پیشرفت فازهای پروژه</h2>
            <Link
              href={`/projects/${projectId}/tasks`}
              className="text-xs text-[#0E7C7B] font-semibold hover:underline"
            >
              مدیریت فازها و زیرکارها
            </Link>
          </div>
          <div className="space-y-4">
            {phases.map((ph) => {
              const phTasks = tasks.filter((t) => t.phaseId === ph.id);
              const pct =
                phTasks.length > 0
                  ? Math.round(phTasks.reduce((s, t) => s + t.progress, 0) / phTasks.length)
                  : 0;
              return (
                <div key={ph.id} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-[#0F2537]">{ph.title}</span>
                    <span className="text-slate-500 tabular-nums">
                      {toPersianDigits(phTasks.length)} کار · {toPersianDigits(pct)}٪
                    </span>
                  </div>
                  <div className="h-2.5 rounded-full bg-slate-100 overflow-hidden">
                    <div
                      style={{ width: `${pct}%` }}
                      className="h-full bg-[#0E7C7B] rounded-full transition-all"
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <div className="pt-4 border-t border-slate-100 space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold text-slate-600">کارهای پیش‌رو و قفل‌شده</h3>
              <Link href={`/projects/${projectId}/tasks`} className="text-xs text-[#0E7C7B] font-semibold">
                مشاهده همه کارها
              </Link>
            </div>
            {tasks.slice(0, 5).map((t) => (
              <Link
                key={t.id}
                href={`/projects/${projectId}/tasks/${t.id}`}
                className="flex items-center justify-between gap-2 p-3 rounded-lg border border-slate-100 hover:bg-slate-50 text-xs"
              >
                <div className="flex items-center gap-2 min-w-0">
                  {t.lockType && t.lockType !== 'none' && (
                    <Lock className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                  )}
                  <span className="font-semibold text-[#0F2537] truncate">{t.title}</span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-slate-500 tabular-nums">{formatJalaliShort(t.endDate)}</span>
                  <TaskStatusLabel status={t.status} />
                </div>
              </Link>
            ))}
          </div>
        </section>

        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-[#0F2537]">تصمیم‌ها و تغییرات اخیر</h2>
            <Link href={`/projects/${projectId}/decisions`} className="text-xs text-[#0E7C7B] font-semibold">
              مشاهده همه
            </Link>
          </div>
          {decisions.length === 0 ? (
            <p className="text-xs text-slate-500">تصمیمی برای این پروژه ثبت نشده است.</p>
          ) : (
            <div className="space-y-3">
              {decisions.slice(0, 5).map((d) => (
                <Link
                  key={d.id}
                  href={`/approvals?projectId=${projectId}&decisionId=${d.id}`}
                  className="block p-3.5 rounded-xl border border-slate-200 hover:border-[#0E7C7B] transition-colors space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#0E7C7B]">{d.code}</span>
                    <DecisionStatusLabel status={d.status} />
                  </div>
                  <div className="text-xs sm:text-sm font-bold text-[#0F2537]">{d.title}</div>
                  <div className="text-[11px] text-slate-500">{d.proposedEffectLabel}</div>
                </Link>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
