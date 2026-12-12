'use client';

import React from 'react';
import Link from 'next/link';
import { useJointwork } from '@/components/JointworkProvider';
import { usePathname } from 'next/navigation';
import {
  AlertTriangle,
  ShieldAlert,
  Inbox,
} from 'lucide-react';
import type {
  DecisionStatus,
  ProjectPhase,
  ProjectStatus,
  ReportStatus,
  ScheduleConflict,
  ScheduleImpactPreview,
  Task,
  TaskPriority,
  TaskStatus,
  User,
} from '@/lib/types';
import { ProGanttChart } from '@/components/ProGanttChart';

export const PROJECT_STATUS_META: Record<ProjectStatus, { label: string; className: string }> = {
  active: { label: 'فعال', className: 'bg-[#E6F6F3] text-[#0D7A72]' },
  pending_start: { label: 'در انتظار شروع', className: 'bg-amber-50 text-amber-800' },
  paused: { label: 'متوقف', className: 'bg-slate-200 text-slate-700' },
  delayed: { label: 'دارای تأخیر', className: 'bg-rose-50 text-rose-700' },
  completed: { label: 'تکمیل‌شده', className: 'bg-emerald-50 text-emerald-800' },
  draft: { label: 'پیش‌نویس', className: 'bg-slate-100 text-slate-700' },
};

export const TASK_STATUS_META: Record<TaskStatus, { label: string; className: string }> = {
  not_started: { label: 'شروع‌نشده', className: 'bg-slate-100 text-slate-700' },
  in_progress: { label: 'در حال انجام', className: 'bg-[#E6F6F3] text-[#0D7A72]' },
  pending_review: { label: 'در انتظار بررسی', className: 'bg-amber-50 text-amber-800' },
  completed: { label: 'تکمیل‌شده', className: 'bg-emerald-50 text-emerald-800' },
  overdue: { label: 'دارای تأخیر', className: 'bg-rose-50 text-rose-700' },
};

export const PRIORITY_META: Record<TaskPriority, { label: string; className: string }> = {
  low: { label: 'کم', className: 'bg-slate-100 text-slate-600' },
  medium: { label: 'متوسط', className: 'bg-sky-50 text-sky-700' },
  high: { label: 'بالا', className: 'bg-rose-50 text-rose-700' },
};

export const REPORT_STATUS_META: Record<ReportStatus, { label: string; className: string }> = {
  draft: { label: 'پیش‌نویس', className: 'bg-slate-100 text-slate-700' },
  pending_review: { label: 'در انتظار بررسی', className: 'bg-amber-50 text-amber-800' },
  approved: { label: 'تأییدشده', className: 'bg-emerald-50 text-emerald-800' },
  needs_revision: { label: 'نیاز به اصلاح', className: 'bg-orange-50 text-orange-800' },
  rejected: { label: 'ردشده', className: 'bg-rose-50 text-rose-700' },
};

export const DECISION_STATUS_META: Record<DecisionStatus, { label: string; className: string }> = {
  pending_review: { label: 'در انتظار بررسی', className: 'bg-amber-50 text-amber-800' },
  approved: { label: 'تأییدشده', className: 'bg-emerald-50 text-emerald-800' },
  needs_revision: { label: 'نیاز به اصلاح', className: 'bg-orange-50 text-orange-800' },
  rejected: { label: 'ردشده', className: 'bg-rose-50 text-rose-700' },
};

export function ProjectStatusLabel({ status }: { status: ProjectStatus }) {
  const m = PROJECT_STATUS_META[status] ?? PROJECT_STATUS_META.active;
  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-semibold ${m.className}`}>
      {m.label}
    </span>
  );
}

export function TaskStatusLabel({ status }: { status: TaskStatus }) {
  const m = TASK_STATUS_META[status] ?? TASK_STATUS_META.in_progress;
  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-semibold ${m.className}`}>
      {m.label}
    </span>
  );
}

export function PriorityLabel({ priority }: { priority: TaskPriority }) {
  const m = PRIORITY_META[priority] ?? PRIORITY_META.medium;
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-xs font-semibold ${m.className}`}>
      {m.label}
    </span>
  );
}

export function ReportStatusLabel({ status }: { status: ReportStatus }) {
  const m = REPORT_STATUS_META[status] ?? REPORT_STATUS_META.draft;
  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-semibold ${m.className}`}>
      {m.label}
    </span>
  );
}

