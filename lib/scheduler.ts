import type {
  ScheduleChangeSpec,
  ScheduleConflict,
  ScheduleImpactPreview,
  ScheduleTaskDiff,
  Task,
} from './types';
import {
  addWorkdays,
  diffWorkdays,
  formatJalaliShort,
  getTodayISODate,
  nextWorkday,
  toPersianDigits,
} from './jalali';

export interface ScheduleValidationResult {
  ok: boolean;
  cycleTaskIds?: string[];
  error?: string;
}

export function detectDependencyCycle(tasks: Task[]): ScheduleValidationResult {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const state = new Map<string, number>(); // 0=unvisited, 1=visiting, 2=visited
  const stack: string[] = [];

  function dfs(id: string): string[] | null {
    state.set(id, 1);
    stack.push(id);
    const task = byId.get(id);
    if (task) {
      for (const depId of task.dependencyIds) {
        if (!byId.has(depId)) continue;
        const st = state.get(depId) ?? 0;
        if (st === 1) {
          const idx = stack.indexOf(depId);
          return stack.slice(idx).concat(depId);
        }
        if (st === 0) {
          const found = dfs(depId);
          if (found) return found;
        }
      }
    }
    stack.pop();
    state.set(id, 2);
    return null;
  }

  for (const t of tasks) {
    if ((state.get(t.id) ?? 0) === 0) {
      const cycle = dfs(t.id);
      if (cycle) {
        return {
          ok: false,
          cycleTaskIds: cycle,
          error: 'وابستگی حلقوی بین کارها شناسایی شد و ثبت آن مجاز نیست.',
        };
      }
    }
  }
  return { ok: true };
}

function parseDateTimeToMs(isoDate: string, timeHHMM: string): number {
  const cleanDate = isoDate.slice(0, 10);
  const cleanTime = /^\d{2}:\d{2}$/.test(timeHHMM) ? timeHHMM : '08:00';
  return Date.parse(`${cleanDate}T${cleanTime}:00Z`);
}

function extractDatePart(isoDateTime: string): string {
  return isoDateTime.slice(0, 10);
}

function extractTimePart(isoDateTime: string, fallback: string): string {
  const m = isoDateTime.match(/T(\d{2}:\d{2})/);
  return m ? m[1] : fallback;
}

/**
 * Evaluates locked start/finish constraints against predecessor forecast finishes.
 * Preserves locked dates without shifting them, calculates latest feasible deadline
 * for prerequisites, and creates conflict / early_warning entries.
 */
