import test from 'node:test';
import assert from 'node:assert/strict';
import { approveDesignCase, compareResearchLabels, refreshDesignPreview, searchDesignDocuments, updateReviewStatus } from './designChanges';
import type { DesignCase, DesignDocumentPage } from './designChangeTypes';
import { getTeamParty, organizationTeams, ORGANIZATION_UNITS, positionsForTeam, PROJECT_PARTIES } from './projectOrganization';
import { captureSchedule } from './db';
import { projectDestination, reviewQueue } from './workflow';
import { canReadVersion, visibleNotifications, canExecuteTask, hasProjectPermission } from './rbac';
import { createSeedDatabase } from './seed';

const projectId = 'prj_aftab';
const managerId = 'usr_amir';
const referenceAt = '2026-12-01T09:00:00.000Z';

function makeCase(): DesignCase {
  return {
    id: 'chg_test', projectId, authorId: managerId, title: 'هماهنگی بازشوی نما', kind: 'conditional',
    description: 'تغییر پس از کنترل بازشو', condition: 'کنترل ارتفاع بازشو', referenceAt,
    evidence: [{ type: 'request', authorId: managerId, quote: 'تغییر پس از کنترل بازشو' }],
    status: 'draft', reviews: [], taskLinks: [], createdAt: referenceAt, updatedAt: referenceAt, history: [],
  };
}

test('organization template preserves existing teams and keeps owner and external parties out of internal access', () => {
  const db = createSeedDatabase();
  db.teams.push(...organizationTeams(projectId, db.teams));
  const teams = db.teams.filter((team) => team.projectId === projectId);
  assert.equal(teams.length, ORGANIZATION_UNITS.length);
  assert.equal(new Set(teams.map(getTeamParty)).size, PROJECT_PARTIES.length);
  assert.equal(organizationTeams(projectId, teams).length, 0);
  const architecture = teams.find((team) => team.discipline === 'architecture' && !team.organizationUnitId);
  assert.ok(positionsForTeam(architecture).includes('سرپرست معماری'));
  assert.ok(positionsForTeam(architecture).includes('عضو تیم معماری'));
  const member = db.memberships.find((entry) => entry.userId === 'usr_sara' && entry.projectId === projectId)!;
  for (const role of ['client', 'partner'] as const) {
    member.projectRole = role;
    assert.equal(hasProjectPermission(db, member.userId, projectId, 'view_project'), false);
    assert.equal(hasProjectPermission(db, member.userId, projectId, 'approve_changes'), false);
  }
});

test('document search returns the applicable version of project pages at decision time', () => {
  const db = createSeedDatabase();
  const oldPage: DesignDocumentPage = {
    id: 'old', projectId, fileId: 'fil_1', version: 1, page: 3, text: 'جزئیات بازشو نما',
    approvedAt: '2026-11-30T07:00:00.000Z', effectiveFrom: '2026-11-30T07:00:00.000Z',
    availableFrom: '2026-11-30T07:00:00.000Z', registeredBy: managerId, registeredAt: referenceAt,
  };
  db.designDocumentPages = [
    oldPage, { ...oldPage, id: 'another-project', projectId: 'prj_sepehr' },
    { ...oldPage, id: 'invalid-file', fileId: 'missing-file' },
    { ...oldPage, id: 'new', version: 2, availableFrom: '2026-12-04T08:00:00.000Z', effectiveFrom: '2026-12-05T00:00:00.000Z' },
  ];
  assert.deepEqual(searchDesignDocuments(db, projectId, referenceAt, 'بازشو').map(({ id }) => id), ['old']);
  assert.deepEqual(searchDesignDocuments(db, projectId, '2026-12-04T09:00:00.000Z', 'بازشو').map(({ id }) => id), ['old']);
  assert.deepEqual(searchDesignDocuments(db, projectId, '2026-12-05T09:00:00.000Z', 'بازشو').map(({ id }) => id), ['new']);
});

test('condition, required review and matching Gantt version gate the first schedule change and approval is idempotent', () => {
  const db = createSeedDatabase();
  db.tasks = db.tasks.filter((task) => task.projectId !== projectId);
  const project = db.projects.find((entry) => entry.id === projectId)!;
  const team = db.memberships.find((member) => member.projectId === projectId && member.userId === 'usr_sara')!;
  db.designResponsibilityRules = [{ id: 'rule', projectId, teamId: team.teamId, keyword: 'بازشو', required: true }];
  const item = makeCase();
  item.verifiedBy = managerId;
  updateReviewStatus(item, db);
  assert.equal(item.status, 'needs_evidence');
  item.conditionResolution = 'تراز کنترل شد.';
  updateReviewStatus(item, db);
  assert.equal(item.status, 'awaiting_assignment');
  assert.throws(() => approveDesignCase(db, item, managerId), /پاسخ‌های لازم/);
  item.reviews.push({ teamId: team.teamId, reviewerId: team.userId, required: true, opinion: 'agree' });
  updateReviewStatus(item, db);
  assert.equal(item.status, 'ready');
  item.scheduleSpec = { kind: 'add_task', newTaskTitle: 'اصلاح بازشو', newTaskDurationDays: 2, newTaskPredecessorIds: [] };
  assert.equal(refreshDesignPreview(db, item)?.baseScheduleVersion, project.scheduleVersion);
  project.scheduleVersion += 1;
  assert.throws(() => approveDesignCase(db, item, managerId), /نسخهٔ گانت/);
  const version = project.scheduleVersion;
  refreshDesignPreview(db, item);
  assert.throws(() => approveDesignCase(db, item, managerId), /مسئول اجرا/);
  item.assigneeId = team.userId;
  approveDesignCase(db, item, managerId);
  approveDesignCase(db, item, managerId);
  assert.equal(project.scheduleVersion, version + 1);
  assert.equal(db.tasks.filter((task) => task.projectId === projectId && task.title === 'اصلاح بازشو').length, 1);
  assert.equal(db.decisions.filter((decision) => decision.id === item.decisionId).length, 1);
});

