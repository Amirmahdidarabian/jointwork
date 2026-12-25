'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  BookOpen,
  Check,
  CheckSquare,
  Cpu,
  HardHat,
  Layers,
  ListChecks,
  Loader2,
  Plus,
  RefreshCw,
  Settings,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useJointwork } from '@/components/JointworkProvider';
import { ErrorBanner } from '@/components/ui/JointworkPrimitives';
import {
  detectPhaseStage,
  EXECUTION_WORK_PACKAGES,
  getRecommendedExecutionWorkPackageIds,
} from '@/lib/constructionRag';
import { toPersianDigits } from '@/lib/jalali';
import type {
  DisciplineKey,
  PhaseStageKey,
  ProjectPhase,
  TaskPriority,
  User,
} from '@/lib/types';

export interface DraftSuggestedTask {
  draftId: string;
  included: boolean;
  title: string;
  description: string;
  discipline: DisciplineKey;
  priority: TaskPriority;
  durationDays: number;
  estimatedHours: number;
  workPackage: string;
  standardRef: string;
  assigneeId: string;
  subtasks: string[];
  predecessorIndex: number | null;
}

interface RagSourceInfo {
  id: string;
  workPackageLabel: string;
  standardRef: string;
  matchedTerms: string[];
}

interface AiSuggestApiResponse {
  error?: string;
  mode?: 'ai_rag' | 'rag_standard_library';
  engineUsed?: 'ollama_local' | 'gemini_cloud' | 'rag_standard_library';
  modelName?: string;
  detectedStage?: Exclude<PhaseStageKey, 'custom'>;
  phaseSummary?: string;
  ragSources?: RagSourceInfo[];
  tasks?: Array<{
    title: string;
    description: string;
    discipline: DisciplineKey;
    priority: TaskPriority;
    durationDays: number;
    estimatedHours: number;
    workPackage?: string;
    standardRef?: string;
    subtasks?: string[];
    predecessorIndex?: number | null;
  }>;
}

let draftSeq = 1;
function nextDraftId(): string {
  draftSeq += 1;
  return `draft_ai_${draftSeq}`;
}

const STAGE_BADGE_META: Record<
  Exclude<PhaseStageKey, 'custom'>,
  { label: string; badgeClass: string }
> = {
  phase_0: {
    label: 'فاز ۰ · مطالعات پایه و امکان‌سنجی',
    badgeClass: 'bg-sky-50 text-sky-800 border-sky-200',
  },
  phase_1: {
    label: 'فاز ۱ · طراحی پایه و کانسپت',
    badgeClass: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  },
  phase_2: {
    label: 'فاز ۲ · طراحی تفصیلی و نقشه‌های اجرایی',
    badgeClass: 'bg-teal-50 text-teal-800 border-teal-200',
  },
  execution: {
    label: 'اجرا و کارگاه · عملیات ساختمانی',
    badgeClass: 'bg-amber-50 text-amber-900 border-amber-200',
  },
};

const SPECIALTY_RULES: Array<{ taskRe: RegExp; userRe: RegExp; bonus: number }> = [
  { taskRe: /\bbim\b|رویت|مدل\s*سازی|مدلسازی|\bifc\b/i, userRe: /\bbim\b|مدل/i, bonus: 45 },
  { taskRe: /تدارکات|خرید|استعلام\s*قیمت|مناقصه|مصالح|سفارش/i, userRe: /تدارکات|خرید|تأمین|تامین/i, bonus: 45 },
  {
    taskRe: /کنترل\s*پروژه|زمان\s*بندی|زمانبندی|گانت|برنامه\s*ریزی|\bcpm\b|متره|برآورد|صورت\s*وضعیت|هزینه|بودجه/i,
    userRe: /کنترل\s*پروژه|برنامه\s*ریز|مترور|برآورد|هزینه|بودجه/i,
    bonus: 45,
  },
  { taskRe: /قرارداد|حقوقی|موافقت\s*نامه|ادعا/i, userRe: /قرارداد|حقوقی|پیمان/i, bonus: 45 },
  { taskRe: /ژئوتکنیک|آزمایش\s*خاک|مکانیک\s*خاک|پایدارسازی/i, userRe: /ژئوتکنیک|خاک/i, bonus: 45 },
  { taskRe: /نقشه\s*بردار|توپوگرافی|ازبیلت|برداشت\s*وضع/i, userRe: /نقشه\s*بردار|اجرای\s*عمران|عمران/i, bonus: 35 },
  { taskRe: /سازه|اسکلت|بتن|آرماتور|فونداسیون|پی\b|محاسبات\s*سازه/i, userRe: /سازه|محاسب/i, bonus: 40 },
  { taskRe: /اجرا|کارگاه|گودبرداری|تجهیز\s*کارگاه/i, userRe: /اجرا|کارگاه|عمران/i, bonus: 35 },
  {
    taskRe: /معمار|ضوابط\s*شهرسازی|طرح\s*تفصیلی|دستور\s*نقشه|پلان|نما|چیدمان|طراحی\s*معماری/i,
    userRe: /معمار|طراحی/i,
    bonus: 35,
  },
  {
    taskRe: /مکانیک|تأسیسات\s*مکانیکی|تاسیسات|موتورخانه|لوله|تهویه|اطفا|آتش\s*نشانی|چیلر/i,
    userRe: /مکانیک|تأسیسات|تاسیسات/i,
    bonus: 40,
  },
  {
    taskRe: /برق|الکتریک|تابلو|کابل|روشنایی|اعلام\s*حریق|\bbms\b|جریان\s*ضعیف|ارتینگ/i,
    userRe: /برق|الکتریک|جریان\s*ضعیف|\bbms\b/i,
    bonus: 40,
  },
  { taskRe: /بازرسی|کنترل\s*کیفیت|آزمون|تضمین\s*کیفیت|نظارت/i, userRe: /کیفیت|بازرس|ناظر/i, bonus: 30 },
];