export function evaluateLockedDateConflicts(tasks: Task[]): ScheduleConflict[] {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const conflicts: ScheduleConflict[] = [];

  // Build downstream adjacency so we know all affected tasks
  const successors = new Map<string, string[]>();
  for (const t of tasks) {
    for (const dep of t.dependencyIds) {
      const arr = successors.get(dep) ?? [];
      arr.push(t.id);
      successors.set(dep, arr);
    }
  }

  const collectDownstream = (startId: string): string[] => {
    const visited = new Set<string>([startId]);
    const queue = [startId];
    while (queue.length > 0) {
      const cur = queue.shift()!;
      for (const nxt of successors.get(cur) ?? []) {
        if (!visited.has(nxt)) {
          visited.add(nxt);
          queue.push(nxt);
        }
      }
    }
    return Array.from(visited);
  };

  for (const task of tasks) {
    if (!task.lockType || task.lockType === 'none' || !task.lockedDateTime) continue;

    const lockedDate = extractDatePart(task.lockedDateTime);
    const lockedTime = extractTimePart(
      task.lockedDateTime,
      task.lockType === 'start' ? task.scheduledStartTime || '08:00' : task.scheduledEndTime || '16:00'
    );

    // Latest feasible deadline for direct predecessors:
    // If start is locked at Date T, predecessors must finish <= Date T (same day at lockedTime or earlier workday).
    // If finish is locked at Date T, task must start by addWorkdays(T, -(durationDays - 1)).
    const latestRequiredStartDate =
      task.lockType === 'start'
        ? lockedDate
        : addWorkdays(lockedDate, -(Math.max(1, task.durationDays) - 1));
    const latestFeasibleTime = task.lockType === 'start' ? lockedTime : task.scheduledStartTime || '08:00';
    const latestFeasibleIso = `${latestRequiredStartDate}T${latestFeasibleTime}`;
    const latestFeasibleMs = parseDateTimeToMs(latestRequiredStartDate, latestFeasibleTime);

    for (const depId of task.dependencyIds) {
      const pred = byId.get(depId);
      if (!pred) continue;
      const predEndTime = pred.scheduledEndTime || '16:00';
      const predEndIso = `${pred.endDate}T${predEndTime}`;
      const predEndMs = parseDateTimeToMs(pred.endDate, predEndTime);

      const diffMinutes = Math.round((predEndMs - latestFeasibleMs) / 60000);
      const affectedTaskIds = Array.from(new Set([pred.id, ...collectDownstream(task.id)]));

      if (diffMinutes > 0) {
        const hours = Math.round((diffMinutes / 60) * 10) / 10;
        conflicts.push({
          lockedTaskId: task.id,
          lockedTaskTitle: task.title,
          lockType: task.lockType,
          lockedDateTime: task.lockedDateTime,
          predecessorTaskId: pred.id,
          predecessorTaskTitle: pred.title,
          predecessorForecastEnd: predEndIso,
          latestFeasiblePredecessorDeadline: latestFeasibleIso,
          overlapMinutes: diffMinutes,
          severity: 'conflict',
          affectedTaskIds,
          message: `تداخل با تاریخ قفل‌شده: «${pred.title}» در ${formatJalaliShort(pred.endDate)} ساعت ${toPersianDigits(predEndTime)} به پایان می‌رسد اما «${task.title}» روی ${formatJalaliShort(lockedDate)} ساعت ${toPersianDigits(lockedTime)} قفل شده است (${toPersianDigits(hours)} ساعت تأخیر؛ تاریخ قفل‌شده بدون تغییر حفظ شد).`,
        });
      } else if (diffMinutes >= -120) {
        // Early warning when forecast comes within 2 hours of the latest feasible deadline
        conflicts.push({
          lockedTaskId: task.id,
          lockedTaskTitle: task.title,
          lockType: task.lockType,
          lockedDateTime: task.lockedDateTime,
          predecessorTaskId: pred.id,
          predecessorTaskTitle: pred.title,
          predecessorForecastEnd: predEndIso,
          latestFeasiblePredecessorDeadline: latestFeasibleIso,
          overlapMinutes: diffMinutes,
          severity: 'early_warning',
          affectedTaskIds,
          message: `هشدار زودهنگام: پیش‌بینی پایان «${pred.title}» به آخرین مهلت مجاز پیش‌نیاز (${formatJalaliShort(latestRequiredStartDate)} ساعت ${toPersianDigits(latestFeasibleTime)}) برای «${task.title}» نزدیک شده است.`,
        });
      }
    }
  }

  return conflicts;
}

/**
 * Deterministic forward-pass scheduler that respects Iranian workdays (skips Fridays),
 * preserves baselines, and HOLDS locked start/finish dates without moving them.
 */
export function recalculateProjectSchedule(tasks: Task[]): {
  tasks: Task[];
  conflicts: ScheduleConflict[];
} {
  const cycle = detectDependencyCycle(tasks);
  if (!cycle.ok) {
    throw new Error(cycle.error);
  }

  const cloned = tasks.map((t) => ({
    ...t,
    dependencyIds: [...t.dependencyIds],
    subtasks: t.subtasks.map((s) => ({ ...s })),
  }));
  const byId = new Map(cloned.map((t) => [t.id, t]));

  // Kahn topological sort
  const inDegree = new Map<string, number>();
  const adj = new Map<string, string[]>();
  for (const t of cloned) {
    inDegree.set(t.id, 0);
    adj.set(t.id, []);
  }
  for (const t of cloned) {
    for (const dep of t.dependencyIds) {
      if (!byId.has(dep)) continue;
      adj.get(dep)!.push(t.id);
      inDegree.set(t.id, (inDegree.get(t.id) ?? 0) + 1);
    }
  }

  const queue: string[] = [];
  for (const [id, deg] of inDegree.entries()) {
    if (deg === 0) queue.push(id);
  }
  const order: string[] = [];
  while (queue.length > 0) {
    const id = queue.shift()!;
    order.push(id);
    for (const nxt of adj.get(id) ?? []) {
      const nextDeg = (inDegree.get(nxt) ?? 1) - 1;
      inDegree.set(nxt, nextDeg);
      if (nextDeg === 0) queue.push(nxt);
    }
  }

  for (const id of order) {
    const t = byId.get(id)!;
    const duration = Math.max(1, t.durationDays);

    // If task has an active start or finish lock, HOLD the locked date firmly!
    if (t.lockType === 'start' && t.lockedDateTime) {
      const lockedDate = extractDatePart(t.lockedDateTime);
      t.startDate = lockedDate;
      t.scheduledStartTime = extractTimePart(t.lockedDateTime, t.scheduledStartTime || '08:00');
      t.endDate = addWorkdays(t.startDate, duration - 1);
      continue;
    }

    if (t.lockType === 'finish' && t.lockedDateTime) {
      const lockedDate = extractDatePart(t.lockedDateTime);
      t.endDate = lockedDate;
      t.scheduledEndTime = extractTimePart(t.lockedDateTime, t.scheduledEndTime || '16:00');
      t.startDate = addWorkdays(t.endDate, -(duration - 1));
      continue;
    }

    let earliestStart = nextWorkday(t.startDate);
    for (const depId of t.dependencyIds) {
      const pred = byId.get(depId);
      if (!pred) continue;
      const candidateStart = addWorkdays(pred.endDate, 1);
      if (candidateStart > earliestStart) {
        earliestStart = candidateStart;
      }
    }
    t.startDate = earliestStart;
    t.endDate = addWorkdays(t.startDate, duration - 1);
  }

  const conflicts = evaluateLockedDateConflicts(cloned);
  return { tasks: cloned, conflicts };
}

