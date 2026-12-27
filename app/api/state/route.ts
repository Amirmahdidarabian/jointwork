import { readDatabaseAsync } from '@/lib/db';
import { isPortalRole } from '@/lib/projectOrganization';
import { NextRequest, NextResponse } from 'next/server';
import { requireAuth, sanitizeUser, sanitizeUserForPeer } from '@/lib/auth';
import {
  getAccessibleProjects, visibleNotifications, canReadVersion,
  getEligibleReportRecipients,
  getUserProjectRole,
  hasProjectPermission,
} from '@/lib/rbac';
import { evaluateLockedDateConflicts } from '@/lib/scheduler';
import { computeEmployeePerformance } from '@/lib/recommendations';
import {
  DEFAULT_APPEARANCE,
  getDefaultAiSettings,
  sanitizeAppearancePreferences,
} from '@/lib/ollama';
import {
  compareChatMessages,
  DEFAULT_CHAT_PAGE_LIMIT,
  sliceChatChannelMessages,
} from '@/lib/chatPagination';
import type { ChatMessage, ProjectRole, ScheduleConflict } from '@/lib/types';

export async function GET(req: NextRequest) {
  const auth = requireAuth(req, await readDatabaseAsync());
  if ('errorStatus' in auth) {
    return NextResponse.json({ error: auth.errorMessage }, { status: auth.errorStatus });
  }

  const { user, db } = auth;
  const accessibleProjects = getAccessibleProjects(db, user.id);
  const projectIds = new Set(accessibleProjects.map((p) => p.id));

  const myRoles: Record<string, ProjectRole> = {};
  const eligibleRecipientsByProject: Record<
    string,
    Array<{ userId: string; fullName: string; roleLabel: string; jobTitle: string }>
  > = {};

  const scheduleConflictsByProject: Record<string, ScheduleConflict[]> = {};
  const activityLogProjectIds = new Set<string>();
  const meetingProjectIds = new Set<string>();
  const manageMembersProjectIds = new Set<string>();
  const procurementProjectIds = new Set<string>();
  const auditProjectIds = new Set<string>();

  for (const p of accessibleProjects) {
    const role = getUserProjectRole(db, user.id, p.id);
    if (role) myRoles[p.id] = role;
    eligibleRecipientsByProject[p.id] = getEligibleReportRecipients(db, p.id, user.id);
    const pTasks = db.tasks.filter((t) => t.projectId === p.id);
    scheduleConflictsByProject[p.id] = evaluateLockedDateConflicts(pTasks);
    if (hasProjectPermission(db, user.id, p.id, 'view_activity_logs')) {
      activityLogProjectIds.add(p.id);
      auditProjectIds.add(p.id);
    }
    if (
      hasProjectPermission(db, user.id, p.id, 'approve_changes') ||
      hasProjectPermission(db, user.id, p.id, 'manage_roles')
    ) {
      auditProjectIds.add(p.id);
    }
    if (hasProjectPermission(db, user.id, p.id, 'access_meetings')) {
      meetingProjectIds.add(p.id);
    }
    if (hasProjectPermission(db, user.id, p.id, 'manage_members')) {
      manageMembersProjectIds.add(p.id);
    }
    if (
      hasProjectPermission(db, user.id, p.id, 'manage_procurement') ||
      hasProjectPermission(db, user.id, p.id, 'verify_invoices')
    ) {
      procurementProjectIds.add(p.id);
    }
  }

  const memberships = db.memberships.filter((m) => projectIds.has(m.projectId));
  const managedUserIds = new Set<string>(
    memberships
      .filter((m) => manageMembersProjectIds.has(m.projectId))
      .map((m) => m.userId)
  );
  const memberUserIds = new Set<string>([
    user.id,
    ...memberships.map((m) => m.userId),
    ...db.users.filter((u) => u.createdByUserId === user.id).map((u) => u.id),
  ]);
  const users = db.users
    .filter((u) => memberUserIds.has(u.id))
    .map((u) =>
      sanitizeUserForPeer(
        u,
        u.id === user.id || u.createdByUserId === user.id || managedUserIds.has(u.id)
      )
    );

  const employeePerformanceByUser: Record<string, ReturnType<typeof computeEmployeePerformance>> = {};
  for (const u of users) {
    if (u.id === user.id || managedUserIds.has(u.id)) {
      employeePerformanceByUser[u.id] = computeEmployeePerformance(db, u.id, projectIds);
    }
  }

  const canViewAnyActivity = activityLogProjectIds.size > 0;
  const activityEvents = db.activityEvents.filter((ev) => {
    if (ev.userId === user.id) return true;
    if (!canViewAnyActivity || !ev.projectId) return false;
    return activityLogProjectIds.has(ev.projectId);
  });

  const aiSettings = db.aiSettings || getDefaultAiSettings();
  const myPreferences = sanitizeAppearancePreferences(
    db.userPreferences?.[user.id],
    DEFAULT_APPEARANCE
  );

  const integrations = {
    geminiConfigured: Boolean(
      process.env.GEMINI_API_KEY &&
        process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY' &&
        process.env.GEMINI_API_KEY.trim().length >= 10
    ),
    ifcWorkerConfigured: Boolean(process.env.IFC_WORKER_URL && process.env.IFC_WORKER_URL.trim().length > 5),
    taxProviderConfigured: Boolean(
      process.env.TAX_VERIFICATION_API_URL && process.env.TAX_VERIFICATION_API_URL.trim().length > 5
    ),
    ollamaBaseUrl: aiSettings.ollamaBaseUrl,
  };

  return NextResponse.json({
    currentUser: sanitizeUser(user),
    myRoles,
    myPreferences,
    aiSettings,
    users,
    projects: accessibleProjects,
    designInbox: (db.designCases ?? []).flatMap((item) => {
      if (!projectIds.has(item.projectId)) return [];
      const reviewer = item.reviews.some((review) => review.reviewerId === user.id || review.delegatedToId === user.id);
      const manager = hasProjectPermission(db, user.id, item.projectId, 'approve_changes');
      const assigned = item.assigneeId === user.id || Boolean(item.decisionId && db.tasks.some(t =>
        t.projectId === item.projectId && t.sourceDecisionId === item.decisionId && t.assigneeId === user.id));
      const mine = item.authorId === user.id || assigned || reviewer;
      if ((!mine && !manager) || (item.status === 'rejected' && !mine)) return [];
      const awaitingOpinion = item.reviews.some(r => !r.opinion && (
        (r.reviewerId === user.id && (!r.delegatedToId || r.memberNote)) ||
        (r.delegatedToId === user.id && !r.memberNote)));
      const actionable = !['approved','rejected','client_review'].includes(item.status) &&
        (awaitingOpinion || (manager && (item.status !== 'in_review' ||
          !item.reviews.length || item.reviews.some(r => r.opinion && r.opinion !== 'agree'))));
      return [{ actionable, reportId: item.reportId, decisionId: item.decisionId, location: item.location, id: item.id, projectId: item.projectId, title: item.title, status: item.status,
        reviewer, assignee: assigned, manager, author: item.authorId === user.id }];
    }),
    portalProjects: db.memberships.flatMap((membership) => {
      if (membership.userId !== user.id || !isPortalRole(membership.projectRole)) return [];
      const project = db.projects.find((item) => item.id === membership.projectId);
      return project ? [{ id: project.id, title: project.title, role: membership.projectRole }] : [];
    }),
    teams: db.teams.filter((t) => projectIds.has(t.projectId)),
    memberships,
    rolePermissions: db.rolePermissions.filter((rp) => projectIds.has(rp.projectId)),
    rubrics: db.rubrics,
    skillAssessments: db.skillAssessments.filter(
      (s) => s.userId === user.id || managedUserIds.has(s.userId)
    ),
    scoreRevisions: db.scoreRevisions.filter(
      (sr) =>
        projectIds.has(sr.projectId) &&
        (sr.userId === user.id ||
          (manageMembersProjectIds.has(sr.projectId) && managedUserIds.has(sr.userId)))
    ),
    phases: db.phases.filter((ph) => projectIds.has(ph.projectId)),
    tasks: db.tasks.filter((t) => projectIds.has(t.projectId)),
    meetings: db.meetings.filter((m) => meetingProjectIds.has(m.projectId)),
    ...(() => {
      const chatChannels = db.chatChannels.filter(
        (c) => projectIds.has(c.projectId) && c.participantIds.includes(user.id)
      );
      const chatMessages: ChatMessage[] = [];
      const chatHasMoreByChannel: Record<string, boolean> = {};
      for (const ch of chatChannels) {
        const chMsgs = db.chatMessages.filter(
          (m) => m.channelId === ch.id && m.projectId === ch.projectId
        );
        const slice = sliceChatChannelMessages(chMsgs, { limit: DEFAULT_CHAT_PAGE_LIMIT });
        chatMessages.push(...slice.messages);
        chatHasMoreByChannel[ch.id] = slice.hasMoreOlder;
      }
      chatMessages.sort(compareChatMessages);
      return { chatChannels, chatMessages, chatHasMoreByChannel };
    })(),
    reports: db.reports.filter(r => projectIds.has(r.projectId)).map(r => ({...r,
      attachments:(r.attachments ?? []).filter(a => db.files.some(f => f.id === a.fileId && f.projectId === r.projectId &&
        canReadVersion(db,user.id,f.projectId,f.id,f.currentVersion)))})),
    decisions: db.decisions.filter((d) => projectIds.has(d.projectId)),
    folders: db.folders.filter((f) => projectIds.has(f.projectId)),
    files: db.files.filter(f => projectIds.has(f.projectId)).flatMap(f => {
      const versions = f.versions.filter(v => canReadVersion(db,user.id,f.projectId,f.id,v.version));
      if (!versions.length) return [];
      const latest = versions.reduce((a,b) => a.version > b.version ? a : b);
      return [{...f, versions, currentVersion:latest.version, name: latest.version === f.currentVersion ? f.name : latest.fileName}];
    }),
    notifications: visibleNotifications(db, user.id),
    auditEvents: db.auditEvents.filter((a) => auditProjectIds.has(a.projectId)),
    // Sensitive financial & procurement records gated by explicit procurement/finance permissions
    purchases: db.purchases.filter((p) => procurementProjectIds.has(p.projectId)),
    purchaseInvoices: db.purchaseInvoices.filter((inv) => procurementProjectIds.has(inv.projectId)),
    materialUsages: db.materialUsages.filter((u) => procurementProjectIds.has(u.projectId)),
    procurementDiscrepancies: db.procurementDiscrepancies.filter((d) =>
      procurementProjectIds.has(d.projectId)
    ),
    bimVersions: db.bimVersions.filter((b) => projectIds.has(b.projectId)),
    bimLibraries: Object.fromEntries(
      Object.entries(db.bimLibraries || {}).filter(([pid]) => projectIds.has(pid))
    ),
    bimCoordinateSystems: Object.fromEntries(
      Object.entries(db.bimCoordinateSystems || {}).filter(([pid]) => projectIds.has(pid))
    ),
    rateCatalogs: db.rateCatalogs.filter((c) => projectIds.has(c.projectId)),
    bimMappings: db.bimMappings.filter((m) => projectIds.has(m.projectId)),
    costEstimates: db.costEstimates.filter((e) => projectIds.has(e.projectId)),
    delayInvestigations: db.delayInvestigations.filter((d) => activityLogProjectIds.has(d.projectId)),
    activityEvents,
    scheduleConflictsByProject,
    employeePerformanceByUser,
    eligibleRecipientsByProject,
    integrations,
  });
}
