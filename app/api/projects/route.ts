import { NextRequest, NextResponse } from 'next/server';
import { requireAuth, requireProjectAccess } from '@/lib/auth';
import { deleteUploadedBuffer, mutateDatabase } from '@/lib/db';
import { addWorkdays, getTodayISODate, isValidISODate } from '@/lib/jalali';
import { createDefaultRolePermissions, getAccessibleProjects } from '@/lib/rbac';
import { STANDARD_LIFECYCLE_PHASES } from '@/lib/constructionRag';
import type { Project, ProjectRole, ProjectStatus } from '@/lib/types';

const VALID_PROJECT_STATUSES: ProjectStatus[] = [
  'active',
  'pending_start',
  'paused',
  'delayed',
  'completed',
  'draft',
];

export async function GET(req: NextRequest) {
  const auth = requireAuth(req);
  if ('errorStatus' in auth) {
    return NextResponse.json({ error: auth.errorMessage }, { status: auth.errorStatus });
  }
  return NextResponse.json({ projects: getAccessibleProjects(auth.db, auth.user.id) });
}

export async function POST(req: NextRequest) {
  const auth = requireAuth(req);
  if ('errorStatus' in auth) {
    return NextResponse.json({ error: auth.errorMessage }, { status: auth.errorStatus });
  }

  const body = (await req.json().catch(() => ({}))) as {
    title?: string;
    projectType?: string;
    startDate?: string;
    targetDurationDays?: number;
    managerId?: string;
    description?: string;
    status?: ProjectStatus;
    initialMembers?: Array<{ userId: string; projectRole?: ProjectRole }>;
  };

  if (!body.title || body.title.trim().length < 2) {
    return NextResponse.json({ error: 'عنوان پروژه الزامی است.' }, { status: 400 });
  }

  if (body.startDate !== undefined && !isValidISODate(body.startDate)) {
    return NextResponse.json({ error: 'تاریخ شروع پروژه معتبر نیست.' }, { status: 400 });
  }
  const duration = Math.max(10, Math.min(2000, Math.round(Number(body.targetDurationDays) || 120)));
  const startDate = body.startDate && isValidISODate(body.startDate) ? body.startDate : getTodayISODate();
  const endDate = addWorkdays(startDate, duration);

  const created = await mutateDatabase((db) => {
    const now = new Date().toISOString();
    const id = `prj_${Date.now()}`;
    const managerId =
      body.managerId && db.users.some((u) => u.id === body.managerId)
        ? body.managerId
        : auth.user.id;

    const project: Project = {
      id,
      title: body.title!.trim(),
      projectType: body.projectType?.trim() || 'مسکونی',
      status:
        body.status && VALID_PROJECT_STATUSES.includes(body.status) ? body.status : 'active',
      startDate,
      targetDurationDays: duration,
      endDate,
      managerId,
      description: body.description?.trim() || '',
      scheduleVersion: 1,
      createdAt: now,
      updatedAt: now,
    };
    db.projects.unshift(project);
    db.rolePermissions.push(createDefaultRolePermissions(id));

    const archTeamId = `tm_${id}_arch`;
    const civTeamId = `tm_${id}_civ`;
    db.teams.push(
      { id: archTeamId, projectId: id, name: 'تیم معماری', discipline: 'architecture' },
      { id: civTeamId, projectId: id, name: 'تیم عمران و سازه', discipline: 'civil' },
      { id: `tm_${id}_elc`, projectId: id, name: 'تیم تأسیسات برقی', discipline: 'electrical' },
      { id: `tm_${id}_mep`, projectId: id, name: 'تیم تأسیسات مکانیکی', discipline: 'mep' }
    );

    db.memberships.push({
      id: `mem_${Date.now()}_pm`,
      projectId: id,
      userId: managerId,
      teamId: archTeamId,
      projectRole: 'project_manager',
    });
    const assignedIds = new Set<string>([managerId]);
    if (managerId !== auth.user.id) {
      assignedIds.add(auth.user.id);
      db.memberships.push({
        id: `mem_${Date.now()}_creator`,
        projectId: id,
        userId: auth.user.id,
        teamId: archTeamId,
        projectRole: 'project_manager',
      });
    }

    if (Array.isArray(body.initialMembers)) {
      const projectTeams = db.teams.filter((t) => t.projectId === id);
      body.initialMembers.forEach((m, idx) => {
        if (!m?.userId || assignedIds.has(m.userId)) return;
        const userObj = db.users.find((u) => u.id === m.userId);
        if (!userObj) return;
        assignedIds.add(m.userId);
        const matchingTeam =
          projectTeams.find((t) => t.discipline === userObj.primaryDiscipline)?.id || archTeamId;
        db.memberships.push({
          id: `mem_${Date.now()}_init_${idx}`,
          projectId: id,
          userId: m.userId,
          teamId: matchingTeam,
          projectRole: m.projectRole || 'team_member',
        });
      });
    }

    for (const std of STANDARD_LIFECYCLE_PHASES) {
      db.phases.push({
        id: `ph_${id}_${std.stageKey}`,
        projectId: id,
        title: std.title,
        order: std.order,
        stageKey: std.stageKey,
      });
    }

    db.folders.push(
      { id: `fld_${id}_plans`, projectId: id, name: 'نقشه‌های معماری و اجرایی' },
      { id: `fld_${id}_bim`, projectId: id, name: 'مدل‌های BIM و فایل‌های IFC' },
      { id: `fld_${id}_proc`, projectId: id, name: 'فاکتورها و مدارک خرید' }
    );

    db.chatChannels.push({
      id: `ch_${id}_main`,
      projectId: id,
      name: `کانال هماهنگی ${project.title}`,
      subtitle: 'هماهنگی تیم پروژه',
      avatarInitials: project.title.slice(0, 2),
      avatarBg: '#0E7C7B',
      participantIds: Array.from(assignedIds),
    });

    db.auditEvents.unshift({
      id: `aud_${Date.now()}_prj`,
      projectId: id,
      actorId: auth.user.id,
      actorLabel: auth.user.fullName,
      eventType: 'project_updated',
      title: 'ایجاد پروژه جدید',
      referenceLabel: project.title,
      afterValue: `${project.projectType} · ${duration} روز کاری`,
      createdAt: now,
    });

    return project;
  });

  return NextResponse.json({ project: created }, { status: 201 });
}

