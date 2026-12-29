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
    <div className="space-y-4">
      {/* Compact Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-baseline gap-2.5">
          <h1 className="text-xl font-extrabold text-[#0F2537] tracking-tight">
            {scope ? getProject(scope)?.title || 'خانه' : 'امروز'}
          </h1>
          <span className="text-xs font-medium text-slate-500">{date}</span>
        </div>
        {scope ? (
          <Link
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#99DDD6] bg-[#E6F6F3]/80 px-3 py-1.5 text-xs font-semibold text-[#0B5D56] hover:bg-[#d2f0ea] transition-colors"
            href={'/projects/' + scope}
          >
            <span>نمای کلی پروژه</span>
            <ArrowLeft className="size-3.5" />
          </Link>
        ) : (
          <Link
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#0F2537] hover:border-[#0E7C7B] hover:text-[#0E7C7B] transition-colors"
            href="/projects/new"
          >
            <Plus className="size-3.5 text-[#0E7C7B]" />
            <span>پروژه جدید</span>
          </Link>
        )}
      </div>

      {/* Slim High-Density ERP KPI Strip */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
        <Link
          href="/projects"
          className="group bg-white border border-slate-200/90 rounded-xl px-4 py-3 flex items-center gap-3 hover:border-[#0E7C7B] transition-colors"
        >
          <span className="w-10 h-10 rounded-xl bg-[#E6F6F3] text-[#0E7C7B] flex items-center justify-center shrink-0">
            <FolderKanban className="w-5 h-5" />
          </span>
          <div className="min-w-0">
            <div className="text-[11px] font-medium text-slate-500 truncate">پروژه‌های فعال</div>
            <div className="flex items-baseline gap-1.5 mt-0.5">
              <span className="text-xl font-extrabold text-[#0F2537] tabular-nums leading-none">
                {toPersianDigits(activeProjects.length)}
              </span>
              <span className="text-[11px] text-slate-400 tabular-nums">
                از {toPersianDigits(state.projects.length)}
              </span>
            </div>
          </div>
        </Link>

        <Link
          href={scope ? '/projects/' + scope + '/tasks' : '#open-tasks'}
          className="group bg-white border border-slate-200/90 rounded-xl px-4 py-3 flex items-center gap-3 hover:border-[#0E7C7B] transition-colors"
        >
          <span
            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
              overdueTasks.length > 0
                ? 'bg-rose-50 text-rose-600'
                : 'bg-sky-50 text-sky-600'
            }`}
          >
            <ClockAlert className="w-5 h-5" />
          </span>
          <div className="min-w-0">
            <div className="text-[11px] font-medium text-slate-500 truncate">کارهای باز</div>
            <div className="flex items-baseline gap-1.5 mt-0.5">
              <span className="text-xl font-extrabold text-[#0F2537] tabular-nums leading-none">
                {toPersianDigits(openTasks.length)}
              </span>
              {overdueTasks.length > 0 ? (
                <span className="text-[10px] font-bold text-rose-700 bg-rose-50 px-1.5 py-0.5 rounded-full tabular-nums">
                  {toPersianDigits(overdueTasks.length)} تأخیر
                </span>
              ) : (
                <span className="text-[11px] text-slate-400">بدون تأخیر</span>
              )}
            </div>
          </div>
        </Link>

        <Link
          href={approvalsUrl}
          className="group bg-white border border-slate-200/90 rounded-xl px-4 py-3 flex items-center gap-3 hover:border-[#0E7C7B] transition-colors"
        >
          <span
            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
              awaitingReviewCount > 0
                ? 'bg-amber-50 text-amber-600'
                : 'bg-slate-100 text-slate-500'
            }`}
          >
            <ClipboardCheck className="w-5 h-5" />
          </span>
          <div className="min-w-0">
            <div className="text-[11px] font-medium text-slate-500 truncate">صف بررسی و تأیید</div>
            <div className="flex items-baseline gap-1.5 mt-0.5">
              <span className="text-xl font-extrabold text-[#0F2537] tabular-nums leading-none">
                {toPersianDigits(awaitingReviewCount)}
              </span>
              <span className="text-[10px] text-slate-400 truncate tabular-nums">
                {toPersianDigits(queue.decisions.length + queue.cases.length)} تغییر · {toPersianDigits(queue.reports.length)} گزارش
              </span>
            </div>
          </div>
        </Link>

        <Link
          href={alertsHref}
          className="group bg-white border border-slate-200/90 rounded-xl px-4 py-3 flex items-center gap-3 hover:border-[#0E7C7B] transition-colors"
        >
          <span
            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
              openDiscrepancies.length + allConflicts.length > 0
                ? 'bg-rose-50 text-rose-600'
                : 'bg-emerald-50 text-emerald-600'
            }`}
          >
            {openDiscrepancies.length + allConflicts.length > 0 ? (
              <AlertTriangle className="w-5 h-5" />
            ) : (
              <CheckCircle2 className="w-5 h-5" />
            )}
          </span>
          <div className="min-w-0">
            <div className="text-[11px] font-medium text-slate-500 truncate">مغایرت و تداخل</div>
            <div className="flex items-baseline gap-1.5 mt-0.5">
              <span className="text-xl font-extrabold text-[#0F2537] tabular-nums leading-none">
                {toPersianDigits(openDiscrepancies.length + allConflicts.length)}
              </span>
              <span className="text-[10px] text-slate-400 truncate tabular-nums">
                {openDiscrepancies.length + allConflicts.length === 0
                  ? 'وضعیت سالم'
                  : `${toPersianDigits(openDiscrepancies.length)} مغایرت · ${toPersianDigits(allConflicts.length)} تداخل`}
              </span>
            </div>
          </div>
        </Link>
      </div>

      {/* Main 2-Zone ERP Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Primary Zone: Action Queue + Compact Portfolio Table (8 cols) */}
        <div className="lg:col-span-8 space-y-4">
          <section className="rounded-xl border border-slate-200/90 bg-white overflow-hidden">
            <div className="flex items-center justify-between gap-3 px-4 py-2.5 border-b border-slate-100 bg-slate-50/60">
              <div className="flex items-center gap-2">
                <h2 className="font-bold text-xs text-[#0F2537]">نیازمند اقدام شما</h2>
                {attention.length > 0 && (
                  <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800 tabular-nums">
                    {toPersianDigits(attention.length)}
                  </span>
                )}
              </div>
              <Link href={approvalsUrl} className="text-xs font-semibold text-[#0E7C7B] hover:underline">
                کارتابل بررسی
              </Link>
            </div>
            {attention.length === 0 ? (
              <div className="flex items-center gap-2 px-4 py-3 text-xs text-slate-500">
                <CheckCircle2 className="size-4 text-emerald-600 shrink-0" />
                <span>مورد فوری برای رسیدگی وجود ندارد.</span>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {attention.slice(0, 4).map((item) => (
                  <Link
                    key={item.id}
                    href={item.href}
                    className={`flex items-center gap-3 px-4 py-2.5 hover:bg-slate-50 transition-colors border-r-[3px] ${
                      item.severity === 'critical'
                        ? 'border-r-rose-500'
                        : item.severity === 'warning'
                          ? 'border-r-amber-500'
                          : 'border-r-[#0E7C7B]'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-xs sm:text-sm font-semibold text-[#0F2537]">
                          {item.title}
                        </span>
                        <span className="hidden sm:inline-block shrink-0 text-[10px] font-medium px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                          {item.category}
                        </span>
                      </div>
                      <p className="truncate text-[11px] text-slate-500 mt-0.5">{item.detail}</p>
                    </div>
                    <span className="shrink-0 inline-flex items-center gap-1 text-xs font-semibold text-[#0E7C7B]">
                      <span className="hidden sm:inline">{item.ctaLabel}</span>
                      <ArrowLeft className="size-3.5" />
                    </span>
                  </Link>
                ))}
              </div>
            )}
          </section>

          {/* Compact ERP Projects Table */}
          <section id="projects" className="scroll-mt-24 bg-white border border-slate-200/90 rounded-xl overflow-hidden">
            <div className="px-4 py-2.5 border-b border-slate-100 bg-slate-50/60 flex items-center justify-between">
              <h2 className="text-xs font-bold text-[#0F2537]">پروژه‌ها</h2>
              <Link href="/projects" className="text-xs font-semibold text-[#0E7C7B] hover:underline">
                فهرست کامل
              </Link>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead>
                  <tr className="border-b border-slate-100 text-[11px] font-semibold text-slate-400">
                    <th className="py-2 px-4 font-medium">پروژه</th>
                    <th className="py-2 px-3 font-medium">وضعیت</th>
                    <th className="py-2 px-3 font-medium">پیشرفت</th>
                    <th className="py-2 px-3 font-medium whitespace-nowrap">تحویل هدف</th>
                    <th className="py-2 px-4 font-medium text-left">ابزارها</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {state.projects.map((p) => {
                    const pTasks = state.tasks.filter((t) => t.projectId === p.id);
                    const avgProgress =
                      pTasks.length > 0
                        ? Math.round(pTasks.reduce((s, t) => s + t.progress, 0) / pTasks.length)
                        : 0;
                    const pOverdue = pTasks.filter((t) => t.status === 'overdue').length;
                    const manager = getUser(p.managerId);
                    return (
                      <tr key={p.id} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-3 px-4 min-w-[200px]">
                          <Link
                            href={`/projects/${p.id}`}
                            className="font-bold text-sm text-[#0F2537] hover:text-[#0E7C7B] block truncate"
                          >
                            {p.title}
                          </Link>
                          <div className="text-[11px] text-slate-500 mt-0.5 flex items-center gap-1.5 flex-wrap">
                            <span>{p.projectType}</span>
                            <span className="text-slate-300">·</span>
                            <span>{manager?.fullName || '—'}</span>
                            <span className="text-slate-300">·</span>
                            <Link href={`/projects/${p.id}/tasks`} className="hover:text-[#0E7C7B] tabular-nums">
                              {toPersianDigits(pTasks.length)} کار
                            </Link>
                            {pOverdue > 0 && (
                              <span className="text-rose-600 font-semibold tabular-nums">
                                ({toPersianDigits(pOverdue)} تأخیر)
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <ProjectStatusLabel status={p.status} />
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <div className="flex items-center gap-2">
                            <div className="w-20 h-1.5 rounded-full bg-slate-100 overflow-hidden">
                              <div
                                style={{ width: `${avgProgress}%` }}
                                className="h-full bg-[#0E7C7B] rounded-full"
                              />
                            </div>
                            <span className="text-[11px] font-bold text-slate-700 tabular-nums w-8 text-left">
                              {toPersianDigits(avgProgress)}٪
                            </span>
                          </div>
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap tabular-nums text-slate-600 font-medium">
                          {formatJalaliShort(p.endDate)}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <div className="flex items-center justify-end gap-1">
                            <Link
                              href={`/projects/${p.id}/gantt`}
                              title="گانت"
                              aria-label="گانت"
                              className="p-1.5 rounded-lg text-slate-500 hover:bg-[#E6F6F3] hover:text-[#0E7C7B] transition-colors"
                            >
                              <GanttChartSquare className="w-4 h-4" />
                            </Link>
                            {(can(p.id, 'manage_procurement') || can(p.id, 'verify_invoices')) && (
                              <Link
                                href={`/projects/${p.id}/procurement`}
                                title="تدارکات"
                                aria-label="تدارکات"
                                className="p-1.5 rounded-lg text-slate-500 hover:bg-[#E6F6F3] hover:text-[#0E7C7B] transition-colors"
                              >
                                <ShoppingCart className="w-4 h-4" />
                              </Link>
                            )}
                            <Link
                              href={`/projects/${p.id}/bim`}
                              title="مدل BIM"
                              aria-label="مدل BIM"
                              className="p-1.5 rounded-lg text-slate-500 hover:bg-sky-50 hover:text-sky-700 transition-colors"
                            >
                              <Box className="w-4 h-4" />
                            </Link>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </div>

        {/* Secondary Zone: Deadlines + Compact Decisions (4 cols) */}
        <div className="lg:col-span-4 space-y-4">
          <section id="open-tasks" className="scroll-mt-24 bg-white border border-slate-200/90 rounded-xl overflow-hidden">
            <div className="px-4 py-2.5 border-b border-slate-100 bg-slate-50/60 flex items-center justify-between">
              <h2 className="text-xs font-bold text-[#0F2537]">نزدیک‌ترین موعدهای تحویل</h2>
              <Link href="/workspace" className="text-xs font-semibold text-[#0E7C7B] hover:underline">
                کارتابل من
              </Link>
            </div>
            <div className="divide-y divide-slate-100">
              {openTasks.length === 0 ? (
                <div className="px-4 py-4 text-xs text-slate-500">
                  کار بازی در این محدوده ندارید.
                </div>
              ) : (
                orderedTasks.slice(0, 6).map((t) => (
                  <Link
                    key={t.id}
                    href={`/projects/${t.projectId}/tasks/${t.id}`}
                    className="flex items-start gap-2.5 px-4 py-2.5 hover:bg-slate-50 transition-colors"
                  >
                    <span
                      className={`mt-1.5 w-2 h-2 rounded-full shrink-0 ${
                        t.status === 'overdue'
                          ? 'bg-rose-500'
                          : t.status === 'in_progress'
                            ? 'bg-[#0E7C7B]'
                            : 'bg-slate-300'
                      }`}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1 text-xs font-semibold text-[#0F2537]">
                        {t.lockType && t.lockType !== 'none' && (
                          <Lock className="w-3 h-3 text-amber-600 shrink-0" />
                        )}
                        <span className="truncate">{t.title}</span>
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                        {getProject(t.projectId)?.title} · {getUser(t.assigneeId)?.fullName || 'بدون مسئول'}
                      </div>
                    </div>
                    <span
                      className={`shrink-0 text-[10px] font-semibold tabular-nums px-1.5 py-0.5 rounded-md ${
                        t.status === 'overdue'
                          ? 'bg-rose-50 text-rose-700'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {formatJalaliShort(t.endDate)}
                    </span>
                  </Link>
                ))
              )}
            </div>
          </section>

          <section className="bg-white border border-slate-200/90 rounded-xl overflow-hidden">
            <div className="px-4 py-2.5 border-b border-slate-100 bg-slate-50/60 flex items-center justify-between">
              <h2 className="text-xs font-bold text-[#0F2537]">تصمیم‌ها و تغییرها</h2>
              <Link href={approvalsUrl} className="text-xs font-semibold text-[#0E7C7B] hover:underline">
                همه
              </Link>
            </div>
            {state.decisions.length === 0 ? (
              <div className="px-4 py-3 text-xs text-slate-400">
                هنوز تصمیمی ثبت نشده است.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {state.decisions.slice(0, 3).map((d) => (
                  <Link
                    key={d.id}
                    href={`/approvals?projectId=${d.projectId}&decisionId=${d.id}`}
                    className="block px-4 py-2.5 hover:bg-slate-50 transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-[#0E7C7B]">{d.code}</span>
                      <DecisionStatusLabel status={d.status} />
                    </div>
                    <div className="text-xs font-semibold text-[#0F2537] mt-0.5 truncate">{d.title}</div>
                  </Link>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
