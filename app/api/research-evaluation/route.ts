import { readDatabaseAsync } from '@/lib/db';
import { randomUUID } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { AIProviderError, runDesignResearchModel } from '@/lib/ai';
import { requireAuth } from '@/lib/auth';
import { mutateDatabase } from '@/lib/db';
import {
  asDate,
  asText,
  compareResearchLabels,
  DesignWorkflowError,
  documentCitation,
  parseResearchLabel,

  requireText,
  searchDesignDocuments,
  validDocumentPages,
} from '@/lib/designChanges';
import type { ResearchRun, ResearchScenario } from '@/lib/designChangeTypes';
import { hasProjectPermission } from '@/lib/rbac';
import type { DatabaseState } from '@/lib/types';

function readAccess(db: DatabaseState, projectId: string, userId: string) {
  const project = db.projects.find((item) => item.id === projectId);
  if (!project || !hasProjectPermission(db, userId, projectId, 'view_project')) {
    throw new DesignWorkflowError('پروژهٔ پژوهش در دسترس نیست.', 403);
  }
  return { project, manager: hasProjectPermission(db, userId, projectId, 'approve_changes') };
}

function getScenario(db: DatabaseState, projectId: string, id: string, userId: string, manager: boolean) {
  const scenario = db.researchScenarios?.find((item) => item.projectId === projectId && item.id === id);
  if (!scenario || !((manager && scenario.authorId === userId) || scenario.reviewerIds.includes(userId))) {
    throw new DesignWorkflowError('سناریو در دسترس نیست.', 404);
  }
  return scenario;
}

function labelOptions(scenario: ResearchScenario) {
  return { teamIds: scenario.candidates.teams.map((item) => item.id),
    taskIds: scenario.candidates.tasks.map((item) => item.id),
    evidenceIds: ['scenario_excerpt', ...scenario.documents.map((item) => item.id)] };
}

function publicScenario(scenario: ResearchScenario, userId: string, manager: boolean) {
  const owner = manager && scenario.authorId === userId;
  const complete = scenario.reviewerIds.every((reviewerId) =>
    scenario.annotations.some((annotation) => annotation.userId === reviewerId));
  return {
    ...scenario,
    owner,
    annotations: owner && complete ? scenario.annotations : scenario.annotations.filter((item) => item.userId === userId),
    reference: owner ? scenario.reference : undefined,
    locked: Boolean(scenario.reference),
    runs: owner ? scenario.runs : [],
    observations: owner ? scenario.observations : [],
    metrics: owner && scenario.reference ? scenario.runs.map((run) =>
      ({ mode: run.mode, ...compareResearchLabels(scenario.reference!, run.output) })) : [],
  };
}