export async function PATCH(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as {
    id?: string;
    title?: string;
    projectType?: string;
    startDate?: string;
    targetDurationDays?: number;
    managerId?: string;
    description?: string;
    status?: ProjectStatus;
  };
  if (!body.id) {
    return NextResponse.json({ error: 'شناسه پروژه الزامی است.' }, { status: 400 });
  }

  const access = requireProjectAccess(req, body.id, 'manage_roles');
  if ('errorStatus' in access) {
    return NextResponse.json({ error: access.errorMessage }, { status: access.errorStatus });
  }

  const updated = await mutateDatabase((db) => {
    const project = db.projects.find((p) => p.id === body.id);
    if (!project) return null;
    const prevTitle = project.title;
    if (body.title?.trim()) project.title = body.title.trim();
    if (body.projectType?.trim()) project.projectType = body.projectType.trim();
    if (body.description !== undefined) project.description = body.description.trim();
    if (body.status && VALID_PROJECT_STATUSES.includes(body.status)) {
      project.status = body.status;
    }
    if (body.startDate && isValidISODate(body.startDate)) {
      project.startDate = body.startDate;
    }
    if (body.targetDurationDays !== undefined) {
      const dur = Number(body.targetDurationDays);
      if (Number.isFinite(dur) && dur >= 1 && dur <= 3650) {
        project.targetDurationDays = Math.max(10, Math.round(dur));
      }
    }
    project.endDate = addWorkdays(project.startDate, project.targetDurationDays);
    if (body.managerId && db.users.some((u) => u.id === body.managerId)) {
      project.managerId = body.managerId;
    }
    project.updatedAt = new Date().toISOString();

    db.auditEvents.unshift({
      id: `aud_${Date.now()}_prje`,
      projectId: project.id,
      actorId: access.user.id,
      actorLabel: access.user.fullName,
      eventType: 'project_updated',
      title: 'ویرایش مشخصات پروژه',
      referenceLabel: project.title,
      beforeValue: prevTitle,
      afterValue: project.title,
      createdAt: project.updatedAt,
    });
    return project;
  });

  if (!updated) {
    return NextResponse.json({ error: 'پروژه یافت نشد.' }, { status: 404 });
  }
  return NextResponse.json({ project: updated });
}