export function getProjectScheduleEnd(tasks: Task[], fallbackDate?: string): string {
  if (tasks.length === 0) return fallbackDate || getTodayISODate();
  return tasks.reduce((max, t) => (t.endDate > max ? t.endDate : max), tasks[0].endDate);
}

export function previewScheduleChange(params: {
  tasks: Task[];
  scheduleVersion: number;
  spec: ScheduleChangeSpec;
  defaultPhaseId?: string;
  projectId?: string;
}): {
  preview: ScheduleImpactPreview;
  updatedTasks: Task[];
} {
  const { tasks, scheduleVersion, spec, defaultPhaseId } = params;
  const beforeRecalc = recalculateProjectSchedule(tasks);
  const beforeMap = new Map(beforeRecalc.tasks.map((t) => [t.id, t]));
  const projectEndBefore = getProjectScheduleEnd(beforeRecalc.tasks);

  const candidateTasks: Task[] = beforeRecalc.tasks.map((t) => ({
    ...t,
    dependencyIds: [...t.dependencyIds],
    subtasks: t.subtasks.map((s) => ({ ...s })),
  }));

  let createdTaskId: string | undefined;

  if (spec.kind === 'extend_task' && spec.targetTaskId) {
    const target = candidateTasks.find((t) => t.id === spec.targetTaskId);
    if (target) {
      const delta = spec.durationDeltaDays ?? 0;
      target.durationDays = Math.max(1, target.durationDays + delta);
    }
  } else if (spec.kind === 'shift_task' && spec.targetTaskId) {
    const target = candidateTasks.find((t) => t.id === spec.targetTaskId);
    if (target && (!target.lockType || target.lockType === 'none')) {
      target.startDate = addWorkdays(target.startDate, spec.shiftDays ?? 0);
    }
  } else if (spec.kind === 'add_task') {
    const now = new Date().toISOString();
    createdTaskId = `tsk_preview_new`;
    const predIds = spec.newTaskPredecessorIds ?? [];
    let start = tasks[0]?.startDate || getTodayISODate();
    for (const pid of predIds) {
      const pred = candidateTasks.find((t) => t.id === pid);
      if (pred) {
        const afterPred = addWorkdays(pred.endDate, 1);
        if (afterPred > start) start = afterPred;
      }
    }
    const dur = Math.max(1, spec.newTaskDurationDays ?? 2);
    const end = addWorkdays(start, dur - 1);
    candidateTasks.push({
      id: createdTaskId,
      projectId: params.projectId || tasks[0]?.projectId || '',
      phaseId: spec.newTaskPhaseId || defaultPhaseId || tasks[0]?.phaseId || '',
      title: spec.newTaskTitle || 'فعالیت جدید از درخواست تغییر',
      description: 'ایجادشده از طریق تأیید درخواست تغییر',
      discipline: spec.newTaskDiscipline || 'architecture',
      assigneeId: spec.newTaskAssigneeId ?? null,
      priority: 'high',
      status: 'not_started',
      progress: 0,
      startDate: start,
      endDate: end,
      durationDays: dur,
      baselineStartDate: start,
      baselineEndDate: end,
      baselineDurationDays: dur,
      estimatedHours: dur * 8,
      dependencyIds: predIds,
      subtasks: [],
      createdAt: now,
      updatedAt: now,
    });
  }

  const afterRecalc = recalculateProjectSchedule(candidateTasks);
  const projectEndAfter = getProjectScheduleEnd(afterRecalc.tasks);

  const affectedTasks: ScheduleTaskDiff[] = [];
  for (const afterTask of afterRecalc.tasks) {
    const beforeTask = beforeMap.get(afterTask.id);
    if (!beforeTask) {
      affectedTasks.push({
        taskId: afterTask.id,
        title: afterTask.title,
        isNew: true,
        beforeStart: afterTask.startDate,
        beforeEnd: afterTask.endDate,
        afterStart: afterTask.startDate,
        afterEnd: afterTask.endDate,
        deltaDays: afterTask.durationDays,
      });
    } else if (
      beforeTask.startDate !== afterTask.startDate ||
      beforeTask.endDate !== afterTask.endDate ||
      beforeTask.durationDays !== afterTask.durationDays
    ) {
      const deltaDays = diffWorkdays(beforeTask.endDate, afterTask.endDate);
      affectedTasks.push({
        taskId: afterTask.id,
        title: afterTask.title,
        isSuccessor: afterTask.id !== spec.targetTaskId,
        beforeStart: beforeTask.startDate,
        beforeEnd: beforeTask.endDate,
        afterStart: afterTask.startDate,
        afterEnd: afterTask.endDate,
        deltaDays,
      });
    }
  }

  const preview: ScheduleImpactPreview = {
    baseScheduleVersion: scheduleVersion,
    projectEndBefore,
    projectEndAfter,
    projectEndDeltaDays: diffWorkdays(projectEndBefore, projectEndAfter),
    affectedTasks,
    conflicts: afterRecalc.conflicts,
    computedAt: new Date().toISOString(),
  };

  return { preview, updatedTasks: afterRecalc.tasks };
}

