import { readDatabaseAsync } from '@/lib/db';
import { organizationTeams, ORGANIZATION_UNITS, rolesForParty } from '@/lib/projectOrganization';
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
  const auth = requireAuth(req, await readDatabaseAsync());
  if ('errorStatus' in auth) {
    return NextResponse.json({ error: auth.errorMessage }, { status: auth.errorStatus });
  }
  return NextResponse.json({ projects: getAccessibleProjects(auth.db, auth.user.id) });
}

export async function POST(req: NextRequest) {
  const auth = requireAuth(req, await readDatabaseAsync());
  if ('errorStatus' in auth) {
    return NextResponse.json({ error: auth.errorMessage }, { status: auth.errorStatus });
  }

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return NextResponse.json({ error: 'بدنه درخواست JSON معتبر نیست.' }, { status: 400 });
  }
  if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
    return NextResponse.json({ error: 'ساختار بدنه درخواست نامعتبر است.' }, { status: 400 });
  }

  const body = rawBody as {
    title?: unknown;
    projectType?: unknown;
    startDate?: unknown;
    targetDurationDays?: unknown;
    managerId?: unknown;
    description?: unknown;
    status?: unknown;
    initialMembers?: unknown;
  };

  if (typeof body.title !== 'string' || body.title.trim().length < 2) {
    return NextResponse.json({ error: 'عنوان پروژه الزامی است و باید حداقل ۲ کاراکتر باشد.' }, { status: 400 });
  }
  if (body.projectType !== undefined && typeof body.projectType !== 'string') {
    return NextResponse.json({ error: 'نوع پروژه باید متن معتبر باشد.' }, { status: 400 });
  }
  if (body.description !== undefined && typeof body.description !== 'string') {
    return NextResponse.json({ error: 'توضیحات پروژه باید متن معتبر باشد.' }, { status: 400 });
  }
  if (body.status !== undefined) {
    if (typeof body.status !== 'string' || !VALID_PROJECT_STATUSES.includes(body.status as ProjectStatus)) {
      return NextResponse.json({ error: 'وضعیت انتخاب‌شده برای پروژه معتبر نیست.' }, { status: 400 });
    }
  }
  if (body.startDate !== undefined) {
    if (typeof body.startDate !== 'string' || !isValidISODate(body.startDate)) {
      return NextResponse.json({ error: 'تاریخ شروع پروژه معتبر نیست.' }, { status: 400 });
    }
  }
  let duration = 120;
  if (body.targetDurationDays !== undefined) {
    const parsedDur = Number(body.targetDurationDays);
    if (!Number.isFinite(parsedDur) || parsedDur < 10 || parsedDur > 2000) {
      return NextResponse.json(
        { error: 'مدت زمان هدف پروژه باید عددی بین ۱۰ تا ۲۰۰۰ روز کاری باشد.' },
        { status: 400 }
      );
    }
    duration = Math.round(parsedDur);
  }
  if (body.managerId !== undefined && typeof body.managerId !== 'string') {
    return NextResponse.json({ error: 'شناسه مدیر پروژه نامعتبر است.' }, { status: 400 });
  }
  if (body.initialMembers !== undefined && !Array.isArray(body.initialMembers)) {
    return NextResponse.json({ error: 'فهرست اعضای اولیه پروژه نامعتبر است.' }, { status: 400 });
  }
  const cleanTitle = body.title.trim();
  const cleanProjectType = typeof body.projectType === 'string' ? body.projectType.trim() : '';
  const cleanDescription = typeof body.description === 'string' ? body.description.trim() : '';
  const cleanStatus: ProjectStatus =
    typeof body.status === 'string' && VALID_PROJECT_STATUSES.includes(body.status as ProjectStatus)
      ? (body.status as ProjectStatus)
      : 'active';
  const cleanManagerId = typeof body.managerId === 'string' ? body.managerId : undefined;
  const cleanInitialMembers = Array.isArray(body.initialMembers)
    ? (body.initialMembers as Array<{ userId: string; projectRole?: ProjectRole;unitId?:string;positionTitle?:string }>)
    : undefined;
  if (cleanInitialMembers?.some(m => {
    const unit = ORGANIZATION_UNITS.find(u => u.id === m?.unitId);
    return !m?.userId || (m.unitId && !unit) || !rolesForParty(unit?.party ?? 'contractor').includes(m.projectRole ?? 'team_member');
  })) return NextResponse.json({error:'نقش عضو اولیه با واحد انتخابی سازگار نیست.'}, {status:400});
  const startDate =
    typeof body.startDate === 'string' && isValidISODate(body.startDate)
      ? body.startDate
      : getTodayISODate();
  const endDate = addWorkdays(startDate, duration);

  const created = await mutateDatabase((db) => {
    const now = new Date().toISOString();
    const id = `prj_${Date.now()}`;
    const managerId =
      cleanManagerId && db.users.some((u) => u.id === cleanManagerId)
        ? cleanManagerId
        : auth.user.id;

    const project: Project = {
      id,
      title: cleanTitle,
      projectType: cleanProjectType || 'مسکونی',
      status: cleanStatus,
      startDate,
      targetDurationDays: duration,
      endDate,
      managerId,
      description: cleanDescription,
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

    db.teams.push(...organizationTeams(id, db.teams));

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

    if (Array.isArray(cleanInitialMembers)) {
      const projectTeams = db.teams.filter((t) => t.projectId === id);
      cleanInitialMembers.forEach((m, idx) => {
        if (!m?.userId || assignedIds.has(m.userId)) return;
        const userObj = db.users.find((u) => u.id === m.userId);
        if (!userObj) return;
        assignedIds.add(m.userId);
        const matchingTeam = projectTeams.find(t =>
          (t.organizationUnitId ?? t.discipline) === (m.unitId || userObj.primaryDiscipline))?.id || archTeamId;
        db.memberships.push({
          id: `mem_${Date.now()}_init_${idx}`,
          projectId: id,
          userId: m.userId,
          teamId: matchingTeam,
          positionTitle: typeof m.positionTitle === 'string' ? m.positionTitle.trim().slice(0,120) : undefined,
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
  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return NextResponse.json({ error: 'بدنه درخواست JSON معتبر نیست.' }, { status: 400 });
  }
  if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
    return NextResponse.json({ error: 'ساختار بدنه درخواست نامعتبر است.' }, { status: 400 });
  }

  const body = rawBody as {
    id?: unknown;
    title?: unknown;
    projectType?: unknown;
    startDate?: unknown;
    targetDurationDays?: unknown;
    managerId?: unknown;
    description?: unknown;
    status?: unknown;
  };
  if (typeof body.id !== 'string' || !body.id.trim()) {
    return NextResponse.json({ error: 'شناسه پروژه الزامی است.' }, { status: 400 });
  }
  if (body.title !== undefined && (typeof body.title !== 'string' || body.title.trim().length < 2)) {
    return NextResponse.json({ error: 'عنوان پروژه باید متن معتبر با حداقل ۲ کاراکتر باشد.' }, { status: 400 });
  }
  if (body.projectType !== undefined && (typeof body.projectType !== 'string' || !body.projectType.trim())) {
    return NextResponse.json({ error: 'نوع پروژه معتبر نیست.' }, { status: 400 });
  }
  if (body.description !== undefined && typeof body.description !== 'string') {
    return NextResponse.json({ error: 'توضیحات پروژه باید متن باشد.' }, { status: 400 });
  }
  if (body.status !== undefined) {
    if (typeof body.status !== 'string' || !VALID_PROJECT_STATUSES.includes(body.status as ProjectStatus)) {
      return NextResponse.json({ error: 'وضعیت انتخاب‌شده برای پروژه معتبر نیست.' }, { status: 400 });
    }
  }
  if (body.startDate !== undefined) {
    if (typeof body.startDate !== 'string' || !isValidISODate(body.startDate)) {
      return NextResponse.json({ error: 'فرمت تاریخ شروع پروژه معتبر نیست.' }, { status: 400 });
    }
  }
  let validatedDuration: number | undefined;
  if (body.targetDurationDays !== undefined) {
    const dur = Number(body.targetDurationDays);
    if (!Number.isFinite(dur) || dur < 10 || dur > 3650) {
      return NextResponse.json(
        { error: 'مدت زمان هدف پروژه باید عددی بین ۱۰ تا ۳۶۵۰ روز کاری باشد.' },
        { status: 400 }
      );
    }
    validatedDuration = Math.round(dur);
  }
  if (body.managerId !== undefined && typeof body.managerId !== 'string') {
    return NextResponse.json({ error: 'شناسه مدیر پروژه معتبر نیست.' }, { status: 400 });
  }

  const projectId = body.id;
  const access = requireProjectAccess(req, projectId, 'manage_roles', await readDatabaseAsync());
  if ('errorStatus' in access) {
    return NextResponse.json({ error: access.errorMessage }, { status: access.errorStatus });
  }

  const outcome = await mutateDatabase((db) => {
    const project = db.projects.find((p) => p.id === projectId);
    if (!project) return { error: 'پروژه یافت نشد.', status: 404 as const };
    if (typeof body.managerId === 'string') {
      if (!db.users.some((u) => u.id === body.managerId)) {
        return { error: 'مدیر پروژه انتخاب‌شده یافت نشد.', status: 400 as const };
      }
      project.managerId = body.managerId;
    }
    const prevTitle = project.title;
    if (typeof body.title === 'string') project.title = body.title.trim();
    if (typeof body.projectType === 'string') project.projectType = body.projectType.trim();
    if (typeof body.description === 'string') project.description = body.description.trim();
    if (typeof body.status === 'string') {
      project.status = body.status as ProjectStatus;
    }
    if (typeof body.startDate === 'string') {
      project.startDate = body.startDate;
    }
    if (validatedDuration !== undefined) {
      project.targetDurationDays = validatedDuration;
    }
    project.endDate = addWorkdays(project.startDate, project.targetDurationDays);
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
    return { project };
  });

  if ('error' in outcome) {
    return NextResponse.json({ error: outcome.error }, { status: outcome.status });
  }
  return NextResponse.json({ project: outcome.project });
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

  const access = requireProjectAccess(req, projectId, 'manage_roles', await readDatabaseAsync());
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
    db.projectInvitations = db.projectInvitations?.filter((i) => i.projectId !== projectId);
    db.designCases = db.designCases?.filter((item) => item.projectId !== projectId);
    db.designDocumentPages = db.designDocumentPages?.filter((item) => item.projectId !== projectId);
    db.designResponsibilityRules = db.designResponsibilityRules?.filter((item) => item.projectId !== projectId);
    db.researchScenarios = db.researchScenarios?.filter((item) => item.projectId !== projectId);
    db.scoreRevisions = db.scoreRevisions.filter((sr) => sr.projectId !== projectId);
    db.phases = db.phases.filter((ph) => ph.projectId !== projectId);
    db.tasks = db.tasks.filter((t) => t.projectId !== projectId);
    db.meetings = db.meetings.filter((m) => m.projectId !== projectId);
    db.chatChannels = db.chatChannels.filter((c) => c.projectId !== projectId);
    db.chatMessages = db.chatMessages.filter((m) => m.projectId !== projectId);
    db.reports = db.reports.filter((r) => r.projectId !== projectId);
    db.decisions = db.decisions.filter((d) => d.projectId !== projectId);
    db.folders = db.folders.filter((f) => f.projectId !== projectId);
    db.scheduleHistory = db.scheduleHistory?.filter(s => s.projectId !== projectId);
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

