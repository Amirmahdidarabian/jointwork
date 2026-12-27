import { readDatabaseAsync } from '@/lib/db';
import { NextRequest, NextResponse } from 'next/server';
import { requireProjectAccess } from '@/lib/auth';
import { mutateDatabase } from '@/lib/db';
import { STANDARD_LIFECYCLE_PHASES, detectPhaseStage } from '@/lib/constructionRag';
import type { PhaseStageKey, ProjectPhase } from '@/lib/types';

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as {
    action?: 'create' | 'ensure_standard_phases' | 'ensure_execution_phase';
    projectId?: string;
    title?: string;
    stageKey?: PhaseStageKey;
  };

  if (!body.projectId) {
    return NextResponse.json({ error: 'شناسه پروژه الزامی است.' }, { status: 400 });
  }

  const access = requireProjectAccess(req, body.projectId, 'assign_tasks', await readDatabaseAsync());
  if ('errorStatus' in access) {
    return NextResponse.json({ error: access.errorMessage }, { status: access.errorStatus });
  }

  if (body.action === 'ensure_standard_phases' || body.action === 'ensure_execution_phase') {
    const result = await mutateDatabase((db) => {
      const existing = db.phases
        .filter((p) => p.projectId === body.projectId)
        .sort((a, b) => a.order - b.order);
      const existingStages = new Set(
        existing.map((p) => detectPhaseStage(p.title, p.stageKey))
      );
      const targets =
        body.action === 'ensure_execution_phase'
          ? STANDARD_LIFECYCLE_PHASES.filter((s) => s.stageKey === 'execution')
          : STANDARD_LIFECYCLE_PHASES;

      let maxOrder = existing.reduce((m, p) => Math.max(m, p.order), 0);
      const added: ProjectPhase[] = [];
      const now = new Date().toISOString();

      for (const std of targets) {
        if (!existingStages.has(std.stageKey)) {
          maxOrder += 1;
          const created: ProjectPhase = {
            id: `ph_${body.projectId}_${std.stageKey}_${Date.now()}_${added.length}`,
            projectId: body.projectId!,
            title: std.title,
            order: std.stageKey === 'phase_0' ? 0 : maxOrder,
            stageKey: std.stageKey,
          };
          db.phases.push(created);
          added.push(created);
        }
      }

      // Re-normalize phase order cleanly (keep phase_0 first if just added)
      const allProjectPhases = db.phases
        .filter((p) => p.projectId === body.projectId)
        .sort((a, b) => a.order - b.order);
      allProjectPhases.forEach((p, idx) => {
        p.order = idx + 1;
      });

      if (added.length > 0) {
        db.auditEvents.unshift({
          id: `aud_${Date.now()}_phstd`,
          projectId: body.projectId!,
          actorId: access.user.id,
          actorLabel: access.user.fullName,
          eventType: 'project_updated',
          title: 'تکمیل فازهای استاندارد چرخه ساخت',
          referenceLabel: added.map((a) => a.title).join('، '),
          createdAt: now,
        });
      }

      const executionPhase = allProjectPhases.find(
        (p) => detectPhaseStage(p.title, p.stageKey) === 'execution'
      );

      return { added, phases: allProjectPhases, executionPhase };
    });

    return NextResponse.json(result, { status: 201 });
  }

  if (!body.title?.trim()) {
    return NextResponse.json({ error: 'عنوان فاز الزامی است.' }, { status: 400 });
  }

  const created = await mutateDatabase((db) => {
    const projectPhases = db.phases.filter((p) => p.projectId === body.projectId);
    const maxOrder = projectPhases.reduce((m, p) => Math.max(m, p.order), 0);
    const now = new Date().toISOString();
    const phase: ProjectPhase = {
      id: `ph_${body.projectId}_${Date.now()}`,
      projectId: body.projectId!,
      title: body.title!.trim(),
      order: maxOrder + 1,
      stageKey: body.stageKey || detectPhaseStage(body.title!.trim()),
    };
    db.phases.push(phase);
    db.auditEvents.unshift({
      id: `aud_${Date.now()}_phc`,
      projectId: body.projectId!,
      actorId: access.user.id,
      actorLabel: access.user.fullName,
      eventType: 'project_updated',
      title: 'افزودن فاز جدید به پروژه',
      referenceLabel: phase.title,
      createdAt: now,
    });
    return phase;
  });

  return NextResponse.json({ phase: created }, { status: 201 });
}

