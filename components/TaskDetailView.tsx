'use client';
import { canExecuteTask } from '@/lib/rbac';


import React, { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  ArrowRight,
  Save,
  Sparkles,
  CheckCircle2,
  Lock,
  ClockAlert,
  Users,
  Plus,
  Trash2,
  AlertTriangle,
} from 'lucide-react';
import { useJointwork } from './JointworkProvider';
import {
  ErrorBanner,
  PageHeader,
  ProjectSubNav,
  TASK_STATUS_META,
} from './ui/JointworkPrimitives';
import { addWorkdays, formatJalaliShort, getTodayISODate, toPersianDigits } from '@/lib/jalali';
import type { AssigneeRecommendation } from '@/lib/recommendations';
import type {
  DisciplineKey,
  Task,
  TaskLockType,
  TaskPriority,
  TaskStatus,
} from '@/lib/types';

export function TaskDetailView({
  projectId,
  existingTask,
  initialPhaseId,
}: {
  projectId: string;
  existingTask?: Task;
  initialPhaseId?: string;
}) {
  const router = useRouter();
  const { state, getProject, getUser, can, apiFetch, refresh, showToast } = useJointwork();

  const project = getProject(projectId);
  const projectPhases = useMemo(
    () =>
      (state?.phases ?? [])
        .filter((p) => p.projectId === projectId)
        .sort((a, b) => a.order - b.order),
    [state?.phases, projectId]
  );
  const projectTasks = useMemo(
    () => (state?.tasks ?? []).filter((t) => t.projectId === projectId && t.id !== existingTask?.id),
    [state?.tasks, projectId, existingTask?.id]
  );

  const [title, setTitle] = useState(existingTask?.title || '');
  const [description, setDescription] = useState(existingTask?.description || '');
  const [phaseId, setPhaseId] = useState(
    existingTask?.phaseId || initialPhaseId || projectPhases[0]?.id || ''
  );
  const [discipline, setDiscipline] = useState<DisciplineKey>(
    existingTask?.discipline || 'architecture'
  );
  const [assigneeId, setAssigneeId] = useState<string>(existingTask?.assigneeId || '');
  const [priority, setPriority] = useState<TaskPriority>(existingTask?.priority || 'medium');
  const [status, setStatus] = useState<TaskStatus>(existingTask?.status || 'not_started');
  const [progress, setProgress] = useState<number>(existingTask?.progress ?? 0);
  const defaultDate = existingTask?.startDate || project?.startDate || getTodayISODate();
  const [startDate, setStartDate] = useState(defaultDate);
  const [durationDays, setDurationDays] = useState<number>(existingTask?.durationDays ?? 3);
  const [estimatedHours, setEstimatedHours] = useState<string>(
    existingTask?.estimatedHours != null ? String(existingTask.estimatedHours) : '24'
  );
  const [dependencyIds, setDependencyIds] = useState<string[]>(existingTask?.dependencyIds ?? []);
  const [subtasks, setSubtasks] = useState(existingTask?.subtasks ?? []);
  const [newSubtask, setNewSubtask] = useState('');
  const [blockerNote, setBlockerNote] = useState(existingTask?.blockerNote || '');
  const [completionNote, setCompletionNote] = useState(existingTask?.completionNote || '');

  // Locked date controls
  const [lockType, setLockType] = useState<TaskLockType>(existingTask?.lockType || 'none');
  const [lockedDate, setLockedDate] = useState(
    existingTask?.lockedDateTime?.slice(0, 10) || existingTask?.startDate || defaultDate
  );
  const [lockedTime, setLockedTime] = useState(
    existingTask?.lockedDateTime?.slice(11, 16) || existingTask?.scheduledStartTime || '08:00'
  );
  const [showLockModal, setShowLockModal] = useState(false);
  const [lockRevisionReason, setLockRevisionReason] = useState('');

  // AI "تفسیر کار" state
  const [aiLoading, setAiLoading] = useState(false);
  const [aiProposal, setAiProposal] = useState<{
    clearerDescription: string;
    estimatedDurationDays: number;
    estimatedHours: number;
    subtasks: string[];
  } | null>(null);

  // Capacity-aware recommendations
  const [recommendations, setRecommendations] = useState<AssigneeRecommendation[]>([]);

  const [returnReason,setReturnReason] = useState('');
  const [expanded, setExpanded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const computedEndDate = addWorkdays(startDate, Math.max(1, durationDays) - 1);
  const parsedEstHours = estimatedHours.trim() === '' ? null : Number(estimatedHours);

  useEffect(() => {
    if (!can(projectId, 'assign_tasks')) return;
    let active = true;
    const url = `/api/tasks?projectId=${encodeURIComponent(projectId)}&recommend=1&discipline=${discipline}&startDate=${startDate}&endDate=${computedEndDate}&estimatedHours=${parsedEstHours ?? 16}${
      existingTask?.id ? `&excludeTaskId=${existingTask.id}` : ''
    }`;
    apiFetch(url)
      .then((r) => (r.ok ? r.json() : { recommendations: [] }))
      .then((data: { recommendations?: AssigneeRecommendation[] }) => {
        if (active && Array.isArray(data.recommendations)) {
          setRecommendations(data.recommendations);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [can, apiFetch, projectId, discipline, startDate, computedEndDate, parsedEstHours, existingTask?.id]);

  if (!state || !project) return null;

  const canAssign = can(projectId, 'assign_tasks');
  const canApproveCompletion = can(projectId, 'approve_changes');
  const canUpdateProgress = can(projectId, 'update_progress');
  const isAssignedToMe = Boolean(existingTask && existingTask.assigneeId === state.currentUser.id);
  const canEditProgress = canAssign || canApproveCompletion || (canUpdateProgress && isAssignedToMe);
  const isLocked = existingTask?.lockType && existingTask.lockType !== 'none';

  const taskConflicts = (state.scheduleConflictsByProject[projectId] ?? []).filter(
    (c) =>
      existingTask &&
      (c.lockedTaskId === existingTask.id || c.predecessorTaskId === existingTask.id)
  );

  const handleInterpretTask = async () => {
    if (!title.trim()) {
      setErr('برای تفسیر کار، ابتدا عنوان فعالیت را وارد کنید.');
      return;
    }
    setAiLoading(true);
    setErr(null);
    try {
      const phaseTitle = projectPhases.find((p) => p.id === phaseId)?.title || 'اجرا';
      const res = await apiFetch('/api/ai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'interpret_task',
          projectId,
          title,
          description,
          phaseTitle,
        }),
      });
      const data = (await res.json()) as {
        suggestion?: {
          clearerDescription: string;
          estimatedDurationDays: number;
          estimatedHours: number;
          subtasks: string[];
        };
        error?: string;
      };
      if (!res.ok || !data.suggestion) {
        throw new Error(data.error || 'سرویس هوش مصنوعی برای تفسیر کار در دسترس نیست.');
      }
      setAiProposal(data.suggestion);
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'خطای تفسیر کار');
    } finally {
      setAiLoading(false);
    }
  };

  const handleSave = async (submitCompletion = false) => {
    setSaving(true);
    setErr(null);
    try {
      const payload = existingTask
        ? canAssign
          ? {
              id: existingTask.id,
              projectId,
              title,
              description,
              phaseId: phaseId || projectPhases[0]?.id,
              discipline,
              assigneeId: assigneeId || null,
              priority,
              status,
              progress,
              startDate,
              durationDays: Number(durationDays),
              estimatedHours: parsedEstHours,
              dependencyIds,
              subtasks,
              blockerNote,
              completionNote,
              submitCompletion,
            }
          : {
              id: existingTask.id,
              projectId,
              progress,
              status: submitCompletion
                ? 'pending_review'
                : status === 'completed'
                  ? 'pending_review'
                  : status,
              subtasks,
              blockerNote,
              completionNote,
              submitCompletion,
            }
        : {
            projectId,
            title,
            description,
            phaseId: phaseId || projectPhases[0]?.id,
            discipline,
            assigneeId: assigneeId || null,
            priority,
            startDate,
            durationDays: Number(durationDays),
            estimatedHours: parsedEstHours,
            dependencyIds,
            subtasks,
            lockType,
            lockedDateTime: lockType !== 'none' ? `${lockedDate}T${lockedTime}` : undefined,
            lockReason: lockType !== 'none' ? lockRevisionReason || 'تاریخ قفل‌شده هنگام تعریف کار' : undefined,
          };

      const res = await apiFetch('/api/tasks', {
        method: existingTask ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as { task?: Task; error?: string };
      if (!res.ok || !data.task) throw new Error(data.error || 'خطا در ذخیره فعالیت');
      await refresh();
      showToast(
        submitCompletion
          ? 'تکمیل کار برای بررسی مدیر پروژه ارسال شد.'
          : existingTask
            ? 'جزئیات فعالیت ذخیره شد.'
            : 'فعالیت جدید ثبت شد.'
      );
      setStatus(data.task.status); setProgress(data.task.progress);
      if (!existingTask) {
        router.push(`/projects/${projectId}/tasks/${data.task.id}`);
      }
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'خطا در ذخیره');
    } finally {
      setSaving(false);
    }
  };

  const handleReviseLock = async () => {
    if (!existingTask) return;
    if (lockRevisionReason.trim().length < 3) {
      setErr('ثبت دلیل برای اصلاح یا حذف تاریخ قفل‌شده الزامی است.');
      return;
    }
    setSaving(true);
    setErr(null);
    try {
      const res = await apiFetch('/api/tasks', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: existingTask.id,
          projectId,
          reviseLock: true,
          lockType,
          lockedDateTime: lockType === 'none' ? undefined : `${lockedDate}T${lockedTime}`,
          lockRevisionReason,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'خطا در اصلاح تاریخ قفل‌شده');
      setShowLockModal(false);
      setLockRevisionReason('');
      await refresh();
      showToast('تاریخ قفل‌شده با ثبت دلیل در تاریخچه تغییرات اصلاح شد.');
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'خطا در اصلاح قفل');
    } finally {
      setSaving(false);
    }
  };

  const reviewDelivery = async (reviewDelivery:'accept'|'return') => {
    if (!existingTask) return;
    setSaving(true);setErr(null);
    try {
      const response = await apiFetch('/api/tasks',{method:'PATCH',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({id:existingTask.id,projectId,reviewDelivery,
          blockerNote:reviewDelivery === 'return' ? returnReason : undefined})});
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setStatus(result.task.status);setProgress(result.task.progress);setBlockerNote(result.task.blockerNote || '');
      await refresh();
      showToast(reviewDelivery === 'accept' ? 'تحویل تأیید شد.' : 'برای اصلاح به مجری برگشت.');
    } catch (e) {setErr(e instanceof Error ? e.message : 'ثبت نتیجه انجام نشد.');}
    finally {setSaving(false);}
  };
  const origin = existingTask?.sourceDecisionId && state.designInbox?.find(c =>
    c.projectId === projectId && c.decisionId === existingTask.sourceDecisionId);
  const sourceLinks = existingTask && <div className="flex flex-wrap gap-3 text-sm text-teal-800 underline">
    {state.files.filter(f => f.projectId === projectId).flatMap(f => f.versions.filter(v => v.taskIds?.includes(existingTask.id)).map(v =>
      <a key={f.id+':'+v.version} href={`/api/files/${f.id}?version=${v.version}&inline=1`} target="_blank" rel="noreferrer">{f.name} · نسخهٔ {v.version}</a>))}
    {origin && <Link href={`/projects/${projectId}/decisions/${origin.id}`}>پرونده، شاهد و نسخهٔ نقشه</Link>}
    {existingTask.sourceReportId && <Link href={`/reports/${existingTask.sourceReportId}`}>گزارش مبدأ</Link>}
    {existingTask.sourceMeetingId && can(projectId,'access_meetings') && <Link href={`/projects/${projectId}/meetings/${existingTask.sourceMeetingId}`}>جلسه</Link>}
    <Link href={`/projects/${projectId}/gantt`}>برنامه</Link>
  </div>;
  if (existingTask && !canAssign && !canApproveCompletion && !expanded) {
    const locked = saving || !canEditProgress || status === 'completed' || status === 'pending_review';
    return <div className="mx-auto max-w-2xl space-y-3">
      <ProjectSubNav projectId={projectId} />
      <article className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap justify-between gap-2 text-sm text-teal-800"><span>{project.title}</span><span>{TASK_STATUS_META[status].label}</span></div>
        <h1 className="text-lg font-bold">{title}</h1>
        <p className="text-sm">{origin && origin.location || existingTask.workPackage || projectPhases.find(p => p.id === phaseId)?.title} · تحویل {formatJalaliShort(existingTask.endDate)} {isLocked && '· تاریخ قفل است'}</p>
        <p className="whitespace-pre-wrap text-sm leading-7">{description}</p>
        {sourceLinks}
        {err && <ErrorBanner message={err}/>}
        {subtasks.map((s,i) => <label className="flex gap-2 text-sm" key={s.id}>
          <input type="checkbox" checked={s.completed} disabled={locked} onChange={e => setSubtasks(subtasks.map((a,j) => i === j ? {...a,completed:e.target.checked} : a))}/>{s.title}</label>)}
        <label className="block text-sm">پیشرفت · {toPersianDigits(progress)}٪
          <input className="mt-2 block w-full accent-teal-700" type="range" min={0} max={100} disabled={locked} value={progress}
            onChange={e => {setProgress(+e.target.value);setStatus(+e.target.value ? 'in_progress' : 'not_started');}}/></label>
        <details open={!!blockerNote}><summary className="cursor-pointer py-2 text-sm font-bold">ثبت مانع</summary>
          <textarea aria-label="شرح مانع" className="w-full rounded-lg border p-2 text-sm" disabled={locked} value={blockerNote} onChange={e => setBlockerNote(e.target.value)}/></details>
        <label className="block text-sm">توضیح تحویل<textarea className="mt-1 w-full rounded-lg border p-2" value={completionNote} disabled={locked} onChange={e => setCompletionNote(e.target.value)}/></label>
        {!locked && <div className="grid grid-cols-2 gap-2 text-sm">
          <button className="rounded-lg border py-3" disabled={saving} onClick={() => void handleSave()}>ذخیرهٔ پیشرفت و مانع</button>
          <button className="rounded-lg bg-teal-800 py-3 text-white" disabled={saving} onClick={() => void handleSave(true)}>ارسال برای تأیید</button>
        </div>}
        <button className="py-2 text-sm text-teal-800" onClick={() => setExpanded(true)}>مشاهدهٔ همهٔ جزئیات</button>
      </article>
    </div>;
  }
  return (
    <div>
      {canApproveCompletion && existingTask?.status === 'pending_review' && <section className="mb-4 space-y-2 rounded-xl border bg-white p-4 text-sm">
        <h2 className="font-bold">بررسی تحویل · {existingTask.title}</h2>
        <p>{getUser(existingTask.assigneeId)?.fullName} · {existingTask.completionNote || 'بدون توضیح تحویل'}</p>
        <div className="flex flex-wrap gap-2">
          <button className="rounded-lg bg-teal-800 px-4 py-3 text-white" disabled={saving} onClick={() => void reviewDelivery('accept')}>تأیید تحویل</button>
          <input className="min-w-0 flex-1 rounded-lg border p-2" placeholder="دلیل برگشت" aria-label="دلیل برگشت" value={returnReason} onChange={e=>setReturnReason(e.target.value)}/>
          <button className="rounded-lg border px-4 py-3 disabled:opacity-50" disabled={saving || !returnReason.trim()} onClick={() => void reviewDelivery('return')}>بازگشت برای اصلاح</button>
        </div>
      </section>}
      {expanded && <button className="mb-3 text-sm text-teal-800" onClick={() => setExpanded(false)}>بازگشت به فرم کوتاه</button>}
      {sourceLinks}
      <ProjectSubNav projectId={projectId} />

      <PageHeader
        title={existingTask ? existingTask.title : 'ثبت کار جدید'}
        badge={
          existingTask ? (
            <div className="flex items-center gap-1.5">
              <span
                className={`px-2.5 py-1 rounded-md text-xs font-semibold ${
                  TASK_STATUS_META[existingTask.status].className
                }`}
              >
                {TASK_STATUS_META[existingTask.status].label}
              </span>
              {isLocked && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-amber-100 text-amber-900 text-xs font-bold">
                  <Lock className="w-3.5 h-3.5" />
                  {existingTask.lockType === 'start' ? 'قفل تاریخ شروع' : 'قفل تاریخ پایان'}
                </span>
              )}
            </div>
          ) : null
        }
        subtitle={`پروژه ${project.title}`}
        actions={
          <div className="flex items-center gap-2">
            {existingTask && (
              <Link
                href={`/projects/${projectId}/tasks/${existingTask.id}/delay`}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-amber-300 bg-amber-50 text-amber-900 text-xs font-semibold hover:bg-amber-100"
              >
                <ClockAlert className="w-4 h-4" />
                <span>بررسی علت تأخیر</span>
              </Link>
            )}
            <Link
              href={`/projects/${projectId}/tasks`}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <ArrowRight className="w-4 h-4" />
              <span>فهرست کارها</span>
            </Link>
          </div>
        }
      />

      {err && (
        <div className="mb-4">
          <ErrorBanner message={err} />
        </div>
      )}

      {/* Conflict Alert for Locked Dates */}
      {taskConflicts.length > 0 && (
        <div className="mb-5 rounded-xl bg-rose-50 border border-rose-200 p-4 space-y-2">
          {taskConflicts.map((c) => (
            <div
              key={`${c.lockedTaskId}-${c.predecessorTaskId}`}
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-rose-950"
            >
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span>{c.message}</span>
              </div>
              <Link
                href={`/projects/${projectId}/tasks/${c.lockedTaskId}/delay`}
                className="px-3 py-1 rounded-lg bg-white border border-rose-300 text-rose-800 font-semibold shrink-0"
              >
                بررسی علت تأخیر
              </Link>
            </div>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Main Form */}
        <div className="lg:col-span-8 space-y-5">
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-[#0F2537]">مشخصات و شرح کار</h2>
              {(canAssign || !existingTask) && (
                <button
                  type="button"
                  disabled={aiLoading}
                  onClick={() => void handleInterpretTask()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#E6F6F3] text-[#0D7A72] text-xs font-bold hover:bg-[#d2f0ea] disabled:opacity-50"
                >
                  <Sparkles className="w-4 h-4" />
                  <span>{aiLoading ? 'در حال تفسیر کار...' : 'تفسیر کار'}</span>
                </button>
              )}
            </div>

            {aiProposal && (
              <div className="rounded-xl bg-[#E6F6F3]/70 border border-[#99DDD6] p-4 space-y-2.5 text-xs">
                <div className="font-bold text-[#0B5D56]">پیشنهاد «تفسیر کار» (قبل از اعمال، بررسی کنید)</div>
                <p className="text-slate-700 leading-relaxed">{aiProposal.clearerDescription}</p>
                <div className="text-slate-600">
                  مدت پیشنهادی: {toPersianDigits(aiProposal.estimatedDurationDays)} روز کاری · برآورد نفرساعت:{' '}
                  {toPersianDigits(aiProposal.estimatedHours)} ساعت
                </div>
                <ul className="list-disc pr-5 space-y-0.5 text-slate-700">
                  {aiProposal.subtasks.map((st, idx) => (
                    <li key={idx}>{st}</li>
                  ))}
                </ul>
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setDescription(aiProposal.clearerDescription);
                      setDurationDays(aiProposal.estimatedDurationDays);
                      setEstimatedHours(String(aiProposal.estimatedHours));
                      setSubtasks(
                        aiProposal.subtasks.map((t, i) => ({
                          id: `st_${Date.now()}_${i}`,
                          title: t,
                          completed: false,
                        }))
                      );
                      setAiProposal(null);
                      showToast('پیشنهاد تفسیر کار روی فرم اعمال شد.');
                    }}
                    className="px-3 py-1.5 rounded-lg bg-[#0E7C7B] text-white font-semibold"
                  >
                    اعمال روی فرم
                  </button>
                  <button
                    type="button"
                    onClick={() => setAiProposal(null)}
                    className="px-3 py-1.5 rounded-lg text-slate-600 hover:bg-white"
                  >
                    بستن
                  </button>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">عنوان کار</label>
                <input
                  required
                  disabled={!canAssign && Boolean(existingTask)}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">توضیحات فنی</label>
                <textarea
                  rows={3}
                  disabled={!canAssign && Boolean(existingTask)}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs sm:text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">فاز پروژه</label>
                <select
                  disabled={!canAssign && Boolean(existingTask)}
                  value={phaseId}
                  onChange={(e) => setPhaseId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs sm:text-sm"
                >
                  {projectPhases.map((ph) => (
                    <option key={ph.id} value={ph.id}>
                      {ph.title}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">رشته تخصصی</label>
                <select
                  disabled={!canAssign && Boolean(existingTask)}
                  value={discipline}
                  onChange={(e) => setDiscipline(e.target.value as DisciplineKey)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs sm:text-sm"
                >
                  <option value="architecture">معماری</option>
                  <option value="civil">عمران و سازه</option>
                  <option value="mep">تأسیسات مکانیکی</option>
                  <option value="electrical">تأسیسات برقی</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">تاریخ شروع</label>
                <input
                  type="date"
                  disabled={!canAssign || Boolean(isLocked)}
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs sm:text-sm disabled:bg-slate-50"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">مدت (روز کاری)</label>
                  <input
                    type="number"
                    min={1}
                    max={180}
                    disabled={!canAssign && Boolean(existingTask)}
                    value={durationDays}
                    onChange={(e) => setDurationDays(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs sm:text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">برآورد نفرساعت</label>
                  <input
                    type="number"
                    min={0}
                    placeholder="اختیاری"
                    disabled={!canAssign && Boolean(existingTask)}
                    value={estimatedHours}
                    onChange={(e) => setEstimatedHours(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs sm:text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">اولویت</label>
                <select
                  disabled={!canAssign && Boolean(existingTask)}
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as TaskPriority)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs sm:text-sm"
                >
                  <option value="low">کم</option>
                  <option value="medium">متوسط</option>
                  <option value="high">بالا</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">مسئول انجام کار</label>
                <select
                  disabled={!canAssign}
                  value={assigneeId}
                  onChange={(e) => setAssigneeId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs sm:text-sm"
                >
                  <option value="">— تعیین‌نشده —</option>
                  {state.memberships
                    .filter((m) => m.projectId === projectId && canExecuteTask(state, m.userId, projectId))
                    .map((m) => {
                      const u = getUser(m.userId);
                      return u ? (
                        <option key={u.id} value={u.id}>
                          {u.fullName} ({u.jobTitle})
                        </option>
                      ) : null;
                    })}
                </select>
              </div>
            </div>

            {/* Locked Date Section */}
            <div className="border-t border-slate-100 pt-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[#0F2537] flex items-center gap-1.5">
                  <Lock className="w-4 h-4 text-amber-600" />
                  <span>قفل تاریخ (تاریخ ثابت و غیرقابل جابجایی خودکار)</span>
                </span>
                {existingTask && canAssign && (
                  <button
                    type="button"
                    onClick={() => setShowLockModal(true)}
                    className="px-3 py-1 rounded-lg border border-amber-300 bg-amber-50 text-amber-900 text-xs font-semibold hover:bg-amber-100"
                  >
                    اصلاح تاریخ قفل‌شده
                  </button>
                )}
              </div>

              {existingTask ? (
                <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 text-xs text-slate-700">
                  {existingTask.lockType && existingTask.lockType !== 'none' && existingTask.lockedDateTime ? (
                    <div className="space-y-1">
                      <div className="font-bold text-amber-900">
                        {existingTask.lockType === 'start' ? 'قفل تاریخ شروع' : 'قفل تاریخ پایان'}:{' '}
                        {formatJalaliShort(existingTask.lockedDateTime.slice(0, 10))} ساعت{' '}
                        {toPersianDigits(existingTask.lockedDateTime.slice(11, 16))}
                      </div>
                      {existingTask.lockReason && (
                        <div className="text-slate-600">دلیل قفل: {existingTask.lockReason}</div>
                      )}
                    </div>
                  ) : (
                    <span>این فعالیت قفل تاریخ ندارد و مطابق پیش‌نیازها زمان‌بندی می‌شود.</span>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <select
                    value={lockType}
                    onChange={(e) => setLockType(e.target.value as TaskLockType)}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
                  >
                    <option value="none">بدون قفل</option>
                    <option value="start">قفل تاریخ شروع</option>
                    <option value="finish">قفل تاریخ پایان</option>
                  </select>
                  {lockType !== 'none' && (
                    <>
                      <input
                        type="date"
                        value={lockedDate}
                        onChange={(e) => setLockedDate(e.target.value)}
                        className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
                      />
                      <input
                        type="time"
                        value={lockedTime}
                        onChange={(e) => setLockedTime(e.target.value)}
                        className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
                      />
                    </>
                  )}
                </div>
              )}
            </div>

            {/* Dependencies */}
            <div className="border-t border-slate-100 pt-4 space-y-2">
              <label className="block text-xs font-semibold text-slate-700">
                پیش‌نیازها (وابستگی‌های گانت)
              </label>
              <div className="flex flex-wrap gap-2">
                {projectTasks.map((pt) => {
                  const checked = dependencyIds.includes(pt.id);
                  return (
                    <label
                      key={pt.id}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs cursor-pointer ${
                        checked
                          ? 'bg-[#E6F6F3] border-[#99DDD6] text-[#0B5D56] font-semibold'
                          : 'bg-white border-slate-200 text-slate-600'
                      }`}
                    >
                      <input
                        type="checkbox"
                        disabled={!canAssign}
                        checked={checked}
                        onChange={(e) =>
                          setDependencyIds((prev) =>
                            e.target.checked ? [...prev, pt.id] : prev.filter((id) => id !== pt.id)
                          )
                        }
                      />
                      <span>{pt.title}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            {/* Subtasks & Progress */}
            <div className="border-t border-slate-100 pt-4 space-y-3">
              <div className="text-xs font-bold text-[#0F2537]">زیرکارها و پیشرفت اجرا</div>
              <div className="space-y-1.5">
                {subtasks.map((st, idx) => (
                  <div key={st.id} className="flex items-center justify-between gap-2 bg-slate-50 rounded-lg px-3 py-2 text-xs">
                    <label className="flex items-center gap-2 cursor-pointer flex-1">
                      <input
                        type="checkbox"
                        checked={st.completed}
                        onChange={(e) => {
                          const next = [...subtasks];
                          next[idx] = { ...next[idx], completed: e.target.checked };
                          setSubtasks(next);
                        }}
                      />
                      <span className={st.completed ? 'line-through text-slate-400' : 'text-slate-800'}>
                        {st.title}
                      </span>
                    </label>
                    <button
                      type="button"
                      onClick={() => setSubtasks(subtasks.filter((x) => x.id !== st.id))}
                      className="text-slate-400 hover:text-rose-600"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
                <div className="flex gap-2">
                  <input
                    value={newSubtask}
                    onChange={(e) => setNewSubtask(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        if (!newSubtask.trim()) return;
                        setSubtasks([
                          ...subtasks,
                          { id: `st_${Date.now()}`, title: newSubtask.trim(), completed: false },
                        ]);
                        setNewSubtask('');
                      }
                    }}
                    placeholder="افزودن زیرکار جدید (Enter برای ثبت)..."
                    className="flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!newSubtask.trim()) return;
                      setSubtasks([
                        ...subtasks,
                        { id: `st_${Date.now()}`, title: newSubtask.trim(), completed: false },
                      ]);
                      setNewSubtask('');
                    }}
                    className="px-3 py-1.5 rounded-lg bg-slate-100 text-slate-700 text-xs font-semibold hover:bg-slate-200 inline-flex items-center gap-1"
                  >
                    <Plus className="w-4 h-4" />
                    <span>افزودن</span>
                  </button>
                </div>
              </div>

              {existingTask && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      درصد پیشرفت: {toPersianDigits(progress)}٪
                    </label>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={5}
                      disabled={!canEditProgress}
                      value={progress}
                      onChange={(e) => setProgress(Number(e.target.value))}
                      className="w-full accent-[#0E7C7B]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">وضعیت فعلی</label>
                    <select
                      disabled={!canEditProgress}
                      value={status}
                      onChange={(e) => setStatus(e.target.value as TaskStatus)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                    >
                      <option value="not_started">شروع‌نشده</option>
                      <option value="in_progress">در حال انجام</option>
                      <option value="pending_review">در انتظار بررسی</option>
                      {(canApproveCompletion || status === 'completed') && (
                        <option value="completed">تکمیل‌شده</option>
                      )}
                      <option value="overdue">دارای تأخیر</option>
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-slate-700 mb-1">یادداشت مانع یا توضیح تحویل</label>
                    <input
                      disabled={!canEditProgress}
                      value={blockerNote}
                      onChange={(e) => setBlockerNote(e.target.value)}
                      placeholder="در صورت وجود مانع اجرایی ثبت کنید..."
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs disabled:bg-slate-50"
                    />
                  </div>
                  {!canAssign && !isAssignedToMe && (
                    <div className="sm:col-span-2 rounded-lg bg-slate-50 border border-slate-200 px-3 py-2 text-[11px] text-slate-600">
                      این فعالیت به عضو دیگری محول شده است؛ فقط مسئول کار یا مدیر پروژه می‌تواند پیشرفت آن را تغییر دهد.
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-3 border-t border-slate-100">
              {existingTask && canEditProgress && existingTask.status !== 'completed' && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSave(true)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-[#0E7C7B] bg-[#E6F6F3] text-[#0D7A72] text-xs font-bold hover:bg-[#d2f0ea]"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>ارسال تکمیل کار برای بررسی</span>
                </button>
              )}
              {(!existingTask || canEditProgress) && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSave(false)}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-lg bg-[#0E7C7B] text-white text-xs sm:text-sm font-bold hover:bg-[#0A6261]"
                >
                  <Save className="w-4 h-4" />
                  <span>
                    {saving
                      ? 'در حال ذخیره...'
                      : existingTask
                        ? canAssign
                          ? 'ذخیره تغییرات'
                          : 'ذخیره پیشرفت کار'
                        : 'ثبت کار'}
                  </span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Left Panel: Capacity-Aware Workload Ranking (with Manager Override) */}
        <div className="lg:col-span-4 space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <h3 className="text-sm font-bold text-[#0F2537] flex items-center gap-2">
              <Users className="w-4 h-4 text-[#0E7C7B]" />
              <span>پیشنهاد هوشمند مسئول (توازن بار کاری)</span>
            </h3>
            <p className="text-[11px] text-slate-500">
              رتبه‌بندی بر اساس امتیاز مهارت رشته، تعهدات هم‌زمان در پروژه‌ها و ظرفیت باقی‌مانده. مدیر می‌تواند هر عضوی را با مسئولیت خود انتخاب کند.
            </p>
            <div className="space-y-2.5">
              {recommendations.map((rec) => {
                const isSelected = assigneeId === rec.userId;
                const badgeClass =
                  rec.capacityStatusLabel === 'اضافه‌بار'
                    ? 'bg-rose-100 text-rose-800'
                    : rec.capacityStatusLabel === 'ظرفیت نامشخص'
                      ? 'bg-amber-100 text-amber-900'
                      : rec.capacityStatusLabel === 'ظرفیت محدود'
                        ? 'bg-sky-100 text-sky-800'
                        : 'bg-emerald-100 text-emerald-800';
                return (
                  <div
                    key={rec.userId}
                    className={`rounded-xl border p-3 space-y-1.5 text-xs ${
                      isSelected ? 'border-[#0E7C7B] bg-[#E6F6F3]/60' : 'border-slate-200 bg-slate-50/50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <div className="font-bold text-[#0F2537]">{rec.fullName}</div>
                        <div className="text-[11px] text-slate-500">
                          {rec.jobTitle} · امتیاز {toPersianDigits(rec.compositeScore)}
                        </div>
                      </div>
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold shrink-0 ${badgeClass}`}>
                        {rec.capacityStatusLabel}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-600 leading-relaxed">{rec.reason}</p>
                    {canAssign && (
                      <button
                        type="button"
                        onClick={() => setAssigneeId(rec.userId)}
                        className={`w-full py-1.5 rounded-lg text-[11px] font-semibold transition-colors ${
                          isSelected
                            ? 'bg-[#0E7C7B] text-white'
                            : 'bg-white border border-slate-300 text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        {isSelected
                          ? 'انتخاب‌شده به‌عنوان مسئول'
                          : rec.isOverloaded
                            ? 'انتخاب با وجود هشدار اضافه‌بار'
                            : 'انتخاب به‌عنوان مسئول'}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Modal: اصلاح تاریخ قفل‌شده (with mandatory reason) */}
      {showLockModal && existingTask && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-md w-full p-5 space-y-4 shadow-xl">
            <h3 className="text-base font-bold text-[#0F2537] flex items-center gap-2">
              <Lock className="w-4 h-4 text-amber-600" />
              <span>اصلاح تاریخ قفل‌شده</span>
            </h3>
            <p className="text-xs text-slate-600">
              تغییر یا برداشتن تاریخ قفل‌شده فقط به‌صورت آگاهانه و با ثبت دلیل در تاریخچه تغییرات مجاز است.
            </p>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">نوع قفل</label>
                <select
                  value={lockType}
                  onChange={(e) => setLockType(e.target.value as TaskLockType)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                >
                  <option value="none">حذف قفل تاریخ</option>
                  <option value="start">قفل تاریخ شروع</option>
                  <option value="finish">قفل تاریخ پایان</option>
                </select>
              </div>
              {lockType !== 'none' && (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">تاریخ</label>
                    <input
                      type="date"
                      value={lockedDate}
                      onChange={(e) => setLockedDate(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">ساعت</label>
                    <input
                      type="time"
                      value={lockedTime}
                      onChange={(e) => setLockedTime(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                    />
                  </div>
                </div>
              )}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">دلیل اصلاح (الزامی)</label>
                <textarea
                  rows={2}
                  value={lockRevisionReason}
                  onChange={(e) => setLockRevisionReason(e.target.value)}
                  placeholder="مثلاً: هماهنگی مجدد با بچینگ بتن برای جابجایی نوبت پمپ..."
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowLockModal(false)}
                className="px-3.5 py-2 rounded-lg text-xs font-medium text-slate-600 hover:bg-slate-100"
              >
                انصراف
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleReviseLock()}
                className="px-4 py-2 rounded-lg bg-[#0E7C7B] text-white text-xs font-bold hover:bg-[#0A6261]"
              >
                ثبت اصلاح قفل
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
