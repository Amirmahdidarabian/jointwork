'use client';
import { reviewQueue } from '@/lib/workflow';

import { useSearchParams } from 'next/navigation';
import React, { useMemo } from 'react';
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
  CheckCircle2,
  GanttChartSquare,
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
  const { state: all, getUser, getProject, can } = useJointwork();
  const requested = useSearchParams().get('projectId');
  const scope = all?.projects.find(p => p.id === requested)?.id;
  const state = useMemo(() => {
    if (!all || !scope) return all;
    const within = (item: {projectId:string}) => item.projectId === scope;
    return {...all, projects: all.projects.filter(p => p.id === scope), tasks: all.tasks.filter(within),
      bimVersions:all.bimVersions.filter(within), reports: all.reports.filter(within), decisions: all.decisions.filter(within), designInbox: all.designInbox?.filter(within),
      procurementDiscrepancies: all.procurementDiscrepancies.filter(within),
      scheduleConflictsByProject: {[scope]: all.scheduleConflictsByProject[scope] || []}};
  },[all,scope]);


  const activeProjects = useMemo(
    () => state?.projects.filter((p) => p.status === 'active') ?? [],
    [state?.projects]
  );
  const openTasks = useMemo(
    () => state?.tasks.filter((t) => t.status !== 'completed') ?? [],
    [state?.tasks]
  );
  const overdueTasks = useMemo(
    () => state?.tasks.filter((t) => t.status === 'overdue') ?? [],
    [state?.tasks]
  );
  const pendingDecisions = useMemo(
    () => state?.decisions.filter((d) => d.status === 'pending_review' && can(d.projectId, 'approve_changes')) ?? [],
    [state?.decisions, can]
  );
  const openDiscrepancies = useMemo(
    () => state?.procurementDiscrepancies.filter((d) => d.status !== 'resolved' && (can(d.projectId,'manage_procurement') || can(d.projectId,'verify_invoices'))) ?? [],
    [state?.procurementDiscrepancies, can]
  );
  const allConflicts = useMemo(
    () => Object.values(state?.scheduleConflictsByProject ?? {}).flat(),
    [state?.scheduleConflictsByProject]
  );

  // Prioritized Action Queue (Procore / Linear pattern — surfaces what needs attention TODAY)
  const actionQueue = useMemo(() => {
    if (!state) return [];
    const items: Array<{
      id: string;
      severity: 'critical' | 'warning' | 'info';
      category: string;
      title: string;
      detail: string;
      ctaLabel: string;
      href: string;
    }> = [];

    for (const c of allConflicts.slice(0, 2)) {
      const lockedTask = state.tasks.find((t) => t.id === c.lockedTaskId);
      items.push({
        id: `conf_${c.lockedTaskId}_${c.predecessorTaskId}`,
        severity: 'critical',
        category: 'تداخل قید زمانی',
        title: `تداخل تاریخ قفل‌شده در «${c.lockedTaskTitle}»`,
        detail: c.message,
        ctaLabel: 'بررسی تأخیر',
        href: lockedTask
          ? `/projects/${lockedTask.projectId}/tasks/${lockedTask.id}/delay`
          : '/delay',
      });
    }

    for (const d of pendingDecisions.slice(0, 2)) {
      items.push({
        id: `dec_${d.id}`,
        severity: 'warning',
        category: 'درخواست تغییر',
        title: d.title,
        detail: `${getProject(d.projectId)?.title || ''} · اثر پیشنهادی: ${d.proposedEffectLabel}`,
        ctaLabel: 'بررسی و تصمیم',
        href: `/approvals?projectId=${d.projectId}&decisionId=${d.id}`,
      });
    }

    for (const disc of openDiscrepancies.slice(0, 2)) {
      const pur = state.purchases.find((p) => p.id === disc.purchaseId);
      items.push({
        id: `disc_${disc.id}`,
        severity: 'warning',
        category: 'مغایرت تدارکات',
        title: pur ? `مغایرت خرید «${pur.itemName}»` : disc.title,
        detail: `${disc.title} — ${disc.differenceLabel}`,
        ctaLabel: 'رسیدگی در تدارکات',
        href: `/projects/${disc.projectId}/procurement`,
      });
    }

    return items.slice(0, 5);
  }, [state, allConflicts, pendingDecisions, openDiscrepancies, getProject]);

  if (!state) return null;

  const queue = reviewQueue(state);
  const awaitingReviewCount = queue.count;
  const approvalsUrl = scope ? '/approvals?projectId=' + scope : '/approvals';
  if (state.projects.length && (!state.projects.every(p => state.myRoles[p.id] === 'project_manager'))) {
    const lead = state.projects.some(p => state.myRoles[p.id] === 'team_lead');
    const mine = state.memberships.filter(m => m.userId === state.currentUser.id);
    const work = state.tasks.filter(t => t.status !== 'completed' && (t.assigneeId === state.currentUser.id ||
      state.myRoles[t.projectId] === 'project_manager' || (state.myRoles[t.projectId] === 'team_lead' &&
      state.memberships.some(m => m.projectId === t.projectId && m.userId === t.assigneeId && m.teamId === mine.find(a => a.projectId === t.projectId)?.teamId))))
      .sort((a,b) => a.endDate.localeCompare(b.endDate));
    return <div className="space-y-4">
      <PageHeader title={lead ? 'تیم من' : 'کارهای من'} subtitle={scope ? getProject(scope)?.title : 'همهٔ پروژه‌ها · به ترتیب موعد تحویل'} />
      <div className="flex flex-wrap gap-2">
        {state.projects.map(p => <Link className="rounded-lg border bg-white p-3 text-sm text-teal-900" href={`/?projectId=${p.id}`} key={p.id}>{p.title} · {state.myRoles[p.id] === 'team_lead' ? 'سرپرست' : state.myRoles[p.id] === 'project_manager' ? 'مدیر' : 'عضو'}</Link>)}
        <Link href="/workspace" className="rounded-lg border bg-white p-3 text-sm">کارتابل شخصی</Link>
        {!!queue.count && <Link href={approvalsUrl} className="rounded-lg bg-teal-800 p-3 text-sm text-white">منتظر اقدام من · {toPersianDigits(queue.count)}</Link>}
      </div>
      {queue.cases.map(c => <Link className="block rounded-xl bg-amber-50 p-4 text-sm" key={c.id} href={`/projects/${c.projectId}/decisions/${c.id}`}>بررسی پرونده · {c.title}</Link>)}
      {!work.length && <p className="p-4 text-sm">کاری با موعد باز ندارید.</p>}
      {work.map(t => <Link key={t.id} href={`/projects/${t.projectId}/tasks/${t.id}`} className="block space-y-2 rounded-xl border bg-white p-4 hover:border-teal-600">
        <div className="flex flex-wrap justify-between gap-2"><strong>{t.title}</strong><TaskStatusLabel status={t.status}/></div>
        <p className="text-sm text-slate-600">{getProject(t.projectId)?.title} · {getUser(t.assigneeId)?.fullName || 'تعیین مسئول'} · تحویل {formatJalaliShort(t.endDate)} · {toPersianDigits(t.progress)}٪</p>
        {t.blockerNote && <p className="text-sm text-amber-800">مانع · {t.blockerNote}</p>}
      </Link>)}
    </div>;
  }

  // Fresh user panel with zero projects yet: clean onboarding CTA
  if (state.projects.length === 0 && state.portalProjects?.length) {
    return (
      <div className="space-y-4">
        <PageHeader title="پروژه‌های من" subtitle="برای پیگیری درخواست یا بررسی تخصصی، پروژه را باز کنید." />
        <div className="grid gap-3 sm:grid-cols-2">
          {state.portalProjects.map((project) => <Link key={project.id} href={`/projects/${project.id}/client`} className="rounded-xl border bg-white p-4 text-teal-900 hover:border-teal-700">
            <p className="font-bold">{project.title}</p>
            <p className="text-sm">{project.role === 'client' ? 'پنل کارفرما' : 'پنل بررسی تخصصی'}</p>
          </Link>)}
        </div>
      </div>
    );
  }

  if (state.projects.length === 0) {
    return <div data-testid="empty-dashboard" className="mx-auto max-w-3xl space-y-5">
      <PageHeader title={`خوش آمدید، ${state.currentUser.fullName}`} />
      <section className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-9">
        <FolderKanban className="size-9 text-[#0E7C7B]" />
        <h2 className="mt-4 text-xl font-bold">اولین پروژه‌ را بسازید</h2>
        <p className="mt-2 text-sm leading-7 text-slate-600">فازهای مطالعات، طراحی و اجرا خودکار ساخته می‌شوند. بعد می‌توانید همکاران را دعوت کنید و کارها را در گانت بچینید.</p>
        <Link data-testid="empty-dashboard-create-project" href="/projects/new" className="mt-5 inline-flex items-center gap-2 rounded-lg bg-[#0E7C7B] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#0A6261]">
          <Plus className="size-4" />ایجاد پروژه
        </Link>
        <div className="mt-7 flex flex-wrap gap-5 border-t border-slate-200 pt-4 text-sm font-semibold text-[#0E7C7B]">
          <Link href="/teams/users">افزودن همکار به بانک افراد</Link>
          <Link href="/settings">تنظیمات ظاهر و هوش مصنوعی</Link>
        </div>
      </section>
    </div>;
  }


  const reviewItems = [
    ...queue.cases.map(item => ({ title: item.title, type: 'پرونده', href: `/projects/${item.projectId}/decisions/${item.id}` })),
    ...queue.tasks.map(item => ({ title: item.title, type: 'تحویل کار', href: `/projects/${item.projectId}/tasks/${item.id}` })),
    ...queue.reports.map(item => ({ title: item.title, type: 'گزارش', href: `/approvals?projectId=${item.projectId}&reportId=${item.id}` })),
  ];
  const attention = [...actionQueue, ...reviewItems.map(item => ({
    ...item, id: item.href, category: item.type, severity: 'info',
    ctaLabel: 'بررسی', detail: 'منتظر نظر شما',
  }))];
  const orderedTasks = [...openTasks].sort((a,b) => a.endDate.localeCompare(b.endDate));
  const firstConflictTask = state.tasks.find(t => t.id === allConflicts[0]?.lockedTaskId);
  const alertsHref = firstConflictTask ? '/projects/' + firstConflictTask.projectId + '/gantt'
    : openDiscrepancies.length ? '/projects/' + openDiscrepancies[0].projectId + '/procurement' : '#projects';
  const date = new Intl.DateTimeFormat('fa-IR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date());
  return (
    <div className="space-y-5">
      <PageHeader title={scope ? getProject(scope)?.title || 'خانه' : 'امروز'} subtitle={date}
        actions={scope ? <Link className="inline-flex items-center gap-2 text-sm font-bold text-[#0E7C7B]" href={'/projects/' + scope}>نمای کلی پروژه <ArrowLeft className="size-4" /></Link>
          : <Link className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-bold text-[#0E7C7B] hover:border-[#0E7C7B]" href="/projects/new">
              <Plus className="size-4" />پروژه جدید
            </Link>}
      />
      {/* Clean Executive KPI Strip */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
        <Link
          href="/projects"
          className="bg-white border border-slate-200 rounded-xl p-4 hover:border-[#0E7C7B] transition-colors"
        >
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>پروژه‌های فعال</span>
            <FolderKanban className="w-4 h-4 text-[#0E7C7B]" />
          </div>
          <div className="text-2xl font-bold text-[#0F2537] mt-2 tabular-nums">
            {toPersianDigits(activeProjects.length)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            از {toPersianDigits(state.projects.length)} پروژه ثبت‌شده
          </div>
        </Link>

        <Link
          href={scope ? '/projects/' + scope + '/tasks' : '#open-tasks'}
          className="bg-white border border-slate-200 rounded-xl p-4 hover:border-[#0E7C7B] transition-colors"
        >
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>کارهای باز و تأخیرها</span>
            <ClockAlert className="w-4 h-4 text-rose-600" />
          </div>
          <div className="text-2xl font-bold text-[#0F2537] mt-2 tabular-nums">
            {toPersianDigits(openTasks.length)}{' '}
            {overdueTasks.length > 0 && (
              <span className="text-xs font-bold text-rose-600">
                ({toPersianDigits(overdueTasks.length)} تأخیر)
              </span>
            )}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">به ترتیب موعد تحویل</div>
        </Link>

        <Link
          href={approvalsUrl}
          className="bg-white border border-slate-200 rounded-xl p-4 hover:border-[#0E7C7B] transition-colors"
        >
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>صف بررسی و تأیید</span>
            <ClipboardCheck className="w-4 h-4 text-amber-600" />
          </div>
          <div className="text-2xl font-bold text-[#0F2537] mt-2 tabular-nums">
            {toPersianDigits(awaitingReviewCount)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            {toPersianDigits(queue.decisions.length + queue.cases.length)} تغییر · {toPersianDigits(queue.reports.length)} گزارش · {toPersianDigits(queue.tasks.length)} تحویل
          </div>
        </Link>

        <Link
          href={alertsHref}
          className="bg-white border border-slate-200 rounded-xl p-4 hover:border-[#0E7C7B] transition-colors"
        >
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>مغایرت‌ها و تداخل‌ها</span>
            <AlertTriangle className="w-4 h-4 text-amber-700" />
          </div>
          <div className="text-2xl font-bold text-[#0F2537] mt-2 tabular-nums">
            {toPersianDigits(openDiscrepancies.length + allConflicts.length)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            {toPersianDigits(openDiscrepancies.length)} مغایرت · {toPersianDigits(allConflicts.length)} تداخل قفل
          </div>
        </Link>
      </div>

      <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="flex items-center justify-between gap-3 px-5 py-4">
          <h2 className="font-bold text-base">نیازمند اقدام شما</h2>
          <Link href={approvalsUrl} className="text-sm font-bold text-[#0E7C7B] hover:underline">کارتابل بررسی</Link>
        </div>
        {attention.length === 0 && <div className="flex items-center gap-2 rounded-b-xl border-t border-slate-100 px-5 py-4 text-sm text-slate-600">
          <CheckCircle2 className="size-5 text-[#0E7C7B]" />موردی برای رسیدگی فوری ندارید.
        </div>}
        {attention.slice(0,5).map(item => (
          <Link key={item.id} href={item.href} className="flex items-center gap-3 border-t border-slate-100 px-5 py-3 hover:bg-slate-50">
            <span className={item.severity === 'critical' ? 'text-rose-600' : item.severity === 'warning' ? 'text-amber-600' : 'text-[#0E7C7B]'}>
              {item.severity === 'info' ? <ClipboardCheck className="size-5" /> : <AlertTriangle className="size-5" />}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold">{item.title}</p>
              <p className="truncate text-xs text-slate-500">{item.category} · {item.detail}</p>
            </div>
            <span className="hidden text-sm font-bold text-[#0E7C7B] sm:inline">{item.ctaLabel}</span>
            <ArrowLeft className="size-4 text-[#0E7C7B]" />
          </Link>
        ))}
      </section>

      {/* Main Grid: Active Projects + Decisions & Tasks */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section id="projects" className="scroll-mt-24 lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
            <h2 className="text-sm font-bold text-[#0F2537]">پروژه‌ها</h2>
            <Link href="/projects" className="text-xs font-semibold text-[#0E7C7B] hover:underline">
              فهرست کامل پروژه‌ها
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
                        {p.projectType} · مدیر: {manager?.fullName || '—'} · تحویل هدف:{' '}
                        <span className="tabular-nums font-medium text-slate-700">
                          {formatJalaliShort(p.endDate)}
                        </span>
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

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                    <div className="flex flex-wrap items-center gap-3 text-slate-600">
                      <Link
                        href={`/projects/${p.id}/gantt`}
                        className="inline-flex items-center gap-1 hover:text-[#0E7C7B] font-semibold"
                      >
                        <GanttChartSquare className="w-3.5 h-3.5 text-[#0E7C7B]" />
                        <span>گانت</span>
                      </Link>
                      {(can(p.id, 'manage_procurement') || can(p.id, 'verify_invoices')) && <Link
                        href={`/projects/${p.id}/procurement`}
                        className="inline-flex items-center gap-1 hover:text-[#0E7C7B] font-semibold"
                      >
                        <ShoppingCart className="w-3.5 h-3.5 text-[#0E7C7B]" />
                        <span>تدارکات</span>
                      </Link>}
                      <Link
                        href={`/projects/${p.id}/bim`}
                        className="inline-flex items-center gap-1 hover:text-[#0E7C7B] font-semibold"
                      >
                        <Box className="w-3.5 h-3.5 text-sky-600" />
                        <span>BIM</span>
                      </Link>
                      <Link
                        href={`/projects/${p.id}/tasks`}
                        className="hover:text-[#0E7C7B] font-medium"
                      >
                        کارها ({toPersianDigits(pTasks.length)})
                      </Link>
                    </div>
                    {pOverdue > 0 && (
                      <span className="text-rose-700 font-semibold tabular-nums">
                        {toPersianDigits(pOverdue)} تأخیر فعال
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <div className="lg:col-span-5 space-y-6">
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
              <h2 className="text-sm font-bold text-[#0F2537]">تصمیم‌ها و درخواست‌های تغییر</h2>
              <Link href={approvalsUrl} className="text-xs font-semibold text-[#0E7C7B] hover:underline">
                همه موارد
              </Link>
            </div>
            <div className="divide-y divide-slate-100">
              {state.decisions.length === 0 ? (
                <div className="px-5 py-5 text-xs text-slate-500">
                  هنوز تصمیم یا درخواست تغییری ثبت نشده است.
                </div>
              ) : (
                state.decisions.slice(0, 4).map((d) => (
                  <Link
                    key={d.id}
                    href={`/approvals?projectId=${d.projectId}&decisionId=${d.id}`}
                    className="block px-5 py-3.5 hover:bg-slate-50 transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[#0E7C7B]">{d.code}</span>
                      <DecisionStatusLabel status={d.status} />
                    </div>
                    <div className="text-xs sm:text-sm font-bold text-[#0F2537] mt-1">{d.title}</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      {getProject(d.projectId)?.title} · {d.proposedEffectLabel}
                    </div>
                  </Link>
                ))
              )}
            </div>
          </section>

          <section id="open-tasks" className="scroll-mt-24 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
              <h2 className="text-sm font-bold text-[#0F2537]">نزدیک‌ترین موعدهای تحویل</h2>
              <Link href="/workspace" className="text-xs font-semibold text-[#0E7C7B] hover:underline">
                کارتابل شخصی
              </Link>
            </div>
            <div className="divide-y divide-slate-100">
              {openTasks.length === 0 ? (
                <div className="px-5 py-5 text-xs text-slate-500">
                  کار بازی در این محدوده ندارید.
                </div>
              ) : (
                orderedTasks.slice(0, 5).map((t) => (
                  <Link
                    key={t.id}
                    href={`/projects/${t.projectId}/tasks/${t.id}`}
                    className="block px-5 py-3 hover:bg-slate-50 transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[#0F2537] truncate flex items-center gap-1.5">
                        {t.lockType && t.lockType !== 'none' && (
                          <Lock className="w-3 h-3 text-amber-600 shrink-0" />
                        )}
                        <span className="truncate">{t.title}</span>
                      </span>
                      <TaskStatusLabel status={t.status} />
                    </div>
                    <div className="text-[11px] text-slate-500 mt-1 flex items-center justify-between">
                      <span>
                        {getProject(t.projectId)?.title} · {getUser(t.assigneeId)?.fullName || 'بدون مسئول'}
                      </span>
                      <span className="tabular-nums">{formatJalaliShort(t.endDate)}</span>
                    </div>
                  </Link>
                ))
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
