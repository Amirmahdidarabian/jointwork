import { readDatabaseAsync } from '@/lib/db';
import { getTeamParty, isPortalRole, rolesForParty } from '@/lib/projectOrganization';
import { createProjectInvitation } from '@/lib/projectInvitations';
import { NextRequest, NextResponse } from 'next/server';
import { requireAuth, requireProjectAccess, sanitizeUser } from '@/lib/auth';
import { mutateDatabase } from '@/lib/db';
import { computeOverallSkillScore } from '@/lib/recommendations';
import { createDefaultRolePermissions, hasProjectPermission, isSystemAdminUser, PROJECT_ROLE_LABELS } from '@/lib/rbac';
import type {
  DisciplineKey,
  PermissionKey,
  ProjectRole,
  ScoreRevisionRecord,
} from '@/lib/types';

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as {
    action?:
      | 'upsert_user'
      | 'update_membership'
      | 'remove_membership'
      | 'update_role_permissions'
      | 'save_skill_assessment'
      | 'update_rubric_criteria'
      | 'create_score_revision'
      | 'review_score_revision'
      | 'invite_user';
    projectId?: string;
    userId?: string;
    membershipId?: string;
    fullName?: string;
    jobTitle?: string;
    email?: string;
    phone?: string;
    primaryDiscipline?: DisciplineKey;
    weeklyCapacityHours?: number;
    teamId?: string;
    projectRole?: ProjectRole;
    role?: ProjectRole;
    positionTitle?: string;
    permissions?: Partial<Record<PermissionKey, boolean>>;
    discipline?: DisciplineKey;
    scores?: Record<string, number>;
    notes?: string;
    criteria?: Array<{ id: string; label: string; weight: number }>;
    // Score revision fields
    revisionId?: string;
    criterionId?: string;
    criterionLabel?: string;
    previousScore?: number;
    proposedScore?: number;
    finalScore?: number;
    reason?: string;
    proposedBy?: 'ai' | 'manager';
    supportingTaskIds?: string[];
    decision?: 'approved' | 'edited' | 'rejected';
  };

  const projectId = (body.projectId || '').trim();
  const requiredPerm: PermissionKey =
    body.action === 'update_role_permissions' ? 'manage_roles' : 'manage_members';

  // Allow adding/editing people-bank contacts even before creating a first project
  const access =
    !projectId && body.action === 'upsert_user'
      ? requireAuth(req, await readDatabaseAsync())
      : projectId
        ? requireProjectAccess(req, projectId, requiredPerm, await readDatabaseAsync())
        : { errorStatus: 400, errorMessage: 'شناسه پروژه الزامی است.' };

  if ('errorStatus' in access) {
    return NextResponse.json({ error: access.errorMessage }, { status: access.errorStatus });
  }

  const now = new Date().toISOString();

  const proposedTitle = typeof body.positionTitle === 'string' ? body.positionTitle.trim().slice(0, 120) : undefined;
  const existingMembership = access.db.memberships.find(
    (membership) => membership.projectId === projectId && membership.userId === body.userId
  );
  if (projectId && body.teamId &&
      !access.db.teams.some((team) => team.projectId === projectId && team.id === body.teamId)) {
    return NextResponse.json({ error: 'تیم انتخاب‌شده متعلق به این پروژه نیست.' }, { status: 400 });
  }
  if (projectId && body.projectRole && (body.action === 'upsert_user' || body.action === 'update_membership')) {
    const team = access.db.teams.find(
      (entry) => entry.projectId === projectId && entry.id === (body.teamId || existingMembership?.teamId)
    );
    if (!rolesForParty(getTeamParty(team)).includes(body.projectRole) ||
        (isPortalRole(body.projectRole) && !team)) {
      return NextResponse.json({ error: 'نقش با طرف پروژه و تیم انتخاب‌شده سازگار نیست.' }, { status: 400 });
    }
    const changingManager = existingMembership?.projectRole !== body.projectRole &&
      (existingMembership?.projectRole === 'project_manager' || body.projectRole === 'project_manager');
    if (changingManager && !hasProjectPermission(access.db, access.user.id, projectId, 'manage_roles')) {
      return NextResponse.json({ error: 'تغییر نقش مدیر پروژه به مجوز مدیریت نقش‌ها نیاز دارد.' }, { status: 403 });
    }
  }

  if (body.action === 'invite_user') {
    const invited = await mutateDatabase((db) => {
      if (!hasProjectPermission(db, access.user.id, projectId, 'manage_members')) return null;
      const user = db.users.find((entry) => entry.id === body.userId && !entry.passwordHash);
      if (!user || !db.memberships.some((entry) => entry.userId === user.id && entry.projectId === projectId)) return null;
      const result = createProjectInvitation(projectId, user.id);
      db.projectInvitations = (db.projectInvitations ?? []).filter(
        (invitation) => invitation.userId !== user.id && invitation.expiresAt > now
      );
      db.projectInvitations.push(result.invitation);
      return { path: `/activate?token=${result.token}`, expiresAt: result.invitation.expiresAt };
    });
    return invited
      ? NextResponse.json(invited, { headers: { 'Cache-Control': 'no-store' } })
      : NextResponse.json({ error: 'برای این فرد امکان ساخت دعوت‌نامه وجود ندارد.' }, { status: 409 });
  }


  if (body.action === 'upsert_user') {
    if (!body.fullName?.trim() || !body.jobTitle?.trim()) {
      return NextResponse.json({ error: 'نام کامل و عنوان شغلی الزامی است.' }, { status: 400 });
    }
    if (body.membershipId !== undefined && (!body.membershipId || typeof body.membershipId !== 'string' || !projectId || !body.userId)) {
      return NextResponse.json({ error: 'شناسه عضویت پروژه نامعتبر است.' }, { status: 400 });
    }
    const result = await mutateDatabase((db) => {
      // Editing an assigned member must never create a new person or recreate a removed membership.
      if (body.membershipId) {
        const membership = db.memberships.find(m =>
          m.id === body.membershipId && m.projectId === projectId && m.userId === body.userId
        );
        if (!membership) return { error: 'این عضویت دیگر در پروژه وجود ندارد.', status: 409 };
        if (!hasProjectPermission(db, access.user.id, projectId, 'manage_members')) return null;
        if (body.projectRole) {
          const team = db.teams.find(t => t.projectId === projectId && t.id === (body.teamId || membership.teamId));
          if ((body.teamId && !team) || !rolesForParty(getTeamParty(team)).includes(body.projectRole) || (isPortalRole(body.projectRole) && !team)) {
            return { error: 'نقش با تیم انتخاب‌شده سازگار نیست.', status: 400 };
          }
          if (membership.projectRole !== body.projectRole && (membership.projectRole === 'project_manager' || body.projectRole === 'project_manager') &&
            !hasProjectPermission(db, access.user.id, projectId, 'manage_roles')) {
            return { error: 'تغییر نقش مدیر پروژه به مجوز مدیریت نقش‌ها نیاز دارد.', status: 403 };
          }
        }
      }
      let user = body.userId ? db.users.find((u) => u.id === body.userId) : undefined;
      if (body.userId && !user) return { error: 'کاربر مورد نظر یافت نشد.', status: 404 };
      if (user) {
        const canEditTarget =
          user.id === access.user.id ||
          user.createdByUserId === access.user.id ||
          (projectId &&
            db.memberships.some((m) => m.projectId === projectId && m.userId === user!.id));
        if (!canEditTarget) {
          return null;
        }
        if (body.membershipId && typeof body.email === 'string' && !body.email.trim() && user.passwordHash && !user.username) {
          return { error: 'این کاربر برای ورود به حساب به ایمیل نیاز دارد.', status: 400 };
        }
        user.fullName = body.fullName!.trim();
        user.jobTitle = body.jobTitle!.trim();
        if (body.email?.trim() || (body.membershipId && typeof body.email === 'string')) user.email = body.email!.trim();
        if (body.phone !== undefined) user.phone = body.phone.trim();
        if (body.primaryDiscipline) user.primaryDiscipline = body.primaryDiscipline;
        if (body.weeklyCapacityHours !== undefined) {
          user.weeklyCapacityHours = Math.max(8, Math.min(80, Number(body.weeklyCapacityHours)));
        }
      } else {
        const initials = body.fullName!
          .trim()
          .split(/\s+/)
          .slice(0, 2)
          .map((p) => p[0] || '')
          .join('');
        const created = {
          id: `usr_${Date.now()}`,
          fullName: body.fullName!.trim(),
          jobTitle: body.jobTitle!.trim(),
          email: body.email?.trim() || `user${Date.now()}@jointwork.local`,
          phone: body.phone?.trim() || '',
          avatarInitials: initials || 'ک',
          avatarColor: '#0E7C7B',
          primaryDiscipline: body.primaryDiscipline || 'architecture',
          weeklyCapacityHours: Math.max(8, Math.min(80, Number(body.weeklyCapacityHours) || 40)),
          createdByUserId: access.user.id,
          createdAt: now,
        };
        db.users.push(created);
        user = created;
      }

      const activeUser = user;
      if (projectId && body.projectRole) {
        const defaultTeam =
          body.teamId || existingMembership?.teamId ||
          db.teams.find((t) => t.projectId === projectId && getTeamParty(t) === 'contractor' && t.discipline === activeUser.primaryDiscipline)?.id ||
          db.teams.find((t) => t.projectId === projectId)?.id ||
          '';
        const existingMem = db.memberships.find(
          (m) => m.projectId === projectId && m.userId === activeUser.id
        );
        if (existingMem) {
          const previousRole = existingMem.projectRole;
          const previousTeam = existingMem.teamId;
          existingMem.projectRole = body.projectRole;
          if (proposedTitle !== undefined) existingMem.positionTitle = proposedTitle;
          if (defaultTeam) existingMem.teamId = defaultTeam;
          if (body.membershipId && (previousRole !== existingMem.projectRole || previousTeam !== existingMem.teamId)) {
            db.auditEvents.unshift({
              id: `aud_${Date.now()}_mem`,
              projectId,
              actorId: access.user.id,
              actorLabel: access.user.fullName,
              eventType: 'role_updated',
              title: 'به‌روزرسانی عضویت در پروژه',
              referenceLabel: activeUser.fullName,
              beforeValue: PROJECT_ROLE_LABELS[previousRole],
              afterValue: PROJECT_ROLE_LABELS[existingMem.projectRole],
              createdAt: now,
            });
          }
        } else {
          db.memberships.push({
            id: `mem_${Date.now()}`,
            projectId,
            userId: activeUser.id,
            teamId: defaultTeam,
            projectRole: body.projectRole,
            positionTitle: proposedTitle,
          });
        }
        for (const ch of db.chatChannels) {
          if (ch.projectId === projectId && !ch.participantIds.includes(activeUser.id)) {
            ch.participantIds.push(activeUser.id);
          }
        }
      }

      return { user: sanitizeUser(activeUser) };
    });
    if (!result) {
      return NextResponse.json({ error: 'شما مجوز ویرایش این کاربر را ندارید.' }, { status: 403 });
    }
    if ('error' in result) return NextResponse.json({ error: result.error }, { status: result.status });
    return NextResponse.json(result);
  }

  if (body.action === 'update_membership') {
    if (!body.userId || !body.projectRole) {
      return NextResponse.json({ error: 'کاربر و نقش پروژه الزامی است.' }, { status: 400 });
    }
    await mutateDatabase((db) => {
      const mem = db.memberships.find(
        (m) => m.projectId === projectId && m.userId === body.userId
      );
      const prevRole = mem ? PROJECT_ROLE_LABELS[mem.projectRole] : 'بدون عضویت';
      if (mem) {
        mem.projectRole = body.projectRole!;
        if (proposedTitle !== undefined) mem.positionTitle = proposedTitle;
        if (body.teamId) mem.teamId = body.teamId;
      } else {
        const targetUser = db.users.find((u) => u.id === body.userId);
        const teamId =
          body.teamId ||
          db.teams.find(
            (t) => t.projectId === projectId && getTeamParty(t) === 'contractor' && t.discipline === targetUser?.primaryDiscipline
          )?.id ||
          db.teams.find((t) => t.projectId === projectId)?.id ||
          '';
        db.memberships.push({
          id: `mem_${Date.now()}`,
          projectId,
          userId: body.userId!,
          teamId,
          projectRole: body.projectRole!,
          positionTitle: proposedTitle,
        });
      }
      for (const ch of db.chatChannels) {
        if (ch.projectId === projectId && !ch.participantIds.includes(body.userId!)) {
          ch.participantIds.push(body.userId!);
        }
      }
      const targetUser = db.users.find((u) => u.id === body.userId);
      db.auditEvents.unshift({
        id: `aud_${Date.now()}_mem`,
        projectId,
        actorId: access.user.id,
        actorLabel: access.user.fullName,
        eventType: 'role_updated',
        title: mem ? 'به‌روزرسانی نقش عضو در پروژه' : 'افزودن عضو از بانک افراد به پروژه',
        referenceLabel: targetUser?.fullName || body.userId!,
        beforeValue: prevRole,
        afterValue: PROJECT_ROLE_LABELS[body.projectRole!],
        createdAt: now,
      });
    });
    return NextResponse.json({ ok: true });
  }

  if (body.action === 'remove_membership') {
    if (!body.userId) {
      return NextResponse.json({ error: 'شناسه کاربر الزامی است.' }, { status: 400 });
    }
    if (body.membershipId !== undefined && (typeof body.membershipId !== 'string' || !body.membershipId)) {
      return NextResponse.json({ error: 'شناسه عضویت پروژه نامعتبر است.' }, { status: 400 });
    }
    const outcome = await mutateDatabase((db) => {
      const project = db.projects.find((p) => p.id === projectId);
      if (project && project.managerId === body.userId) {
        return { error: 'مدیر اصلی پروژه قابل حذف نیست؛ ابتدا مدیر پروژه را در تنظیمات پروژه تغییر دهید.', status: 400 as const };
      }
      const idx = db.memberships.findIndex(
        (m) => m.projectId === projectId && m.userId === body.userId && (!body.membershipId || m.id === body.membershipId)
      );
      if (idx === -1) {
        return { error: 'این کاربر در این پروژه عضو نیست.', status: 404 as const };
      }
      const removed = db.memberships[idx];
      db.memberships.splice(idx, 1);
      for (const ch of db.chatChannels) {
        if (ch.projectId === projectId) {
          ch.participantIds = ch.participantIds.filter((id) => id !== body.userId);
        }
      }
      const targetUser = db.users.find((u) => u.id === body.userId);
      db.auditEvents.unshift({
        id: `aud_${Date.now()}_rem_mem`,
        projectId,
        actorId: access.user.id,
        actorLabel: access.user.fullName,
        eventType: 'role_updated',
        title: 'حذف عضو از پروژه',
        referenceLabel: targetUser?.fullName || body.userId!,
        beforeValue: PROJECT_ROLE_LABELS[removed.projectRole],
        afterValue: 'حذف‌شده از پروژه',
        createdAt: now,
      });
      return { ok: true as const };
    });
    if ('error' in outcome) {
      return NextResponse.json({ error: outcome.error }, { status: outcome.status });
    }
    return NextResponse.json({ ok: true });
  }

  if (body.action === 'update_role_permissions') {
    const role = body.role;
    if (!role || isPortalRole(role) || !body.permissions || !Object.hasOwn(PROJECT_ROLE_LABELS, role)) {
      return NextResponse.json({ error: 'نقش و ماتریس دسترسی الزامی است.' }, { status: 400 });
    }
    const updated = await mutateDatabase((db) => {
      let matrix = db.rolePermissions.find((rp) => rp.projectId === projectId);
      if (!matrix) {
        matrix = createDefaultRolePermissions(projectId);
        db.rolePermissions.push(matrix);
      }
      matrix.roles[role] = {
        ...matrix.roles[role],
        ...body.permissions!,
      };
      // Guard: project_manager always keeps manage_roles & view_project
      if (body.role === 'project_manager') {
        matrix.roles.project_manager.manage_roles = true;
        matrix.roles.project_manager.view_project = true;
      }
      db.auditEvents.unshift({
        id: `aud_${Date.now()}_perm`,
        projectId,
        actorId: access.user.id,
        actorLabel: access.user.fullName,
        eventType: 'role_updated',
        title: 'به‌روزرسانی دسترسی‌های نقش پروژه',
        referenceLabel: PROJECT_ROLE_LABELS[body.role!],
        createdAt: now,
      });
      return matrix;
    });
    return NextResponse.json({ rolePermissions: updated });
  }

  if (body.action === 'update_rubric_criteria') {
    if (!isSystemAdminUser(access.db, access.user.id)) {
      return NextResponse.json(
        { error: 'تنها مدیر کل سامانه می‌تواند معیارهای مشترک ارزیابی رشته‌ها را تغییر دهد.' },
        { status: 403 }
      );
    }
    if (!body.discipline || !Array.isArray(body.criteria) || body.criteria.length === 0) {
      return NextResponse.json({ error: 'فهرست معیارهای ارزیابی معتبر نیست.' }, { status: 400 });
    }
    const updated = await mutateDatabase((db) => {
      const rubric = db.rubrics.find((r) => r.discipline === body.discipline);
      if (!rubric) return null;
      rubric.criteria = body.criteria!.map((c, idx) => ({
        id: typeof c.id === 'string' && c.id.trim() ? c.id.trim() : `${body.discipline}_crit_${idx + 1}`,
        label: typeof c.label === 'string' && c.label.trim() ? c.label.trim() : `معیار ${idx + 1}`,
        weight: Math.max(0.5, Math.min(5, Number(c.weight) || 1)),
      }));
      // Recompute overall scores consistently for ALL assessments of this shared discipline rubric
      for (const a of db.skillAssessments) {
        if (a.discipline === body.discipline) {
          a.overallScore = computeOverallSkillScore(rubric, a.scores);
        }
      }
      return rubric;
    });
    if (!updated) return NextResponse.json({ error: 'رشته تخصصی یافت نشد.' }, { status: 404 });
    return NextResponse.json({ rubric: updated });
  }

  if (body.action === 'save_skill_assessment') {
    if (!body.userId || !body.discipline || !body.scores) {
      return NextResponse.json({ error: 'اطلاعات ارزیابی مهارت ناقص است.' }, { status: 400 });
    }
    const outcome = await mutateDatabase((db) => {
      const isMember = db.memberships.some(
        (m) => m.projectId === projectId && m.userId === body.userId
      );
      if (!isMember) {
        return { error: 'کاربر انتخاب‌شده عضو این پروژه نیست.', status: 403 as const };
      }
      const rubric = db.rubrics.find((r) => r.discipline === body.discipline);
      if (!rubric) return { error: 'رشته تخصصی یافت نشد.', status: 404 as const };
      const clamped: Record<string, number> = {};
      for (const c of rubric.criteria) {
        const raw = Number(body.scores![c.id] ?? 0);
        if (!Number.isFinite(raw)) {
          return { error: 'مقدار امتیاز مهارت معتبر نیست.', status: 400 as const };
        }
        clamped[c.id] = Math.min(100, Math.max(0, Math.round(raw)));
      }
      const overall = computeOverallSkillScore(rubric, clamped);
      let existing = db.skillAssessments.find(
        (a) => a.userId === body.userId && a.discipline === body.discipline
      );
      if (existing) {
        existing.scores = clamped;
        existing.overallScore = overall;
        existing.notes = body.notes?.trim() ?? existing.notes;
        existing.updatedBy = access.user.id;
        existing.updatedAt = now;
      } else {
        existing = {
          id: `sk_${Date.now()}`,
          userId: body.userId!,
          discipline: body.discipline!,
          scores: clamped,
          overallScore: overall,
          notes: body.notes?.trim() || '',
          updatedBy: access.user.id,
          updatedAt: now,
        };
        db.skillAssessments.push(existing);
      }
      const targetUser = db.users.find((u) => u.id === body.userId);
      db.auditEvents.unshift({
        id: `aud_${Date.now()}_sk`,
        projectId,
        actorId: access.user.id,
        actorLabel: access.user.fullName,
        eventType: 'skill_revised',
        title: 'ثبت ارزیابی مهارت عضو تیم',
        referenceLabel: `${targetUser?.fullName || body.userId} (${rubric.title})`,
        afterValue: `امتیاز کل ${overall} از ۱۰۰`,
        createdAt: now,
      });
      return { assessment: existing };
    });
    if ('error' in outcome) {
      return NextResponse.json({ error: outcome.error }, { status: outcome.status });
    }
    return NextResponse.json({ assessment: outcome.assessment });
  }

  if (body.action === 'create_score_revision') {
    if (!body.userId || !body.discipline || !body.criterionId || body.proposedScore === undefined) {
      return NextResponse.json({ error: 'اطلاعات پیشنهاد اصلاح امتیاز ناقص است.' }, { status: 400 });
    }
    const proposedRaw = Number(body.proposedScore);
    if (!Number.isFinite(proposedRaw)) {
      return NextResponse.json({ error: 'امتیاز پیشنهادی معتبر نیست.' }, { status: 400 });
    }
    const outcome = await mutateDatabase((db) => {
      const isMember = db.memberships.some(
        (m) => m.projectId === projectId && m.userId === body.userId
      );
      if (!isMember) {
        return { error: 'کاربر انتخاب‌شده عضو این پروژه نیست.', status: 403 as const };
      }
      const rubric = db.rubrics.find((r) => r.discipline === body.discipline);
      const assessment = db.skillAssessments.find(
        (a) => a.userId === body.userId && a.discipline === body.discipline
      );
      const criterion = rubric?.criteria.find((c) => c.id === body.criterionId);
      const prev = assessment?.scores[body.criterionId!] ?? body.previousScore ?? 75;
      const proposed = Math.min(100, Math.max(0, Math.round(proposedRaw)));
      const rec: ScoreRevisionRecord = {
        id: `srev_${Date.now()}`,
        userId: body.userId!,
        projectId,
        discipline: body.discipline!,
        criterionId: body.criterionId!,
        criterionLabel: body.criterionLabel || criterion?.label || body.criterionId!,
        originalScore: prev,
        proposedScore: proposed,
        finalScore: null,
        status: 'pending_review',
        reason: body.reason?.trim() || 'پیشنهاد اصلاح بر اساس شواهد عملکرد در پروژه',
        proposedBy: body.proposedBy || 'manager',
        supportingRecordIds: body.supportingTaskIds ?? [],
        supportingSummary: body.reason?.trim() || 'بر اساس سوابق کارهای انجام‌شده در پروژه',
        createdAt: now,
      };
      db.scoreRevisions.unshift(rec);
      return { revision: rec };
    });
    if ('error' in outcome) {
      return NextResponse.json({ error: outcome.error }, { status: outcome.status });
    }
    return NextResponse.json({ revision: outcome.revision }, { status: 201 });
  }

  if (body.action === 'review_score_revision') {
    if (!body.revisionId || !body.decision) {
      return NextResponse.json({ error: 'شناسه رکورد و تصمیم بررسی الزامی است.' }, { status: 400 });
    }
    const reviewed = await mutateDatabase((db) => {
      const rec = db.scoreRevisions.find(
        (r) => r.id === body.revisionId && r.projectId === projectId
      );
      if (!rec) return null;
      const isApproved = body.decision === 'approved' || body.decision === 'edited';
      const rawFinal =
        body.finalScore !== undefined ? Number(body.finalScore) : rec.proposedScore;
      const finalScore = !isApproved
        ? rec.originalScore
        : Math.min(100, Math.max(0, Math.round(Number.isFinite(rawFinal) ? rawFinal : rec.proposedScore)));
      rec.status = isApproved ? 'approved' : 'rejected';
      rec.finalScore = isApproved ? finalScore : null;
      rec.reviewerId = access.user.id;
      if (body.reason?.trim()) rec.reason = body.reason.trim();
      rec.reviewedAt = now;

      if (isApproved) {
        const rubric = db.rubrics.find((r) => r.discipline === rec.discipline);
        const assessment = db.skillAssessments.find(
          (a) => a.userId === rec.userId && a.discipline === rec.discipline
        );
        if (assessment && rubric) {
          assessment.scores[rec.criterionId] = finalScore;
          assessment.overallScore = computeOverallSkillScore(rubric, assessment.scores);
          assessment.updatedBy = access.user.id;
          assessment.updatedAt = now;
        }
      }

      const targetUser = db.users.find((u) => u.id === rec.userId);
      db.auditEvents.unshift({
        id: `aud_${Date.now()}_srev`,
        projectId,
        actorId: access.user.id,
        actorLabel: access.user.fullName,
        eventType: 'skill_revised',
        title: 'تأیید/اصلاح سابقه امتیاز ارزیابی',
        referenceLabel: `${targetUser?.fullName || rec.userId} — ${rec.criterionLabel}`,
        beforeValue: `${rec.originalScore} (پیشنهادی ${rec.proposedScore})`,
        afterValue: !isApproved ? 'ردشده' : `نهایی ${finalScore}`,
        createdAt: now,
      });

      return rec;
    });
    if (!reviewed) return NextResponse.json({ error: 'رکورد اصلاح امتیاز یافت نشد.' }, { status: 404 });
    return NextResponse.json({ revision: reviewed });
  }

  return NextResponse.json({ error: 'عملیات تیم نامعتبر است.' }, { status: 400 });
}
