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
import { ErpProcessStepper, type ErpProcessStep } from '@/components/ui/ErpProcessStepper';
import { formatJalaliShort, toPersianDigits } from '@/lib/jalali';

export default function ManagerDashboardPage() {
  const { state: all, getUser, getProject } = useJointwork();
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

  const primaryProjectId = state?.projects[0]?.id || '';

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
    () => state?.decisions.filter((d) => d.status === 'pending_review') ?? [],
    [state?.decisions]
  );
  const openDiscrepancies = useMemo(
    () => state?.procurementDiscrepancies.filter((d) => d.status !== 'resolved') ?? [],
    [state?.procurementDiscrepancies]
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
        title: `${d.code} — ${d.title}`,
        detail: `${getProject(d.projectId)?.title || ''} · اثر پیشنهادی: ${d.proposedEffectLabel}`,
        ctaLabel: 'بررسی و تصمیم',
        href: `/approvals?decisionId=${d.id}`,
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
    return (
      <div className="space-y-6" data-testid="empty-dashboard">
        <PageHeader
          title={`خوش آمدید، ${state.currentUser.fullName}`}
          subtitle="پنل اختصاصی مدیریت پروژه و ERP ساختمانی شما آماده شروع است"
          actions={
            <Link
              href="/projects/new"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0E7C7B] text-white text-sm font-medium hover:bg-[#0A6261]"
            >
              <Plus className="w-4 h-4" />
              <span>ایجاد اولین پروژه</span>
            </Link>
          }
        />

        <section className="bg-white border border-slate-200 rounded-2xl p-7 sm:p-10 text-center space-y-5">
          <div className="w-14 h-14 rounded-2xl bg-[#E6F6F3] text-[#0E7C7B] flex items-center justify-center mx-auto">
            <FolderKanban className="w-7 h-7" />
          </div>
          <div className="max-w-xl mx-auto space-y-2">
            <h2 className="text-lg sm:text-xl font-extrabold text-[#0F2537]">
              هنوز هیچ پروژه‌ای در پنل شما ثبت نشده است
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
              با ساخت اولین پروژه، فازهای استاندارد (فاز ۰ مطالعات، فاز ۱ کانسپت، فاز ۲ نقشه‌های اجرایی و بخش اجرا) به‌طور خودکار آماده می‌شوند و می‌توانید با دکمه <strong className="text-[#0E7C7B]">AI Suggest</strong> تسک‌ها و نمودار گانت را بسازید.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <Link
              href="/projects/new"
              data-testid="empty-dashboard-create-project"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0E7C7B] text-white text-sm font-bold hover:bg-[#0A6261] shadow-sm transition-colors"
            >
              <Plus className="w-4 h-4" />
              <span>ایجاد اولین پروژه ساختمانی</span>
            </Link>
            <Link
              href="/teams/users"
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 bg-white text-sm font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
            >
              <span>افزودن همکاران به بانک افراد</span>
            </Link>
            <Link
              href="/settings"
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 bg-white text-sm font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
            >
              <span>تنظیم هوش مصنوعی لوکال و ظاهر</span>
            </Link>
          </div>
        </section>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1.5">
            <div className="text-xs font-bold text-[#0E7C7B]">گام ۱ · تعریف پروژه و تیم</div>
            <p className="text-xs text-slate-600 leading-relaxed">
              عنوان، نوع کاربری و محدوده پروژه را ثبت کنید و اعضای تیم را از بانک افراد به پروژه اضافه کنید.
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1.5">
            <div className="text-xs font-bold text-[#0E7C7B]">گام ۲ · فازبندی و AI Suggest</div>
            <p className="text-xs text-slate-600 leading-relaxed">
              برای فازهای ۰، ۱، ۲ و بخش اجرا، فعالیت‌های استاندارد را با هوش مصنوعی یا الگوهای RAG بسازید و ویرایش کنید.
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1.5">
            <div className="text-xs font-bold text-[#0E7C7B]">گام ۳ · گانت، BIM و تدارکات</div>
            <p className="text-xs text-slate-600 leading-relaxed">
              مسیر بحرانی زمان‌بندی را در گانت پایش کنید، مدل IFC را در نمایشگر BIM بررسی کنید و فاکتورهای خرید را کنترل نمایید.
            </p>
          </div>
        </div>
      </div>
    );
  }

  const projectLink = (subPath: string) =>
    primaryProjectId ? `/projects/${primaryProjectId}${subPath}` : '/projects/new';

  const erpSteps: ErpProcessStep[] = [
    {
      id: 'bim',
      label: '۱. مدل BIM و متره',
      subtitle: `${toPersianDigits(state.bimVersions.length)} نسخه IFC`,
      status: state.bimVersions.length > 0 ? 'completed' : 'current',
      href: projectLink('/bim'),
    },
    {
      id: 'gantt',
      label: '۲. زمان‌بندی گانت',
      subtitle: allConflicts.length > 0 ? `${toPersianDigits(allConflicts.length)} تداخل فعال` : 'مسیر بحرانی فعال',
      status: allConflicts.length > 0 ? 'current' : 'completed',
      href: projectLink('/gantt'),
    },
    {
      id: 'procurement',
      label: '۳. خرید، انبار و فاکتور',
      subtitle: `${toPersianDigits(openDiscrepancies.length)} مغایرت باز`,
      status: openDiscrepancies.length > 0 ? 'current' : 'completed',
      href: projectLink('/procurement'),
    },
    {
      id: 'approvals',
      label: '۴. بررسی و تأیید نهایی',
      subtitle: `${toPersianDigits(awaitingReviewCount)} مورد در انتظار`,
      status: awaitingReviewCount > 0 ? 'current' : 'upcoming',
      href: approvalsUrl,
    },
  ];

  const primaryNextAction =
    allConflicts.length > 0
      ? {
          label: 'رفع تداخل زمان‌بندی',
          description: 'گام فوری: یک قید تاریخ قفل‌شده در برنامه زمان‌بندی نیازمند بررسی تأخیر است.',
          href: projectLink('/gantt'),
        }
      : awaitingReviewCount > 0
        ? {
            label: 'ورود به کارتابل تأیید',
            description: `${toPersianDigits(awaitingReviewCount)} مورد منتظر بررسی شماست.`,
            href: approvalsUrl,
          }
        : {
            label: 'کنترل خرید و مصالح',
            description: 'وضعیت زمان‌بندی پایدار است؛ می‌توانید تدارکات و فاکتورها را بررسی کنید.',
            href: projectLink('/procurement'),
          };

  return (
    <div className="space-y-6">
      <PageHeader
        title="داشبورد مدیر پروژه"
        subtitle="مرکز فرماندهی روزانه: اولویت‌های فوری، چرخه مرحله‌بندی‌شده پروژه و وضعیت اجرایی"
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
              href={approvalsUrl}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 bg-white text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              <ClipboardCheck className="w-4 h-4 text-[#0E7C7B]" />
              <span>کارتابل بررسی ({toPersianDigits(awaitingReviewCount)})</span>
            </Link>
          </>
        }
      />

      {/* Guided ERP Process Ribbon */}
      <ErpProcessStepper
        title="مسیر مرحله‌بندی‌شده کنترل پروژه (استاندارد ERP)"
        steps={erpSteps}
        nextAction={primaryNextAction}
      />

      {/* Clean Executive KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Link
          href="/projects"
          className="bg-white border border-slate-200 rounded-xl p-4 hover:border-[#0E7C7B] transition-colors"
        >
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>پروژه‌های فعال</span>
            <FolderKanban className="w-4 h-4 text-[#0E7C7B]" />
          </div>
          <div className="text-2xl font-extrabold text-[#0F2537] mt-2 tabular-nums">
            {toPersianDigits(activeProjects.length)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            از {toPersianDigits(state.projects.length)} پروژه ثبت‌شده
          </div>
        </Link>

        <Link
          href={`/projects/${primaryProjectId}/gantt`}
          className="bg-white border border-slate-200 rounded-xl p-4 hover:border-[#0E7C7B] transition-colors"
        >
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>کارهای باز و تأخیرها</span>
            <ClockAlert className="w-4 h-4 text-rose-600" />
          </div>
          <div className="text-2xl font-extrabold text-[#0F2537] mt-2 tabular-nums">
            {toPersianDigits(openTasks.length)}{' '}
            {overdueTasks.length > 0 && (
              <span className="text-xs font-bold text-rose-600">
                ({toPersianDigits(overdueTasks.length)} تأخیر)
              </span>
            )}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">مشاهده در نمودار گانت و مسیر بحرانی</div>
        </Link>

        <Link
          href={approvalsUrl}
          className="bg-white border border-slate-200 rounded-xl p-4 hover:border-[#0E7C7B] transition-colors"
        >
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>صف بررسی و تأیید</span>
            <ClipboardCheck className="w-4 h-4 text-amber-600" />
          </div>
          <div className="text-2xl font-extrabold text-[#0F2537] mt-2 tabular-nums">
            {toPersianDigits(awaitingReviewCount)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            {toPersianDigits(queue.decisions.length + queue.cases.length)} تغییر · {toPersianDigits(queue.reports.length)} گزارش · {toPersianDigits(queue.tasks.length)} تحویل
          </div>
        </Link>

        <Link
          href={`/projects/${primaryProjectId}/procurement`}
          className="bg-white border border-slate-200 rounded-xl p-4 hover:border-[#0E7C7B] transition-colors"
        >
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>مغایرت خرید و تداخل قفل</span>
            <AlertTriangle className="w-4 h-4 text-amber-700" />
          </div>
          <div className="text-2xl font-extrabold text-[#0F2537] mt-2 tabular-nums">
            {toPersianDigits(openDiscrepancies.length + allConflicts.length)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            {toPersianDigits(openDiscrepancies.length)} مغایرت · {toPersianDigits(allConflicts.length)} تداخل قفل
          </div>
        </Link>
      </div>

      {/* Priority Action Queue ("اقدامات فوری امروز") */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-bold text-[#0F2537]">اقدامات فوری امروز (اولویت‌بندی‌شده)</h2>
            <p className="text-[11px] text-slate-500 mt-0.5">
              مواردی که بدون اقدام شما باعث توقف زمان‌بندی یا بلوکه‌شدن فاکتورها می‌شوند
            </p>
          </div>
          <span className="text-xs font-semibold text-slate-500 tabular-nums">
            {toPersianDigits(actionQueue.length)} مورد فعال
          </span>
        </div>

        {actionQueue.length === 0 ? (
          <div className="p-6 flex items-center gap-3 text-sm text-emerald-800 bg-emerald-50/40">
            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
            <span>همه موارد بحرانی بررسی شده‌اند و صف اقدامات فوری خالی است.</span>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {actionQueue.map((item) => (
              <div
                key={item.id}
                className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70 transition-colors"
              >
                <div className="flex items-stretch gap-3 min-w-0">
                  <span
                    aria-hidden="true"
                    className={`w-1 rounded-full shrink-0 ${
                      item.severity === 'critical' ? 'bg-rose-600' : 'bg-amber-500'
                    }`}
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-xs">
                      <span
                        className={`font-bold ${
                          item.severity === 'critical' ? 'text-rose-700' : 'text-amber-800'
                        }`}
                      >
                        {item.category}
                      </span>
                      <span className="text-slate-300">·</span>
                      <span className="font-bold text-[#0F2537] truncate">{item.title}</span>
                    </div>
                    <p className="text-xs text-slate-600 mt-0.5 line-clamp-1">{item.detail}</p>
                  </div>
                </div>
                <Link
                  href={item.href}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold shrink-0 transition-colors ${
                    item.severity === 'critical'
                      ? 'bg-rose-600 text-white hover:bg-rose-700'
                      : 'border border-slate-300 bg-white text-[#0F2537] hover:border-[#0E7C7B] hover:text-[#0E7C7B]'
                  }`}
                >
                  <span>{item.ctaLabel}</span>
                  <ArrowLeft className="w-3.5 h-3.5" />
                </Link>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Main Grid: Active Projects + Decisions & Tasks */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
            <h2 className="text-sm font-bold text-[#0F2537]">پروژه‌های در حال اجرا</h2>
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
                      <Link
                        href={`/projects/${p.id}/procurement`}
                        className="inline-flex items-center gap-1 hover:text-[#0E7C7B] font-semibold"
                      >
                        <ShoppingCart className="w-3.5 h-3.5 text-[#0E7C7B]" />
                        <span>تدارکات</span>
                      </Link>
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
                    href={`/approvals?decisionId=${d.id}`}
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

          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
              <h2 className="text-sm font-bold text-[#0F2537]">فعالیت‌های اولویت‌دار</h2>
              <Link href="/workspace" className="text-xs font-semibold text-[#0E7C7B] hover:underline">
                کارتابل شخصی
              </Link>
            </div>
            <div className="divide-y divide-slate-100">
              {openTasks.length === 0 ? (
                <div className="px-5 py-5 text-xs text-slate-500">
                  هنوز فعالیتی ثبت نشده است؛ از بخش کارهای پروژه یا دکمه AI Suggest شروع کنید.
                </div>
              ) : (
                openTasks.slice(0, 5).map((t) => (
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
