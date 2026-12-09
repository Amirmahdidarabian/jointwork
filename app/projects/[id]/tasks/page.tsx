'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronLeft,
  ClockAlert,
  FolderPlus,
  HardHat,
  Layers,
  ListChecks,
  Lock,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useJointwork } from '@/components/JointworkProvider';
import { PhaseAiSuggestModal } from '@/components/PhaseAiSuggestModal';
import {
  EmptyState,
  ErrorBanner,
  PageHeader,
  PermissionDenied,
  PriorityLabel,
  ProjectSubNav,
  TaskStatusLabel,
} from '@/components/ui/JointworkPrimitives';
import { detectPhaseStage } from '@/lib/constructionRag';
import { formatJalaliShort, toPersianDigits } from '@/lib/jalali';
import type { ProjectPhase, Task, TaskPriority, TaskStatus } from '@/lib/types';

function createSubtaskId(): string {
  return `st_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
}

export default function ProjectTasksPage() {
  const params = useParams();
  const projectId = String(params?.id || '');
  const { state, getUser, can, apiFetch, refresh, showToast } = useJointwork();

  const [query, setQuery] = useState('');
  const [assigneeFilter, setAssigneeFilter] = useState('all');
  const [priorityFilter, setPriorityFilter] = useState<'all' | TaskPriority>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | TaskStatus>('all');
  const [stageTab, setStageTab] = useState<'all' | 'design' | 'execution'>('all');

  // Phase CRUD state
  const [showNewPhaseForm, setShowNewPhaseForm] = useState(false);
  const [newPhaseTitle, setNewPhaseTitle] = useState('');
  const [newPhaseStageKey, setNewPhaseStageKey] = useState<'custom' | 'phase_0' | 'phase_1' | 'phase_2' | 'execution'>('custom');
  const [editingPhaseId, setEditingPhaseId] = useState<string | null>(null);
  const [editingPhaseTitle, setEditingPhaseTitle] = useState('');
  const [busyPhase, setBusyPhase] = useState(false);

  // AI Suggest Modal state
  const [aiSuggestPhase, setAiSuggestPhase] = useState<ProjectPhase | null>(null);

  // Inline Subtasks accordion & CRUD state
  const [expandedTaskIds, setExpandedTaskIds] = useState<Record<string, boolean>>({});
  const [subtaskDrafts, setSubtaskDrafts] = useState<Record<string, string>>({});
  const [busySubtaskId, setBusySubtaskId] = useState<string | null>(null);
  const [pageError, setPageError] = useState<string | null>(null);

  const project = state?.projects.find((p) => p.id === projectId);
  const phases = useMemo(
    () =>
      state?.phases
        .filter((ph) => ph.projectId === projectId)
        .sort((a, b) => a.order - b.order) ?? [],
    [state, projectId]
  );

  const hasActiveFilter =
    query.trim() !== '' ||
    assigneeFilter !== 'all' ||
    priorityFilter !== 'all' ||
    statusFilter !== 'all';

  const filteredTasks = useMemo(() => {
    if (!state) return [];
    return state.tasks.filter((t) => {
      if (t.projectId !== projectId) return false;
      if (assigneeFilter !== 'all' && t.assigneeId !== assigneeFilter) return false;
      if (priorityFilter !== 'all' && t.priority !== priorityFilter) return false;
      if (statusFilter !== 'all' && t.status !== statusFilter) return false;
      if (query.trim()) {
        const q = query.trim().toLowerCase();
        const inSubtasks = t.subtasks.some((s) => s.title.toLowerCase().includes(q));
        if (
          !t.title.toLowerCase().includes(q) &&
          !t.description.toLowerCase().includes(q) &&
          !inSubtasks
        ) {
          return false;
        }
      }
      return true;
    });
  }, [state, projectId, assigneeFilter, priorityFilter, statusFilter, query]);

  if (!state) return null;
  if (!project) return <PermissionDenied />;

  const canManageStructure = can(projectId, 'assign_tasks');
  const canUpdateSubtasks = can(projectId, 'update_progress') || canManageStructure;
  const conflicts = state.scheduleConflictsByProject[projectId] ?? [];
  const conflictIds = new Set(conflicts.flatMap((c) => [c.lockedTaskId, c.predecessorTaskId]));

  // Project-scoped member list for assignee filter
  const projectMemberIds = new Set(
    state.memberships.filter((m) => m.projectId === projectId).map((m) => m.userId)
  );
  const filterUsers = state.users.filter(
    (u) => projectMemberIds.size === 0 || projectMemberIds.has(u.id)
  );

  const designPhases = phases.filter((ph) => detectPhaseStage(ph.title, ph.stageKey) !== 'execution');
  const executionPhases = phases.filter((ph) => detectPhaseStage(ph.title, ph.stageKey) === 'execution');
  const visiblePhases =
    stageTab === 'design'
      ? designPhases
      : stageTab === 'execution'
        ? executionPhases
        : phases;

  const presentStageKeys = new Set(phases.map((ph) => detectPhaseStage(ph.title, ph.stageKey)));
  const missingStandardLifecycle =
    !presentStageKeys.has('phase_0') ||
    !presentStageKeys.has('phase_1') ||
    !presentStageKeys.has('phase_2') ||
    !presentStageKeys.has('execution');

  /* ========== PHASE CRUD & EXECUTION AI HANDLERS ========== */

  const handleEnsureStandardPhases = async () => {
    setBusyPhase(true);
    setPageError(null);
    try {
      const res = await apiFetch('/api/phases', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId, action: 'ensure_standard_phases' }),
      });
      const json = (await res.json()) as { error?: string; createdCount?: number };
      if (!res.ok) throw new Error(json.error || 'خطا در تکمیل فازهای استاندارد');
      await refresh();
      showToast(
        json.createdCount && json.createdCount > 0
          ? `${toPersianDigits(json.createdCount)} فاز استاندارد (فاز ۰، ۱، ۲ و اجرا) به پروژه اضافه شد.`
          : 'همه فازهای استاندارد پروژه از قبل تکمیل هستند.'
      );
    } catch (err) {
      setPageError(err instanceof Error ? err.message : 'خطا در تکمیل فازها');
    } finally {
      setBusyPhase(false);
    }
  };

  const handleOpenExecutionAiBuilder = async () => {
    setPageError(null);
    const existingExec = executionPhases[0];
    if (existingExec) {
      setStageTab('execution');
      setAiSuggestPhase(existingExec);
      return;
    }
    setBusyPhase(true);
    try {
      const res = await apiFetch('/api/phases', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId, action: 'ensure_execution_phase' }),
      });
      const json = (await res.json()) as { error?: string; phase?: ProjectPhase };
      if (!res.ok || !json.phase) throw new Error(json.error || 'خطا در ایجاد بخش اجرا و کارگاه');
      await refresh();
      setStageTab('execution');
      setAiSuggestPhase(json.phase);
      showToast('بخش «اجرا و کارگاه» ساخته شد؛ در حال تولید فعالیت‌های کارگاهی با AI + RAG...');
    } catch (err) {
      setPageError(err instanceof Error ? err.message : 'خطا در ساخت بخش اجرا');
    } finally {
      setBusyPhase(false);
    }
  };

  const handleCreatePhase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPhaseTitle.trim()) return;
    setBusyPhase(true);
    setPageError(null);
    try {
      const res = await apiFetch('/api/phases', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId,
          title: newPhaseTitle.trim(),
          stageKey: newPhaseStageKey,
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error || 'خطا در ایجاد فاز جدید');
      setNewPhaseTitle('');
      setNewPhaseStageKey('custom');
      setShowNewPhaseForm(false);
      await refresh();
      showToast('فاز جدید با موفقیت به پروژه اضافه شد.');
    } catch (err) {
      setPageError(err instanceof Error ? err.message : 'خطا در ثبت فاز');
    } finally {
      setBusyPhase(false);
    }
  };

  const handleRenamePhase = async (phaseId: string) => {
    if (!editingPhaseTitle.trim()) return;
    setBusyPhase(true);
    setPageError(null);
    try {
      const res = await apiFetch('/api/phases', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId, id: phaseId, title: editingPhaseTitle.trim() }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error || 'خطا در ویرایش عنوان فاز');
      setEditingPhaseId(null);
      setEditingPhaseTitle('');
      await refresh();
      showToast('عنوان فاز به‌روزرسانی شد.');
    } catch (err) {
      setPageError(err instanceof Error ? err.message : 'خطا در ویرایش فاز');
    } finally {
      setBusyPhase(false);
    }
  };

  const handleMovePhase = async (phaseId: string, direction: 'up' | 'down') => {
    setBusyPhase(true);
    setPageError(null);
    try {
      const res = await apiFetch('/api/phases', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId, id: phaseId, direction }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error || 'خطا در تغییر ترتیب فاز');
      await refresh();
    } catch (err) {
      setPageError(err instanceof Error ? err.message : 'خطا در جابجایی فاز');
    } finally {
      setBusyPhase(false);
    }
  };

  const handleDeletePhase = async (phaseId: string) => {
    setBusyPhase(true);
    setPageError(null);
    try {
      const res = await apiFetch('/api/phases', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId, id: phaseId }),
      });
      const json = (await res.json()) as {
        error?: string;
        movedCount?: number;
        fallbackPhaseTitle?: string;
      };
      if (!res.ok) throw new Error(json.error || 'خطا در حذف فاز');
      await refresh();
      showToast(
        json.movedCount && json.movedCount > 0
          ? `فاز حذف شد و ${toPersianDigits(json.movedCount)} فعالیت به «${json.fallbackPhaseTitle}» منتقل گردید.`
          : 'فاز پروژه حذف شد.'
      );
    } catch (err) {
      setPageError(err instanceof Error ? err.message : 'خطا در حذف فاز');
    } finally {
      setBusyPhase(false);
    }
  };

  /* ========== INLINE SUBTASK CRUD HANDLERS ========== */

  const saveTaskSubtasks = async (
    task: Task,
    nextSubtasks: Array<{ id: string; title: string; completed: boolean }>,
    successMsg: string
  ) => {
    setBusySubtaskId(task.id);
    setPageError(null);
    try {
      const completedCount = nextSubtasks.filter((s) => s.completed).length;
      const autoProgress =
        nextSubtasks.length > 0
          ? Math.round((completedCount / nextSubtasks.length) * 100)
          : task.progress;

      const res = await apiFetch('/api/tasks', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: task.id,
          projectId,
          subtasks: nextSubtasks,
          progress: autoProgress,
          status:
            nextSubtasks.length > 0
              ? autoProgress >= 100
                ? 'completed'
                : autoProgress > 0
                  ? 'in_progress'
                  : 'not_started'
              : task.status,
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error || 'خطا در ذخیره زیرکارها');
      await refresh();
      showToast(successMsg);
    } catch (err) {
      setPageError(err instanceof Error ? err.message : 'خطا در ذخیره زیرکار');
    } finally {
      setBusySubtaskId(null);
    }
  };

  const handleAddInlineSubtask = async (task: Task) => {
    const draft = (subtaskDrafts[task.id] || '').trim();
    if (!draft) return;
    const next = [
      ...task.subtasks,
      { id: createSubtaskId(), title: draft, completed: false },
    ];
    setSubtaskDrafts((prev) => ({ ...prev, [task.id]: '' }));
    await saveTaskSubtasks(task, next, 'زیرکار جدید ثبت شد.');
  };

  const handleToggleSubtask = async (task: Task, subtaskId: string) => {
    const next = task.subtasks.map((s) =>
      s.id === subtaskId ? { ...s, completed: !s.completed } : s
    );
    await saveTaskSubtasks(task, next, 'وضعیت زیرکار به‌روزرسانی شد.');
  };

  const handleDeleteSubtask = async (task: Task, subtaskId: string) => {
    const next = task.subtasks.filter((s) => s.id !== subtaskId);
    await saveTaskSubtasks(task, next, 'زیرکار حذف شد.');
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={`فازها، اجرا و کارها · ${project.title}`}
        subtitle="مدیریت چرخه کامل ساختمان (فاز ۰، ۱، ۲ و بخش اجرا/کارگاه)، پیشنهاد هوشمند کارها با AI + RAG و چک‌لیست زیرکارها"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {canManageStructure && (
              <>
                <button
                  type="button"
                  data-testid="auto-execution-ai-btn"
                  disabled={busyPhase}
                  onClick={() => void handleOpenExecutionAiBuilder()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-amber-300 bg-amber-50 text-amber-950 text-xs sm:text-sm font-bold hover:bg-amber-100 disabled:opacity-50"
                >
                  <HardHat className="w-4 h-4 text-amber-700" />
                  <span>ساخت خودکار بخش اجرا (AI + RAG)</span>
                </button>
                {missingStandardLifecycle && (
                  <button
                    type="button"
                    data-testid="ensure-standard-phases-btn"
                    disabled={busyPhase}
                    onClick={() => void handleEnsureStandardPhases()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#99DDD6] bg-[#E6F6F3] text-[#0B5D56] text-xs font-semibold hover:bg-[#d2f0ea] disabled:opacity-50"
                  >
                    <Layers className="w-3.5 h-3.5" />
                    <span>تکمیل فازهای استاندارد (۰، ۱، ۲ و اجرا)</span>
                  </button>
                )}
                <button
                  type="button"
                  data-testid="add-phase-btn"
                  onClick={() => setShowNewPhaseForm((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-[#0F2537] text-xs sm:text-sm font-semibold hover:bg-slate-50"
                >
                  <FolderPlus className="w-4 h-4 text-[#0E7C7B]" />
                  <span>افزودن فاز جدید</span>
                </button>
              </>
            )}
            <Link
              href={`/projects/${projectId}/tasks/new`}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0E7C7B] text-white text-xs sm:text-sm font-semibold hover:bg-[#0A6261]"
            >
              <Plus className="w-4 h-4" />
              <span>ثبت کار جدید</span>
            </Link>
          </div>
        }
      />

      <ProjectSubNav projectId={projectId} />

      {pageError && <ErrorBanner message={pageError} />}

      {/* Lifecycle Stage Tabs: All | Design (0, 1, 2) | Execution & Site */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="فیلتر مرحله چرخه پروژه"
          className="inline-flex flex-wrap items-center gap-1.5 bg-white border border-slate-200 rounded-xl p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={stageTab === 'all'}
            data-testid="stage-tab-all"
            onClick={() => setStageTab('all')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold transition-colors ${
              stageTab === 'all'
                ? 'bg-[#0F2537] text-white'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <span>همه مراحل</span>
            <span className="opacity-75 tabular-nums">({toPersianDigits(phases.length)})</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={stageTab === 'design'}
            data-testid="stage-tab-design"
            onClick={() => setStageTab('design')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold transition-colors ${
              stageTab === 'design'
                ? 'bg-[#0E7C7B] text-white'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>مطالعات و طراحی (فاز ۰، ۱، ۲)</span>
            <span className="opacity-75 tabular-nums">({toPersianDigits(designPhases.length)})</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={stageTab === 'execution'}
            data-testid="stage-tab-execution"
            onClick={() => setStageTab('execution')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold transition-colors ${
              stageTab === 'execution'
                ? 'bg-amber-600 text-white'
                : 'text-amber-900 hover:bg-amber-50'
            }`}
          >
            <HardHat className="w-3.5 h-3.5" />
            <span>بخش اجرا و کارگاه</span>
            <span className="opacity-80 tabular-nums">({toPersianDigits(executionPhases.length)})</span>
          </button>
        </div>

        <span className="text-[11px] text-slate-500">
          دکمه «AI Suggest» کنار هر فاز، کارهای الزامی را بر اساس شرح پروژه و پایگاه دانش ساخت‌وساز پیشنهاد می‌دهد.
        </span>
      </div>

      {/* Add New Phase Inline Bar */}
      {showNewPhaseForm && (
        <form
          onSubmit={handleCreatePhase}
          data-testid="new-phase-form"
          className="bg-white border border-[#99DDD6] rounded-xl p-4 flex flex-col lg:flex-row items-stretch lg:items-center gap-3"
        >
          <div className="flex items-center gap-2 text-xs font-bold text-[#0F2537] shrink-0">
            <FolderPlus className="w-4 h-4 text-[#0E7C7B]" />
            <span>فاز جدید:</span>
          </div>
          <select
            aria-label="نوع مرحله فاز جدید"
            value={newPhaseStageKey}
            onChange={(e) =>
              setNewPhaseStageKey(
                e.target.value as 'custom' | 'phase_0' | 'phase_1' | 'phase_2' | 'execution'
              )
            }
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs sm:text-sm"
          >
            <option value="custom">فاز سفارشی</option>
            <option value="phase_0">فاز ۰ — مطالعات پایه</option>
            <option value="phase_1">فاز ۱ — طراحی پایه</option>
            <option value="phase_2">فاز ۲ — طراحی اجرایی</option>
            <option value="execution">اجرا و کارگاه</option>
          </select>
          <input
            type="text"
            required
            autoFocus
            value={newPhaseTitle}
            onChange={(e) => setNewPhaseTitle(e.target.value)}
            placeholder="مثلاً: اجرا و کارگاه — عملیات ساختمانی و تحویل"
            className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-xs sm:text-sm focus:border-[#0E7C7B] focus:outline-none"
          />
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="submit"
              disabled={busyPhase || !newPhaseTitle.trim()}
              className="px-4 py-2 rounded-lg bg-[#0E7C7B] text-white text-xs font-semibold hover:bg-[#0A6261] disabled:opacity-50"
            >
              {busyPhase ? 'در حال ثبت...' : 'ثبت فاز'}
            </button>
            <button
              type="button"
              onClick={() => {
                setShowNewPhaseForm(false);
                setNewPhaseTitle('');
              }}
              className="px-3 py-2 rounded-lg border border-slate-200 text-slate-600 text-xs font-medium hover:bg-slate-50"
            >
              انصراف
            </button>
          </div>
        </form>
      )}

      {/* Filters */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="جستجوی عنوان کار یا زیرکار..."
            aria-label="جستجوی کارها"
            className="w-full pr-9 pl-3 py-2 text-xs sm:text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#0E7C7B]"
          />
        </div>
        <select
          aria-label="فیلتر مسئول"
          value={assigneeFilter}
          onChange={(e) => setAssigneeFilter(e.target.value)}
          className="px-3 py-2 text-xs sm:text-sm border border-slate-200 rounded-lg bg-white"
        >
          <option value="all">همه مسئولان</option>
          {filterUsers.map((u) => (
            <option key={u.id} value={u.id}>
              {u.fullName}
            </option>
          ))}
        </select>
        <select
          aria-label="فیلتر اولویت"
          value={priorityFilter}
          onChange={(e) => setPriorityFilter(e.target.value as 'all' | TaskPriority)}
          className="px-3 py-2 text-xs sm:text-sm border border-slate-200 rounded-lg bg-white"
        >
          <option value="all">همه اولویت‌ها</option>
          <option value="high">بالا</option>
          <option value="medium">متوسط</option>
          <option value="low">کم</option>
        </select>
        <select
          aria-label="فیلتر وضعیت"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'all' | TaskStatus)}
          className="px-3 py-2 text-xs sm:text-sm border border-slate-200 rounded-lg bg-white"
        >
          <option value="all">همه وضعیت‌ها</option>
          <option value="not_started">شروع‌نشده</option>
          <option value="in_progress">در حال انجام</option>
          <option value="pending_review">در انتظار بررسی</option>
          <option value="completed">تکمیل‌شده</option>
          <option value="overdue">دارای تأخیر</option>
        </select>
      </div>

      {stageTab === 'execution' && visiblePhases.length === 0 ? (
        <div className="bg-white border border-amber-200 rounded-xl p-8 text-center space-y-3">
          <HardHat className="w-9 h-9 text-amber-600 mx-auto" />
          <h3 className="text-base font-bold text-[#0F2537]">
            بخش «اجرا و کارگاه» هنوز برای این پروژه ایجاد نشده است
          </h3>
          <p className="text-xs sm:text-sm text-slate-600 max-w-xl mx-auto leading-relaxed">
            با کلیک روی دکمه زیر، بخش اجرایی کارگاه ایجاد شده و هوش مصنوعی همراه با پایگاه دانش
            ساخت‌وساز (مباحث مقررات ملی و نشریه ۵۵) فعالیت‌های تجهیز کارگاه، گودبرداری، اسکلت،
            سفت‌کاری، تأسیسات، نما و تحویل موقت را برای شما پیشنهاد می‌دهد.
          </p>
          {canManageStructure && (
            <button
              type="button"
              disabled={busyPhase}
              onClick={() => void handleOpenExecutionAiBuilder()}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-amber-600 text-white text-xs sm:text-sm font-bold hover:bg-amber-700"
            >
              <Sparkles className="w-4 h-4" />
              <span>ساخت بخش اجرا و تولید خودکار کارهای کارگاهی با AI + RAG</span>
            </button>
          )}
        </div>
      ) : hasActiveFilter && filteredTasks.length === 0 ? (
        <EmptyState
          title="کاری با این فیلتر یافت نشد"
          description="فیلترها را تغییر دهید یا کار جدیدی در فازهای پروژه ثبت کنید."
        />
      ) : (
        <div className="space-y-5">
          {visiblePhases.map((ph) => {
            const phIdx = phases.findIndex((p) => p.id === ph.id);
            const phTasks = filteredTasks.filter((t) => t.phaseId === ph.id);
            if (hasActiveFilter && phTasks.length === 0) return null;
            const isEditing = editingPhaseId === ph.id;
            const phStage = detectPhaseStage(ph.title, ph.stageKey);
            const isExecPhase = phStage === 'execution';

            // Group tasks by workPackage when inside Execution phase or when tasks carry workPackages
            const groupedExecution = isExecPhase
              ? Array.from(
                  phTasks.reduce((acc, task) => {
                    const key = task.workPackage?.trim() || 'سایر عملیات کارگاهی';
                    const list = acc.get(key) ?? [];
                    list.push(task);
                    acc.set(key, list);
                    return acc;
                  }, new Map<string, Task[]>())
                )
              : null;

            return (
              <section
                key={ph.id}
                data-testid={`phase-section-${ph.id}`}
                className={`bg-white border rounded-xl overflow-hidden ${
                  isExecPhase ? 'border-amber-200/90' : 'border-slate-200'
                }`}
              >
                {/* Phase Header with AI Suggest / Edit / Reorder / Delete / Add Task */}
                <div
                  className={`px-4 sm:px-5 py-3 border-b flex flex-wrap items-center justify-between gap-3 ${
                    isExecPhase
                      ? 'bg-amber-50/70 border-amber-200/80'
                      : 'bg-slate-50 border-slate-200'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <span
                      className={`w-6 h-6 rounded-md text-white text-[11px] font-bold inline-flex items-center justify-center shrink-0 tabular-nums ${
                        isExecPhase ? 'bg-amber-700' : 'bg-[#0F2537]'
                      }`}
                    >
                      {isExecPhase ? (
                        <HardHat className="w-3.5 h-3.5" />
                      ) : (
                        toPersianDigits(phIdx + 1)
                      )}
                    </span>
                    {isEditing ? (
                      <div className="flex items-center gap-1.5 flex-1 max-w-md">
                        <input
                          type="text"
                          autoFocus
                          value={editingPhaseTitle}
                          onChange={(e) => setEditingPhaseTitle(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              void handleRenamePhase(ph.id);
                            } else if (e.key === 'Escape') {
                              setEditingPhaseId(null);
                            }
                          }}
                          className="flex-1 rounded-lg border border-[#0E7C7B] bg-white px-2.5 py-1 text-xs sm:text-sm font-semibold focus:outline-none"
                        />
                        <button
                          type="button"
                          disabled={busyPhase}
                          onClick={() => void handleRenamePhase(ph.id)}
                          aria-label="ذخیره عنوان فاز"
                          className="p-1.5 rounded-lg bg-[#0E7C7B] text-white hover:bg-[#0A6261]"
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingPhaseId(null)}
                          aria-label="انصراف از ویرایش فاز"
                          className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2 flex-wrap min-w-0">
                        <h2 className="text-sm font-bold text-[#0F2537] leading-relaxed py-0.5">
                          {ph.title}
                        </h2>
                        {isExecPhase && (
                          <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-bold">
                            بخش اجرا و کارگاه
                          </span>
                        )}
                        <span className="text-xs text-slate-500 tabular-nums shrink-0">
                          ({toPersianDigits(phTasks.length)} فعالیت)
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                    {canManageStructure && !isEditing && (
                      <>
                        <button
                          type="button"
                          data-testid={`ai-suggest-phase-${ph.id}`}
                          onClick={() => setAiSuggestPhase(ph)}
                          aria-label={`پیشنهاد هوشمند AI Suggest برای ${ph.title}`}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#0F2537] text-white text-xs font-bold hover:bg-slate-800 transition-colors"
                        >
                          <Sparkles className="w-3.5 h-3.5 text-[#5EEAD4]" />
                          <span>AI Suggest</span>
                        </button>
                        <button
                          type="button"
                          disabled={busyPhase || phIdx === 0}
                          onClick={() => void handleMovePhase(ph.id, 'up')}
                          aria-label={`انتقال فاز ${ph.title} به بالا`}
                          title="انتقال به بالا"
                          className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 disabled:opacity-40"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={busyPhase || phIdx === phases.length - 1}
                          onClick={() => void handleMovePhase(ph.id, 'down')}
                          aria-label={`انتقال فاز ${ph.title} به پایین`}
                          title="انتقال به پایین"
                          className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 disabled:opacity-40"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingPhaseId(ph.id);
                            setEditingPhaseTitle(ph.title);
                          }}
                          aria-label={`ویرایش نام فاز ${ph.title}`}
                          title="ویرایش نام فاز"
                          className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 hover:text-[#0E7C7B]"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        {phases.length > 1 && (
                          <button
                            type="button"
                            disabled={busyPhase}
                            onClick={() => void handleDeletePhase(ph.id)}
                            aria-label={`حذف فاز ${ph.title}`}
                            title="حذف فاز (کارها به فاز دیگر منتقل می‌شوند)"
                            className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-500 hover:bg-rose-50 hover:text-rose-600"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </>
                    )}
                    <Link
                      href={`/projects/${projectId}/tasks/new?phaseId=${ph.id}`}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#E6F6F3] text-[#0B5D56] text-xs font-semibold hover:bg-[#d2f0ea]"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>کار جدید در این فاز</span>
                    </Link>
                  </div>
                </div>

                {phTasks.length === 0 ? (
                  <div className="px-5 py-6 text-center text-xs text-slate-500 flex flex-col sm:flex-row items-center justify-center gap-3">
                    <span>هنوز فعالیتی در «{ph.title}» ثبت نشده است.</span>
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      {canManageStructure && (
                        <button
                          type="button"
                          onClick={() => setAiSuggestPhase(ph)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F2537] text-white font-bold hover:bg-slate-800"
                        >
                          <Sparkles className="w-3.5 h-3.5 text-[#5EEAD4]" />
                          <span>پیشنهاد خودکار کارها با AI Suggest</span>
                        </button>
                      )}
                      <Link
                        href={`/projects/${projectId}/tasks/new?phaseId=${ph.id}`}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#99DDD6] bg-[#E6F6F3] text-[#0B5D56] font-semibold hover:bg-[#d2f0ea]"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>ثبت دستی اولین کار</span>
                      </Link>
                    </div>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-right text-xs sm:text-sm">
                      <thead className="border-b border-slate-200 text-xs text-slate-500">
                        <tr>
                          <th className="py-3 px-4 font-semibold">عنوان کار و زیرکارها</th>
                          <th className="py-3 px-4 font-semibold">مسئول</th>
                          <th className="py-3 px-4 font-semibold">اولویت</th>
                          <th className="py-3 px-4 font-semibold">بازه زمانی</th>
                          <th className="py-3 px-4 font-semibold">پیشرفت</th>
                          <th className="py-3 px-4 font-semibold">وضعیت</th>
                          <th className="py-3 px-4 font-semibold">عملیات</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {(groupedExecution
                          ? groupedExecution.flatMap(([wpLabel, wpTasks]) => [
                              { kind: 'wp_header' as const, wpLabel, count: wpTasks.length },
                              ...wpTasks.map((t) => ({ kind: 'task' as const, task: t })),
                            ])
                          : phTasks.map((t) => ({ kind: 'task' as const, task: t }))
                        ).map((row) => {
                          if (row.kind === 'wp_header') {
                            return (
                              <tr
                                key={`wp_${ph.id}_${row.wpLabel}`}
                                data-testid="execution-workpackage-header"
                                className="bg-amber-50/45 border-y border-amber-100"
                              >
                                <td colSpan={7} className="py-2 px-4">
                                  <div className="flex items-center gap-2 text-xs font-bold text-amber-950">
                                    <HardHat className="w-3.5 h-3.5 text-amber-700" />
                                    <span>بخش کارگاهی: {row.wpLabel}</span>
                                    <span className="text-[11px] font-medium text-amber-800/80 tabular-nums">
                                      ({toPersianDigits(row.count)} فعالیت)
                                    </span>
                                  </div>
                                </td>
                              </tr>
                            );
                          }

                          const t = row.task;
                          const isLocked = t.lockType && t.lockType !== 'none';
                          const hasConflict = conflictIds.has(t.id);
                          const isExpanded = Boolean(expandedTaskIds[t.id]);
                          const doneSubs = t.subtasks.filter((s) => s.completed).length;

                          return (
                            <React.Fragment key={t.id}>
                              <tr
                                className={`hover:bg-slate-50/70 ${hasConflict ? 'bg-rose-50/40' : ''}`}
                              >
                                <td className="py-3.5 px-4">
                                  <div className="space-y-1">
                                    <div className="flex items-center gap-2 flex-wrap">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setExpandedTaskIds((prev) => ({
                                            ...prev,
                                            [t.id]: !prev[t.id],
                                          }))
                                        }
                                        aria-label={`باز و بسته کردن زیرکارهای ${t.title}`}
                                        className="p-1 rounded hover:bg-slate-200/70 text-slate-500"
                                      >
                                        {isExpanded ? (
                                          <ChevronDown className="w-3.5 h-3.5" />
                                        ) : (
                                          <ChevronLeft className="w-3.5 h-3.5" />
                                        )}
                                      </button>
                                      <Link
                                        href={`/projects/${projectId}/tasks/${t.id}`}
                                        className="font-bold text-[#0F2537] hover:text-[#0E7C7B]"
                                      >
                                        {t.title}
                                      </Link>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setExpandedTaskIds((prev) => ({
                                            ...prev,
                                            [t.id]: !prev[t.id],
                                          }))
                                        }
                                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-600 hover:border-[#0E7C7B] hover:text-[#0E7C7B] tabular-nums"
                                      >
                                        <ListChecks className="w-3 h-3" />
                                        <span>
                                          {t.subtasks.length > 0
                                            ? `زیرکار ${toPersianDigits(doneSubs)}/${toPersianDigits(t.subtasks.length)}`
                                            : '+ زیرکار'}
                                        </span>
                                      </button>
                                      {isLocked && (
                                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-semibold">
                                          <Lock className="w-3 h-3" />
                                          {t.lockType === 'start' ? 'قفل شروع' : 'قفل پایان'}
                                        </span>
                                      )}
                                    </div>
                                    {(t.standardRef || (!isExecPhase && t.workPackage)) && (
                                      <div className="pr-7 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                                        {!isExecPhase && t.workPackage && (
                                          <span>{t.workPackage}</span>
                                        )}
                                        {t.standardRef && (
                                          <span className="text-[#0B5D56]/90">
                                            · {t.standardRef}
                                          </span>
                                        )}
                                      </div>
                                    )}
                                  </div>
                                </td>
                                <td className="py-3.5 px-4 text-slate-700">
                                  {getUser(t.assigneeId)?.fullName || 'بدون مسئول'}
                                </td>
                                <td className="py-3.5 px-4">
                                  <PriorityLabel priority={t.priority} />
                                </td>
                                <td className="py-3.5 px-4 text-slate-600 tabular-nums whitespace-nowrap">
                                  {formatJalaliShort(t.startDate)} تا {formatJalaliShort(t.endDate)}
                                </td>
                                <td className="py-3.5 px-4 tabular-nums font-semibold text-[#0F2537]">
                                  {toPersianDigits(t.progress)}٪
                                </td>
                                <td className="py-3.5 px-4">
                                  <TaskStatusLabel status={t.status} />
                                </td>
                                <td className="py-3.5 px-4 whitespace-nowrap">
                                  <div className="flex items-center gap-2">
                                    <Link
                                      href={`/projects/${projectId}/tasks/${t.id}`}
                                      className="px-2.5 py-1 rounded-lg bg-[#E6F6F3] text-[#0D7A72] text-xs font-semibold hover:bg-[#d2f0ea]"
                                    >
                                      جزئیات
                                    </Link>
                                    {(hasConflict || t.status === 'overdue' || isLocked) && (
                                      <Link
                                        href={`/projects/${projectId}/tasks/${t.id}/delay`}
                                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 text-xs font-semibold hover:bg-rose-100"
                                      >
                                        <ClockAlert className="w-3.5 h-3.5" />
                                        <span>بررسی تأخیر</span>
                                      </Link>
                                    )}
                                  </div>
                                </td>
                              </tr>

                              {/* Inline Subtasks Drawer Row */}
                              {isExpanded && (
                                <tr className="bg-slate-50/70">
                                  <td colSpan={7} className="px-6 sm:px-10 py-3.5">
                                    <div
                                      data-testid={`inline-subtasks-${t.id}`}
                                      className="space-y-2.5 max-w-2xl"
                                    >
                                      <div className="flex items-center justify-between text-xs font-bold text-[#0F2537]">
                                        <span className="flex items-center gap-1.5">
                                          <ListChecks className="w-4 h-4 text-[#0E7C7B]" />
                                          <span>
                                            زیرکارهای «{t.title}» ({toPersianDigits(doneSubs)} از{' '}
                                            {toPersianDigits(t.subtasks.length)} تکمیل‌شده)
                                          </span>
                                        </span>
                                      </div>

                                      {t.subtasks.length === 0 ? (
                                        <p className="text-xs text-slate-500">
                                          هنوز زیرکاری ثبت نشده است. اولین زیرکار اجرایی را از کادر زیر اضافه کنید.
                                        </p>
                                      ) : (
                                        <div className="space-y-1.5">
                                          {t.subtasks.map((st) => (
                                            <div
                                              key={st.id}
                                              className="flex items-center justify-between gap-2 bg-white border border-slate-200 rounded-lg px-3 py-2 text-xs"
                                            >
                                              <label className="flex items-center gap-2 cursor-pointer flex-1">
                                                <input
                                                  type="checkbox"
                                                  disabled={!canUpdateSubtasks || busySubtaskId === t.id}
                                                  checked={st.completed}
                                                  onChange={() => void handleToggleSubtask(t, st.id)}
                                                  className="accent-[#0E7C7B]"
                                                />
                                                <span
                                                  className={
                                                    st.completed
                                                      ? 'line-through text-slate-400'
                                                      : 'text-slate-800 font-medium'
                                                  }
                                                >
                                                  {st.title}
                                                </span>
                                              </label>
                                              {canUpdateSubtasks && (
                                                <button
                                                  type="button"
                                                  disabled={busySubtaskId === t.id}
                                                  onClick={() => void handleDeleteSubtask(t, st.id)}
                                                  aria-label={`حذف زیرکار ${st.title}`}
                                                  className="text-slate-400 hover:text-rose-600 p-1"
                                                >
                                                  <Trash2 className="w-3.5 h-3.5" />
                                                </button>
                                              )}
                                            </div>
                                          ))}
                                        </div>
                                      )}

                                      {canUpdateSubtasks && (
                                        <div className="flex items-center gap-2 pt-1">
                                          <input
                                            type="text"
                                            value={subtaskDrafts[t.id] || ''}
                                            onChange={(e) =>
                                              setSubtaskDrafts((prev) => ({
                                                ...prev,
                                                [t.id]: e.target.value,
                                              }))
                                            }
                                            onKeyDown={(e) => {
                                              if (e.key === 'Enter') {
                                                e.preventDefault();
                                                void handleAddInlineSubtask(t);
                                              }
                                            }}
                                            placeholder="عنوان زیرکار جدید را بنویسید و Enter بزنید..."
                                            className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs focus:border-[#0E7C7B] focus:outline-none"
                                          />
                                          <button
                                            type="button"
                                            disabled={
                                              busySubtaskId === t.id ||
                                              !(subtaskDrafts[t.id] || '').trim()
                                            }
                                            onClick={() => void handleAddInlineSubtask(t)}
                                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#0E7C7B] text-white text-xs font-semibold hover:bg-[#0A6261] disabled:opacity-50"
                                          >
                                            <Plus className="w-3.5 h-3.5" />
                                            <span>افزودن زیرکار</span>
                                          </button>
                                        </div>
                                      )}
                                    </div>
                                  </td>
                                </tr>
                              )}
                            </React.Fragment>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}

      <PhaseAiSuggestModal
        open={Boolean(aiSuggestPhase)}
        onClose={() => setAiSuggestPhase(null)}
        project={{
          id: project.id,
          title: project.title,
          projectType: project.projectType,
          description: project.description,
        }}
        phase={aiSuggestPhase}
        members={filterUsers}
        onCommitted={refresh}
      />
    </div>
  );
}