interface MemberRoleMeta {
  projectRole?: string;
  positionTitle?: string;
  teamDiscipline?: DisciplineKey;
}

function pickBestAssigneeId(
  task: { title: string; description: string; workPackage: string; discipline: DisciplineKey },
  members: User[],
  metaByUserId: Map<string, MemberRoleMeta>,
  assignedCounts: Map<string, number>
): string {
  if (members.length === 0) return '';
  if (members.length === 1) return members[0].id;

  const taskText = `${task.title} ${task.workPackage} ${task.description}`;
  let bestId = members[0].id;
  let bestScore = -Infinity;

  for (const user of members) {
    const meta = metaByUserId.get(user.id);
    const userRoleText = `${user.jobTitle || ''} ${meta?.positionTitle || ''}`;
    let score = 0;

    if (user.primaryDiscipline === task.discipline) score += 25;
    if (meta?.teamDiscipline === task.discipline) score += 15;

    for (const rule of SPECIALTY_RULES) {
      if (rule.taskRe.test(taskText) && rule.userRe.test(userRoleText)) {
        score += rule.bonus;
      }
    }

    if (meta?.projectRole === 'client' || meta?.projectRole === 'partner') score -= 60;
    else if (meta?.projectRole === 'project_manager') score -= 22;
    else if (meta?.projectRole === 'team_lead') score += 4;

    const alreadyAssigned = assignedCounts.get(user.id) ?? 0;
    score -= alreadyAssigned * 6;

    if (score > bestScore) {
      bestScore = score;
      bestId = user.id;
    }
  }

  return bestId;
}