test('research metrics compare evidence, type and sets of teams and tasks', () => {
  const metrics = compareResearchLabels(
    { kind: 'commitment', evidenceId: 'doc-2', teams: ['architecture', 'civil'], tasks: ['task-1', 'task-2'] },
    { kind: 'decision', evidenceId: 'scenario_excerpt', teams: ['architecture'], tasks: ['task-2', 'task-3'] },
  );
  assert.equal(metrics.kindCorrect, false);
  assert.equal(metrics.evidenceCorrect, false);
  assert.equal(metrics.teams.f1, 2 / 3);
  assert.equal(metrics.tasks.f1, 0.5);
  assert.deepEqual(metrics.tasks.extra, ['task-3']);
});

test('switching projects preserves the module but never a previous record', () => {
  for (const path of ['tasks/tsk_1/delay','meetings/m1','decisions/c1','files/evidence']) {
    assert.equal(projectDestination('/projects/old/'+path,'new-id'),'/projects/new-id/'+path.split('/')[0]);
  }
  assert.equal(projectDestination('/reports/1','next'),'/projects/next/reports');
  assert.equal(projectDestination('/approvals','next'),'/approvals?projectId=next');
});

test('approval queue counts only actionable items for the current project and role', () => {
  const db = createSeedDatabase();
  const state = {rolePermissions:db.rolePermissions, myRoles:{[projectId]:'project_manager' as const},
    tasks:[{...db.tasks[0],projectId,status:'pending_review' as const}], reports:[], decisions:[],
    designInbox:[{id:'case',title:'case',projectId,status:'ready' as const,actionable:true,
      reviewer:false, manager:true,author:false,assignee:false}]};
  assert.equal(reviewQueue(state).count,2);
  assert.equal(reviewQueue(state,'different').count,0);
  state.designInbox[0].actionable = false;
  assert.equal(reviewQueue(state,projectId).count,1);
  assert.equal(reviewQueue({...state,myRoles:{[projectId]:'team_member'}}).count,0);
});

test('approval of a financial case leaves the Gantt and its version untouched', () => {
  const db = createSeedDatabase();
  const before = JSON.stringify([db.projects,db.tasks]);
  const item = makeCase();
  item.condition = '';
  item.verifiedBy = managerId;
  item.impactType = 'cost';
  item.reportId = 'rep_1';
  updateReviewStatus(item,db);
  approveDesignCase(db,item,managerId);
  assert.equal(JSON.stringify([db.projects,db.tasks]),before);
  assert.equal(db.decisions[0].reportId,item.reportId);
  assert.equal(db.decisions[0].impactType,'cost');
  assert.equal(db.decisions[0].scheduleSpec,undefined);
});

test('client notification is restricted to the referred case, and never grants task privileges', () => {
  const db = createSeedDatabase();
  const userId = 'usr_reza';
  db.memberships.find(m => m.userId === userId && m.projectId === projectId)!.projectRole = 'client';
  assert.equal(canExecuteTask(db,userId,projectId),false);
  const item = makeCase();
  item.clientId = userId;
  db.designCases = [item];
  db.notifications = ['other',item.id].map(id => ({id,userId,projectId,title:'نظر',body:'متن مشترک',
    category:'decision',linkHref:`/projects/${projectId}/client#${id}`,read:false,createdAt:referenceAt}));
  assert.deepEqual(visibleNotifications(db,userId).map(n => n.id),[item.id]);
  item.clientId = undefined;
  assert.deepEqual(visibleNotifications(db,userId),[]);
});

test('file access follows version-specific task assignment', () => {
  const db = createSeedDatabase();
  const file = db.files.find(f => f.id === 'fil_1')!;
  const version = file.versions[0];
  const task = db.tasks.find(t => t.projectId === projectId)!;
  version.taskIds = [task.id];
  task.assigneeId = 'usr_reza';
  assert.equal(canReadVersion(db,'usr_reza',projectId,file.id,version.version),true);
  task.assigneeId = 'usr_parsa';
  assert.equal(canReadVersion(db,'usr_reza',projectId,file.id,version.version),false);
  assert.equal(canReadVersion(db,managerId,projectId,file.id,version.version),true);
});

test('historical task names survive later schedule updates and duplicate captures', () => {
  const db = createSeedDatabase();
  captureSchedule(db,referenceAt);
  const project = db.projects.find(p => p.id === projectId)!;
  const task = db.tasks.find(t => t.projectId === projectId)!;
  const old = task.title;
  project.scheduleVersion++;
  task.title = 'تغییر نام';
  captureSchedule(db,'2026-12-02T11:00:00Z');
  captureSchedule(db,'2026-12-02T11:30:00Z');
  const list = db.scheduleHistory!.filter(h => h.projectId === projectId);
  assert.equal(list.length,2);
  assert.equal(list[0].tasks.find(t => t.id === task.id)?.title,old);
  assert.equal(list[1].tasks.find(t => t.id === task.id)?.title,task.title);
});
