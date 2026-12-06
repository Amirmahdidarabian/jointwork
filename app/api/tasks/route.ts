import { NextRequest, NextResponse } from 'next/server';
import { requireProjectAccess } from '@/lib/auth';
import { mutateDatabase } from '@/lib/db';
import { addWorkdays, formatJalaliShort, toPersianDigits } from '@/lib/jalali';
import { recommendAssignees } from '@/lib/recommendations';
import { detectDependencyCycle, recalculateProjectSchedule } from '@/lib/scheduler';
import type { DisciplineKey, Task, TaskLockType, TaskPriority, TaskStatus } from '@/lib/types';

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const projectId = searchParams.get('projectId') || 'prj_aftab';
  const access = requireProjectAccess(req, projectId, 'view_project');
  if ('errorStatus' in access) {
    return NextResponse.json({ error: access.errorMessage }, { status: access.errorStatus });
  }

  if (searchParams.get('recommend') === '1') {
    const discipline = (searchParams.get('discipline') as DisciplineKey) || 'architecture';
    const startDate = searchParams.get('startDate') || '2026-12-06';
    const endDate = searchParams.get('endDate') || addWorkdays(startDate, 4);
    const estHoursRaw = searchParams.get('estimatedHours');
    const estimatedHours = estHoursRaw ? Number(estHoursRaw) : 16;
    const excludeTaskId = searchParams.get('excludeTaskId') || undefined;

    const recommendations = recommendAssignees({
      db: access.db,
      projectId,
      discipline,
      startDate,
      endDate,
      estimatedHours,
      excludeTaskId,
      viewerUserId: access.user.id,
    });
    return NextResponse.json({ recommendations });
  }

  const tasks = access.db.tasks.filter((t) => t.projectId === projectId);
  return NextResponse.json({ tasks });
}

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as {
    projectId?: string;
    phaseId?: string;
    title?: string;
    description?: string;
    discipline?: DisciplineKey;
    assigneeId?: string | null;
    priority?: TaskPriority;
    startDate?: string;
    durationDays?: number;
    scheduledStartTime?: string;
    scheduledEndTime?: string;
    estimatedHours?: number | null;
    dependencyIds?: string[];
    lockType?: TaskLockType;
    lockedDateTime?: string;
    lockReason?: string;
    subtasks?: Array<{ id?: string; title: string; done?: boolean }>;
  };

  if (!body.projectId || !body.title?.trim()) {
    return NextResponse.json({ error: 'پروژه و عنوان کار الزامی است.' }, { status: 400 });
  }

  const access = requireProjectAccess(req, body.projectId, 'assign_tasks');
  if ('errorStatus' in access) {
    return NextResponse.json({ error: access.errorMessage }, { status: access.errorStatus });
  }

  const duration = Math.max(1, Math.min(180, Math.round(Number(body.durationDays) || 3)));
  const startDate = body.startDate && /^\d{4}-\d{2}-\d{2}$/.test(body.startDate) ? body.startDate : '2026-12-06';
  const endDate = addWorkdays(startDate, duration - 1);

  const outcome = await mutateDatabase((db) => {
    const now = new Date().toISOString();
    const phaseId =
      body.phaseId || db.phases.find((p) => p.projectId === body.projectId)?.id || '';
    const lockType: TaskLockType = body.lockType || 'none';
    const lockedDateTime =
      lockType !== 'none'
        ? body.lockedDateTime ||
          `${lockType === 'start' ? startDate : endDate}T${
            lockType === 'start' ? body.scheduledStartTime || '08:00' : body.scheduledEndTime || '16:00'
          }`
        : undefined;

    const task: Task = {
      id: `tsk_${Date.now()}`,
      projectId: body.projectId!,
      phaseId,
      title: body.title!.trim(),
      description: body.description?.trim() || '',
      discipline: body.discipline || 'architecture',
      assigneeId: body.assigneeId ?? null,
      priority: body.priority || 'medium',
      status: 'not_started',
      progress: 0,
      startDate,
      endDate,
      durationDays: duration,
      scheduledStartTime: body.scheduledStartTime || '08:00',
      scheduledEndTime: body.scheduledEndTime || '16:00',
      lockType,
      lockedDateTime,
      lockReason: lockType !== 'none' ? body.lockReason?.trim() || 'قفل‌شده هنگام ثبت کار' : undefined,
      lockHistory:
        lockType !== 'none' && lockedDateTime
          ? [
              {
                id: `lh_${Date.now()}`,
                lockType,
                previousDateTime: null,
                newDateTime: lockedDateTime,
                reason: body.lockReason?.trim() || 'ثبت تاریخ قفل‌شده',
                actorId: access.user.id,
                createdAt: now,
              },
            ]
          : [],
      baselineStartDate: startDate,
      baselineEndDate: endDate,
      baselineDurationDays: duration,
      estimatedHours: body.estimatedHours === null ? null : Number(body.estimatedHours ?? duration * 8),
      dependencyIds: Array.isArray(body.dependencyIds) ? body.dependencyIds : [],
      subtasks: (body.subtasks ?? []).map((s, idx) => ({
        id: s.id || `st_${Date.now()}_${idx}`,
        title: s.title.trim(),
        completed: Boolean((s as { completed?: boolean; done?: boolean }).completed ?? (s as { done?: boolean }).done),
      })),
      createdAt: now,
      updatedAt: now,
    };

    const projectTasks = db.tasks.filter((t) => t.projectId === body.projectId).concat(task);
    const cycle = detectDependencyCycle(projectTasks);
    if (!cycle.ok) {
      return { error: cycle.error || 'وابستگی حلقوی مجاز نیست.', status: 400 as const };
    }

    const recalc = recalculateProjectSchedule(projectTasks);
    db.tasks = db.tasks.filter((t) => t.projectId !== body.projectId).concat(recalc.tasks);
    const proj = db.projects.find((p) => p.id === body.projectId);
    if (proj) {
      proj.scheduleVersion += 1;
      proj.updatedAt = now;
    }

    if (task.assigneeId) {
      db.notifications.unshift({
        id: `ntf_${Date.now()}_tsk`,
        projectId: task.projectId,
        userId: task.assigneeId,
        title: 'تخصیص کار جدید',
        body: `${access.user.fullName} کار «${task.title}» را به شما اختصاص داد.`,
        linkHref: `/projects/${task.projectId}/tasks/${task.id}`,
        category: 'task',
        read: false,
        createdAt: now,
      });
    }

    // Notify responsible users on any new locked-date conflict or early warning
    for (const conflict of recalc.conflicts) {
      const predTask = recalc.tasks.find((t) => t.id === conflict.predecessorTaskId);
      const lockedTask = recalc.tasks.find((t) => t.id === conflict.lockedTaskId);
      const notifyIds = new Set<string>(
        [predTask?.assigneeId, lockedTask?.assigneeId, proj?.managerId].filter(Boolean) as string[]
      );
      for (const uid of notifyIds) {
        db.notifications.unshift({
          id: `ntf_${Date.now()}_conf_${uid}`,
          projectId: task.projectId,
          userId: uid,
          title:
            conflict.severity === 'conflict'
              ? `تداخل تاریخ قفل‌شده: ${conflict.lockedTaskTitle}`
              : `هشدار زودهنگام پیش‌نیاز: ${conflict.predecessorTaskTitle}`,
          body: conflict.message,
          linkHref: `/projects/${task.projectId}/tasks/${conflict.lockedTaskId}/delay`,
          category: 'schedule',
          read: false,
          createdAt: now,
        });
      }
    }

    db.auditEvents.unshift({
      id: `aud_${Date.now()}_tsk`,
      projectId: task.projectId,
      actorId: access.user.id,
      actorLabel: access.user.fullName,
      eventType: 'task_updated',
      title: 'ثبت کار جدید در برنامه پروژه',
      referenceLabel: task.title,
      afterValue: `${formatJalaliShort(task.startDate)} تا ${formatJalaliShort(task.endDate)}`,
      sourceTaskId: task.id,
      createdAt: now,
    });

    const saved = recalc.tasks.find((t) => t.id === task.id) || task;
    return { task: saved, conflicts: recalc.conflicts };
  });

  if ('error' in outcome) {
    return NextResponse.json({ error: outcome.error }, { status: outcome.status });
  }
  return NextResponse.json(outcome, { status: 201 });
}

