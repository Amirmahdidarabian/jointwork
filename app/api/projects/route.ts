import { NextRequest, NextResponse } from 'next/server';
import { requireAuth, requireProjectAccess } from '@/lib/auth';
import { mutateDatabase } from '@/lib/db';
import { addWorkdays } from '@/lib/jalali';
import { createDefaultRolePermissions, getAccessibleProjects } from '@/lib/rbac';
import type { Project, ProjectStatus } from '@/lib/types';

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
  };

  if (!body.title || body.title.trim().length < 2) {
    return NextResponse.json({ error: 'عنوان پروژه الزامی است.' }, { status: 400 });
  }

  const duration = Math.max(10, Math.min(2000, Math.round(Number(body.targetDurationDays) || 120)));
  const startDate = body.startDate && /^\d{4}-\d{2}-\d{2}$/.test(body.startDate) ? body.startDate : '2026-12-06';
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
      status: body.status || 'active',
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
    if (managerId !== auth.user.id) {
      db.memberships.push({
        id: `mem_${Date.now()}_creator`,
        projectId: id,
        userId: auth.user.id,
        teamId: archTeamId,
        projectRole: 'project_manager',
      });
    }

    db.phases.push(
      { id: `ph_${id}_1`, projectId: id, title: 'فاز ۱ — طراحی و نقشه‌های اجرایی', order: 1 },
      { id: `ph_${id}_2`, projectId: id, title: 'فاز ۲ — اسکلت و سفت‌کاری', order: 2 },
      { id: `ph_${id}_3`, projectId: id, title: 'فاز ۳ — تأسیسات و نازک‌کاری', order: 3 }
    );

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
      participantIds: Array.from(new Set([managerId, auth.user.id])),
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
    if (body.status) project.status = body.status;
    if (body.startDate && /^\d{4}-\d{2}-\d{2}$/.test(body.startDate)) {
      project.startDate = body.startDate;
    }
    if (body.targetDurationDays !== undefined) {
      project.targetDurationDays = Math.max(10, Math.round(Number(body.targetDurationDays)));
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