export async function PATCH(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as {
    projectId?: string;
    id?: string;
    title?: string;
    direction?: 'up' | 'down';
  };

  if (!body.projectId || !body.id) {
    return NextResponse.json({ error: 'شناسه پروژه و فاز الزامی است.' }, { status: 400 });
  }

  const access = requireProjectAccess(req, body.projectId, 'assign_tasks', await readDatabaseAsync());
  if ('errorStatus' in access) {
    return NextResponse.json({ error: access.errorMessage }, { status: access.errorStatus });
  }

  const outcome = await mutateDatabase((db) => {
    const projectPhases = db.phases
      .filter((p) => p.projectId === body.projectId)
      .sort((a, b) => a.order - b.order);
    const idx = projectPhases.findIndex((p) => p.id === body.id);
    if (idx === -1) return { error: 'فاز مورد نظر یافت نشد.', status: 404 as const };

    const target = projectPhases[idx];
    const now = new Date().toISOString();

    if (body.title !== undefined) {
      const trimmed = body.title.trim();
      if (trimmed.length < 2) {
        return { error: 'عنوان فاز باید حداقل ۲ کاراکتر باشد.', status: 400 as const };
      }
      const prevTitle = target.title;
      target.title = trimmed;
      db.auditEvents.unshift({
        id: `aud_${Date.now()}_phe`,
        projectId: body.projectId!,
        actorId: access.user.id,
        actorLabel: access.user.fullName,
        eventType: 'project_updated',
        title: 'ویرایش عنوان فاز پروژه',
        referenceLabel: target.title,
        beforeValue: prevTitle,
        afterValue: target.title,
        createdAt: now,
      });
    }

    if (body.direction === 'up' && idx > 0) {
      const prev = projectPhases[idx - 1];
      const tmp = target.order;
      target.order = prev.order;
      prev.order = tmp;
    } else if (body.direction === 'down' && idx < projectPhases.length - 1) {
      const next = projectPhases[idx + 1];
      const tmp = target.order;
      target.order = next.order;
      next.order = tmp;
    }

    return { phase: target };
  });

  if ('error' in outcome) {
    return NextResponse.json({ error: outcome.error }, { status: outcome.status });
  }
  return NextResponse.json(outcome);
}

export async function DELETE(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as {
    projectId?: string;
    id?: string;
    reassignPhaseId?: string;
  };

  if (!body.projectId || !body.id) {
    return NextResponse.json({ error: 'شناسه پروژه و فاز الزامی است.' }, { status: 400 });
  }

  const access = requireProjectAccess(req, body.projectId, 'assign_tasks', await readDatabaseAsync());
  if ('errorStatus' in access) {
    return NextResponse.json({ error: access.errorMessage }, { status: access.errorStatus });
  }

  const outcome = await mutateDatabase((db) => {
    const projectPhases = db.phases
      .filter((p) => p.projectId === body.projectId)
      .sort((a, b) => a.order - b.order);

    if (projectPhases.length <= 1) {
      return {
        error: 'هر پروژه باید حداقل یک فاز فعال داشته باشد و آخرین فاز قابل حذف نیست.',
        status: 400 as const,
      };
    }

    const target = projectPhases.find((p) => p.id === body.id);
    if (!target) return { error: 'فاز مورد نظر یافت نشد.', status: 404 as const };

    const remaining = projectPhases.filter((p) => p.id !== body.id);
    const fallbackPhase =
      remaining.find((p) => p.id === body.reassignPhaseId) || remaining[0];

    // Reassign any tasks in this phase safely to fallbackPhase
    let movedCount = 0;
    for (const t of db.tasks) {
      if (t.projectId === body.projectId && t.phaseId === body.id) {
        t.phaseId = fallbackPhase.id;
        movedCount += 1;
      }
    }

    db.phases = db.phases.filter((p) => p.id !== body.id);
    // Normalize order numbers
    remaining.forEach((p, idx) => {
      p.order = idx + 1;
    });

    db.auditEvents.unshift({
      id: `aud_${Date.now()}_phd`,
      projectId: body.projectId!,
      actorId: access.user.id,
      actorLabel: access.user.fullName,
      eventType: 'project_updated',
      title: 'حذف فاز پروژه',
      referenceLabel: target.title,
      afterValue:
        movedCount > 0 ? `انتقال ${movedCount} کار به فاز «${fallbackPhase.title}»` : 'بدون کار منتقل‌شده',
      createdAt: new Date().toISOString(),
    });

    return { ok: true, movedCount, fallbackPhaseTitle: fallbackPhase.title };
  });

  if ('error' in outcome) {
    return NextResponse.json({ error: outcome.error }, { status: outcome.status });
  }
  return NextResponse.json(outcome);
}
