'use client';

import React from 'react';
import Link from 'next/link';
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
  const tabs = [
    { href: `/projects/${projectId}`, label: 'نمای کلی', exact: true },
    { href: `/projects/${projectId}/team`, label: 'تیم و اعضای پروژه' },
    { href: `/projects/${projectId}/organization`, label: 'چارت سازمانی' },
    { href: `/projects/${projectId}/tasks`, label: 'کارها و فازها' },
    { href: `/projects/${projectId}/gantt`, label: 'نمودار گانت' },
    { href: `/projects/${projectId}/procurement`, label: 'کنترل خرید و مصالح' },
    { href: `/projects/${projectId}/bim`, label: 'نمایشگر BIM' },
    { href: `/projects/${projectId}/meetings`, label: 'جلسات' },
    { href: `/projects/${projectId}/reports`, label: 'گزارش‌ها' },
    { href: `/projects/${projectId}/decisions`, label: 'تصمیم‌ها و تغییرات' },
    { href: `/projects/${projectId}/files`, label: 'فایل‌ها و اسناد' },
    { href: `/projects/${projectId}/audit`, label: 'تاریخچه' },
  ];

  return (
    <div className="flex items-center gap-1 overflow-x-auto border-b border-slate-200 mb-5 pb-0.5">
      {tabs.map((tab) => {
        const active = tab.exact
          ? pathname === tab.href
          : pathname === tab.href || pathname.startsWith(`${tab.href}/`);
        return (
          <Link
            key={tab.href}
            href={tab.href}
            className={`px-3.5 py-2.5 text-xs sm:text-[13px] font-medium whitespace-nowrap border-b-2 transition-colors ${
              active
                ? 'border-[#0E7C7B] text-[#0E7C7B] font-semibold'
                : 'border-transparent text-slate-600 hover:text-[#0F2537]'
            }`}
          >
            {tab.label}
          </Link>
        );
      })}
    </div>
  );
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