export async function PATCH(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as {
    id?: string;
    projectId?: string;
    title?: string;
    description?: string;
    phaseId?: string;
    discipline?: DisciplineKey;
    assigneeId?: string | null;
    priority?: TaskPriority;
    status?: TaskStatus;
    progress?: number;
    startDate?: string;
    durationDays?: number;
    scheduledStartTime?: string;
    scheduledEndTime?: string;
    estimatedHours?: number | null;
    dependencyIds?: string[];
    subtasks?: Array<{ id: string; title: string; done: boolean }>;
    blockerNote?: string;
    completionNote?: string;
    submitCompletion?: boolean;
    // Locked date explicit revision
    reviseLock?: boolean;
    lockType?: TaskLockType;
    lockedDateTime?: string;
    lockRevisionReason?: string;
  };

  if (!body.id || !body.projectId) {
    return NextResponse.json({ error: 'شناسه کار و پروژه الزامی است.' }, { status: 400 });
  }

  const isProgressOnly =
    !body.reviseLock &&
    body.assigneeId === undefined &&
    body.dependencyIds === undefined &&
    body.durationDays === undefined &&
    body.startDate === undefined &&
    body.title === undefined;

  const access = requireProjectAccess(
    req,
    body.projectId,
    isProgressOnly ? 'update_progress' : 'assign_tasks'
  );
  if ('errorStatus' in access) {
    return NextResponse.json({ error: access.errorMessage }, { status: access.errorStatus });
  }

  if (body.reviseLock && (!body.lockRevisionReason || body.lockRevisionReason.trim().length < 3)) {
    return NextResponse.json(
      { error: 'برای اصلاح یا تغییر تاریخ قفل‌شده، ثبت دلیل الزامی است.' },
      { status: 400 }
    );
  }

  const outcome = await mutateDatabase((db) => {
    const task = db.tasks.find((t) => t.id === body.id && t.projectId === body.projectId);
    if (!task) return { error: 'کار مورد نظر یافت نشد.', status: 404 as const };

    const now = new Date().toISOString();
    const prevSummary = `${task.status} (${toPersianDigits(task.progress)}٪)`;

    if (body.title?.trim()) task.title = body.title.trim();
    if (body.description !== undefined) task.description = body.description.trim();
    if (body.phaseId) task.phaseId = body.phaseId;
    if (body.discipline) task.discipline = body.discipline;
    if (body.assigneeId !== undefined) task.assigneeId = body.assigneeId;
    if (body.priority) task.priority = body.priority;
    if (body.progress !== undefined) {
      task.progress = Math.min(100, Math.max(0, Math.round(Number(body.progress))));
    }
    if (body.status) {
      task.status = body.status;
      if (body.status === 'completed' && !task.actualEndDate) {
        task.actualEndDate = now.slice(0, 10);
      }
    }
    if (body.submitCompletion) {
      task.status = 'pending_review';
      task.progress = 100;
      task.completionNote = body.completionNote?.trim() || task.completionNote;
    }
    if (body.completionNote !== undefined) task.completionNote = body.completionNote.trim();
    if (body.blockerNote !== undefined) task.blockerNote = body.blockerNote.trim();
    if (body.estimatedHours !== undefined) task.estimatedHours = body.estimatedHours;
    if (body.subtasks) {
      task.subtasks = body.subtasks.map((s, idx) => ({
        id: s.id || `st_${Date.now()}_${idx}`,
        title: s.title.trim(),
        completed: Boolean((s as { completed?: boolean; done?: boolean }).completed ?? (s as { done?: boolean }).done),
      }));
    }
    if (body.scheduledStartTime) task.scheduledStartTime = body.scheduledStartTime;
    if (body.scheduledEndTime) task.scheduledEndTime = body.scheduledEndTime;

    if (body.startDate && /^\d{4}-\d{2}-\d{2}$/.test(body.startDate)) {
      if (!task.lockType || task.lockType === 'none' || body.reviseLock) {
        task.startDate = body.startDate;
      }
    }
    if (body.durationDays !== undefined) {
      task.durationDays = Math.max(1, Math.min(180, Math.round(Number(body.durationDays))));
    }
    if (Array.isArray(body.dependencyIds)) {
      task.dependencyIds = body.dependencyIds.filter((dep) => dep !== task.id);
    }

    if (body.reviseLock && body.lockType) {
      const prevLockDT = task.lockedDateTime ?? null;
      task.lockType = body.lockType;
      task.lockedDateTime = body.lockType === 'none' ? null : (body.lockedDateTime ?? null);
      task.lockReason = body.lockRevisionReason!.trim();
      task.lockHistory = task.lockHistory ?? [];
      task.lockHistory.unshift({
        id: `lh_${Date.now()}`,
        lockType: body.lockType,
        previousDateTime: prevLockDT,
        newDateTime: task.lockedDateTime ?? null,
        reason: body.lockRevisionReason!.trim(),
        actorId: access.user.id,
        createdAt: now,
      });

      db.auditEvents.unshift({
        id: `aud_${Date.now()}_lock`,
        projectId: task.projectId,
        actorId: access.user.id,
        actorLabel: access.user.fullName,
        eventType: 'lock_revised',
        title: 'اصلاح تاریخ قفل‌شده فعالیت',
        referenceLabel: task.title,
        beforeValue: prevLockDT || 'بدون قفل',
        afterValue: `${task.lockedDateTime || 'حذف قفل'} · دلیل: ${task.lockReason}`,
        sourceTaskId: task.id,
        createdAt: now,
      });
    }

    task.updatedAt = now;

    const projectTasks = db.tasks.filter((t) => t.projectId === task.projectId);
    const cycle = detectDependencyCycle(projectTasks);
    if (!cycle.ok) {
      return { error: cycle.error || 'وابستگی حلقوی مجاز نیست.', status: 400 as const };
    }

    const recalc = recalculateProjectSchedule(projectTasks);
    db.tasks = db.tasks.filter((t) => t.projectId !== task.projectId).concat(recalc.tasks);
    const proj = db.projects.find((p) => p.id === task.projectId);
    if (proj) {
      proj.scheduleVersion += 1;
      proj.updatedAt = now;
    }

    if (body.submitCompletion && proj) {
      db.notifications.unshift({
        id: `ntf_${Date.now()}_comp`,
        projectId: task.projectId,
        userId: proj.managerId,
        title: 'ارسال تکمیل کار برای بررسی',
        body: `${access.user.fullName} تکمیل کار «${task.title}» را برای تأیید ارسال کرد.`,
        linkHref: `/projects/${task.projectId}/tasks/${task.id}`,
        category: 'task',
        read: false,
        createdAt: now,
      });
      db.activityEvents.unshift({
        id: `act_${Date.now()}_sub`,
        projectId: task.projectId,
        userId: access.user.id,
        category: 'submission',
        actionLabel: `ارسال تکمیل کار «${task.title}»`,
        outcome: 'success',
        source: 'server_observed',
        verificationStatus: 'verified',
        referenceType: 'task',
        referenceId: task.id,
        detail: body.completionNote?.trim() || 'تکمیل کار برای بررسی مدیر پروژه ثبت شد.',
        createdAt: now,
      });
    }

    if (!body.reviseLock) {
      db.auditEvents.unshift({
        id: `aud_${Date.now()}_tu`,
        projectId: task.projectId,
        actorId: access.user.id,
        actorLabel: access.user.fullName,
        eventType: 'task_updated',
        title: body.submitCompletion ? 'ارسال تکمیل کار برای بررسی' : 'به‌روزرسانی کار',
        referenceLabel: task.title,
        beforeValue: prevSummary,
        afterValue: `${task.status} (${toPersianDigits(task.progress)}٪)`,
        sourceTaskId: task.id,
        createdAt: now,
      });
    }

    const saved = recalc.tasks.find((t) => t.id === task.id) || task;
    return { task: saved, conflicts: recalc.conflicts };
  });

  if ('error' in outcome) {
    return NextResponse.json({ error: outcome.error }, { status: outcome.status });
  }
  return NextResponse.json(outcome);
}
