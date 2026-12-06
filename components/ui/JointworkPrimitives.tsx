'use client';

import React, { useMemo } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  AlertTriangle,
  Lock,
  ShieldAlert,
  Inbox,
  ClockAlert,
} from 'lucide-react';
import { formatJalaliShort, toPersianDigits } from '@/lib/jalali';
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

export const PROJECT_STATUS_META: Record<ProjectStatus, { label: string; className: string }> = {
  active: { label: 'فعال', className: 'bg-[#E6F6F3] text-[#0D7A72]' },
  pending_start: { label: 'در انتظار شروع', className: 'bg-amber-50 text-amber-800' },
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
    { href: `/projects/${projectId}/tasks`, label: 'کارها' },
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

export function GanttTimelineView({
  tasks,
  phases,
  users = [],
  usersMap,
  preview,
  conflicts = [],
  showBaseline = true,
  compact = false,
  projectNamesById,
}: {
  tasks: Task[];
  phases?: ProjectPhase[];
  users?: User[];
  usersMap?: Map<string, string>;
  preview?: ScheduleImpactPreview | null;
  conflicts?: ScheduleConflict[];
  showBaseline?: boolean;
  compact?: boolean;
  projectNamesById?: Record<string, string>;
}) {
  const { minMs, maxMs, totalDays } = useMemo(() => {
    const dates: number[] = [];
    for (const t of tasks) {
      dates.push(Date.parse(`${t.startDate}T00:00:00Z`), Date.parse(`${t.endDate}T00:00:00Z`));
      if (t.baselineStartDate) dates.push(Date.parse(`${t.baselineStartDate}T00:00:00Z`));
      if (t.baselineEndDate) dates.push(Date.parse(`${t.baselineEndDate}T00:00:00Z`));
    }
    if (preview) {
      for (const a of preview.affectedTasks) {
        dates.push(Date.parse(`${a.afterStart}T00:00:00Z`), Date.parse(`${a.afterEnd}T00:00:00Z`));
      }
    }
    if (dates.length === 0) {
      const base = Date.parse('2026-12-01T00:00:00Z');
      return { minMs: base, maxMs: base + 30 * 86400000, totalDays: 30 };
    }
    const min = Math.min(...dates) - 2 * 86400000;
    const max = Math.max(...dates) + 4 * 86400000;
    return { minMs: min, maxMs: max, totalDays: Math.max(10, Math.round((max - min) / 86400000)) };
  }, [tasks, preview]);

  const toPct = (iso: string) => {
    const ms = Date.parse(`${iso}T00:00:00Z`);
    return Math.min(100, Math.max(0, ((ms - minMs) / (maxMs - minMs)) * 100));
  };

  const toWidthPct = (startIso: string, endIso: string) => {
    const s = toPct(startIso);
    const e = toPct(endIso);
    return Math.max(3.5, e - s + (1 / totalDays) * 100);
  };

  const ticks = useMemo(() => {
    const arr: Array<{ iso: string; pct: number }> = [];
    const step = Math.max(3, Math.floor(totalDays / 7));
    for (let d = 0; d <= totalDays; d += step) {
      const dt = new Date(minMs + d * 86400000);
      const iso = dt.toISOString().slice(0, 10);
      arr.push({ iso, pct: (d / totalDays) * 100 });
    }
    return arr;
  }, [minMs, totalDays]);

  const previewMap = useMemo(() => {
    const m = new Map<string, ScheduleImpactPreview['affectedTasks'][number]>();
    if (preview) {
      for (const item of preview.affectedTasks) m.set(item.taskId, item);
    }
    return m;
  }, [preview]);

  const conflictTaskIds = useMemo(() => {
    const s = new Set<string>();
    for (const c of conflicts) {
      s.add(c.lockedTaskId);
      s.add(c.predecessorTaskId);
    }
    return s;
  }, [conflicts]);

  const grouped = useMemo(() => {
    if (!phases || phases.length === 0) {
      return [{ id: 'all', title: 'فعالیت‌های برنامه‌ریزی‌شده', items: tasks }];
    }
    const sorted = [...phases].sort((a, b) => a.order - b.order);
    return sorted
      .map((ph) => ({
        id: ph.id,
        title: ph.title,
        items: tasks.filter((t) => t.phaseId === ph.id),
      }))
      .filter((g) => g.items.length > 0);
  }, [phases, tasks]);

  return (
    <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
      {/* Legend */}
      <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-4 text-slate-600">
          {showBaseline && (
            <span className="inline-flex items-center gap-1.5">
              <span className="w-4 h-2 rounded bg-slate-300 inline-block" />
              برنامه مبنا (Baseline)
            </span>
          )}
          <span className="inline-flex items-center gap-1.5">
            <span className="w-4 h-2.5 rounded bg-[#0E7C7B] inline-block" />
            برنامه جاری
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-4 h-2.5 rounded bg-rose-600 inline-block" />
            تأخیر / تداخل تاریخ قفل‌شده
          </span>
          {preview && (
            <span className="inline-flex items-center gap-1.5">
              <span className="w-4 h-2.5 rounded border-2 border-dashed border-amber-500 bg-amber-100 inline-block" />
              پیش‌نمایش تغییر پیشنهادی
            </span>
          )}
        </div>
        <span className="text-[11px] text-slate-500">
          تعداد فعالیت‌ها: {toPersianDigits(tasks.length)}
        </span>
      </div>

      {/* Conflict alerts strip */}
      {conflicts.length > 0 && (
        <div className="px-4 py-3 bg-rose-50/90 border-b border-rose-200 space-y-2">
          {conflicts.map((c) => (
            <div
              key={`${c.lockedTaskId}-${c.predecessorTaskId}`}
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-rose-900"
            >
              <div className="flex items-start gap-2">
                <Lock className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <div>
                  <span className="font-semibold">{c.severity === 'conflict' ? 'تداخل تاریخ قفل‌شده: ' : 'هشدار زودهنگام: '}</span>
                  <span>{c.message}</span>
                </div>
              </div>
              <Link
                href={`/projects/${tasks.find((t) => t.id === c.lockedTaskId)?.projectId || 'prj_aftab'}/tasks/${c.lockedTaskId}/delay`}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-rose-300 text-rose-800 hover:bg-rose-100 font-medium shrink-0"
              >
                <ClockAlert className="w-3.5 h-3.5" />
                <span>بررسی علت تأخیر</span>
              </Link>
            </div>
          ))}
        </div>
      )}

      {/* Timeline Header */}
      <div className="overflow-x-auto">
        <div className="min-w-[820px]">
          <div className="grid grid-cols-12 border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
            <div className="col-span-4 px-4 py-2.5 border-l border-slate-200">فعالیت / مسئول / قید زمانی</div>
            <div className="col-span-8 relative h-9">
              {ticks.map((tk) => (
                <div
                  key={tk.iso}
                  style={{ right: `${tk.pct}%` }}
                  className="absolute top-0 bottom-0 flex items-center pr-1.5 border-r border-slate-200/80 text-[10px] text-slate-500 whitespace-nowrap"
                >
                  {formatJalaliShort(tk.iso)}
                </div>
              ))}
            </div>
          </div>

          {grouped.map((group) => (
            <div key={group.id}>
              <div className="px-4 py-2 bg-[#F8FAFC] border-b border-slate-200 text-xs font-bold text-[#0F2537]">
                {group.title}
              </div>
              {group.items.map((task) => {
                const assigneeName =
                  (task.assigneeId ? usersMap?.get(task.assigneeId) : undefined) ||
                  users.find((u) => u.id === task.assigneeId)?.fullName ||
                  'بدون مسئول';
                const diff = previewMap.get(task.id);
                const hasConflict = conflictTaskIds.has(task.id);
                const isLocked = task.lockType && task.lockType !== 'none';
                const barColor =
                  hasConflict || task.status === 'overdue'
                    ? 'bg-rose-600'
                    : task.status === 'completed'
                      ? 'bg-emerald-600'
                      : 'bg-[#0E7C7B]';

                return (
                  <div
                    key={task.id}
                    className={`grid grid-cols-12 border-b border-slate-100 hover:bg-slate-50/70 transition-colors ${
                      hasConflict ? 'bg-rose-50/30' : ''
                    }`}
                  >
                    <div
                      className={`col-span-4 px-4 ${compact ? 'py-2' : 'py-2.5'} border-l border-slate-200/80 flex flex-col gap-1`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <Link
                          href={`/projects/${task.projectId}/tasks/${task.id}`}
                          className="text-xs font-semibold text-[#0F2537] hover:text-[#0E7C7B] truncate"
                        >
                          {task.title}
                        </Link>
                        {isLocked && (
                          <span
                            title="تاریخ قفل‌شده"
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-semibold shrink-0"
                          >
                            <Lock className="w-3 h-3" />
                            {task.lockType === 'start' ? 'قفل شروع' : 'قفل پایان'}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2 text-[11px] text-slate-500 flex-wrap">
                        {projectNamesById && projectNamesById[task.projectId] && (
                          <span className="text-[#0E7C7B] font-medium">
                            {projectNamesById[task.projectId]} ·
                          </span>
                        )}
                        <span>{assigneeName}</span>
                        <span>·</span>
                        <span className="tabular-nums">
                          {formatJalaliShort(task.startDate)} تا {formatJalaliShort(task.endDate)}
                        </span>
                        {task.scheduledStartTime && isLocked && (
                          <span className="text-amber-800 font-medium tabular-nums">
                            ({toPersianDigits(task.scheduledStartTime)})
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="col-span-8 relative py-3 px-2">
                      {/* Baseline bar */}
                      {showBaseline && task.baselineStartDate && task.baselineEndDate && (
                        <div
                          style={{
                            right: `${toPct(task.baselineStartDate)}%`,
                            width: `${toWidthPct(task.baselineStartDate, task.baselineEndDate)}%`,
                          }}
                          className="absolute top-2 h-1.5 rounded bg-slate-300"
                          title={`مبنا: ${formatJalaliShort(task.baselineStartDate)} تا ${formatJalaliShort(task.baselineEndDate)}`}
                        />
                      )}

                      {/* Current Schedule Bar */}
                      <div
                        style={{
                          right: `${toPct(task.startDate)}%`,
                          width: `${toWidthPct(task.startDate, task.endDate)}%`,
                        }}
                        className={`absolute top-4.5 h-5 rounded-md ${barColor} text-white text-[10px] font-semibold flex items-center justify-between px-2 shadow-sm overflow-hidden`}
                      >
                        <span className="truncate tabular-nums">{toPersianDigits(task.progress)}٪</span>
                        {isLocked && <Lock className="w-3 h-3 shrink-0 opacity-90" />}
                      </div>

                      {/* Preview Overlay Bar */}
                      {diff && (
                        <div
                          style={{
                            right: `${toPct(diff.afterStart)}%`,
                            width: `${toWidthPct(diff.afterStart, diff.afterEnd)}%`,
                          }}
                          className="absolute top-10 h-4 rounded border-2 border-dashed border-amber-500 bg-amber-100/90 text-amber-900 text-[10px] font-semibold flex items-center px-1.5"
                        >
                          پیشنهادی ({diff.deltaDays > 0 ? `+${toPersianDigits(diff.deltaDays)}` : toPersianDigits(diff.deltaDays)} روز)
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