export interface CriticalPathMetrics {
  taskId: string;
  earlyStart: number;
  earlyFinish: number;
  lateStart: number;
  lateFinish: number;
  totalFloatDays: number;
  isCritical: boolean;
}

/**
 * Deterministic Primavera-grade Critical Path Method (CPM) backward-pass calculator.
 * Computes Total Float (in Iranian workdays) and identifies zero/negative-float critical tasks.
 */
export function computeCriticalPath(tasks: Task[]): Map<string, CriticalPathMetrics> {
  const result = new Map<string, CriticalPathMetrics>();
  if (tasks.length === 0) return result;

  const byId = new Map(tasks.map((t) => [t.id, t]));
  const projectStart = tasks.reduce(
    (min, t) => (t.startDate < min ? t.startDate : min),
    tasks[0].startDate
  );

  const esMap = new Map<string, number>();
  const efMap = new Map<string, number>();
  const succMap = new Map<string, string[]>();
  const inDeg = new Map<string, number>();

  for (const t of tasks) {
    const dur = Math.max(1, t.durationDays);
    const es = Math.max(0, diffWorkdays(projectStart, t.startDate));
    esMap.set(t.id, es);
    efMap.set(t.id, es + dur);
    succMap.set(t.id, []);
    inDeg.set(t.id, 0);
  }

  for (const t of tasks) {
    for (const dep of t.dependencyIds) {
      if (!byId.has(dep)) continue;
      succMap.get(dep)!.push(t.id);
      inDeg.set(t.id, (inDeg.get(t.id) ?? 0) + 1);
    }
  }

  const queue: string[] = [];
  for (const [id, deg] of inDeg.entries()) {
    if (deg === 0) queue.push(id);
  }
  const topo: string[] = [];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    topo.push(cur);
    for (const nxt of succMap.get(cur) ?? []) {
      const nextDeg = (inDeg.get(nxt) ?? 1) - 1;
      inDeg.set(nxt, nextDeg);
      if (nextDeg === 0) queue.push(nxt);
    }
  }
  // Append any remaining nodes defensively if a cycle ever existed
  for (const t of tasks) {
    if (!topo.includes(t.id)) topo.push(t.id);
  }

  let projectFinish = 0;
  for (const ef of efMap.values()) {
    if (ef > projectFinish) projectFinish = ef;
  }

  const lsMap = new Map<string, number>();
  const lfMap = new Map<string, number>();

  for (let i = topo.length - 1; i >= 0; i--) {
    const id = topo[i];
    const t = byId.get(id)!;
    const dur = Math.max(1, t.durationDays);
    const succs = succMap.get(id) ?? [];
    let lf = projectFinish;
    if (succs.length > 0) {
      lf = Math.min(...succs.map((sid) => lsMap.get(sid) ?? projectFinish));
    }
    const ls = lf - dur;
    lfMap.set(id, lf);
    lsMap.set(id, ls);

    const es = esMap.get(id) ?? 0;
    const ef = efMap.get(id) ?? dur;
    const totalFloatDays = ls - es;
    result.set(id, {
      taskId: id,
      earlyStart: es,
      earlyFinish: ef,
      lateStart: ls,
      lateFinish: lf,
      totalFloatDays,
      isCritical: totalFloatDays <= 0,
    });
  }

  return result;
}