export function DecisionStatusLabel({ status }: { status: DecisionStatus }) {
  const m = DECISION_STATUS_META[status] ?? DECISION_STATUS_META.pending_review;
  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-semibold ${m.className}`}>
      {m.label}
    </span>
  );
}

export function PageHeader({
  title,
  subtitle,
  badge,
  actions,
}: {
  title: string;
  subtitle?: string;
  badge?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-5">
      <div className="min-w-0">
        <div className="flex items-center gap-2.5 flex-wrap">
          <h1 className="text-xl sm:text-2xl font-bold text-[#0F2537] tracking-tight">{title}</h1>
          {badge}
        </div>
        {subtitle && <p className="text-xs sm:text-sm text-slate-500 mt-1">{subtitle}</p>}
      </div>
      {actions && <div className="flex items-center gap-2 flex-wrap shrink-0">{actions}</div>}
    </div>
  );
}

export function ProjectSubNav({ projectId }: { projectId: string }) {
  const pathname = usePathname() || '';
  const { can } = useJointwork();
  const [open, setOpen] = React.useState<number | null>(null);
  const base = '/projects/' + projectId;
  const groups: [string, [string, string, boolean?][]][] = [
    ['امروز', [['خانهٔ من','/?projectId=' + projectId], ['کارتابل','/workspace'], ['بررسی و تأیید','/approvals?projectId=' + projectId], ['اعلان‌ها','/notifications']]],
    ['پروژه', [['نمای کلی',base],['تیم و اعضا',base+'/team'],['چارت سازمانی',base+'/organization'],['جدول مسئولیت',base+'/team/responsibilities',can(projectId,'approve_changes')]]],
    ['ثبت', [['گزارش','/reports/new?projectId='+projectId], ['جلسه یا صوت',base+'/meetings/record',can(projectId,'access_meetings')],['درخواست تغییر',base+'/decisions/new'], ['کار جدید',base+'/tasks/new',can(projectId,'assign_tasks')],['چت','/chat']]],
    ['برنامه و اجرا', [['کارها و فازها',base+'/tasks'],['نمودار گانت',base+'/gantt'],['خرید و مصالح',base+'/procurement',can(projectId,'manage_procurement') || can(projectId,'verify_invoices')],['علت تأخیر','/delay',can(projectId,'view_activity_logs')]]],
    ['پرونده‌ها', [['تصمیم‌ها و تغییرات',base+'/decisions'],['جلسات',base+'/meetings',can(projectId,'access_meetings')],['گزارش‌ها',base+'/reports'],['فایل‌ها و اسناد',base+'/files'],['نمایشگر BIM',base+'/bim'],['تاریخچه',base+'/audit',can(projectId,'view_activity_logs') || can(projectId,'manage_roles') || can(projectId,'approve_changes')]]],
  ];
  const active = groups.findIndex(([,links]) => links.some(([,url]) => url === pathname));
  return <nav aria-label="بخش‌های پروژه" className="mb-4 rounded-xl border border-slate-200 bg-white p-1">
    <div className="grid grid-cols-[1fr_1fr_.8fr_1.6fr_1.35fr] sm:grid-cols-5">
      {groups.map(([label], i) => <button key={label} type="button" aria-expanded={open === i}
        onClick={() => setOpen(open === i ? null : i)}
        className={`min-h-11 rounded-lg px-0.5 text-[11px] font-bold sm:text-sm ${open === i ? 'bg-teal-800 text-white' : active === i ? 'bg-teal-50 text-teal-900' : 'text-slate-700 hover:bg-slate-100'}`}>{label}</button>)}
    </div>
    {open !== null && <div className="mt-1 flex flex-wrap gap-1 border-t p-1">
      {groups[open][1].filter(([, ,visible]) => visible !== false).map(([name,href]) =>
        <Link key={href} href={href} onClick={() => setOpen(null)} aria-current={pathname === href ? 'page' : undefined}
          className="rounded-lg px-3 py-3 text-xs text-teal-900 hover:bg-teal-50 aria-[current=page]:bg-teal-50">{name}</Link>)}
    </div>}
  </nav>;
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-2.5">
      <div className="w-10 h-10 rounded-full bg-slate-100 text-slate-500 flex items-center justify-center mx-auto">
        <Inbox className="w-5 h-5" />
      </div>
      <div className="text-sm font-semibold text-[#0F2537]">{title}</div>
      {description && <p className="text-xs text-slate-500 max-w-md mx-auto">{description}</p>}
      {action && <div className="pt-2">{action}</div>}
    </div>
  );
}

export function ErrorBanner({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="bg-rose-50 border border-rose-200 text-rose-800 rounded-xl px-4 py-3 text-xs sm:text-sm flex items-center justify-between gap-3">
      <div className="flex items-center gap-2">
        <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
        <span>{message}</span>
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="px-3 py-1 rounded-lg bg-rose-600 text-white text-xs font-medium hover:bg-rose-700 shrink-0"
        >
          تلاش مجدد
        </button>
      )}
    </div>
  );
}

export function PermissionDenied({ message }: { message?: string }) {
  return (
    <div className="bg-white border border-amber-200 rounded-xl p-8 text-center space-y-2.5 max-w-lg mx-auto mt-6">
      <div className="w-11 h-11 rounded-full bg-amber-50 text-amber-700 flex items-center justify-center mx-auto">
        <ShieldAlert className="w-5 h-5" />
      </div>
      <h2 className="text-base font-bold text-[#0F2537]">عدم دسترسی به این بخش</h2>
      <p className="text-xs sm:text-sm text-slate-600">
        {message || 'نقش فعلی شما در این پروژه مجوز مشاهده یا تغییر این بخش را ندارد.'}
      </p>
    </div>
  );
}

export function GanttTimelineView(props: {
  tasks: Task[];
  phases?: ProjectPhase[];
  users?: User[];
  usersMap?: Map<string, string>;
  preview?: ScheduleImpactPreview | null;
  conflicts?: ScheduleConflict[];
  showBaseline?: boolean;
  compact?: boolean;
  projectNamesById?: Record<string, string>;
  onUpdateTaskProgress?: (taskId: string, progress: number) => Promise<void> | void;
}) {
  return <ProGanttChart {...props} />;
}