function fail(error: unknown) {
  if (error instanceof DesignWorkflowError || error instanceof AIProviderError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  console.error('Research evaluation failed', error instanceof Error ? error.name : 'unknown');
  return NextResponse.json({ error: 'اجرای آزمایش یا ثبت داده انجام نشد.' }, { status: 500 });
}

export async function GET(req: NextRequest) {
  const auth = requireAuth(req, await readDatabaseAsync());
  if ('errorStatus' in auth) return NextResponse.json({ error: auth.errorMessage }, { status: auth.errorStatus });
  try {
    const projectId = req.nextUrl.searchParams.get('projectId') || '';
    const { manager } = readAccess(auth.db, projectId, auth.user.id);
    const cases = (auth.db.researchScenarios ?? [])
      .filter((item) => item.projectId === projectId &&
        ((manager && item.authorId === auth.user.id) || item.reviewerIds.includes(auth.user.id)))
      .map((item) => publicScenario(item, auth.user.id, manager));
    return NextResponse.json({scenarios:cases, canCreate:manager, history: manager ?
      (auth.db.scheduleHistory ?? []).filter(s => s.projectId === projectId) : []});
  } catch (error) {
    return fail(error);
  }
}

export async function POST(req: NextRequest) {
  const auth = requireAuth(req, await readDatabaseAsync());
  if ('errorStatus' in auth) return NextResponse.json({ error: auth.errorMessage }, { status: auth.errorStatus });
  try {
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new DesignWorkflowError('درخواست نامعتبر است.');
    const projectId = requireText(body.projectId, 120, 'پروژه را مشخص کنید.');
    if (body.action === 'run') {
      const { manager } = readAccess(auth.db, projectId, auth.user.id);
      const scenario = getScenario(auth.db, projectId, body.id, auth.user.id, manager);
      if (!manager || scenario.authorId !== auth.user.id || !scenario.reference) {
        throw new DesignWorkflowError('پژوهشگر بعد از ثبت پاسخ مرجع می‌تواند آزمایش را اجرا کند.', 403);
      }
      const modes = ['without_retrieval', 'with_retrieval'] as const;
      const runs: ResearchRun[] = [];
      for (const mode of modes) {
        const documents = mode === 'with_retrieval' ? scenario.documents : [];
        const started = Date.now();
        const result = await runDesignResearchModel(JSON.stringify({
          text: scenario.input, inputEvidenceId: 'scenario_excerpt', referenceAt: scenario.referenceAt, scheduleVersion: scenario.scheduleVersion,
          teams: scenario.candidates.teams, tasks: scenario.candidates.tasks, documents,
        }), auth.db.aiSettings);
        if (!result.output || typeof result.output !== 'object' || Array.isArray(result.output)) {
          throw new DesignWorkflowError('مدل خروجی قابل اندازه‌گیری نداد.', 422);
        }
        runs.push({ mode, model: result.model, provider: result.provider,
          output: parseResearchLabel(result.output as Record<string, unknown>, {
            ...labelOptions(scenario), evidenceIds: ['scenario_excerpt', ...documents.map((item) => item.id)],
          }),
          elapsedMs: Date.now() - started, createdAt: new Date().toISOString() });
      }
      await mutateDatabase((db) => {
        const currentAccess = readAccess(db, projectId, auth.user.id);
        const current = getScenario(db, projectId, scenario.id, auth.user.id, currentAccess.manager);
        if (!currentAccess.manager || current.authorId !== auth.user.id || !current.reference) {
          throw new DesignWorkflowError('دسترسی اجرای پژوهش تغییر کرده است.', 403);
        }
        current.runs.push(...runs);
      });
      return NextResponse.json({ ok: true });
    }
    const result = await mutateDatabase((db) => {
      const { manager } = readAccess(db, projectId, auth.user.id);
      if (body.action === 'create') {
        if (!manager || body.deidentified !== true) {
          throw new DesignWorkflowError('پژوهشگر باید دادهٔ مجاز و ناشناس‌شده را تأیید کند.', 403);
        }
        const reviewerIds: string[] = Array.isArray(body.reviewerIds) ? [...new Set<string>(body.reviewerIds)] : [];
        if (reviewerIds.length !== 2 || reviewerIds.includes(auth.user.id) || reviewerIds.some((id) =>
          typeof id !== 'string' || !hasProjectPermission(db, id, projectId, 'view_project'))) {
          throw new DesignWorkflowError('دو ارزیاب متفاوت از اعضای پروژه را انتخاب کنید.');
        }
        const input = requireText(body.input, 6000, 'گزیدهٔ ناشناس‌شدهٔ مکالمه را ثبت کنید.');
        const referenceAt = asDate(body.referenceAt || new Date().toISOString(), true);
        const candidatePages = searchDesignDocuments(db, projectId, referenceAt, input);
        const rank = new Map(candidatePages.map((entry, index) => [entry.id, index]));
        const eligiblePages = validDocumentPages(db, projectId, referenceAt);
        const redactions = Array.isArray(body.documents) ? body.documents : [];
        const docs: ResearchScenario['documents'] = redactions.slice(0, 10).map((entry: { pageId?: string; citation?: string; text?: string }) => {
          const page = eligiblePages.find((item) => item.id === entry.pageId);
          if (!page) throw new DesignWorkflowError('شاهد پژوهشی باید از نسخهٔ معتبر در تاریخ سناریو انتخاب شود.');
          return { id: page.id, citation: asText(entry.citation, 180) || documentCitation(db, page),
            text: requireText(entry.text, 2000, 'متن ناشناس‌شدهٔ شاهد را وارد کنید.') };
        });
        if (!docs.length) throw new DesignWorkflowError('حداقل یک شاهد معتبر و ناشناس‌شده برای مقایسه ثبت کنید.');
        const uniqueDocs = [...new Map(docs.map((item) => [item.id, item] as const)).values()];
        const snapshot = db.scheduleHistory?.filter(s => s.projectId === projectId && s.capturedAt <= referenceAt).at(-1);
        if (body.scheduleVersion != null && Number(body.scheduleVersion) !== (snapshot?.version ?? 0)) {
          throw new DesignWorkflowError('نسخهٔ مرجع تغییر کرده است. تاریخ و فعالیت‌ها را دوباره بررسی کنید.',409);
        }
        const projectTasks = snapshot?.tasks ?? [];
        const taskIds: string[] = Array.isArray(body.taskIds) ? body.taskIds : [];
        if (taskIds.length > 150 || taskIds.some((id) => !projectTasks.some((task) => task.id === id))) {
          throw new DesignWorkflowError('فعالیت‌های سناریو باید از برنامهٔ این پروژه باشند و حداکثر ۱۵۰ مورد باشند.');
        }
        const tasks = projectTasks.filter(task => taskIds.includes(task.id)).map(({id,title}) => ({
          id, title: db.users.reduce((value,u,i) => u.fullName ? value.replaceAll(u.fullName,'فرد '+(i+1)) : value,title)
            .replace(/[\w.+-]+@[\w.-]+/g,'[ایمیل]').replace(/[۰-۹0-9]{8,}/g,'[شماره]'),
        }));
        const item: ResearchScenario = {
          id: `study_${randomUUID()}`, projectId, authorId: auth.user.id, input,
          title: requireText(body.title, 150, 'نام سناریو را وارد کنید.'),
          referenceAt, scheduleVersion: snapshot?.version ?? 0,
          candidates: { teams: db.teams.filter((team) => team.projectId === projectId).map((team) => ({ id: team.id, label: team.name })), tasks },
          documents: uniqueDocs.sort((a, b) =>
            (rank.get(a.id) ?? 99) - (rank.get(b.id) ?? 99)),
          reviewerIds, annotations: [], runs: [], observations: [], createdAt: new Date().toISOString(),
        };
        (db.researchScenarios ??= []).unshift(item);
        return { id: item.id };
      }
      const scenario = getScenario(db, projectId, body.id, auth.user.id, manager);
      if (body.action === 'label') {
        if (!scenario.reviewerIds.includes(auth.user.id) || scenario.reference) {
          throw new DesignWorkflowError('برچسب‌گذاری به این ارزیاب اختصاص ندارد یا پاسخ مرجع قفل شده است.', 403);
        }
        if (!body.label || typeof body.label !== 'object') throw new DesignWorkflowError('برچسب را وارد کنید.');
        const label = parseResearchLabel(body.label, labelOptions(scenario));
        scenario.annotations = scenario.annotations.filter((item) => item.userId !== auth.user.id);
        scenario.annotations.push({ userId: auth.user.id, label, at: new Date().toISOString() });
      } else if (body.action === 'reference') {
        if (!manager || scenario.authorId !== auth.user.id || scenario.reference ||
            !scenario.reviewerIds.every((id) => scenario.annotations.some((item) => item.userId === id))) {
          throw new DesignWorkflowError('هر دو ارزیابی مستقل باید ثبت شده باشند.', 409);
        }
        if (!body.label || typeof body.label !== 'object') throw new DesignWorkflowError('پاسخ مرجع را وارد کنید.');
        scenario.reference = parseResearchLabel(body.label, labelOptions(scenario));
      } else if (body.action === 'observation') {
        if (!manager || scenario.authorId !== auth.user.id) throw new DesignWorkflowError('مجوز ثبت نتیجه را ندارید.', 403);
        const subject = requireText(body.subject, 40, 'شناسهٔ ناشناس آزمودنی را وارد کنید.');
        const elapsedSec = Number(body.elapsedSec);
        const corrections = Number(body.corrections);
        const order = Number(body.order);
        if ((body.mode !== 'usual' && body.mode !== 'assisted') || (order !== 1 && order !== 2) ||
            !Number.isFinite(elapsedSec) || elapsedSec <= 0 || !Number.isInteger(corrections) || corrections < 0) {
          throw new DesignWorkflowError('زمان، ترتیب و تعداد اصلاحات باید معتبر باشند.');
        }
        scenario.observations = scenario.observations.filter((entry) => entry.subject !== subject || entry.mode !== body.mode);
        if (scenario.observations.some((entry) => entry.subject === subject && entry.order === order)) {
          throw new DesignWorkflowError('ترتیب دو روش برای هر آزمودنی باید متفاوت باشد.');
        }
        scenario.observations.push({ subject, elapsedSec, corrections, order, mode: body.mode });
      } else {
        throw new DesignWorkflowError('عملیات پژوهش شناخته نشد.');
      }
      return { ok: true };
    });
    return NextResponse.json(result);
  } catch (error) {
    return fail(error);
  }
}
