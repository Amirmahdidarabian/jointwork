'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { Plus, Sparkles } from 'lucide-react';
import { useJointwork } from '@/components/JointworkProvider';
import {
  DecisionStatusLabel,
  EmptyState,
  ErrorBanner,
  PageHeader,
  ProjectSubNav,
} from '@/components/ui/JointworkPrimitives';
import { formatJalaliDate } from '@/lib/jalali';
import type { DecisionImpactType, DecisionKind, ScheduleChangeSpec } from '@/lib/types';

export function DecisionsView({ scopedProjectId }: { scopedProjectId?: string }) {
  const { state, getUser, getProject, apiFetch, refresh, showToast } = useJointwork();

  const [projectId, setProjectId] = useState(scopedProjectId || '');
  const [showForm, setShowForm] = useState(false);

  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<DecisionKind>('change_request');
  const [impactType, setImpactType] = useState<DecisionImpactType>('schedule');
  const [reason, setReason] = useState('');
  const [affectedTaskId, setAffectedTaskId] = useState('');
  const [durationDeltaDays, setDurationDeltaDays] = useState(2);
  const [proposedAssigneeId, setProposedAssigneeId] = useState('');

  const [extracting, setExtracting] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const activeProjectId = scopedProjectId || projectId || state?.projects[0]?.id || '';

  const filtered = useMemo(() => {
    if (!state) return [];
    return state.decisions.filter((d) =>
      scopedProjectId ? d.projectId === scopedProjectId : true
    );
  }, [state, scopedProjectId]);

  if (!state) return null;

  const projectTasks = state.tasks.filter((t) => t.projectId === activeProjectId);
  const scopedProject = scopedProjectId ? getProject(scopedProjectId) : undefined;

  const extractWithAI = async () => {
    if (!title.trim() && !reason.trim()) return;
    setExtracting(true);
    setAiError(null);
    try {
      const res = await apiFetch('/api/ai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'extract_schedule_spec',
          projectId: activeProjectId,
          changeText: `${title}\n${reason}`,
        }),
      });
      const json = (await res.json()) as { spec?: ScheduleChangeSpec; error?: string };
      if (!res.ok || !json.spec) throw new Error(json.error || 'خطا در استخراج هوشمند زمان‌بندی');
      if (json.spec.targetTaskId) setAffectedTaskId(json.spec.targetTaskId);
      if (typeof json.spec.durationDeltaDays === 'number') {
        setDurationDeltaDays(json.spec.durationDeltaDays);
      }
      showToast('ورودی ساختاریافته زمان‌بندی توسط هوش مصنوعی استخراج شد.');
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'خطای سرویس هوش مصنوعی');
    } finally {
      setExtracting(false);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !reason.trim()) return;
    setSaving(true);
    try {
      const days = Number(durationDeltaDays) || 2;
      const scheduleSpec: ScheduleChangeSpec = affectedTaskId
        ? {
            kind: 'extend_task',
            targetTaskId: affectedTaskId,
            durationDeltaDays: days,
          }
        : {
            kind: 'add_task',
            newTaskTitle: title.trim(),
            newTaskDurationDays: Math.max(1, days),
            newTaskAssigneeId: proposedAssigneeId || state.currentUser.id,
          };

      const res = await apiFetch('/api/decisions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: activeProjectId,
          title: title.trim(),
          reason: reason.trim(),
          kind,
          impactType,
          affectedTaskId: affectedTaskId || undefined,
          proposedAssigneeId: proposedAssigneeId || state.currentUser.id,
          proposedEffectLabel: affectedTaskId
            ? `${days >= 0 ? '+' : ''}${days} روز روی فعالیت انتخابی`
            : `کار جدید (${Math.max(1, days)} روز کاری)`,
          scheduleSpec,
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error || 'خطا در ثبت مورد');
      setTitle('');
      setReason('');
      setShowForm(false);
      await refresh();
      showToast('تصمیم / درخواست تغییر ثبت و پیش‌نمایش گانت محاسبه شد.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'خطا', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={
          scopedProject
            ? `تصمیم‌ها و درخواست‌های تغییر · ${scopedProject.title}`
            : 'تصمیم‌ها و درخواست‌های تغییر'
        }
        subtitle="ثبت مستقل تصمیم‌ها و درخواست‌های تغییر همراه با دلیل، منبع، فعالیت متأثر و وضعیت بررسی"
        actions={
          <button
            type="button"
            onClick={() => setShowForm((v) => !v)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0E7C7B] text-white text-sm font-medium hover:bg-[#0A6261]"
          >
            <Plus className="w-4 h-4" />
            <span>{showForm ? 'بستن فرم' : 'ثبت تصمیم یا درخواست تغییر'}</span>
          </button>
        }
      />

      {scopedProjectId && <ProjectSubNav projectId={scopedProjectId} />}

      {showForm && (
        <form
          onSubmit={handleCreate}
          className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-[#0F2537]">ثبت تصمیم یا درخواست تغییر جدید</h2>
            <button
              type="button"
              onClick={() => void extractWithAI()}
              disabled={extracting || (!title.trim() && !reason.trim())}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#E6F6F3] text-[#0D7A72] text-xs font-semibold hover:bg-[#d2f0ea] disabled:opacity-50"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{extracting ? 'در حال تحلیل...' : 'استخراج هوشمند ورودی گانت'}</span>
            </button>
          </div>

          {aiError && <ErrorBanner message={aiError} onRetry={extractWithAI} />}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {!scopedProjectId && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">پروژه</label>
                <select
                  value={activeProjectId}
                  onChange={(e) => setProjectId(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  {state.projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">نوع مورد</label>
              <select
                value={kind}
                onChange={(e) => setKind(e.target.value as DecisionKind)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                <option value="change_request">درخواست تغییر (Change Request)</option>
                <option value="decision">تصمیم فنی / مدیریتی</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">نوع اثر</label>
              <select
                value={impactType}
                onChange={(e) => setImpactType(e.target.value as DecisionImpactType)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                <option value="schedule">زمان‌بندی</option>
                <option value="design">طراحی</option>
                <option value="coordination">هماهنگی</option>
                <option value="cost">هزینه</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">عنوان *</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="مثلاً: اضافه شدن بازبینی دیتیل آب‌بندی رمپ پارکینگ"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">دلیل و منشأ *</label>
              <input
                type="text"
                required
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="دلیل فنی یا درخواست کارفرما..."
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">فعالیت متأثر در گانت</label>
              <select
                value={affectedTaskId}
                onChange={(e) => setAffectedTaskId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                <option value="">ایجاد فعالیت جدید</option>
                {projectTasks.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                اثر زمانی (روز کاری)
              </label>
              <input
                type="number"
                value={durationDeltaDays}
                onChange={(e) => setDurationDeltaDays(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">مسئول پیشنهادی</label>
              <select
                value={proposedAssigneeId}
                onChange={(e) => setProposedAssigneeId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                <option value="">انتخاب مسئول</option>
                {state.users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.fullName}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="px-4 py-2 rounded-lg border border-slate-200 text-xs text-slate-600"
            >
              انصراف
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 rounded-lg bg-[#0E7C7B] text-white text-xs font-semibold hover:bg-[#0A6261]"
            >
              {saving ? 'در حال ثبت...' : 'ثبت برای بررسی'}
            </button>
          </div>
        </form>
      )}

      {filtered.length === 0 ? (
        <EmptyState
          title="تصمیم یا درخواست تغییری ثبت نشده است"
          description="می‌توانید به‌صورت مستقل یا از طریق گزارش‌ها درخواست تغییر ثبت کنید."
        />
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-right text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                <tr>
                  <th className="py-3.5 px-4 font-semibold">کد</th>
                  <th className="py-3.5 px-4 font-semibold">عنوان و دلیل</th>
                  <th className="py-3.5 px-4 font-semibold">پروژه / منبع</th>
                  <th className="py-3.5 px-4 font-semibold">اثر زمانی</th>
                  <th className="py-3.5 px-4 font-semibold">ثبت‌کننده / تاریخ</th>
                  <th className="py-3.5 px-4 font-semibold">وضعیت</th>
                  <th className="py-3.5 px-4 font-semibold">عملیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((d) => {
                  const proj = getProject(d.projectId);
                  const creator = getUser(d.createdBy);
                  const linkedEst = state.costEstimates.find(
                    (e) => e.id === d.linkedEstimateId || e.decisionId === d.id
                  );
                  return (
                    <tr key={d.id} className="hover:bg-slate-50/70">
                      <td className="py-3.5 px-4 font-bold text-[#0E7C7B] whitespace-nowrap">
                        {d.code}
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="font-bold text-[#0F2537]">{d.title}</div>
                        <div className="text-xs text-slate-500 mt-0.5 max-w-md">{d.reason}</div>
                      </td>
                      <td className="py-3.5 px-4 text-xs text-slate-600 space-y-1">
                        <div className="font-semibold text-slate-700">{proj?.title}</div>
                        <div className="flex items-center gap-2 flex-wrap">
                          {d.reportId && (
                            <Link href={`/reports/${d.reportId}`} className="text-[#0E7C7B] hover:underline">
                              گزارش مرتبط
                            </Link>
                          )}
                          {d.sourceMeetingId && (
                            <Link
                              href={`/projects/${d.projectId}/meetings/${d.sourceMeetingId}`}
                              className="text-[#0E7C7B] hover:underline"
                            >
                              صورت‌جلسه
                            </Link>
                          )}
                          {linkedEst && (
                            <Link
                              href={`/projects/${d.projectId}/bim`}
                              className="px-2 py-0.5 rounded bg-[#E6F6F3] text-[#0D7A72] font-semibold hover:underline"
                            >
                              برآورد هزینه BIM
                            </Link>
                          )}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-xs font-semibold text-slate-700 tabular-nums whitespace-nowrap">
                        <div>{d.proposedEffectLabel}</div>
                        {linkedEst && (
                          <div className="text-[11px] text-[#0D7A72] mt-0.5">
                            برآورد جاری:{' '}
                            {Math.round(linkedEst.netCostRial / 10).toLocaleString('fa-IR')} تومان
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-xs text-slate-600 whitespace-nowrap">
                        <div>{creator?.fullName}</div>
                        <div className="text-slate-400 tabular-nums">{formatJalaliDate(d.createdAt)}</div>
                      </td>
                      <td className="py-3.5 px-4">
                        <DecisionStatusLabel status={d.status} />
                        {d.reviewReason && (
                          <div className="text-[11px] text-rose-700 mt-1 max-w-xs">
                            دلیل: {d.reviewReason}
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        <Link
                          href={`/approvals?decisionId=${d.id}`}
                          className="px-3 py-1.5 rounded-lg bg-[#E6F6F3] text-[#0D7A72] text-xs font-semibold hover:bg-[#d2f0ea] whitespace-nowrap"
                        >
                          بررسی اثر گانت
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