export async function DELETE(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  let projectId = searchParams.get('id') || '';
  if (!projectId) {
    const body = (await req.json().catch(() => ({}))) as { id?: string };
    projectId = body.id || '';
  }
  if (!projectId) {
    return NextResponse.json({ error: 'شناسه پروژه الزامی است.' }, { status: 400 });
  }

  const access = requireProjectAccess(req, projectId, 'manage_roles');
  if ('errorStatus' in access) {
    return NextResponse.json({ error: access.errorMessage }, { status: access.errorStatus });
  }

  const deleted = await mutateDatabase((db) => {
    const idx = db.projects.findIndex((p) => p.id === projectId);
    if (idx === -1) return null;
    const [removed] = db.projects.splice(idx, 1);

    // Collect candidate storage keys belonging to this project before filtering
    const candidateKeys = new Set<string>();
    for (const f of db.files) {
      if (f.projectId === projectId) {
        for (const v of f.versions) {
          if (v.storageKey) candidateKeys.add(v.storageKey);
        }
      }
    }
    for (const m of db.meetings) {
      if (m.projectId === projectId && m.audioFileId) candidateKeys.add(m.audioFileId);
    }
    for (const msg of db.chatMessages) {
      if (msg.projectId === projectId && msg.audioFileId) candidateKeys.add(msg.audioFileId);
    }

    db.teams = db.teams.filter((t) => t.projectId !== projectId);
    db.memberships = db.memberships.filter((m) => m.projectId !== projectId);
    db.rolePermissions = db.rolePermissions.filter((rp) => rp.projectId !== projectId);
    db.scoreRevisions = db.scoreRevisions.filter((sr) => sr.projectId !== projectId);
    db.phases = db.phases.filter((ph) => ph.projectId !== projectId);
    db.tasks = db.tasks.filter((t) => t.projectId !== projectId);
    db.meetings = db.meetings.filter((m) => m.projectId !== projectId);
    db.chatChannels = db.chatChannels.filter((c) => c.projectId !== projectId);
    db.chatMessages = db.chatMessages.filter((m) => m.projectId !== projectId);
    db.reports = db.reports.filter((r) => r.projectId !== projectId);
    db.decisions = db.decisions.filter((d) => d.projectId !== projectId);
    db.folders = db.folders.filter((f) => f.projectId !== projectId);
    db.files = db.files.filter((f) => f.projectId !== projectId);
    db.notifications = db.notifications.filter((n) => n.projectId !== projectId);
    db.auditEvents = db.auditEvents.filter((a) => a.projectId !== projectId);
    db.purchases = db.purchases.filter((p) => p.projectId !== projectId);
    db.purchaseInvoices = db.purchaseInvoices.filter((i) => i.projectId !== projectId);
    db.materialUsages = db.materialUsages.filter((u) => u.projectId !== projectId);
    db.procurementDiscrepancies = db.procurementDiscrepancies.filter((d) => d.projectId !== projectId);
    db.bimVersions = db.bimVersions.filter((b) => b.projectId !== projectId);
    db.rateCatalogs = db.rateCatalogs.filter((c) => c.projectId !== projectId);
    db.bimMappings = db.bimMappings.filter((m) => m.projectId !== projectId);
    db.costEstimates = db.costEstimates.filter((e) => e.projectId !== projectId);
    db.delayInvestigations = db.delayInvestigations.filter((d) => d.projectId !== projectId);
    db.activityEvents = db.activityEvents.filter((e) => e.projectId !== projectId);
    if (db.bimLibraries) delete db.bimLibraries[projectId];
    if (db.bimCoordinateSystems) delete db.bimCoordinateSystems[projectId];

    // Check remaining references before unlinking physical uploads
    const stillReferenced = new Set<string>();
    for (const f of db.files) {
      for (const v of f.versions) {
        if (v.storageKey) stillReferenced.add(v.storageKey);
      }
    }
    for (const m of db.meetings) {
      if (m.audioFileId) stillReferenced.add(m.audioFileId);
    }
    for (const msg of db.chatMessages) {
      if (msg.audioFileId) stillReferenced.add(msg.audioFileId);
    }
    const keysToDelete = [...candidateKeys].filter((k) => !stillReferenced.has(k));

    return { removed, keysToDelete };
  });

  if (deleted) {
    for (const key of deleted.keysToDelete) {
      deleteUploadedBuffer(key);
    }
  }

  if (!deleted) {
    return NextResponse.json({ error: 'پروژه یافت نشد.' }, { status: 404 });
  }
  return NextResponse.json({ ok: true, deletedId: deleted.removed.id });
}

