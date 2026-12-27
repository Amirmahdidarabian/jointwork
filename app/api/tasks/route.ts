import { readDatabaseAsync } from '@/lib/db';
import { canExecuteTask } from '@/lib/rbac';
import { NextRequest, NextResponse } from 'next/server';
import { requireAuth, requireProjectAccess } from '@/lib/auth';
import { mutateDatabase } from '@/lib/db';
import { addWorkdays, formatJalaliShort, getTodayISODate, isValidISODate, toPersianDigits } from '@/lib/jalali';
import { hasProjectPermission } from '@/lib/rbac';
import { recommendAssignees } from '@/lib/recommendations';
import { detectDependencyCycle, recalculateProjectSchedule } from '@/lib/scheduler';
import type { DisciplineKey, Task, TaskLockType, TaskPriority, TaskStatus } from '@/lib/types';

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const projectId = (searchParams.get('projectId') || '').trim();
  if (!projectId) {
    return NextResponse.json({ error: 'شناسه پروژه الزامی است.' }, { status: 400 });
  }
  const access = requireProjectAccess(req, projectId, 'view_project', await readDatabaseAsync());
  if ('errorStatus' in access) {
    return NextResponse.json({ error: access.errorMessage }, { status: access.errorStatus });
  }

  if (searchParams.get('recommend') === '1') {
    const discipline = (searchParams.get('discipline') as DisciplineKey) || 'architecture';
    const startDate =
      searchParams.get('startDate') && isValidISODate(searchParams.get('startDate')!)
        ? searchParams.get('startDate')!
        : getTodayISODate();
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
    action?: 'single' | 'batch_create';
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
    workPackage?: string;
    standardRef?: string;
    subtasks?: Array<{ id?: string; title: string; done?: boolean; completed?: boolean }>;
    tasks?: Array<{
      title: string;
      description?: string;
      discipline?: DisciplineKey;
      assigneeId?: string | null;
      priority?: TaskPriority;
      durationDays?: number;
      estimatedHours?: number | null;
      workPackage?: string;
      standardRef?: string;
      subtasks?: Array<string | { title: string; completed?: boolean }>;
      predecessorIndex?: number | null;
    }>;
  };

  if (!body.projectId) {
    return NextResponse.json({ error: 'شناسه پروژه الزامی است.' }, { status: 400 });
  }

  const access = requireProjectAccess(req, body.projectId, 'assign_tasks', await readDatabaseAsync());
  if ('errorStatus' in access) {
    return NextResponse.json({ error: access.errorMessage }, { status: access.errorStatus });
  }

  if ([body.assigneeId, ...(Array.isArray(body.tasks) ? body.tasks.map(t => t?.assigneeId) : [])]
      .some(id => id != null && !canExecuteTask(access.db, id, body.projectId!))) {
    return NextResponse.json({ error: 'مسئول اجرا باید مجوز ثبت پیشرفت در همین پروژه را داشته باشد.' }, {status: 400});
  }
  if (body.action === 'batch_create') {
    if (!Array.isArray(body.tasks) || body.tasks.length === 0) {
      return NextResponse.json({ error: 'فهرست فعالیت‌ها برای ثبت گروهی خالی است.' }, { status: 400 });
    }

    const batchOutcome = await mutateDatabase((db) => {
      const now = new Date().toISOString();
      const proj = db.projects.find((p) => p.id === body.projectId);
      const phaseId =
        body.phaseId || db.phases.find((p) => p.projectId === body.projectId)?.id || '';
      if (body.phaseId && !db.phases.some((p) => p.id === body.phaseId && p.projectId === body.projectId)) {
        return { error: 'فاز انتخاب‌شده متعلق به این پروژه نیست.', status: 400 as const };
      }
      const existingTasks = db.tasks.filter((t) => t.projectId === body.projectId);

      // Start batch right after the last task in this phase (or project start date)
      const phaseExisting = existingTasks.filter((t) => t.phaseId === phaseId);
      const baseStart =
        body.startDate && isValidISODate(body.startDate)
          ? body.startDate
          : phaseExisting.length > 0
            ? addWorkdays(
                phaseExisting.reduce(
                  (latest, t) => (t.endDate > latest ? t.endDate : latest),
                  phaseExisting[0].endDate
                ),
                1
              )
            : proj?.startDate || getTodayISODate();

      const createdTasks: Task[] = [];
      let cursorStart = baseStart;

      body.tasks!.forEach((item, idx) => {
        const cleanTitle = (item.title || '').trim();
        if (!cleanTitle) return;
        const duration = Math.max(1, Math.min(180, Math.round(Number(item.durationDays) || 4)));
        const predTask =
          typeof item.predecessorIndex === 'number' &&
          item.predecessorIndex >= 0 &&
          item.predecessorIndex < createdTasks.length
            ? createdTasks[item.predecessorIndex]
            : null;
        const taskStart = predTask ? addWorkdays(predTask.endDate, 1) : cursorStart;
        const taskEnd = addWorkdays(taskStart, duration - 1);
        cursorStart = addWorkdays(taskEnd, 1);

        const subtasks = (item.subtasks ?? [])
          .map((s, sIdx) => {
            const stTitle = typeof s === 'string' ? s.trim() : (s?.title || '').trim();
            if (!stTitle) return null;
            return {
              id: `st_${Date.now()}_${idx}_${sIdx}`,
              title: stTitle,
              completed: typeof s === 'string' ? false : Boolean(s.completed),
            };
          })
          .filter((x): x is { id: string; title: string; completed: boolean } => x !== null);

        const newTask: Task = {
          id: `tsk_${Date.now()}_${idx}`,
          projectId: body.projectId!,
          phaseId,
          title: cleanTitle,
          description: (item.description || '').trim(),
          discipline: item.discipline || 'civil',
          assigneeId: item.assigneeId ?? null,
          priority: item.priority || 'medium',
          status: 'not_started',
          progress: 0,
          startDate: taskStart,
          endDate: taskEnd,
          durationDays: duration,
          scheduledStartTime: '08:00',
          scheduledEndTime: '16:00',
          lockType: 'none',
          baselineStartDate: taskStart,
          baselineEndDate: taskEnd,
          baselineDurationDays: duration,
          estimatedHours:
            item.estimatedHours === null ? null : Number(item.estimatedHours ?? duration * 8),
          dependencyIds: predTask ? [predTask.id] : [],
          subtasks,
          workPackage: item.workPackage?.trim() || undefined,
          standardRef: item.standardRef?.trim() || undefined,
          createdAt: now,
          updatedAt: now,
        };
        createdTasks.push(newTask);
      });

      if (createdTasks.length === 0) {
        return { error: 'هیچ فعالیت معتبری برای ثبت یافت نشد.', status: 400 as const };
      }

      const combined = existingTasks.concat(createdTasks);
      const cycle = detectDependencyCycle(combined);
      if (!cycle.ok) {
        return { error: cycle.error || 'وابستگی حلقوی مجاز نیست.', status: 400 as const };
      }

      const recalc = recalculateProjectSchedule(combined);
      db.tasks = db.tasks.filter((t) => t.projectId !== body.projectId).concat(recalc.tasks);

      if (proj) {
        proj.scheduleVersion += 1;
        proj.updatedAt = now;
      }

      const phaseObj = db.phases.find((p) => p.id === phaseId);
      db.auditEvents.unshift({
        id: `aud_${Date.now()}_batch_tsk`,
        projectId: body.projectId!,
        actorId: access.user.id,
        actorLabel: access.user.fullName,
        eventType: 'task_updated',
        title: 'ثبت گروهی فعالیت‌های پیشنهادی AI + RAG',
        referenceLabel: `${phaseObj?.title || 'فاز پروژه'} (${toPersianDigits(createdTasks.length)} فعالیت)`,
        afterValue: `${toPersianDigits(createdTasks.length)} کار با زیرکارها و توالی گانت ثبت شد`,
        createdAt: now,
      });

      return { tasks: createdTasks, count: createdTasks.length, conflicts: recalc.conflicts };
    });

    if ('error' in batchOutcome) {
      return NextResponse.json({ error: batchOutcome.error }, { status: batchOutcome.status });
    }
    return NextResponse.json(batchOutcome, { status: 201 });
  }

  if (!body.title?.trim()) {
    return NextResponse.json({ error: 'پروژه و عنوان کار الزامی است.' }, { status: 400 });
  }

  if (body.startDate !== undefined && !isValidISODate(body.startDate)) {
    return NextResponse.json({ error: 'فرمت یا تقویم تاریخ شروع معتبر نیست.' }, { status: 400 });
  }
  if (body.durationDays !== undefined) {
    const rawDur = Number(body.durationDays);
    if (!Number.isFinite(rawDur) || rawDur < 1 || rawDur > 365) {
      return NextResponse.json({ error: 'مدت کار باید بین ۱ تا ۳۶۵ روز کاری باشد.' }, { status: 400 });
    }
  }
  if (body.estimatedHours !== undefined && body.estimatedHours !== null) {
    const rawHrs = Number(body.estimatedHours);
    if (!Number.isFinite(rawHrs) || rawHrs < 0 || rawHrs > 20000) {
      return NextResponse.json({ error: 'برآورد نفرساعت نامعتبر است.' }, { status: 400 });
    }
  }

  const duration = Math.max(1, Math.min(365, Math.round(Number(body.durationDays) || 3)));
  const projectDefaultStart =
    access.db.projects.find((p) => p.id === body.projectId)?.startDate || getTodayISODate();
  const startDate = body.startDate && isValidISODate(body.startDate) ? body.startDate : projectDefaultStart;
  const endDate = addWorkdays(startDate, duration - 1);

  const outcome = await mutateDatabase((db) => {
    const now = new Date().toISOString();
    if (body.phaseId && !db.phases.some((p) => p.id === body.phaseId && p.projectId === body.projectId)) {
      return { error: 'فاز انتخاب‌شده متعلق به این پروژه نیست.', status: 400 as const };
    }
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
      workPackage: body.workPackage?.trim() || undefined,
      standardRef: body.standardRef?.trim() || undefined,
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
    reviewDelivery?: 'accept' | 'return';
    // Locked date explicit revision
    reviseLock?: boolean;
    lockType?: TaskLockType;
    lockedDateTime?: string;
    lockRevisionReason?: string;
  };

  if (!body.id || !body.projectId) {
    return NextResponse.json({ error: 'شناسه کار و پروژه الزامی است.' }, { status: 400 });
  }

  const auth = requireAuth(req, await readDatabaseAsync());
  if ('errorStatus' in auth) {
    return NextResponse.json({ error: auth.errorMessage }, { status: auth.errorStatus });
  }

  if (body.assigneeId != null && !canExecuteTask(auth.db, body.assigneeId, body.projectId)) {
    return NextResponse.json({ error: 'مسئول اجرا در این پروژه مجاز نیست.' }, {status: 400});
  }
  const canAssign = hasProjectPermission(auth.db, auth.user.id, body.projectId, 'assign_tasks');
  const canApproveCompletion = hasProjectPermission(
    auth.db,
    auth.user.id,
    body.projectId,
    'approve_changes'
  );
  const canUpdateProgress = hasProjectPermission(
    auth.db,
    auth.user.id,
    body.projectId,
    'update_progress'
  );

  if (body.status === 'completed' && !canApproveCompletion) {
    return NextResponse.json(
      {
        error:
          'تأیید و تکمیل نهایی کار تنها با مجوز «بررسی و تأیید» (مدیر پروژه یا بازبین مجاز) امکان‌پذیر است؛ می‌توانید کار را برای بررسی ارسال کنید.',
      },
      { status: 403 }
    );
  }

  if (body.reviewDelivery && (!canApproveCompletion || !['accept','return'].includes(body.reviewDelivery))) {
    return NextResponse.json({error:'مجوز بازبینی تحویل را ندارید.'}, {status:403});
  }
  const hasManagerOnlyFields =
    Boolean(body.reviseLock) ||
    body.lockType !== undefined ||
    body.lockedDateTime !== undefined ||
    body.lockRevisionReason !== undefined ||
    body.title !== undefined ||
    body.description !== undefined ||
    body.phaseId !== undefined ||
    body.discipline !== undefined ||
    body.assigneeId !== undefined ||
    body.priority !== undefined ||
    body.startDate !== undefined ||
    body.durationDays !== undefined ||
    body.scheduledStartTime !== undefined ||
    body.scheduledEndTime !== undefined ||
    body.estimatedHours !== undefined ||
    body.dependencyIds !== undefined;

  if (hasManagerOnlyFields) {
    if (!canAssign) {
      return NextResponse.json(
        { error: 'شما فقط مجوز ثبت پیشرفت کارهای خود را دارید و نمی‌توانید مشخصات مدیریتی کار را تغییر دهید.' },
        { status: 403 }
      );
    }
  } else if (!body.reviewDelivery && !canAssign && !canUpdateProgress && !(body.status === 'completed' && canApproveCompletion)) {
    return NextResponse.json(
      { error: 'شما مجوز لازم برای ثبت پیشرفت کار در این پروژه را ندارید.' },
      { status: 403 }
    );
  }

  const VALID_STATUSES: TaskStatus[] = [
    'not_started',
    'in_progress',
    'pending_review',
    'completed',
    'overdue',
  ];
  const VALID_PRIORITIES: TaskPriority[] = ['high', 'medium', 'low'];
  const VALID_DISCIPLINES: DisciplineKey[] = ['architecture', 'civil', 'mep', 'electrical'];

  if (body.status !== undefined && !VALID_STATUSES.includes(body.status)) {
    return NextResponse.json({ error: 'وضعیت کار معتبر نیست.' }, { status: 400 });
  }
  if (body.priority !== undefined && !VALID_PRIORITIES.includes(body.priority)) {
    return NextResponse.json({ error: 'اولویت کار معتبر نیست.' }, { status: 400 });
  }
  if (body.discipline !== undefined && !VALID_DISCIPLINES.includes(body.discipline)) {
    return NextResponse.json({ error: 'رشته تخصصی کار معتبر نیست.' }, { status: 400 });
  }
  if (body.progress !== undefined) {
    const num = Number(body.progress);
    if (!Number.isFinite(num) || num < 0 || num > 100) {
      return NextResponse.json({ error: 'درصد پیشرفت باید عددی بین ۰ تا ۱۰۰ باشد.' }, { status: 400 });
    }
  }
  if (body.durationDays !== undefined) {
    const dur = Number(body.durationDays);
    if (!Number.isFinite(dur) || dur < 1 || dur > 365) {
      return NextResponse.json({ error: 'مدت کار باید بین ۱ تا ۳۶۵ روز کاری باشد.' }, { status: 400 });
    }
  }
  if (body.estimatedHours !== undefined && body.estimatedHours !== null) {
    const hrs = Number(body.estimatedHours);
    if (!Number.isFinite(hrs) || hrs < 0 || hrs > 20000) {
      return NextResponse.json({ error: 'برآورد نفرساعت نامعتبر است.' }, { status: 400 });
    }
  }
  if (body.startDate !== undefined && !isValidISODate(body.startDate)) {
    return NextResponse.json({ error: 'فرمت یا تقویم تاریخ شروع معتبر نیست.' }, { status: 400 });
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

    if (body.reviewDelivery && (task.status !== 'pending_review' || body.submitCompletion ||
        (body.reviewDelivery === 'return' && !body.blockerNote?.trim()))) {
      return {error:'وضعیت تحویل را بررسی و برای برگشت دلیل ثبت کنید.',status:409 as const};
    }
    if (!canApproveCompletion && (task.status === 'pending_review' || (!canAssign && task.status === 'completed'))) {
      return {error:'این تحویل در اختیار بازبین است.', status:409 as const};
    }
    // Non-managers can ONLY update progress on tasks assigned to themselves,
    // except reviewers with approve_changes who are explicitly approving task completion.
    const isReviewerCompleting = canApproveCompletion && (body.reviewDelivery || body.status === 'completed');
    if (!canAssign && !isReviewerCompleting && task.assigneeId !== auth.user.id) {
      return {
        error: 'شما فقط می‌توانید پیشرفت کارهای محول‌شده به خودتان را ثبت یا به‌روزرسانی کنید.',
        status: 403 as const,
      };
    }

    if (
      body.phaseId &&
      !db.phases.some((ph) => ph.id === body.phaseId && ph.projectId === body.projectId)
    ) {
      return { error: 'فاز انتخاب‌شده متعلق به این پروژه نیست.', status: 400 as const };
    }

    const now = new Date().toISOString();
    const prevSummary = `${task.status} (${toPersianDigits(task.progress)}٪)`;

    // Build candidate task clone BEFORE mutating db so cycle errors leave db 100% untouched
    const candidate: Task = {
      ...task,
      dependencyIds: [...task.dependencyIds],
      subtasks: task.subtasks.map((s) => ({ ...s })),
      lockHistory: task.lockHistory ? [...task.lockHistory] : undefined,
    };

    if (canAssign) {
      if (body.title?.trim()) candidate.title = body.title.trim();
      if (body.description !== undefined) candidate.description = body.description.trim();
      if (body.phaseId) candidate.phaseId = body.phaseId;
      if (body.discipline) candidate.discipline = body.discipline;
      if (body.assigneeId !== undefined) candidate.assigneeId = body.assigneeId;
      if (body.priority) candidate.priority = body.priority;
      if (body.estimatedHours !== undefined) candidate.estimatedHours = body.estimatedHours;
      if (body.scheduledStartTime) candidate.scheduledStartTime = body.scheduledStartTime;
      if (body.scheduledEndTime) candidate.scheduledEndTime = body.scheduledEndTime;
      if (body.startDate && isValidISODate(body.startDate)) {
        if (!candidate.lockType || candidate.lockType === 'none' || body.reviseLock) {
          candidate.startDate = body.startDate;
        }
      }
      if (body.durationDays !== undefined) {
        candidate.durationDays = Math.max(1, Math.min(365, Math.round(Number(body.durationDays))));
      }
      if (Array.isArray(body.dependencyIds)) {
        const projectTaskIdSet = new Set(
          db.tasks.filter((t) => t.projectId === task.projectId).map((t) => t.id)
        );
        candidate.dependencyIds = body.dependencyIds.filter(
          (dep) => dep !== task.id && projectTaskIdSet.has(dep)
        );
      }
    }

    if (body.progress !== undefined) {
      candidate.progress = Math.min(100, Math.max(0, Math.round(Number(body.progress))));
    }
    if (body.status) {
      candidate.status = body.status;
      if (body.status === 'completed' && !candidate.actualEndDate) {
        candidate.actualEndDate = now.slice(0, 10);
      }
    }
    const submitted = (body.submitCompletion || body.status === 'pending_review') && task.status !== 'pending_review';
    if (submitted) {
      candidate.status = 'pending_review';
      candidate.progress = 100;
      candidate.completionNote = body.completionNote?.trim() || candidate.completionNote;
    }
    if (body.reviewDelivery) {
      const accepted = body.reviewDelivery === 'accept';
      candidate.status = accepted ? 'completed' : 'in_progress';
      candidate.actualEndDate = accepted ? now.slice(0,10) : null;
      if (accepted) candidate.progress = 100;
    }
    if (body.completionNote !== undefined) candidate.completionNote = body.completionNote.trim();
    if (body.blockerNote !== undefined) candidate.blockerNote = body.blockerNote.trim();
    if (body.subtasks) {
      candidate.subtasks = body.subtasks.map((s, idx) => ({
        id: s.id || `st_${Date.now()}_${idx}`,
        title: s.title.trim(),
        completed: Boolean(
          (s as { completed?: boolean; done?: boolean }).completed ?? (s as { done?: boolean }).done
        ),
      }));
    }

    const prevLockDT = task.lockedDateTime ?? null;
    if (canAssign && body.reviseLock && body.lockType) {
      candidate.lockType = body.lockType;
      candidate.lockedDateTime = body.lockType === 'none' ? null : (body.lockedDateTime ?? null);
      candidate.lockReason = body.lockRevisionReason!.trim();
      candidate.lockHistory = candidate.lockHistory ?? [];
      candidate.lockHistory.unshift({
        id: `lh_${Date.now()}`,
        lockType: body.lockType,
        previousDateTime: prevLockDT,
        newDateTime: candidate.lockedDateTime ?? null,
        reason: body.lockRevisionReason!.trim(),
        actorId: auth.user.id,
        createdAt: now,
      });
    }

    candidate.updatedAt = now;

    // Validate cycle atomically on candidate project tasks BEFORE committing to db
    const candidateProjectTasks = db.tasks
      .filter((t) => t.projectId === task.projectId)
      .map((t) => (t.id === task.id ? candidate : t));

    const cycle = detectDependencyCycle(candidateProjectTasks);
    if (!cycle.ok) {
      return { error: cycle.error || 'وابستگی حلقوی مجاز نیست.', status: 400 as const };
    }

    const planChanged = ['startDate','durationDays','phaseId','title','lockType','lockedDateTime','dependencyIds','assigneeId'].some(key =>
      JSON.stringify(candidate[key as keyof Task]) !== JSON.stringify(task[key as keyof Task]));
    const recalc = planChanged ? recalculateProjectSchedule(candidateProjectTasks) : {tasks:candidateProjectTasks, conflicts: []};
    db.tasks = db.tasks.filter((t) => t.projectId !== task.projectId).concat(recalc.tasks);
    const proj = db.projects.find((p) => p.id === task.projectId);
    if (proj) {
      if (planChanged) proj.scheduleVersion += 1;
      proj.updatedAt = now;
    }
    if (task.status === 'pending_review' && candidate.status !== task.status && candidate.assigneeId) {
      db.notifications.unshift({id: 'ntf_result_' + Date.now(), projectId: task.projectId, userId: candidate.assigneeId,
        title: candidate.status === 'completed' ? 'تحویل تأیید شد' : 'کار برای اصلاح برگشت',
        body: candidate.title + ' · ' + (candidate.blockerNote || candidate.completionNote || ''),
        linkHref: `/projects/${task.projectId}/tasks/${task.id}`, category:'task', read:false, createdAt:now});
    }

    if (canAssign && body.reviseLock && body.lockType) {
      db.auditEvents.unshift({
        id: `aud_${Date.now()}_lock`,
        projectId: candidate.projectId,
        actorId: auth.user.id,
        actorLabel: auth.user.fullName,
        eventType: 'lock_revised',
        title: 'اصلاح تاریخ قفل‌شده فعالیت',
        referenceLabel: candidate.title,
        beforeValue: prevLockDT || 'بدون قفل',
        afterValue: `${candidate.lockedDateTime || 'حذف قفل'} · دلیل: ${candidate.lockReason}`,
        sourceTaskId: candidate.id,
        createdAt: now,
      });
    }

    if (submitted && proj) {
      db.notifications.unshift({
        id: `ntf_${Date.now()}_comp`,
        projectId: candidate.projectId,
        userId: proj.managerId,
        title: 'ارسال تکمیل کار برای بررسی',
        body: `${auth.user.fullName} تکمیل کار «${candidate.title}» را برای تأیید ارسال کرد.`,
        linkHref: `/projects/${candidate.projectId}/tasks/${candidate.id}`,
        category: 'task',
        read: false,
        createdAt: now,
      });
      db.activityEvents.unshift({
        id: `act_${Date.now()}_sub`,
        projectId: candidate.projectId,
        userId: auth.user.id,
        category: 'submission',
        actionLabel: `ارسال تکمیل کار «${candidate.title}»`,
        outcome: 'success',
        source: 'server_observed',
        verificationStatus: 'verified',
        referenceType: 'task',
        referenceId: candidate.id,
        detail: body.completionNote?.trim() || 'تکمیل کار برای بررسی مدیر پروژه ثبت شد.',
        createdAt: now,
      });
    }

    if (!body.reviseLock) {
      db.auditEvents.unshift({
        id: `aud_${Date.now()}_tu`,
        projectId: candidate.projectId,
        actorId: auth.user.id,
        actorLabel: auth.user.fullName,
        eventType: 'task_updated',
        title: submitted ? 'ارسال تکمیل کار برای بررسی' : 'به‌روزرسانی کار',
        referenceLabel: candidate.title,
        beforeValue: prevSummary,
        afterValue: `${candidate.status} (${toPersianDigits(candidate.progress)}٪)`,
        sourceTaskId: candidate.id,
        createdAt: now,
      });
    }

    const saved = recalc.tasks.find((t) => t.id === candidate.id) || candidate;
    return { task: saved, conflicts: recalc.conflicts };
  });

  if ('error' in outcome) {
    return NextResponse.json({ error: outcome.error }, { status: outcome.status });
  }
  return NextResponse.json(outcome);
}
