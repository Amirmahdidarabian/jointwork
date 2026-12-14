'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  Save,
  Sparkles,
  CheckCircle2,
  Clock,
  ExternalLink,
  Plus,
  Edit3,
  BarChart3,
  Award,
} from 'lucide-react';
import { useJointwork } from '@/components/JointworkProvider';
import {
  EmptyState,
  ErrorBanner,
  PageHeader,
} from '@/components/ui/JointworkPrimitives';
import { computeOverallSkillScore } from '@/lib/recommendations';
import { formatJalaliShort, toPersianDigits } from '@/lib/jalali';
import type { DisciplineKey } from '@/lib/types';

export default function TeamSkillsPage() {
  const { state, getUser, can, apiFetch, refresh, showToast } = useJointwork();
  const selectedProjectId = useSearchParams().get('projectId');
  const [activeTab, setActiveTab] = useState<'skills' | 'performance' | 'history'>('skills');
  const [selectedUserId, setSelectedUserId] = useState<string>('usr_sara');
  const [selectedDiscipline, setSelectedDiscipline] = useState<DisciplineKey>('architecture');

  // Skill score form overrides
  const [draftScores, setDraftScores] = useState<Record<string, number> | null>(null);
  const [draftNotes, setDraftNotes] = useState<string | null>(null);

  // Rubric editor
  const [editingRubric, setEditingRubric] = useState(false);
  const [rubricDraft, setRubricDraft] = useState<Array<{ id: string; label: string; weight: number }>>([]);

  // History tab selection & approval
  const [selectedRevisionId, setSelectedRevisionId] = useState<string>('');
  const [criterionFilter, setCriterionFilter] = useState<string>('all');
  const [editedFinalScore, setEditedFinalScore] = useState<number>(84);
  const [reviewReason, setReviewReason] = useState<string>('');

  // Manual/AI revision creation
  const [proposalCriterionId, setProposalCriterionId] = useState<string>('arch_time');
  const [proposalScore, setProposalScore] = useState<number>(82);
  const [proposalReason, setProposalReason] = useState<string>('');

  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const selectedUser = useMemo(
    () => state?.users.find((u) => u.id === selectedUserId) || state?.users[0] || null,
    [state?.users, selectedUserId]
  );

  const activeRubric = useMemo(
    () => state?.rubrics.find((r) => r.discipline === selectedDiscipline) || state?.rubrics[0] || null,
    [state?.rubrics, selectedDiscipline]
  );

  const existingAssessment = useMemo(() => {
    if (!state || !selectedUser) return undefined;
    return state.skillAssessments.find(
      (a) => a.userId === selectedUser.id && a.discipline === selectedDiscipline
    );
  }, [state, selectedUser, selectedDiscipline]);

  const userRevisions = useMemo(() => {
    if (!state || !selectedUser) return [];
    return state.scoreRevisions.filter((r) => {
      if (r.userId !== selectedUser.id) return false;
      if (criterionFilter !== 'all' && r.criterionId !== criterionFilter) return false;
      return true;
    });
  }, [state, selectedUser, criterionFilter]);

  const selectedRevision =
    userRevisions.find((r) => r.id === selectedRevisionId) || userRevisions[0] || null;

  if (!state || !selectedUser || !activeRubric) return null;

  const projectId = state.projects.find(p => p.id === selectedProjectId)?.id || state.projects[0]?.id || '';
  const canManageMembers = projectId ? can(projectId, 'manage_members') : true;

  const currentScores: Record<string, number> = draftScores ?? (() => {
    const base: Record<string, number> = {};
    for (const c of activeRubric.criteria) {
      base[c.id] = existingAssessment?.scores[c.id] ?? 75;
    }
    return base;
  })();

  const overallScore = computeOverallSkillScore(activeRubric, currentScores);
  const performance = state.employeePerformanceByUser[selectedUser.id];

  const handleSaveSkills = async () => {
    setBusy(true);
    setErr(null);
    try {
      const res = await apiFetch('/api/teams', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'save_skill_assessment',
          projectId,
          userId: selectedUser.id,
          discipline: selectedDiscipline,
          scores: currentScores,
          notes: draftNotes ?? existingAssessment?.notes ?? '',
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'خطا در ذخیره ارزیابی مهارت');
      setDraftScores(null);
      setDraftNotes(null);
      await refresh();
      showToast('ارزیابی مهارت عضو تیم ذخیره و امتیاز کل محاسبه شد.');
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'خطای ذخیره');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveRubric = async () => {
    setBusy(true);
    setErr(null);
    try {
      const res = await apiFetch('/api/teams', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'update_rubric_criteria',
          projectId,
          discipline: selectedDiscipline,
          criteria: rubricDraft,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'خطا در ذخیره معیارها');
      setEditingRubric(false);
      await refresh();
      showToast('معیارهای ارزیابی این رشته به‌روزرسانی شد.');
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'خطای ذخیره معیارها');
    } finally {
      setBusy(false);
    }
  };

  const handleAiProposeRevision = async () => {
    setBusy(true);
    setErr(null);
    try {
      const res = await apiFetch('/api/ai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'propose_skill_revision',
          projectId,
          userId: selectedUser.id,
          discipline: selectedDiscipline,
          criterionId: proposalCriterionId,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'سرویس هوش مصنوعی در دسترس نیست.');
      setActiveTab('history');
      await refresh();
      showToast('پیشنهاد اصلاح امتیاز توسط هوش مصنوعی ثبت شد و در انتظار تأیید مدیر است.');
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'خطای پیشنهاد هوش مصنوعی');
    } finally {
      setBusy(false);
    }
  };

  const handleManualProposeRevision = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const crit = activeRubric.criteria.find((c) => c.id === proposalCriterionId);
      const res = await apiFetch('/api/teams', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'create_score_revision',
          projectId,
          userId: selectedUser.id,
          discipline: selectedDiscipline,
          criterionId: proposalCriterionId,
          criterionLabel: crit?.label,
          proposedScore: Number(proposalScore),
          reason: proposalReason || 'پیشنهاد اصلاح امتیاز بر اساس عملکرد تحویل کارهای پروژه',
          proposedBy: 'manager',
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'خطا در ثبت پیشنهاد اصلاح امتیاز');
      setProposalReason('');
      setActiveTab('history');
      await refresh();
      showToast('رکورد پیشنهاد اصلاح امتیاز در سابقه امتیازها ثبت شد.');
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'خطا');
    } finally {
      setBusy(false);
    }
  };

  const handleReviewRevision = async (
    revisionId: string,
    decision: 'approved' | 'edited' | 'rejected',
    finalScoreVal?: number
  ) => {
    setBusy(true);
    setErr(null);
    try {
      const res = await apiFetch('/api/teams', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'review_score_revision',
          projectId,
          revisionId,
          decision,
          finalScore: finalScoreVal,
          reason: reviewReason || undefined,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'خطا در تأیید امتیاز');
      setReviewReason('');
      await refresh();
      showToast('نتیجه بررسی امتیاز ثبت شد و در امتیاز کل عضو اعمال گردید.');
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'خطا');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <PageHeader
        title={activeTab === 'history' ? 'سابقه امتیازها' : 'ارزیابی مهارت و عملکرد اعضای تیم'}
        subtitle={`${selectedUser.fullName} · ${activeRubric.title} (امتیاز کل فعلی: ${toPersianDigits(overallScore)} از ۱۰۰)`}
        actions={
          <div className="flex items-center gap-2 flex-wrap">
            <select
              value={selectedUser.id}
              onChange={(e) => {
                setSelectedUserId(e.target.value);
                setDraftScores(null);
                setDraftNotes(null);
                setSelectedRevisionId('');
              }}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold"
            >
              {state.users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.fullName} ({u.jobTitle})
                </option>
              ))}
            </select>
            <select
              value={selectedDiscipline}
              onChange={(e) => {
                setSelectedDiscipline(e.target.value as DisciplineKey);
                setDraftScores(null);
                setEditingRubric(false);
              }}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold"
            >
              {state.rubrics.map((r) => (
                <option key={r.discipline} value={r.discipline}>
                  {r.title}
                </option>
              ))}
            </select>
          </div>
        }
      />

      {/* 3 Sub-Tabs matching mockup (مهارت‌ها | عملکرد | سابقه امتیازها) */}
      <div className="bg-white border border-slate-200 rounded-xl px-5 pt-3 mb-5 flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-6">
          <div
            className="w-9 h-9 rounded-full text-white text-xs font-bold flex items-center justify-center mb-2.5"
            style={{ backgroundColor: selectedUser.avatarColor }}
          >
            {selectedUser.avatarInitials}
          </div>
          {[
            { key: 'skills', label: 'مهارت‌ها' },
            { key: 'performance', label: 'عملکرد' },
            { key: 'history', label: 'سابقه امتیازها' },
          ].map((t) => {
            const active = activeTab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => setActiveTab(t.key as typeof activeTab)}
                className={`pb-3 text-sm font-semibold border-b-2 transition-colors ${
                  active
                    ? 'border-[#0E7C7B] text-[#0E7C7B]'
                    : 'border-transparent text-slate-600 hover:text-[#0F2537]'
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </div>
        <div className="pb-2.5 text-xs font-bold text-[#0D7A72] flex items-center gap-1.5">
          <Award className="w-4 h-4" />
          <span>امتیاز کل ({activeRubric.title}): {toPersianDigits(overallScore)} از ۱۰۰</span>
        </div>
      </div>

      {err && (
        <div className="mb-4">
          <ErrorBanner message={err} />
        </div>
      )}

      {/* TAB 1: مهارت‌ها (10-criteria editable Architecture rubric + 0..100 sliders) */}
      {activeTab === 'skills' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-[#0F2537]">
                  معیارهای تخصصی رشته {activeRubric.title} ({toPersianDigits(activeRubric.criteria.length)} معیار)
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  امتیاز کل از میانگین وزنی معیارها (۰ تا ۱۰۰) به‌صورت شفاف محاسبه می‌شود.
                </p>
              </div>
              {canManageMembers && (
                <button
                  type="button"
                  onClick={() => {
                    if (!editingRubric) {
                      setRubricDraft(activeRubric.criteria.map((c) => ({ ...c })));
                    }
                    setEditingRubric((v) => !v);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>{editingRubric ? 'انصراف از ویرایش معیارها' : 'ویرایش معیارهای رشته'}</span>
                </button>
              )}
            </div>

            {editingRubric ? (
              <div className="space-y-3 border border-slate-200 rounded-xl p-4 bg-slate-50/70">
                {rubricDraft.map((crit, idx) => (
                  <div key={crit.id} className="flex items-center gap-2">
                    <span className="text-xs text-slate-500 w-6 tabular-nums">{toPersianDigits(idx + 1)}.</span>
                    <input
                      value={crit.label}
                      onChange={(e) => {
                        const next = [...rubricDraft];
                        next[idx] = { ...next[idx], label: e.target.value };
                        setRubricDraft(next);
                      }}
                      className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                    />
                    <input
                      type="number"
                      step="0.5"
                      min={0.5}
                      max={5}
                      value={crit.weight}
                      onChange={(e) => {
                        const next = [...rubricDraft];
                        next[idx] = { ...next[idx], weight: Number(e.target.value) };
                        setRubricDraft(next);
                      }}
                      className="w-16 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs text-center"
                      title="وزن معیار"
                    />
                  </div>
                ))}
                <div className="flex items-center justify-between pt-2">
                  <button
                    type="button"
                    onClick={() =>
                      setRubricDraft([
                        ...rubricDraft,
                        { id: `${selectedDiscipline}_c_${Date.now()}`, label: 'معیار جدید', weight: 1 },
                      ])
                    }
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#0E7C7B]"
                  >
                    <Plus className="w-4 h-4" />
                    <span>افزودن معیار جدید</span>
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleSaveRubric()}
                    className="px-4 py-2 rounded-lg bg-[#0E7C7B] text-white text-xs font-bold hover:bg-[#0A6261]"
                  >
                    ذخیره معیارهای رشته
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                {activeRubric.criteria.map((c, idx) => {
                  const val = currentScores[c.id] ?? 75;
                  return (
                    <div
                      key={c.id}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2.5 border-b border-slate-100"
                    >
                      <div className="text-xs font-semibold text-[#0F2537]">
                        <span className="text-slate-400 ml-1.5 tabular-nums">{toPersianDigits(idx + 1)}.</span>
                        {c.label}
                      </div>
                      <div className="flex items-center gap-3">
                        <input
                          type="range"
                          min={0}
                          max={100}
                          disabled={!canManageMembers}
                          value={val}
                          onChange={(e) =>
                            setDraftScores({ ...currentScores, [c.id]: Number(e.target.value) })
                          }
                          className="w-40 accent-[#0E7C7B]"
                        />
                        <span className="w-10 text-center font-bold text-xs tabular-nums bg-[#E6F6F3] text-[#0D7A72] py-1 rounded">
                          {toPersianDigits(val)}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="space-y-1.5 pt-2">
              <label className="block text-xs font-semibold text-slate-700">یادداشت ارزیابی مدیر</label>
              <textarea
                rows={2}
                disabled={!canManageMembers}
                value={draftNotes ?? existingAssessment?.notes ?? ''}
                onChange={(e) => setDraftNotes(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>

            {canManageMembers && (
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleSaveSkills()}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-lg bg-[#0E7C7B] text-white text-xs sm:text-sm font-bold hover:bg-[#0A6261]"
                >
                  <Save className="w-4 h-4" />
                  <span>ذخیره ارزیابی مهارت</span>
                </button>
              </div>
            )}
          </div>

          <div className="lg:col-span-4 space-y-4">
            <div className="bg-white border border-slate-200 rounded-xl p-5 text-center space-y-2">
              <div className="text-xs font-semibold text-slate-500">امتیاز کل مهارت ({activeRubric.title})</div>
              <div className="text-4xl font-extrabold text-[#0E7C7B] tabular-nums">
                {toPersianDigits(overallScore)}
              </div>
              <div className="text-xs text-slate-500">از ۱۰۰ (میانگین وزنی معیارها)</div>
            </div>
            {performance && (
              <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2 text-xs">
                <div className="font-bold text-[#0F2537] flex items-center gap-1.5">
                  <BarChart3 className="w-4 h-4 text-[#0E7C7B]" />
                  <span>خلاصه تحویل کارها</span>
                </div>
                <div className="flex justify-between py-1 border-b border-slate-100">
                  <span className="text-slate-500">کل کارهای تخصیص‌یافته</span>
                  <span className="font-bold tabular-nums">{toPersianDigits(performance.totalTasks)}</span>
                </div>
                <div className="flex justify-between py-1 border-b border-slate-100">
                  <span className="text-slate-500">نرخ تحویل به‌موقع</span>
                  <span className="font-bold text-[#0D7A72] tabular-nums">{toPersianDigits(performance.onTimeRate)}٪</span>
                </div>
                <div className="flex justify-between py-1">
                  <span className="text-slate-500">تأخیرهای ناشی از پیش‌نیاز</span>
                  <span className="font-bold text-amber-800 tabular-nums">
                    {toPersianDigits(performance.prerequisiteLinkedDelays)}
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: عملکرد (Planned vs Actual + AI/Manual Score Revision Proposal) */}
      {activeTab === 'performance' && performance && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-sm font-bold text-[#0F2537]">
                سابقه تحویل کارها (برنامه‌ای در برابر تحقق‌یافته) — {selectedUser.fullName}
              </h2>
              <span className="text-xs font-semibold text-[#0D7A72] tabular-nums">
                نرخ به‌موقع: {toPersianDigits(performance.onTimeRate)}٪
              </span>
            </div>
            {performance.deliveries.length === 0 ? (
              <div className="p-6 text-xs text-slate-500">کاری برای این کاربر در پروژه‌های قابل دسترسی ثبت نشده است.</div>
            ) : (
              <table className="w-full text-right text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="py-2.5 px-4 font-semibold">عنوان کار</th>
                    <th className="py-2.5 px-3 font-semibold">پایان برنامه‌ای</th>
                    <th className="py-2.5 px-3 font-semibold">تحقق / پیش‌بینی</th>
                    <th className="py-2.5 px-3 font-semibold">تأخیر / وابستگی به پیش‌نیاز</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {performance.deliveries.map((d) => (
                    <tr key={d.taskId}>
                      <td className="py-3 px-4 font-semibold text-[#0F2537]">
                        <Link href={`/projects/${d.projectId}/tasks/${d.taskId}`} className="hover:text-[#0E7C7B]">
                          {d.title}
                        </Link>
                      </td>
                      <td className="py-3 px-3 tabular-nums text-slate-600">{formatJalaliShort(d.plannedEnd)}</td>
                      <td className="py-3 px-3 tabular-nums">
                        {d.actualEnd ? formatJalaliShort(d.actualEnd) : 'در حال انجام'}
                      </td>
                      <td className="py-3 px-3">
                        {d.delayWorkdays > 0 ? (
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="px-2 py-0.5 rounded bg-rose-50 text-rose-700 font-semibold tabular-nums">
                              +{toPersianDigits(d.delayWorkdays)} روز کاری
                            </span>
                            {d.linkedToPrerequisite && (
                              <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-semibold">
                                ناشی از تأخیر پیش‌نیاز
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 font-semibold">
                            مطابق برنامه
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          <div className="lg:col-span-4 space-y-4">
            <form
              onSubmit={handleManualProposeRevision}
              className="bg-white border border-slate-200 rounded-xl p-5 space-y-3"
            >
              <h3 className="text-sm font-bold text-[#0F2537]">پیشنهاد اصلاح امتیاز بر اساس عملکرد</h3>
              <p className="text-xs text-slate-500">
                تغییرات پیشنهادی به‌صورت خودکار اعمال نمی‌شوند و تا تأیید مدیر در «سابقه امتیازها» می‌مانند.
              </p>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">معیار ارزیابی</label>
                <select
                  value={proposalCriterionId}
                  onChange={(e) => setProposalCriterionId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                >
                  {activeRubric.criteria.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label} (فعلی: {toPersianDigits(currentScores[c.id] ?? 75)})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">امتیاز پیشنهادی (۰ تا ۱۰۰)</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={proposalScore}
                  onChange={(e) => setProposalScore(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">دلیل و شواهد پشتیبان</label>
                <textarea
                  rows={2}
                  value={proposalReason}
                  onChange={(e) => setProposalReason(e.target.value)}
                  placeholder="مثلاً: تحویل به‌موقع شیت‌های فاز دو و کیفیت بالای مستندسازی..."
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div className="flex flex-col gap-2">
                <button
                  type="button"
                  disabled={busy || !canManageMembers}
                  onClick={() => void handleAiProposeRevision()}
                  className="w-full py-2 rounded-lg border border-[#0E7C7B] bg-[#E6F6F3] text-[#0D7A72] text-xs font-bold hover:bg-[#d2f0ea] flex items-center justify-center gap-1.5"
                >
                  <Sparkles className="w-4 h-4" />
                  <span>درخواست پیشنهاد هوشمند اصلاح امتیاز</span>
                </button>
                <button
                  type="submit"
                  disabled={busy || !canManageMembers}
                  className="w-full py-2 rounded-lg bg-[#0E7C7B] text-white text-xs font-bold hover:bg-[#0A6261]"
                >
                  ثبت پیشنهاد اصلاح امتیاز
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* TAB 3: سابقه امتیازها (matching the attached mockup closely!) */}
      {activeTab === 'history' && (
        <div className="space-y-4">
          {/* Filter bar */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center gap-4">
            <div className="flex-1 min-w-[200px]">
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">معیار</label>
              <select
                value={criterionFilter}
                onChange={(e) => setCriterionFilter(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold"
              >
                <option value="all">همه معیارها</option>
                {activeRubric.criteria.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex-1 min-w-[200px]">
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">بازه زمانی</label>
              <select
                defaultValue="3m"
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold"
              >
                <option value="3m">سه ماه اخیر</option>
                <option value="all">کل دوره پروژه</option>
              </select>
            </div>
          </div>

          {userRevisions.length === 0 ? (
            <EmptyState title="سابقه اصلاح امتیازی برای این عضو ثبت نشده است" />
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* Right Table: معیار | امتیاز قبلی | پیشنهادی | نهایی | تأییدکننده */}
              <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden">
                <table className="w-full text-right text-xs sm:text-sm">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 text-xs">
                    <tr>
                      <th className="py-3 px-4 font-semibold">معیار</th>
                      <th className="py-3 px-3 font-semibold text-center">امتیاز قبلی</th>
                      <th className="py-3 px-3 font-semibold text-center">پیشنهادی</th>
                      <th className="py-3 px-3 font-semibold text-center">نهایی</th>
                      <th className="py-3 px-4 font-semibold">تأییدکننده</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {userRevisions.map((rev) => {
                      const active = selectedRevision?.id === rev.id;
                      return (
                        <tr
                          key={rev.id}
                          onClick={() => {
                            setSelectedRevisionId(rev.id);
                            setEditedFinalScore(rev.finalScore ?? rev.proposedScore);
                          }}
                          className={`cursor-pointer transition-colors ${
                            active ? 'bg-[#E6F6F3]' : 'hover:bg-slate-50'
                          }`}
                        >
                          <td className="py-3.5 px-4 font-bold text-[#0F2537]">{rev.criterionLabel}</td>
                          <td className="py-3.5 px-3 text-center tabular-nums text-slate-700">
                            {toPersianDigits(rev.originalScore)}
                          </td>
                          <td className="py-3.5 px-3 text-center tabular-nums font-semibold text-slate-800">
                            {toPersianDigits(rev.proposedScore)}
                          </td>
                          <td className="py-3.5 px-3 text-center tabular-nums font-extrabold text-[#0D7A72]">
                            {rev.finalScore !== null ? toPersianDigits(rev.finalScore) : '—'}
                          </td>
                          <td className="py-3.5 px-4">
                            {rev.status === 'pending_review' ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-amber-100 text-amber-900 text-xs font-semibold">
                                <Clock className="w-3.5 h-3.5" />
                                در انتظار تأیید
                              </span>
                            ) : rev.status === 'rejected' ? (
                              <span className="px-2.5 py-1 rounded-md bg-rose-100 text-rose-800 text-xs font-semibold">
                                ردشده
                              </span>
                            ) : (
                              <span className="text-slate-700 font-medium">
                                {getUser(rev.reviewerId)?.fullName || 'مدیر پروژه'}
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Left Detail Card: جزئیات اصلاح امتیاز (۸۲ -> ۸۵ -> ۸۴) */}
              <div className="lg:col-span-4">
                {selectedRevision && (
                  <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                    <h3 className="text-sm font-bold text-[#0F2537] flex items-center justify-center gap-1.5">
                      <Sparkles className="w-4 h-4 text-[#0E7C7B]" />
                      <span>جزئیات اصلاح امتیاز</span>
                    </h3>

                    <div className="flex items-center justify-between gap-2 text-center">
                      <div className="flex-1">
                        <div className="text-[11px] text-slate-500 mb-1">امتیاز قبلی</div>
                        <div className="py-2 rounded-lg bg-slate-100 text-slate-800 font-extrabold text-lg tabular-nums">
                          {toPersianDigits(selectedRevision.originalScore)}
                        </div>
                      </div>
                      <span className="text-slate-400 mt-4">←</span>
                      <div className="flex-1">
                        <div className="text-[11px] text-slate-500 mb-1">پیشنهادی</div>
                        <div className="py-2 rounded-lg bg-[#E6F6F3] text-[#0D7A72] font-extrabold text-lg tabular-nums">
                          {toPersianDigits(selectedRevision.proposedScore)}
                        </div>
                      </div>
                      <span className="text-slate-400 mt-4">←</span>
                      <div className="flex-1">
                        <div className="text-[11px] text-slate-500 mb-1">نهایی</div>
                        <div className="py-2 rounded-lg bg-[#E6F6F3] border border-[#99DDD6] text-[#0B5D56] font-extrabold text-lg tabular-nums">
                          {selectedRevision.finalScore !== null
                            ? toPersianDigits(selectedRevision.finalScore)
                            : '—'}
                        </div>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <div className="text-xs font-semibold text-slate-700">دلیل تغییر</div>
                      <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
                        {selectedRevision.reason}
                      </div>
                    </div>

                    {selectedRevision.supportingSummary && (
                      <div className="space-y-1.5">
                        <div className="text-xs font-semibold text-slate-700">شواهد پشتیبان</div>
                        <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
                          {selectedRevision.supportingSummary}
                        </div>
                      </div>
                    )}

                    <div className="space-y-1.5">
                      <div className="text-xs font-semibold text-slate-700">تأییدکننده</div>
                      <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
                        {selectedRevision.status === 'pending_review'
                          ? 'در انتظار تأیید مدیر پروژه'
                          : `مدیر پروژه (${getUser(selectedRevision.reviewerId)?.fullName || 'تأییدشده'})`}
                      </div>
                    </div>

                    {selectedRevision.status === 'pending_review' && canManageMembers && (
                      <div className="border-t border-slate-100 pt-3 space-y-2.5">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <label className="font-semibold text-slate-700">امتیاز نهایی مصوب:</label>
                          <input
                            type="number"
                            min={0}
                            max={100}
                            value={editedFinalScore}
                            onChange={(e) => setEditedFinalScore(Number(e.target.value))}
                            className="w-20 rounded-lg border border-slate-300 px-2.5 py-1 text-center font-bold"
                          />
                        </div>
                        <input
                          value={reviewReason}
                          onChange={(e) => setReviewReason(e.target.value)}
                          placeholder="توضیح مدیر (اختیاری)"
                          className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                        />
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void handleReviewRevision(
                                selectedRevision.id,
                                editedFinalScore === selectedRevision.proposedScore ? 'approved' : 'edited',
                                editedFinalScore
                              )
                            }
                            className="flex-1 py-2 rounded-lg bg-[#0E7C7B] text-white text-xs font-bold hover:bg-[#0A6261] flex items-center justify-center gap-1"
                          >
                            <CheckCircle2 className="w-4 h-4" />
                            <span>تأیید / اعمال نهایی</span>
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleReviewRevision(selectedRevision.id, 'rejected')}
                            className="px-3 py-2 rounded-lg border border-rose-200 text-rose-700 text-xs font-semibold hover:bg-rose-50"
                          >
                            رد
                          </button>
                        </div>
                      </div>
                    )}

                    <Link
                      href="/delay"
                      className="w-full py-2.5 rounded-xl border border-[#0E7C7B] text-[#0E7C7B] text-xs font-bold hover:bg-[#E6F6F3] flex items-center justify-center gap-1.5"
                    >
                      <ExternalLink className="w-4 h-4" />
                      <span>مشاهده مدارک ارزیابی</span>
                    </Link>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