export function PhaseAiSuggestModal(props: {
  open: boolean;
  onClose: () => void;
  project: {
    id: string;
    title: string;
    projectType: string;
    description: string;
  };
  phase: ProjectPhase | null;
  members: User[];
  onCommitted: () => Promise<void>;
}) {
  const { open, onClose, project, phase, members, onCommitted } = props;
  const { state, apiFetch, showToast } = useJointwork();

  const detectedStage = useMemo(
    () => (phase ? detectPhaseStage(phase.title, phase.stageKey) : 'execution'),
    [phase]
  );
  const isExecution = detectedStage === 'execution';

  const memberMetaByUserId = useMemo(() => {
    const map = new Map<string, MemberRoleMeta>();
    if (!state) return map;
    const teamById = new Map(
      state.teams.filter((t) => t.projectId === project.id).map((t) => [t.id, t])
    );
    for (const m of state.memberships) {
      if (m.projectId !== project.id) continue;
      const team = teamById.get(m.teamId);
      map.set(m.userId, {
        projectRole: m.projectRole,
        positionTitle: m.positionTitle,
        teamDiscipline: team?.discipline,
      });
    }
    return map;
  }, [state, project.id]);

  const recommendedWpIds = useMemo(
    () => getRecommendedExecutionWorkPackageIds(project.projectType, project.description),
    [project.projectType, project.description]
  );

  const [selectedWpIds, setSelectedWpIds] = useState<string[]>(() => recommendedWpIds);
  const [loadingMode, setLoadingMode] = useState<'none' | 'ai' | 'rag_library'>('none');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [phaseSummary, setPhaseSummary] = useState('');
  const [ragSources, setRagSources] = useState<RagSourceInfo[]>([]);
  const [engineBadge, setEngineBadge] = useState<{
    engineUsed: 'ollama_local' | 'gemini_cloud' | 'rag_standard_library';
    modelName: string;
  } | null>(null);
  const [drafts, setDrafts] = useState<DraftSuggestedTask[]>([]);
  const [newSubtaskInputs, setNewSubtaskInputs] = useState<Record<string, string>>({});

  const fetchedPhaseKeyRef = useRef<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const runFetchSuggestions = useCallback(
    async (
      mode: 'suggest_phase_tasks' | 'load_rag_templates',
      targetPhase: ProjectPhase,
      wpIds: string[]
    ) => {
      if (abortRef.current) {
        abortRef.current.abort();
      }
      const controller = new AbortController();
      abortRef.current = controller;

      setLoadingMode(mode === 'suggest_phase_tasks' ? 'ai' : 'rag_library');
      setErrorMsg(null);
      try {
        const res = await apiFetch('/api/ai', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            action: mode,
            projectId: project.id,
            phaseId: targetPhase.id,
            phaseTitle: targetPhase.title,
            stageKey: targetPhase.stageKey,
            selectedWorkPackageIds:
              detectPhaseStage(targetPhase.title, targetPhase.stageKey) === 'execution'
                ? wpIds
                : undefined,
          }),
        });
        const json = (await res.json()) as AiSuggestApiResponse;
        if (controller.signal.aborted) return;
        if (!res.ok) {
          throw new Error(json.error || 'خطا در تولید پیشنهادهای هوشمند فاز');
        }
        setPhaseSummary(json.phaseSummary || '');
        setRagSources(Array.isArray(json.ragSources) ? json.ragSources : []);
        if (json.engineUsed) {
          setEngineBadge({
            engineUsed: json.engineUsed,
            modelName: json.modelName || 'مدل لوکال',
          });
        }
        const assignedCounts = new Map<string, number>();
        const incoming = (json.tasks ?? []).map((t) => {
          const discipline = t.discipline || 'civil';
          const workPackage = t.workPackage || targetPhase.title;
          const assigneeId = pickBestAssigneeId(
            {
              title: t.title,
              description: t.description || '',
              workPackage,
              discipline,
            },
            members,
            memberMetaByUserId,
            assignedCounts
          );
          if (assigneeId) {
            assignedCounts.set(assigneeId, (assignedCounts.get(assigneeId) ?? 0) + 1);
          }
          return {
            draftId: nextDraftId(),
            included: true,
            title: t.title,
            description: t.description || '',
            discipline,
            priority: t.priority || 'medium',
            durationDays: Math.max(1, Number(t.durationDays) || 4),
            estimatedHours: Math.max(4, Number(t.estimatedHours) || (Number(t.durationDays) || 4) * 8),
            workPackage,
            standardRef: t.standardRef || 'ضابطه ۸۵۵ / نشریه ۵۵',
            assigneeId,
            subtasks: Array.isArray(t.subtasks) ? t.subtasks : [],
            predecessorIndex: t.predecessorIndex ?? null,
          };
        });
        setDrafts(incoming);
      } catch (err) {
        if (controller.signal.aborted) return;
        setErrorMsg(
          err instanceof Error ? err.message : 'خطا در ارتباط با سرویس هوش مصنوعی لوکال'
        );
      } finally {
        if (abortRef.current === controller) {
          setLoadingMode('none');
        }
      }
    },
    [apiFetch, memberMetaByUserId, members, project.id]
  );

  // Auto-generate when modal opens for a phase (Strict-Mode safe: only mark fetched once timer fires)
  useEffect(() => {
    if (!open || !phase) {
      fetchedPhaseKeyRef.current = null;
      if (abortRef.current) {
        abortRef.current.abort();
        abortRef.current = null;
      }
      return;
    }
    const key = `${project.id}:${phase.id}`;
    if (fetchedPhaseKeyRef.current === key) return;

    const timer = window.setTimeout(() => {
      if (fetchedPhaseKeyRef.current === key) return;
      fetchedPhaseKeyRef.current = key;
      setSelectedWpIds(recommendedWpIds);
      void runFetchSuggestions('suggest_phase_tasks', phase, recommendedWpIds);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [open, phase, project.id, recommendedWpIds, runFetchSuggestions]);

  if (!open || !phase) return null;

  const selectedCount = drafts.filter((d) => d.included && d.title.trim()).length;
  const stageMeta = STAGE_BADGE_META[detectedStage];

  const toggleWorkPackage = (wpId: string) => {
    setSelectedWpIds((prev) => {
      if (prev.includes(wpId)) {
        if (prev.length === 1) return prev; // Keep at least one selected
        return prev.filter((id) => id !== wpId);
      }
      return [...prev, wpId];
    });
  };

  const updateDraft = (draftId: string, patch: Partial<DraftSuggestedTask>) => {
    setDrafts((prev) =>
      prev.map((d) => {
        if (d.draftId !== draftId) return d;
        const next = { ...d, ...patch };
        if (patch.durationDays !== undefined) {
          next.estimatedHours = Math.max(4, patch.durationDays * 8);
        }
        if (patch.discipline !== undefined && patch.assigneeId === undefined) {
          const currentUser = members.find((u) => u.id === d.assigneeId);
          if (!currentUser || currentUser.primaryDiscipline !== patch.discipline) {
            const assignedCounts = new Map<string, number>();
            for (const other of prev) {
              if (other.draftId !== draftId && other.assigneeId) {
                assignedCounts.set(other.assigneeId, (assignedCounts.get(other.assigneeId) ?? 0) + 1);
              }
            }
            next.assigneeId = pickBestAssigneeId(
              {
                title: next.title,
                description: next.description,
                workPackage: next.workPackage,
                discipline: patch.discipline,
              },
              members,
              memberMetaByUserId,
              assignedCounts
            );
          }
        }
        return next;
      })
    );
  };

  const removeDraft = (draftId: string) => {
    setDrafts((prev) => prev.filter((d) => d.draftId !== draftId));
  };

  const addManualDraft = () => {
    const defaultWp = isExecution
      ? EXECUTION_WORK_PACKAGES.find((w) => selectedWpIds.includes(w.id))?.label ||
        'عملیات اجرایی کارگاه'
      : phase.title;
    setDrafts((prev) => [
      ...prev,
      {
        draftId: nextDraftId(),
        included: true,
        title: '',
        description: '',
        discipline: isExecution ? 'civil' : 'architecture',
        priority: 'medium',
        durationDays: 4,
        estimatedHours: 32,
        workPackage: defaultWp,
        standardRef: isExecution ? 'نشریه ۵۵' : 'ضابطه ۸۵۵',
        assigneeId: pickBestAssigneeId(
          {
            title: '',
            description: '',
            workPackage: defaultWp,
            discipline: isExecution ? 'civil' : 'architecture',
          },
          members,
          memberMetaByUserId,
          new Map(
            drafts.reduce<Array<[string, number]>>((acc, d) => {
              if (!d.assigneeId) return acc;
              const found = acc.find(([k]) => k === d.assigneeId);
              if (found) found[1] += 1;
              else acc.push([d.assigneeId, 1]);
              return acc;
            }, [])
          )
        ),
        subtasks: [],
        predecessorIndex: prev.length > 0 ? prev.length - 1 : null,
      },
    ]);
  };

  const addSubtaskToDraft = (draftId: string) => {
    const text = (newSubtaskInputs[draftId] || '').trim();
    if (!text) return;
    setDrafts((prev) =>
      prev.map((d) => (d.draftId === draftId ? { ...d, subtasks: [...d.subtasks, text] } : d))
    );
    setNewSubtaskInputs((prev) => ({ ...prev, [draftId]: '' }));
  };

  const updateSubtaskText = (draftId: string, idx: number, value: string) => {
    setDrafts((prev) =>
      prev.map((d) => {
        if (d.draftId !== draftId) return d;
        const copy = [...d.subtasks];
        copy[idx] = value;
        return { ...d, subtasks: copy };
      })
    );
  };

  const removeSubtaskFromDraft = (draftId: string, idx: number) => {
    setDrafts((prev) =>
      prev.map((d) =>
        d.draftId === draftId
          ? { ...d, subtasks: d.subtasks.filter((_, i) => i !== idx) }
          : d
      )
    );
  };

  const handleCommitAll = async () => {
    const chosen = drafts.filter((d) => d.included && d.title.trim());
    if (chosen.length === 0) {
      setErrorMsg('حداقل یک فعالیت با عنوان معتبر برای ثبت در فاز انتخاب یا وارد کنید.');
      return;
    }

    setSaving(true);
    setErrorMsg(null);
    try {
      const res = await apiFetch('/api/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'batch_create',
          projectId: project.id,
          phaseId: phase.id,
          tasks: chosen.map((d, idx) => ({
            title: d.title.trim(),
            description: d.description.trim(),
            discipline: d.discipline,
            priority: d.priority,
            durationDays: Math.max(1, Math.round(Number(d.durationDays) || 3)),
            estimatedHours: Math.max(4, Math.round(Number(d.estimatedHours) || 24)),
            workPackage: d.workPackage.trim() || undefined,
            standardRef: d.standardRef.trim() || undefined,
            assigneeId:
              d.assigneeId ||
              pickBestAssigneeId(
                {
                  title: d.title,
                  description: d.description,
                  workPackage: d.workPackage,
                  discipline: d.discipline,
                },
                members,
                memberMetaByUserId,
                new Map()
              ) ||
              undefined,
            subtasks: d.subtasks.map((s) => s.trim()).filter(Boolean),
            predecessorIndex: idx > 0 ? idx - 1 : null,
          })),
        }),
      });
      const json = (await res.json()) as { error?: string; count?: number };
      if (!res.ok) throw new Error(json.error || 'خطا در ثبت دسته‌ای فعالیت‌ها');

      await onCommitted();
      showToast(
        `${toPersianDigits(json.count ?? chosen.length)} فعالیت همراه با زیرکارها و زمان‌بندی گانت در «${phase.title}» ثبت شد.`
      );
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'خطا در ثبت فعالیت‌ها');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`پیشنهاد هوشمند فعالیت‌های ${phase.title}`}
      data-testid="phase-ai-suggest-modal"
      className="fixed inset-0 z-50 bg-slate-950/55 flex items-center justify-center p-3 sm:p-5"
    >
      <div className="bg-white border border-slate-200 rounded-2xl shadow-2xl w-full max-w-5xl max-h-[90vh] flex flex-col overflow-hidden">
        {/* Modal Header */}
        <div className="px-5 py-4 border-b border-slate-200 bg-slate-50/90 flex items-start justify-between gap-3">
          <div className="space-y-1.5 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#0E7C7B] text-white text-xs font-bold">
                <Sparkles className="w-3.5 h-3.5" />
                <span>AI Suggest + Construction RAG</span>
              </span>
              <span
                className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg border text-xs font-semibold ${stageMeta.badgeClass}`}
              >
                {isExecution ? <HardHat className="w-3.5 h-3.5" /> : <Layers className="w-3.5 h-3.5" />}
                <span>{stageMeta.label}</span>
              </span>
              {engineBadge && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border border-slate-200 bg-white text-[11px] font-medium text-slate-600">
                  <Cpu className="w-3 h-3 text-[#0E7C7B]" />
                  <span>
                    {engineBadge.engineUsed === 'ollama_local'
                      ? `مدل لوکال: ${engineBadge.modelName}`
                      : engineBadge.engineUsed === 'rag_standard_library'
                        ? 'الگوی استاندارد پایگاه دانش RAG'
                        : `هوش مصنوعی + RAG (${engineBadge.modelName})`}
                  </span>
                </span>
              )}
            </div>
            <h2 className="text-base sm:text-lg font-bold text-[#0F2537] leading-relaxed py-0.5">
              پیشنهاد فعالیت‌های الزامی برای «{phase.title}»
            </h2>
            <p className="text-xs text-slate-500">
              تحلیل بر اساس عنوان و محدوده پروژه «{project.title}» ({project.projectType}) با استناد به
              ضابطه ۸۵۵، نشریه ۵۵ و مقررات ملی ساختمان — پیش از ثبت می‌توانید هر کار را ویرایش، حذف یا
              به صورت دستی اضافه کنید.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="بستن پنجره پیشنهاد هوشمند"
            className="p-2 rounded-lg border border-slate-200 bg-white text-slate-500 hover:text-slate-800 hover:bg-slate-100 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* Execution Site Work Packages Selector */}
          {isExecution && (
            <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-amber-950">
                  <HardHat className="w-4 h-4 text-amber-700" />
                  <span>
                    بخش‌های کارگاهی پیشنهادی متناسب با پروژه «{project.projectType}» (قابل انتخاب و
                    سفارشی‌سازی):
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setSelectedWpIds(recommendedWpIds)}
                    className="text-[11px] font-semibold text-amber-800 hover:underline"
                  >
                    بازگشت به پیشنهاد پروژه
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedWpIds(EXECUTION_WORK_PACKAGES.map((w) => w.id))
                    }
                    className="text-[11px] font-semibold text-[#0E7C7B] hover:underline"
                  >
                    انتخاب همه ({toPersianDigits(EXECUTION_WORK_PACKAGES.length)} بخش)
                  </button>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                {EXECUTION_WORK_PACKAGES.map((wp) => {
                  const active = selectedWpIds.includes(wp.id);
                  return (
                    <button
                      key={wp.id}
                      type="button"
                      data-testid={`wp-chip-${wp.id}`}
                      onClick={() => toggleWorkPackage(wp.id)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-colors ${
                        active
                          ? 'bg-[#0F2537] text-white border-[#0F2537]'
                          : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      {active && <Check className="w-3.5 h-3.5 text-[#5EEAD4]" />}
                      <span>{wp.shortLabel}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Action Toolbar: AI + RAG vs Explicit Standard RAG Library + Settings */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 bg-slate-50 border border-slate-200 rounded-xl p-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="regenerate-ai-rag-btn"
                disabled={loadingMode !== 'none'}
                onClick={() => void runFetchSuggestions('suggest_phase_tasks', phase, selectedWpIds)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0E7C7B] text-white text-xs font-bold hover:bg-[#0A6261] disabled:opacity-50"
              >
                {loadingMode === 'ai' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" />
                )}
                <span>
                  {loadingMode === 'ai'
                    ? 'در حال تحلیل با هوش مصنوعی و RAG...'
                    : 'تولید مجدد با AI + RAG'}
                </span>
              </button>
              <button
                type="button"
                data-testid="load-rag-templates-btn"
                disabled={loadingMode === 'rag_library'}
                onClick={() => void runFetchSuggestions('load_rag_templates', phase, selectedWpIds)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-[#0F2537] text-xs font-semibold hover:bg-slate-100 disabled:opacity-50"
              >
                {loadingMode === 'rag_library' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <BookOpen className="w-3.5 h-3.5 text-[#0E7C7B]" />
                )}
                <span>بارگذاری الگوی استاندارد RAG (بدون LLM)</span>
              </button>
            </div>

            <Link
              href="/settings"
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 hover:text-[#0E7C7B]"
            >
              <Settings className="w-3.5 h-3.5" />
              <span>تنظیمات مدل لوکال (gpt-oss:20b)</span>
            </Link>
          </div>

          {errorMsg && (
            <div className="space-y-2">
              <ErrorBanner message={errorMsg} />
              <div className="text-xs text-slate-600 flex flex-wrap items-center gap-2 px-1">
                <span>
                  اگر سرور هوش مصنوعی لوکال (Ollama / gpt-oss:20b) در حال حاضر روشن نیست، می‌توانید
                  با دکمه «بارگذاری الگوی استاندارد RAG (بدون LLM)» فهرست کامل فعالیت‌های استاندارد
                  این فاز را فوری بارگذاری و ویرایش کنید.
                </span>
              </div>
            </div>
          )}

          {/* Retrieved RAG Sources & Summary */}
          {(phaseSummary || ragSources.length > 0) && (
            <div className="rounded-xl border border-[#99DDD6] bg-[#E6F6F3]/45 p-3.5 space-y-2">
              {phaseSummary && (
                <p className="text-xs sm:text-sm text-[#0F2537] font-medium leading-relaxed">
                  {phaseSummary}
                </p>
              )}
              {ragSources.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <span className="text-[11px] font-bold text-[#0B5D56] inline-flex items-center gap-1 ml-1">
                    <BookOpen className="w-3.5 h-3.5" />
                    <span>مراجع بازیابی‌شده RAG:</span>
                  </span>
                  {ragSources.map((src) => (
                    <span
                      key={src.id}
                      className="px-2 py-0.5 rounded bg-white border border-[#99DDD6] text-[11px] text-[#0B5D56] font-medium"
                    >
                      {src.standardRef}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Loading Skeleton */}
          {loadingMode !== 'none' ? (
            <div className="py-12 text-center space-y-3">
              <Loader2 className="w-8 h-8 animate-spin text-[#0E7C7B] mx-auto" />
              <div className="text-sm font-bold text-[#0F2537]">
                {loadingMode === 'ai'
                  ? 'در حال بازیابی اسناد RAG و تولید برنامه کارها با مدل هوش مصنوعی...'
                  : 'در حال استخراج الگوهای استاندارد از پایگاه دانش RAG...'}
              </div>
              <p className="text-xs text-slate-500">
                مدل‌های لوکال بزرگ (مانند gpt-oss:20b) ممکن است بین ۱۰ تا ۴۵ ثانیه برای تولید
                ساختار کامل زمان نیاز داشته باشند.
              </p>
            </div>
          ) : drafts.length === 0 ? (
            <div className="py-10 text-center border border-dashed border-slate-300 rounded-xl space-y-3">
              <p className="text-xs sm:text-sm text-slate-600">
                فهرست پیش‌نویس فعلاً خالی است. می‌توانید پیشنهادها را تولید کنید یا فعالیت دستی اضافه
                نمایید.
              </p>
              <button
                type="button"
                onClick={addManualDraft}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0F2537] text-white text-xs font-semibold hover:bg-slate-800"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>افزودن کار دستی</span>
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {drafts.map((draft, idx) => (
                <div
                  key={draft.draftId}
                  data-testid="ai-suggest-task-card"
                  className={`rounded-xl border p-4 space-y-3 transition-colors ${
                    draft.included
                      ? 'bg-white border-slate-200'
                      : 'bg-slate-50/70 border-slate-200 opacity-60'
                  }`}
                >
                  {/* Top Row: Include Checkbox + Title + Delete */}
                  <div className="flex items-start gap-2.5">
                    <label className="pt-2 cursor-pointer shrink-0">
                      <input
                        type="checkbox"
                        checked={draft.included}
                        onChange={(e) =>
                          updateDraft(draft.draftId, { included: e.target.checked })
                        }
                        aria-label={`انتخاب فعالیت ${idx + 1} برای ثبت`}
                        className="w-4 h-4 accent-[#0E7C7B]"
                      />
                    </label>
                    <div className="flex-1 grid grid-cols-1 md:grid-cols-12 gap-2.5">
                      <div className="md:col-span-7">
                        <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                          عنوان فعالیت ({toPersianDigits(idx + 1)})
                        </label>
                        <input
                          type="text"
                          value={draft.title}
                          onChange={(e) =>
                            updateDraft(draft.draftId, { title: e.target.value })
                          }
                          placeholder="عنوان فعالیت را وارد کنید..."
                          className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs sm:text-sm font-bold text-[#0F2537] focus:border-[#0E7C7B] focus:outline-none"
                        />
                      </div>
                      <div className="md:col-span-5">
                        <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                          بخش کاری / کارگاهی
                        </label>
                        <input
                          type="text"
                          value={draft.workPackage}
                          onChange={(e) =>
                            updateDraft(draft.draftId, { workPackage: e.target.value })
                          }
                          placeholder="مثلاً: گودبرداری و سازه نگهبان"
                          className="w-full rounded-lg border border-slate-200 bg-slate-50/60 px-2.5 py-1.5 text-xs text-slate-700 focus:border-[#0E7C7B] focus:bg-white focus:outline-none"
                        />
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeDraft(draft.draftId)}
                      aria-label={`حذف پیشنهاد ${draft.title || idx + 1}`}
                      title="حذف این مورد از فهرست"
                      className="p-1.5 mt-5 rounded-lg border border-slate-200 text-slate-400 hover:text-rose-600 hover:bg-rose-50 shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {/* Description */}
                  <div className="pr-6">
                    <textarea
                      rows={2}
                      value={draft.description}
                      onChange={(e) =>
                        updateDraft(draft.draftId, { description: e.target.value })
                      }
                      placeholder="شرح فنی و استاندارد اجرای این فعالیت..."
                      className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-700 focus:border-[#0E7C7B] focus:outline-none"
                    />
                  </div>

                  {/* Metadata Row: Discipline, Priority, Duration, Assignee, Standard Ref */}
                  <div className="pr-6 grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 gap-2">
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">
                        رشته تخصصی
                      </label>
                      <select
                        aria-label={`رشته فعالیت ${idx + 1}`}
                        value={draft.discipline}
                        onChange={(e) =>
                          updateDraft(draft.draftId, {
                            discipline: e.target.value as DisciplineKey,
                          })
                        }
                        className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs"
                      >
                        <option value="architecture">معماری</option>
                        <option value="civil">عمران / سازه</option>
                        <option value="mep">تأسیسات مکانیکی</option>
                        <option value="electrical">تأسیسات برقی</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">
                        اولویت
                      </label>
                      <select
                        aria-label={`اولویت فعالیت ${idx + 1}`}
                        value={draft.priority}
                        onChange={(e) =>
                          updateDraft(draft.draftId, {
                            priority: e.target.value as TaskPriority,
                          })
                        }
                        className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs"
                      >
                        <option value="high">بالا</option>
                        <option value="medium">متوسط</option>
                        <option value="low">کم</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">
                        مدت (روز کاری)
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={60}
                        aria-label={`مدت فعالیت ${idx + 1}`}
                        value={draft.durationDays}
                        onChange={(e) =>
                          updateDraft(draft.draftId, {
                            durationDays: Math.max(1, Number(e.target.value) || 1),
                          })
                        }
                        className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">
                        مسئول انجام
                      </label>
                      <select
                        aria-label={`مسئول فعالیت ${idx + 1}`}
                        value={draft.assigneeId}
                        onChange={(e) =>
                          updateDraft(draft.draftId, { assigneeId: e.target.value })
                        }
                        className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs"
                      >
                        {members.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.fullName}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="col-span-2 sm:col-span-4 lg:col-span-1">
                      <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">
                        مرجع استاندارد
                      </label>
                      <input
                        type="text"
                        value={draft.standardRef}
                        onChange={(e) =>
                          updateDraft(draft.draftId, { standardRef: e.target.value })
                        }
                        className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-[11px] text-slate-600"
                      />
                    </div>
                  </div>

                  {/* Editable Subtasks */}
                  <div className="pr-6 pt-1 space-y-1.5">
                    <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-600">
                      <ListChecks className="w-3.5 h-3.5 text-[#0E7C7B]" />
                      <span>زیرکارهای اجرایی ({toPersianDigits(draft.subtasks.length)} مورد)</span>
                    </div>
                    <div className="space-y-1">
                      {draft.subtasks.map((st, stIdx) => (
                        <div key={`${draft.draftId}_st_${stIdx}`} className="flex items-center gap-1.5">
                          <CheckSquare className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <input
                            type="text"
                            value={st}
                            onChange={(e) =>
                              updateSubtaskText(draft.draftId, stIdx, e.target.value)
                            }
                            aria-label={`ویرایش زیرکار ${stIdx + 1}`}
                            className="flex-1 rounded border border-slate-200 px-2 py-1 text-xs text-slate-700 focus:border-[#0E7C7B] focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => removeSubtaskFromDraft(draft.draftId, stIdx)}
                            aria-label={`حذف زیرکار ${stIdx + 1}`}
                            className="p-1 text-slate-400 hover:text-rose-600"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                    <div className="flex items-center gap-1.5 pt-0.5">
                      <input
                        type="text"
                        value={newSubtaskInputs[draft.draftId] || ''}
                        onChange={(e) =>
                          setNewSubtaskInputs((prev) => ({
                            ...prev,
                            [draft.draftId]: e.target.value,
                          }))
                        }
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            addSubtaskToDraft(draft.draftId);
                          }
                        }}
                        placeholder="افزودن زیرکار جدید (Enter)..."
                        className="flex-1 rounded-lg border border-dashed border-slate-300 px-2.5 py-1 text-xs focus:border-[#0E7C7B] focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => addSubtaskToDraft(draft.draftId)}
                        className="px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                      >
                        + زیرکار
                      </button>
                    </div>
                  </div>
                </div>
              ))}

              {/* Add Manual Task Button */}
              <div className="pt-1">
                <button
                  type="button"
                  data-testid="add-manual-draft-task-btn"
                  onClick={addManualDraft}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-dashed border-[#0E7C7B] bg-[#E6F6F3]/40 text-[#0B5D56] text-xs font-bold hover:bg-[#E6F6F3]"
                >
                  <Plus className="w-4 h-4" />
                  <span>افزودن کار دستی به این فهرست</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-slate-600 tabular-nums">
            <span className="font-bold text-[#0F2537]">{toPersianDigits(selectedCount)}</span> فعالیت
            انتخاب‌شده آماده ثبت و زمان‌بندی خودکار در نمودار گانت
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-slate-300 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-100"
            >
              بستن
            </button>
            <button
              type="button"
              data-testid="commit-ai-suggestions-btn"
              disabled={saving || loadingMode !== 'none' || selectedCount === 0}
              onClick={() => void handleCommitAll()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0E7C7B] text-white text-xs sm:text-sm font-bold hover:bg-[#0A6261] disabled:opacity-50"
            >
              {saving ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Check className="w-4 h-4" />
              )}
              <span>
                {saving
                  ? 'در حال ثبت در پروژه...'
                  : `ثبت ${toPersianDigits(selectedCount)} کار در این فاز`}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
