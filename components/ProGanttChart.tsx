'use client';

import React, { useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ChevronDown,
  ChevronLeft,
  ClockAlert,
  Crosshair,
  ExternalLink,
  Flame,
  GitBranch,
  Lock,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type {
  ProjectPhase,
  ScheduleConflict,
  ScheduleImpactPreview,
  Task,
  User,
} from '@/lib/types';
import {
  JALALI_MONTHS,
  diffCalendarDays,
  formatISODate,
  formatJalaliShort,
  gregorianToJalali,
  parseISODate,
  toPersianDigits,
} from '@/lib/jalali';
import { computeCriticalPath } from '@/lib/scheduler';

type ZoomScale = 'day' | 'week' | 'month';
type FilterMode = 'all' | 'critical' | 'delayed' | 'locked';

const DAY_WIDTH_PX: Record<ZoomScale, number> = {
  day: 29,
  week: 19,
  month: 11,
};

const ROW_HEIGHT = 44;
const PHASE_HEIGHT = 36;
const WEEKDAY_SHORT = ['ی', 'د', 'س', 'چ', 'پ', 'ج', 'ش'];

export interface ProGanttChartProps {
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
}

interface RenderRow {
  kind: 'phase' | 'task';
  id: string;
  phaseId: string;
  wbs: string;
  title: string;
  top: number;
  height: number;
  task?: Task;
  phaseStart?: string;
  phaseEnd?: string;
  phaseProgress?: number;
  taskCount?: number;
}

export function ProGanttChart({
  tasks,
  phases = [],
  users = [],
  usersMap,
  preview,
  conflicts = [],
  showBaseline = true,
  compact = false,
  projectNamesById,
  onUpdateTaskProgress,
}: ProGanttChartProps) {
  const [zoom, setZoom] = useState<ZoomScale>(compact ? 'week' : 'day');
  const [filterMode, setFilterMode] = useState<FilterMode>('all');
  const [showDependencies, setShowDependencies] = useState(true);
  const [highlightCritical, setHighlightCritical] = useState(true);
  const [collapsedPhases, setCollapsedPhases] = useState<Record<string, boolean>>({});
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [hoveredTaskId, setHoveredTaskId] = useState<string | null>(null);
  const [savingProgress, setSavingProgress] = useState(false);

  const timelineScrollRef = useRef<HTMLDivElement | null>(null);

  const cpmMap = useMemo(() => computeCriticalPath(tasks), [tasks]);

  const conflictTaskIds = useMemo(() => {
    const s = new Set<string>();
    for (const c of conflicts) {
      s.add(c.lockedTaskId);
      s.add(c.predecessorTaskId);
    }
    return s;
  }, [conflicts]);

  const previewMap = useMemo(() => {
    const m = new Map<string, ScheduleImpactPreview['affectedTasks'][number]>();
    if (preview) {
      for (const item of preview.affectedTasks) m.set(item.taskId, item);
    }
    return m;
  }, [preview]);

  const filteredTasks = useMemo(() => {
    return tasks.filter((t) => {
      if (filterMode === 'critical') return Boolean(cpmMap.get(t.id)?.isCritical);
      if (filterMode === 'delayed') return t.status === 'overdue' || conflictTaskIds.has(t.id);
      if (filterMode === 'locked') return Boolean(t.lockType && t.lockType !== 'none');
      return true;
    });
  }, [tasks, filterMode, cpmMap, conflictTaskIds]);

  // Compute timeline date window (with generous padding)
  const { startIso, totalDays, daysList, monthSpans, todayIndex } = useMemo(() => {
    const isoDates: string[] = [];
    for (const t of tasks) {
      isoDates.push(t.startDate.slice(0, 10), t.endDate.slice(0, 10));
      if (t.baselineStartDate) isoDates.push(t.baselineStartDate.slice(0, 10));
      if (t.baselineEndDate) isoDates.push(t.baselineEndDate.slice(0, 10));
    }
    if (preview) {
      for (const a of preview.affectedTasks) {
        isoDates.push(a.afterStart.slice(0, 10), a.afterEnd.slice(0, 10));
      }
    }

    const fallbackToday = formatISODate(new Date());
    let minDate = isoDates.length > 0 ? parseISODate(isoDates.sort()[0]) : parseISODate(fallbackToday);
    let maxDate =
      isoDates.length > 0
        ? parseISODate(isoDates[isoDates.length - 1])
        : new Date(minDate.getTime() + 28 * 86400000);

    minDate = new Date(minDate.getTime() - 3 * 86400000);
    maxDate = new Date(maxDate.getTime() + 6 * 86400000);

    const span = Math.max(21, diffCalendarDays(formatISODate(minDate), formatISODate(maxDate)) + 1);
    const sIso = formatISODate(minDate);

    const list: Array<{
      index: number;
      iso: string;
      jYear: number;
      jMonth: number;
      jDay: number;
      weekdayIdx: number;
      isFriday: boolean;
      isMonthStart: boolean;
    }> = [];

    const months: Array<{ key: string; label: string; startIdx: number; spanDays: number }> = [];

    for (let i = 0; i < span; i++) {
      const dt = new Date(minDate.getTime() + i * 86400000);
      const iso = formatISODate(dt);
      const [jy, jm, jd] = gregorianToJalali(
        dt.getUTCFullYear(),
        dt.getUTCMonth() + 1,
        dt.getUTCDate()
      );
      const weekdayIdx = dt.getUTCDay();
      const isFriday = weekdayIdx === 5;
      const monthKey = `${jy}-${jm}`;
      const prevMonth = months[months.length - 1];
      if (!prevMonth || prevMonth.key !== monthKey) {
        months.push({
          key: monthKey,
          label: `${JALALI_MONTHS[jm - 1] ?? ''} ${toPersianDigits(jy)}`,
          startIdx: i,
          spanDays: 1,
        });
      } else {
        prevMonth.spanDays += 1;
      }
      list.push({
        index: i,
        iso,
        jYear: jy,
        jMonth: jm,
        jDay: jd,
        weekdayIdx,
        isFriday,
        isMonthStart: jd === 1,
      });
    }

    const rawTodayIdx = diffCalendarDays(sIso, fallbackToday);
    const resolvedTodayIdx =
      rawTodayIdx >= 0 && rawTodayIdx < span ? rawTodayIdx : Math.min(Math.floor(span * 0.28), span - 1);

    return {
      startIso: sIso,
      totalDays: span,
      daysList: list,
      monthSpans: months,
      todayIndex: resolvedTodayIdx,
    };
  }, [tasks, preview]);

  const dayWidth = DAY_WIDTH_PX[zoom];
  const timelineWidth = totalDays * dayWidth;

  // Build flat ordered rows (phases + tasks) with exact pixel Y offsets for zero-drift SVG arrow alignment
  const { rows, totalBodyHeight, taskRowById } = useMemo(() => {
    const out: RenderRow[] = [];
    const byId = new Map<string, RenderRow>();
    let yCursor = 0;

    const groups =
      phases.length > 0
        ? [...phases]
            .sort((a, b) => a.order - b.order)
            .map((ph, idx) => ({
              id: ph.id,
              wbs: toPersianDigits(idx + 1),
              title: ph.title,
              items: filteredTasks.filter((t) => t.phaseId === ph.id),
            }))
            .filter((g) => g.items.length > 0)
        : [
            {
              id: 'all',
              wbs: '۱',
              title: 'فعالیت‌های برنامه‌ریزی‌شده',
              items: filteredTasks,
            },
          ];

    for (const g of groups) {
      const pStart = g.items.reduce(
        (m, t) => (t.startDate < m ? t.startDate : m),
        g.items[0]?.startDate || startIso
      );
      const pEnd = g.items.reduce(
        (m, t) => (t.endDate > m ? t.endDate : m),
        g.items[0]?.endDate || startIso
      );
      const avgProg =
        g.items.length > 0
          ? Math.round(g.items.reduce((s, t) => s + t.progress, 0) / g.items.length)
          : 0;

      out.push({
        kind: 'phase',
        id: `phase_${g.id}`,
        phaseId: g.id,
        wbs: g.wbs,
        title: g.title,
        top: yCursor,
        height: PHASE_HEIGHT,
        phaseStart: pStart,
        phaseEnd: pEnd,
        phaseProgress: avgProg,
        taskCount: g.items.length,
      });
      yCursor += PHASE_HEIGHT;

      if (!collapsedPhases[g.id]) {
        g.items.forEach((task, tIdx) => {
          const r: RenderRow = {
            kind: 'task',
            id: task.id,
            phaseId: g.id,
            wbs: `${g.wbs}.${toPersianDigits(tIdx + 1)}`,
            title: task.title,
            top: yCursor,
            height: ROW_HEIGHT,
            task,
          };
          out.push(r);
          byId.set(task.id, r);
          yCursor += ROW_HEIGHT;
        });
      }
    }

    return { rows: out, totalBodyHeight: Math.max(ROW_HEIGHT * 2, yCursor), taskRowById: byId };
  }, [phases, filteredTasks, collapsedPhases, startIso]);

  const dateToX = (iso: string) => {
    const idx = diffCalendarDays(startIso, iso.slice(0, 10));
    return Math.max(0, Math.min(totalDays, idx)) * dayWidth;
  };

  const spanToWidth = (sIso: string, eIso: string) => {
    const s = diffCalendarDays(startIso, sIso.slice(0, 10));
    const e = diffCalendarDays(startIso, eIso.slice(0, 10));
    return Math.max(dayWidth * 0.85, (Math.max(0, e - s) + 1) * dayWidth);
  };

  // Compute crisp orthogonal SVG dependency paths (Finish-to-Start)
  const dependencyPaths = useMemo(() => {
    if (!showDependencies) return [];
    const paths: Array<{
      id: string;
      d: string;
      fromId: string;
      toId: string;
      isCriticalEdge: boolean;
      isHighlighted: boolean;
    }> = [];

    for (const row of rows) {
      if (row.kind !== 'task' || !row.task) continue;
      const succ = row.task;
      const toX = dateToX(succ.startDate);
      const toY = row.top + ROW_HEIGHT / 2;

      for (const depId of succ.dependencyIds) {
        const predRow = taskRowById.get(depId);
        if (!predRow || !predRow.task) continue;
        const pred = predRow.task;
        const fromX = dateToX(pred.startDate) + spanToWidth(pred.startDate, pred.endDate);
        const fromY = predRow.top + ROW_HEIGHT / 2;

        const stub = 10;
        let d: string;
        if (toX >= fromX + stub + 4) {
          const midX = fromX + Math.min(18, (toX - fromX) / 2);
          d = `M ${fromX} ${fromY} H ${midX} V ${toY} H ${toX - 3}`;
        } else {
          // Clean step-around elbow when successor starts close to or before predecessor end (e.g., locked date conflict)
          const midY = fromY < toY ? fromY + ROW_HEIGHT / 2 : fromY - ROW_HEIGHT / 2;
          d = `M ${fromX} ${fromY} H ${fromX + stub} V ${midY} H ${Math.max(4, toX - 12)} V ${toY} H ${toX - 3}`;
        }

        const isCrit = Boolean(cpmMap.get(pred.id)?.isCritical && cpmMap.get(succ.id)?.isCritical);
        const isHi =
          hoveredTaskId === pred.id ||
          hoveredTaskId === succ.id ||
          selectedTaskId === pred.id ||
          selectedTaskId === succ.id;

        paths.push({
          id: `${pred.id}->${succ.id}`,
          d,
          fromId: pred.id,
          toId: succ.id,
          isCriticalEdge: isCrit,
          isHighlighted: isHi,
        });
      }
    }
    return paths;
  }, [
    showDependencies,
    rows,
    taskRowById,
    cpmMap,
    hoveredTaskId,
    selectedTaskId,
    startIso,
    totalDays,
    dayWidth,
  ]);

  const scrollToToday = () => {
    const el = timelineScrollRef.current;
    if (!el) return;
    const targetX = Math.max(0, todayIndex * dayWidth - el.clientWidth * 0.3);
    el.scrollTo({ left: targetX, behavior: 'smooth' });
  };

  const criticalCount = useMemo(
    () => tasks.filter((t) => cpmMap.get(t.id)?.isCritical).length,
    [tasks, cpmMap]
  );

  const selectedTask = useMemo(
    () => tasks.find((t) => t.id === selectedTaskId) ?? null,
    [tasks, selectedTaskId]
  );

  const getAssigneeName = (assigneeId: string | null | undefined) => {
    if (!assigneeId) return 'بدون مسئول';
    return usersMap?.get(assigneeId) || users.find((u) => u.id === assigneeId)?.fullName || 'بدون مسئول';
  };

  const getAssigneeInitials = (assigneeId: string | null | undefined) => {
    const u = users.find((x) => x.id === assigneeId);
    return u?.avatarInitials || '؟';
  };

  return (
    <div
      data-testid="pro-gantt-chart"
      className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col"
    >
      {/* Top Primavera / Linear Toolbar */}
      <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/80 flex flex-wrap items-center justify-between gap-3">
        {/* Right side: Zoom + Filters */}
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Zoom Scale Switcher */}
          <div
            role="group"
            aria-label="مقیاس زمانی گانت"
            className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-xs"
          >
            {(
              [
                { id: 'day', label: 'روزانه' },
                { id: 'week', label: 'هفتگی' },
                { id: 'month', label: 'ماهانه' },
              ] as const
            ).map((z) => (
              <button
                key={z.id}
                type="button"
                onClick={() => setZoom(z.id)}
                className={`px-2.5 py-1 rounded-md font-semibold transition-colors ${
                  zoom === z.id
                    ? 'bg-[#0F2537] text-white'
                    : 'text-slate-600 hover:text-[#0F2537] hover:bg-slate-100'
                }`}
              >
                {z.label}
              </button>
            ))}
          </div>

          {/* Filter Tabs */}
          <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white p-0.5 text-xs">
            {(
              [
                { id: 'all', label: `همه (${toPersianDigits(tasks.length)})` },
                { id: 'critical', label: `بحرانی (${toPersianDigits(criticalCount)})` },
                { id: 'delayed', label: 'تأخیر / تداخل' },
                { id: 'locked', label: 'قفل‌شده' },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilterMode(f.id)}
                className={`px-2.5 py-1 rounded-md font-medium transition-colors whitespace-nowrap ${
                  filterMode === f.id
                    ? 'bg-[#E6F6F3] text-[#0B5D56] font-semibold'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {/* Left side: Toggles & Today Jump */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => setHighlightCritical((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border font-medium transition-colors ${
              highlightCritical
                ? 'border-rose-300 bg-rose-50 text-rose-800'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            }`}
          >
            <Flame className="w-3.5 h-3.5" />
            <span>مسیر بحرانی (CPM)</span>
          </button>

          <button
            type="button"
            onClick={() => setShowDependencies((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border font-medium transition-colors ${
              showDependencies
                ? 'border-[#99DDD6] bg-[#E6F6F3] text-[#0B5D56]'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            }`}
          >
            <GitBranch className="w-3.5 h-3.5" />
            <span>روابط پیش‌نیازی</span>
          </button>

          <button
            type="button"
            onClick={scrollToToday}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 font-medium"
          >
            <Crosshair className="w-3.5 h-3.5 text-[#0E7C7B]" />
            <span>رفتن به امروز</span>
          </button>
        </div>
      </div>

      {/* Conflict Alert Strip (if any locked-date conflicts exist) */}
      {conflicts.length > 0 && (
        <div className="px-4 py-2.5 bg-rose-50 border-b border-rose-200 space-y-1.5">
          {conflicts.map((c) => (
            <div
              key={`${c.lockedTaskId}-${c.predecessorTaskId}`}
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-rose-900"
            >
              <div className="flex items-start gap-2">
                <Lock className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <div>
                  <span className="font-bold">
                    {c.severity === 'conflict' ? 'تداخل قید زمانی: ' : 'هشدار مهلت: '}
                  </span>
                  <span>{c.message}</span>
                </div>
              </div>
              <Link
                href={
                  tasks.find((t) => t.id === c.lockedTaskId)?.projectId
                    ? `/projects/${tasks.find((t) => t.id === c.lockedTaskId)!.projectId}/tasks/${c.lockedTaskId}/delay`
                    : '/delay'
                }
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-rose-300 text-rose-800 hover:bg-rose-100 font-semibold shrink-0"
              >
                <ClockAlert className="w-3.5 h-3.5" />
                <span>بررسی علت تأخیر</span>
              </Link>
            </div>
          ))}
        </div>
      )}

      {/* Main Split-Pane Gantt Canvas (WBS Table on RTL Start + Synchronized Scrollable Timeline) */}
      <div className="flex min-w-0 relative overflow-hidden">
        {/* RIGHT PANE (RTL start): Fixed WBS / Activity Tree */}
        <div className="w-[265px] sm:w-[305px] shrink-0 border-l border-slate-200 bg-white z-10 flex flex-col">
          {/* 2-Tier Matching Header (56px exact height to match Timeline Header!) */}
          <div className="h-[56px] border-b border-slate-200 bg-slate-50 px-3 flex items-end pb-2 text-[11px] font-bold text-slate-600">
            <div className="flex-1 min-w-0">ساختار شکست (WBS) و فعالیت</div>
            <div className="w-12 text-center shrink-0">مدت</div>
            <div className="w-12 text-center shrink-0">پیشرفت</div>
          </div>

          {/* WBS Rows */}
          <div className="relative" style={{ height: totalBodyHeight }}>
            {rows.map((row) => {
              if (row.kind === 'phase') {
                const isCollapsed = Boolean(collapsedPhases[row.phaseId]);
                return (
                  <button
                    key={row.id}
                    type="button"
                    onClick={() =>
                      setCollapsedPhases((prev) => ({
                        ...prev,
                        [row.phaseId]: !prev[row.phaseId],
                      }))
                    }
                    style={{ top: row.top, height: row.height }}
                    className="absolute inset-x-0 px-3 bg-slate-50/95 border-b border-slate-200 flex items-center justify-between gap-2 text-right hover:bg-slate-100 transition-colors"
                  >
                    <span className="flex items-center gap-1.5 min-w-0">
                      {isCollapsed ? (
                        <ChevronLeft className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                      )}
                      <span className="text-[11px] font-mono text-slate-500 tabular-nums">{row.wbs}</span>
                      <span className="text-xs font-bold text-[#0F2537] truncate">{row.title}</span>
                    </span>
                    <span className="text-[11px] text-slate-500 tabular-nums shrink-0">
                      {toPersianDigits(row.phaseProgress ?? 0)}٪
                    </span>
                  </button>
                );
              }

              const task = row.task!;
              const cpm = cpmMap.get(task.id);
              const isCrit = highlightCritical && Boolean(cpm?.isCritical);
              const isLocked = Boolean(task.lockType && task.lockType !== 'none');
              const hasConflict = conflictTaskIds.has(task.id);
              const isSelected = selectedTaskId === task.id;

              return (
                <div
                  key={row.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => setSelectedTaskId((prev) => (prev === task.id ? null : task.id))}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedTaskId((prev) => (prev === task.id ? null : task.id));
                    }
                  }}
                  onMouseEnter={() => setHoveredTaskId(task.id)}
                  onMouseLeave={() => setHoveredTaskId(null)}
                  style={{ top: row.top, height: row.height }}
                  className={`absolute inset-x-0 px-3 border-b border-slate-100 flex items-center gap-2 cursor-pointer transition-colors ${
                    isSelected
                      ? 'bg-[#E6F6F3]/80'
                      : hasConflict
                        ? 'bg-rose-50/50 hover:bg-rose-50'
                        : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-[10px] font-mono text-slate-400 tabular-nums shrink-0">
                        {row.wbs}
                      </span>
                      <span
                        className={`text-xs font-semibold truncate ${
                          hasConflict ? 'text-rose-800' : 'text-[#0F2537]'
                        }`}
                      >
                        {task.title}
                      </span>
                      {isLocked && (
                        <Lock className="w-3 h-3 text-amber-600 shrink-0" />
                      )}
                      {isCrit && !hasConflict && (
                        <Flame className="w-3 h-3 text-rose-500 shrink-0" />
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 text-[10px] text-slate-500 mt-0.5 truncate">
                      {projectNamesById && projectNamesById[task.projectId] && (
                        <span className="text-[#0E7C7B] font-medium">
                          {projectNamesById[task.projectId]} ·
                        </span>
                      )}
                      <span className="truncate">{getAssigneeName(task.assigneeId)}</span>
                      <span>·</span>
                      <span className="tabular-nums shrink-0">
                        {formatJalaliShort(task.startDate)}
                      </span>
                    </div>
                  </div>
                  <div className="w-12 text-center text-[11px] text-slate-600 tabular-nums shrink-0">
                    {toPersianDigits(task.durationDays)} ر
                  </div>
                  <div className="w-12 text-center shrink-0">
                    <span
                      className={`text-[11px] font-bold tabular-nums ${
                        task.progress >= 100
                          ? 'text-emerald-700'
                          : isCrit
                            ? 'text-rose-700'
                            : 'text-[#0F2537]'
                      }`}
                    >
                      {toPersianDigits(task.progress)}٪
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* LEFT PANE (RTL end): Horizontally Scrollable Primavera Timeline Canvas (Chronological Left-to-Right) */}
        <div
          ref={timelineScrollRef}
          dir="ltr"
          className="flex-1 min-w-0 overflow-x-auto bg-white"
        >
          <div style={{ width: timelineWidth }} className="relative select-none">
            {/* 2-Tier Jalali Calendar Header (exact 56px height) */}
            <div className="h-[56px] border-b border-slate-200 bg-slate-50 sticky top-0 z-10 flex flex-col">
              {/* Tier 1: Jalali Month Spans */}
              <div className="h-[26px] border-b border-slate-200/80 relative flex">
                {monthSpans.map((m) => (
                  <div
                    key={m.key}
                    style={{ width: m.spanDays * dayWidth }}
                    className="h-full border-r border-slate-300/80 px-2 flex items-center justify-start text-[11px] font-bold text-[#0F2537] whitespace-nowrap"
                  >
                    <span dir="rtl" className="sticky left-2.5 bg-slate-50/95 px-1">
                      {m.label}
                    </span>
                  </div>
                ))}
              </div>

              {/* Tier 2: Days / Week Ticks */}
              <div className="h-[30px] relative flex">
                {daysList.map((d) => {
                  const showLabel =
                    zoom === 'day'
                      ? true
                      : zoom === 'week'
                        ? d.weekdayIdx === 6 || d.index === 0 || d.isMonthStart
                        : d.jDay === 1 || d.jDay === 10 || d.jDay === 20;

                  return (
                    <div
                      key={d.iso}
                      style={{ width: dayWidth }}
                      className={`h-full border-r border-slate-200/70 flex flex-col items-center justify-center leading-none ${
                        d.isFriday ? 'bg-slate-200/60 text-rose-700' : 'text-slate-600'
                      }`}
                    >
                      {showLabel && (
                        <>
                          <span className="text-[10px] font-semibold tabular-nums">
                            {toPersianDigits(d.jDay)}
                          </span>
                          {zoom === 'day' && (
                            <span className="text-[9px] text-slate-400 mt-0.5">
                              {WEEKDAY_SHORT[d.weekdayIdx]}
                            </span>
                          )}
                        </>
                      )}
                    </div>
                  );
                })}

                {/* Today Pill Marker in Header */}
                <div
                  style={{ left: todayIndex * dayWidth + dayWidth / 2 }}
                  className="absolute -bottom-0.5 -translate-x-1/2 z-20 pointer-events-none"
                >
                  <span className="px-1.5 py-0.5 rounded bg-amber-500 text-white text-[9px] font-bold whitespace-nowrap shadow-xs">
                    امروز
                  </span>
                </div>
              </div>
            </div>

            {/* Timeline Grid & Bars Body */}
            <div className="relative" style={{ height: totalBodyHeight }}>
              {/* Background Vertical Day/Friday Columns */}
              <div className="absolute inset-0 flex pointer-events-none">
                {daysList.map((d) => (
                  <div
                    key={d.iso}
                    style={{ width: dayWidth }}
                    className={`h-full border-r ${
                      d.isMonthStart
                        ? 'border-slate-300/90'
                        : zoom === 'month' && d.jDay % 5 !== 0
                          ? 'border-transparent'
                          : 'border-slate-100'
                    } ${d.isFriday ? 'bg-slate-100/75' : ''}`}
                  />
                ))}
              </div>

              {/* Vertical Today Reference Line */}
              <div
                style={{ left: todayIndex * dayWidth + dayWidth / 2 }}
                className="absolute top-0 bottom-0 w-[1.5px] bg-amber-500/80 z-20 pointer-events-none"
              />

              {/* Horizontal Row Separators & Phase/Task Bars */}
              {rows.map((row) => {
                if (row.kind === 'phase') {
                  const pLeft = dateToX(row.phaseStart || startIso);
                  const pWidth = spanToWidth(row.phaseStart || startIso, row.phaseEnd || startIso);
                  return (
                    <div
                      key={row.id}
                      style={{ top: row.top, height: row.height }}
                      className="absolute inset-x-0 bg-slate-50/70 border-b border-slate-200"
                    >
                      {/* Primavera Phase Summary Bracket Bar */}
                      <div
                        style={{ left: pLeft, width: pWidth }}
                        className="absolute top-[13px] h-[9px] bg-[#0F2537]/85 rounded-t-sm"
                      >
                        <div
                          style={{ width: `${Math.min(100, row.phaseProgress ?? 0)}%` }}
                          className="h-full bg-[#0E7C7B] rounded-t-sm"
                        />
                        <span className="absolute -bottom-[5px] left-0 w-0 h-0 border-l-[5px] border-l-[#0F2537] border-b-[5px] border-b-transparent" />
                        <span className="absolute -bottom-[5px] right-0 w-0 h-0 border-r-[5px] border-r-[#0F2537] border-b-[5px] border-b-transparent" />
                      </div>
                    </div>
                  );
                }

                const task = row.task!;
                const cpm = cpmMap.get(task.id);
                const isCrit = highlightCritical && Boolean(cpm?.isCritical);
                const hasConflict = conflictTaskIds.has(task.id);
                const isLocked = Boolean(task.lockType && task.lockType !== 'none');
                const diff = previewMap.get(task.id);
                const isSelected = selectedTaskId === task.id;
                const isHovered = hoveredTaskId === task.id;

                const barLeft = dateToX(task.startDate);
                const barWidth = spanToWidth(task.startDate, task.endDate);

                const baseTrackBg =
                  hasConflict || task.status === 'overdue'
                    ? 'bg-rose-900/90 border-rose-700'
                    : isCrit
                      ? 'bg-rose-800/90 border-rose-700'
                      : task.status === 'completed'
                        ? 'bg-emerald-800 border-emerald-700'
                        : 'bg-[#16384F] border-[#0F2537]';

                const fillBg =
                  hasConflict || task.status === 'overdue'
                    ? 'bg-rose-500'
                    : isCrit
                      ? 'bg-rose-500'
                      : task.status === 'completed'
                        ? 'bg-emerald-500'
                        : 'bg-[#0E7C7B]';

                return (
                  <div
                    key={row.id}
                    style={{ top: row.top, height: row.height }}
                    onMouseEnter={() => setHoveredTaskId(task.id)}
                    onMouseLeave={() => setHoveredTaskId(null)}
                    className={`absolute inset-x-0 border-b border-slate-100 transition-colors ${
                      isSelected ? 'bg-[#E6F6F3]/40' : isHovered ? 'bg-slate-50/80' : ''
                    }`}
                  >
                    {/* Baseline Ghost Bar underneath */}
                    {showBaseline && task.baselineStartDate && task.baselineEndDate && (
                      <div
                        style={{
                          left: dateToX(task.baselineStartDate),
                          width: spanToWidth(task.baselineStartDate, task.baselineEndDate),
                        }}
                        title={`خط مبنا: ${formatJalaliShort(task.baselineStartDate)} تا ${formatJalaliShort(task.baselineEndDate)}`}
                        className="absolute bottom-[4px] h-[5px] rounded-xs bg-slate-300/90"
                      />
                    )}

                    {/* Main Interactive Task Bar */}
                    <button
                      type="button"
                      onClick={() => setSelectedTaskId((prev) => (prev === task.id ? null : task.id))}
                      style={{ left: barLeft, width: barWidth }}
                      title={`${task.title} · ${formatJalaliShort(task.startDate)} تا ${formatJalaliShort(task.endDate)} · پیشرفت ${toPersianDigits(task.progress)}٪${cpm ? ` · شناوری کل: ${toPersianDigits(cpm.totalFloatDays)} روز` : ''}`}
                      className={`absolute top-[7px] h-[24px] rounded-md border overflow-hidden shadow-xs transition-all text-left group ${baseTrackBg} ${
                        isSelected ? 'ring-2 ring-[#0F2537] ring-offset-1 z-20' : 'z-10'
                      }`}
                    >
                      {/* Inner Progress Fill */}
                      <div
                        style={{ width: `${Math.max(0, Math.min(100, task.progress))}%` }}
                        className={`h-full transition-all ${fillBg}`}
                      />
                      {/* Bar Caption (high contrast white on solid dark track + bright progress fill) */}
                      <div
                        dir="rtl"
                        className="absolute inset-0 px-2 flex items-center justify-between gap-1 text-[10px] font-bold text-white pointer-events-none"
                      >
                        <span className="truncate">
                          {barWidth >= 82 ? task.title : `${toPersianDigits(task.progress)}٪`}
                        </span>
                        {isLocked && (
                          <Lock className="w-3 h-3 shrink-0 text-amber-300" />
                        )}
                      </div>
                    </button>

                    {/* Right-side Assignee Initials & Progress Caption outside narrow bars */}
                    <div
                      style={{ left: barLeft + barWidth + 8 }}
                      dir="rtl"
                      className="absolute top-[11px] flex items-center gap-1.5 text-[10px] text-slate-600 whitespace-nowrap pointer-events-none"
                    >
                      <span className="w-4 h-4 rounded-full bg-slate-200 text-[#0F2537] text-[9px] font-bold inline-flex items-center justify-center">
                        {getAssigneeInitials(task.assigneeId)}
                      </span>
                      <span className="tabular-nums font-semibold">{toPersianDigits(task.progress)}٪</span>
                      {cpm && cpm.isCritical && highlightCritical && (
                        <span className="text-rose-600 font-semibold">بحرانی</span>
                      )}
                    </div>

                    {/* Proposed Decision Preview Overlay Bar */}
                    {diff && (
                      <div
                        style={{
                          left: dateToX(diff.afterStart),
                          width: spanToWidth(diff.afterStart, diff.afterEnd),
                        }}
                        dir="rtl"
                        className="absolute bottom-[2px] h-[14px] rounded-xs border border-dashed border-amber-600 bg-amber-100/95 text-amber-950 text-[9px] font-bold px-1.5 flex items-center z-20 whitespace-nowrap overflow-hidden"
                      >
                        پیشنهادی ({diff.deltaDays > 0 ? `+${toPersianDigits(diff.deltaDays)}` : toPersianDigits(diff.deltaDays)} روز)
                      </div>
                    )}
                  </div>
                );
              })}

              {/* SVG Orthogonal Dependency Arrows Overlay */}
              {showDependencies && dependencyPaths.length > 0 && (
                <svg
                  width={timelineWidth}
                  height={totalBodyHeight}
                  className="absolute inset-0 pointer-events-none z-15"
                >
                  <defs>
                    <marker
                      id="gantt-arrow-default"
                      markerWidth="6"
                      markerHeight="6"
                      refX="5"
                      refY="3"
                      orient="auto"
                    >
                      <path d="M 0 0 L 6 3 L 0 6 z" fill="#64748B" />
                    </marker>
                    <marker
                      id="gantt-arrow-critical"
                      markerWidth="6"
                      markerHeight="6"
                      refX="5"
                      refY="3"
                      orient="auto"
                    >
                      <path d="M 0 0 L 6 3 L 0 6 z" fill="#E11D48" />
                    </marker>
                    <marker
                      id="gantt-arrow-active"
                      markerWidth="6"
                      markerHeight="6"
                      refX="5"
                      refY="3"
                      orient="auto"
                    >
                      <path d="M 0 0 L 6 3 L 0 6 z" fill="#0E7C7B" />
                    </marker>
                  </defs>
                  {dependencyPaths.map((p) => {
                    const stroke = p.isHighlighted
                      ? '#0E7C7B'
                      : p.isCriticalEdge && highlightCritical
                        ? '#E11D48'
                        : '#94A3B8';
                    const marker = p.isHighlighted
                      ? 'url(#gantt-arrow-active)'
                      : p.isCriticalEdge && highlightCritical
                        ? 'url(#gantt-arrow-critical)'
                        : 'url(#gantt-arrow-default)';
                    return (
                      <path
                        key={p.id}
                        d={p.d}
                        fill="none"
                        stroke={stroke}
                        strokeWidth={p.isHighlighted ? 2 : p.isCriticalEdge && highlightCritical ? 1.6 : 1.2}
                        markerEnd={marker}
                      />
                    );
                  })}
                </svg>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Interactive Quick Task Inspector Drawer */}
      {selectedTask && (
        <div
          data-testid="gantt-task-inspector"
          className="border-t border-slate-200 bg-slate-50 px-4 py-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 text-xs"
        >
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <SlidersHorizontal className="w-4 h-4 text-[#0E7C7B] shrink-0" />
              <span className="font-bold text-sm text-[#0F2537]">{selectedTask.title}</span>
              {cpmMap.get(selectedTask.id)?.isCritical && (
                <span className="text-[11px] font-bold text-rose-700">· روی مسیر بحرانی (شناوری ۰)</span>
              )}
              {selectedTask.lockType && selectedTask.lockType !== 'none' && (
                <span className="text-[11px] font-bold text-amber-800">
                  · {selectedTask.lockType === 'start' ? 'تاریخ شروع قفل‌شده' : 'تاریخ پایان قفل‌شده'}
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-3 text-slate-600 tabular-nums">
              <span>مسئول: <strong className="text-[#0F2537]">{getAssigneeName(selectedTask.assigneeId)}</strong></span>
              <span>·</span>
              <span>
                بازه: <strong className="text-[#0F2537]">{formatJalaliShort(selectedTask.startDate)}</strong> تا{' '}
                <strong className="text-[#0F2537]">{formatJalaliShort(selectedTask.endDate)}</strong>
              </span>
              <span>·</span>
              <span>مدت: <strong className="text-[#0F2537]">{toPersianDigits(selectedTask.durationDays)} روز کاری</strong></span>
              <span>·</span>
              <span>
                شناوری کل:{' '}
                <strong className="text-[#0F2537]">
                  {toPersianDigits(cpmMap.get(selectedTask.id)?.totalFloatDays ?? 0)} روز
                </strong>
              </span>
              <span>·</span>
              <span>
                پیش‌نیازها: <strong className="text-[#0F2537]">{toPersianDigits(selectedTask.dependencyIds.length)} مورد</strong>
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            {onUpdateTaskProgress && (
              <div className="flex items-center gap-2 bg-white border border-slate-200 rounded-lg px-3 py-1.5">
                <span className="text-slate-600 font-medium">پیشرفت سریع:</span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  disabled={savingProgress}
                  defaultValue={selectedTask.progress}
                  key={selectedTask.id}
                  onMouseUp={async (e) => {
                    const val = Number((e.target as HTMLInputElement).value);
                    if (val === selectedTask.progress) return;
                    setSavingProgress(true);
                    try {
                      await onUpdateTaskProgress(selectedTask.id, val);
                    } finally {
                      setSavingProgress(false);
                    }
                  }}
                  onTouchEnd={async (e) => {
                    const val = Number((e.target as HTMLInputElement).value);
                    if (val === selectedTask.progress) return;
                    setSavingProgress(true);
                    try {
                      await onUpdateTaskProgress(selectedTask.id, val);
                    } finally {
                      setSavingProgress(false);
                    }
                  }}
                  className="w-24 accent-[#0E7C7B]"
                />
                <span className="font-bold text-[#0F2537] tabular-nums w-8 text-left">
                  {toPersianDigits(selectedTask.progress)}٪
                </span>
              </div>
            )}

            <Link
              href={`/projects/${selectedTask.projectId}/tasks/${selectedTask.id}`}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0E7C7B] text-white font-semibold hover:bg-[#0A6261]"
            >
              <span>صفحه فعالیت</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </Link>

            <Link
              href={`/projects/${selectedTask.projectId}/tasks/${selectedTask.id}/delay`}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 font-semibold"
            >
              <ClockAlert className="w-3.5 h-3.5 text-amber-600" />
              <span>تحلیل تأخیر</span>
            </Link>

            <button
              type="button"
              onClick={() => setSelectedTaskId(null)}
              aria-label="بستن جزئیات فعالیت"
              className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Clean Footer Legend */}
      <div className="px-4 py-2 border-t border-slate-200 bg-white flex flex-wrap items-center justify-between gap-3 text-[11px] text-slate-500">
        <div className="flex flex-wrap items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3.5 h-2 rounded-xs bg-[#0E7C7B] inline-block" />
            برنامه جاری
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3.5 h-2 rounded-xs bg-rose-500 inline-block" />
            مسیر بحرانی / تداخل
          </span>
          {showBaseline && (
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3.5 h-1.5 rounded-xs bg-slate-300 inline-block" />
              خط مبنا (Baseline)
            </span>
          )}
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-xs bg-slate-200/80 border border-slate-300 inline-block" />
            تعطیلات جمعه
          </span>
        </div>
        <span>برای مشاهده شناوری و ویرایش سریع روی هر نوار کلیک کنید</span>
      </div>
    </div>
  );
}
