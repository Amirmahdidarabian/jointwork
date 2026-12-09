'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { GitCompareArrows, ClipboardCheck } from 'lucide-react';
import { useJointwork } from '@/components/JointworkProvider';
import {
  EmptyState,
  GanttTimelineView,
  PageHeader,
  PermissionDenied,
  ProjectSubNav,
} from '@/components/ui/JointworkPrimitives';
import { formatJalaliShort, toPersianDigits } from '@/lib/jalali';

export default function ProjectGanttPage() {
  const params = useParams();
  const projectId = String(params?.id || '');
  const { state, apiFetch, refresh, showToast } = useJointwork();
  const [showBaseline, setShowBaseline] = useState(true);
  const [previewDecisionId, setPreviewDecisionId] = useState<string>('');

  const project = state?.projects.find((p) => p.id === projectId);
  const phases = useMemo(
    () =>
      state?.phases
        .filter((ph) => ph.projectId === projectId)
        .sort((a, b) => a.order - b.order) ?? [],
    [state, projectId]
  );
  const tasks = useMemo(
    () => state?.tasks.filter((t) => t.projectId === projectId) ?? [],
    [state, projectId]
  );
  const pendingDecisions = useMemo(
    () =>
      state?.decisions.filter(
        (d) => d.projectId === projectId && d.status === 'pending_review' && d.lastPreview
      ) ?? [],
    [state, projectId]
  );

  if (!state) return null;
  if (!project) return <PermissionDenied />;

  const usersMap = new Map(state.users.map((u) => [u.id, u.fullName]));
  const activeDecision = pendingDecisions.find((d) => d.id === previewDecisionId);

  const handleQuickProgress = async (taskId: string, progress: number) => {
    const res = await apiFetch('/api/tasks', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: taskId,
        projectId,
        progress,
        status: progress >= 100 ? 'completed' : progress > 0 ? 'in_progress' : 'not_started',
      }),
    });
    if (res.ok) {
      await refresh();
      showToast('درصد پیشرفت فعالیت در برنامه زمان‌بندی به‌روزرسانی شد.');
    } else {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      showToast(err.error || 'خطا در به‌روزرسانی پیشرفت فعالیت', 'error');
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title={`نمودار گانت پروژه · ${project.title}`}
        subtitle={`برنامه زمان‌بندی مهندسی با مسیر بحرانی (CPM)، روابط پیش‌نیازی، خط مبنا و تقویم جلالی (نسخه ${toPersianDigits(project.scheduleVersion)})`}
        actions={
          <Link
            href={`/approvals?projectId=${projectId}`}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0E7C7B] text-white text-sm font-medium hover:bg-[#0A6261]"
          >
            <ClipboardCheck className="w-4 h-4" />
            <span>بررسی تغییرات در انتظار</span>
          </Link>
        }
      />

      <ProjectSubNav projectId={projectId} />

      {/* Controls Bar */}
      <div className="bg-white border border-slate-200 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={showBaseline}
              onChange={(e) => setShowBaseline(e.target.checked)}
              className="accent-[#0E7C7B]"
            />
            <span>نمایش خط مبنا (Baseline مصوب)</span>
          </label>

          <div className="h-4 w-px bg-slate-200 hidden sm:block" />

          <div className="flex items-center gap-2">
            <GitCompareArrows className="w-4 h-4 text-amber-600" />
            <label htmlFor="gantt-preview-sel" className="text-xs font-semibold text-slate-600">
              پیش‌نمایش تغییر پیشنهادی:
            </label>
            <select
              id="gantt-preview-sel"
              value={previewDecisionId}
              onChange={(e) => setPreviewDecisionId(e.target.value)}
              className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
            >
              <option value="">بدون پیش‌نمایش (برنامه جاری)</option>
              {pendingDecisions.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.code}: {d.title} ({d.proposedEffectLabel})
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="text-xs text-slate-500 tabular-nums">
          موعد هدف پروژه: <strong className="text-[#0F2537]">{formatJalaliShort(project.endDate)}</strong>
        </div>
      </div>

      {activeDecision?.lastPreview && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-amber-900">
          <div>
            <strong>پیش‌نمایش «{activeDecision.code}»:</strong> تاریخ پایان پروژه از{' '}
            <span className="font-bold">{formatJalaliShort(activeDecision.lastPreview.projectEndBefore)}</span> به{' '}
            <span className="font-bold">{formatJalaliShort(activeDecision.lastPreview.projectEndAfter)}</span>{' '}
            ({activeDecision.lastPreview.projectEndDeltaDays >= 0 ? '+' : ''}
            {toPersianDigits(activeDecision.lastPreview.projectEndDeltaDays)} روز کاری) تغییر می‌کند و{' '}
            {toPersianDigits(activeDecision.lastPreview.affectedTasks.length)} فعالیت تحت تأثیر قرار می‌گیرند.
          </div>
          <Link
            href={`/approvals?projectId=${projectId}&decisionId=${activeDecision.id}`}
            className="px-3 py-1.5 rounded-lg bg-amber-700 text-white font-semibold whitespace-nowrap shrink-0 hover:bg-amber-800"
          >
            بررسی و تصمیم‌گیری
          </Link>
        </div>
      )}

      {tasks.length === 0 ? (
        <EmptyState
          title={`هنوز فعالیتی در برنامه زمان‌بندی «${project.title}» ثبت نشده است`}
          description="ابتدا در بخش فازها و کارها، فعالیت‌ها و زیرکارهای این پروژه را تعریف کنید تا نمودار گانت و مسیر بحرانی به‌صورت خودکار ترسیم شود."
          action={
            <Link
              href={`/projects/${projectId}/tasks`}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0E7C7B] text-white text-xs font-semibold hover:bg-[#0A6261]"
            >
              مدیریت فازها و ثبت اولین فعالیت
            </Link>
          }
        />
      ) : (
        <GanttTimelineView
          tasks={tasks}
          phases={phases}
          users={state.users}
          usersMap={usersMap}
          conflicts={state.scheduleConflictsByProject[projectId] ?? []}
          showBaseline={showBaseline}
          preview={activeDecision?.lastPreview ?? null}
          onUpdateTaskProgress={handleQuickProgress}
        />
      )}
    </div>
  );
}
