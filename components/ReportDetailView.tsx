'use client';
import { canExecuteTask } from '@/lib/rbac';


import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Save,
  Send,
  Paperclip,
  Plus,
  History,
  ArrowRight,
  Mic,
  MessageSquare,
} from 'lucide-react';
import { useJointwork } from '@/components/JointworkProvider';
import {
  DecisionStatusLabel,
  ErrorBanner,
  PageHeader,
  ReportStatusLabel,
} from '@/components/ui/JointworkPrimitives';
import { formatJalaliDateTime, toPersianDigits } from '@/lib/jalali';
import type { DecisionImpactType, Report, ReportAttachment } from '@/lib/types';

export function ReportDetailView({
  existingReport,
  defaultProjectId,
}: {
  existingReport?: Report;
  defaultProjectId?: string;
}) {
  const router = useRouter();
  const { state, getUser, apiFetch, refresh, showToast } = useJointwork();

  const [projectId, setProjectId] = useState(
    existingReport?.projectId || defaultProjectId || state?.projects[0]?.id || ''
  );
  const [title, setTitle] = useState(existingReport?.title || '');
  const [reportType, setReportType] = useState(existingReport?.reportType || 'صورت‌جلسه');
  const [summary, setSummary] = useState(existingReport?.summary || '');
  const [attachments, setAttachments] = useState<ReportAttachment[]>(
    existingReport?.attachments || []
  );
  const [recipientId, setRecipientId] = useState(existingReport?.recipientId || '');

  // Linked decision/change item creation right inside Screen 19
  const [decTitle, setDecTitle] = useState('');
  const [decReason, setDecReason] = useState('');
  const [decImpact, setDecImpact] = useState<DecisionImpactType>('design');
  const [decAffectedTaskId, setDecAffectedTaskId] = useState('');
  const [decDeltaDays, setDecDeltaDays] = useState(2);
  const [decAssigneeId, setDecAssigneeId] = useState('');
  const [addingDecision, setAddingDecision] = useState(false);

  const [saving, setSaving] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const activeProjectId = projectId || state?.projects[0]?.id || '';
  const eligibleRecipients = useMemo(
    () => state?.eligibleRecipientsByProject[activeProjectId] ?? [],
    [state, activeProjectId]
  );
  const effectiveRecipientId = recipientId || eligibleRecipients[0]?.userId || '';

  if (!state) return null;

  const projectFiles = state.files.filter((f) => f.projectId === activeProjectId);
  const projectTasks = state.tasks.filter((t) => t.projectId === activeProjectId);
  const linkedDecisions = existingReport
    ? state.decisions.filter((d) => d.reportId === existingReport.id)
    : [];
  const sourceMeeting = existingReport?.sourceMeetingId
    ? state.meetings.find((m) => m.id === existingReport.sourceMeetingId)
    : undefined;
  const sourceSegment = sourceMeeting?.transcriptSegments.find(
    (s) => s.id === existingReport?.sourceSegmentId
  );

  const handleSaveDraft = async (e?: React.FormEvent, sendNow = false) => {
    e?.preventDefault();
    setError(null);
    if (!title.trim()) {
      setError('عنوان گزارش الزامی است.');
      return;
    }
    setSaving(true);
    try {
      const res = await apiFetch('/api/reports', {
        method: existingReport ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          existingReport
            ? {
                id: existingReport.id,
                projectId: existingReport.projectId,
                action: 'edit',
                title: title.trim(),
                reportType,
                summary,
                attachments,
              }
            : {
                projectId: activeProjectId,
                title: title.trim(),
                reportType,
                summary,
                sourceType: 'manual',
                submitToRecipientId: sendNow ? effectiveRecipientId : undefined,
                attachments,
              }
        ),
      });
      const json = (await res.json()) as { report?: Report; error?: string };
      if (!res.ok || !json.report) throw new Error(json.error || 'خطا در ذخیره پیش‌نویس');
      await refresh();
      showToast(sendNow ? 'گزارش ثبت و ارسال شد.' : 'پیش‌نویس گزارش ذخیره شد.');
      if (!existingReport) {
        router.push(`/reports/${json.report.id}`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا');
    } finally {
      setSaving(false);
    }
  };

  const handleSubmitForReview = async () => {
    if (!existingReport) return handleSaveDraft(undefined, true);
    setError(null);
    if (!effectiveRecipientId) {
      setError('لطفاً گیرنده مجاز بررسی را انتخاب کنید.');
      return;
    }
    setSubmitting(true);
    try {
      if (!title.trim()) throw new Error('عنوان گزارش الزامی است.');
      const saved = await apiFetch('/api/reports', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: existingReport.id,
          projectId: existingReport.projectId,
          action: 'edit',
          title: title.trim(),
          reportType,
          summary,
          attachments,
        }),
      });
      if (!saved.ok) throw new Error((await saved.json()).error || 'ذخیره انجام نشد.');
      const res = await apiFetch('/api/reports', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: existingReport.id,
          projectId: existingReport.projectId,
          action: 'submit',
          recipientId: effectiveRecipientId,
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error || 'خطا در ارسال گزارش');
      await refresh();
      showToast(
        existingReport.status === 'needs_revision'
          ? 'نسخه اصلاح‌شده گزارش با حفظ تاریخچه مجدداً برای بررسی ارسال شد.'
          : 'گزارش با موفقیت برای بررسی ارسال شد.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddLinkedDecision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!existingReport || !decTitle.trim() || !decReason.trim()) return;
    setAddingDecision(true);
    try {
      const res = await apiFetch('/api/design-changes', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'create', projectId: existingReport.projectId, reportId: existingReport.id,
          reportVersion: existingReport.version, title: decTitle.trim(), description: decReason.trim(),
          kind: 'change_request', impactType: decImpact, ...(decImpact === 'schedule' && {
            days: decDeltaDays, targetTaskId: decAffectedTaskId, assigneeId: decAssigneeId }) }),
      });
      const json = (await res.json()) as { id: string; error?: string };
      if (!res.ok) throw new Error(json.error || 'خطا در ثبت درخواست تغییر');
      setDecTitle('');
      setDecReason('');
      await refresh();
      router.push(`/projects/${existingReport.projectId}/decisions/${json.id}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'خطا', 'error');
    } finally {
      setAddingDecision(false);
    }
  };

  const toggleAttachment = (file: { id: string; name: string; fileType: string }) => {
    setAttachments((prev) =>
      prev.some((a) => a.fileId === file.id)
        ? prev.filter((a) => a.fileId !== file.id)
        : [...prev, { fileId: file.id, name: file.name, fileType: file.fileType }]
    );
  };

  const canResubmit =
    existingReport &&
    (existingReport.status === 'draft' ||
      existingReport.status === 'needs_revision' ||
      existingReport.status === 'rejected');

  return (
    <div className="space-y-6">
      <PageHeader
        title={existingReport ? existingReport.title : 'ثبت گزارش جدید'}
        subtitle={
          existingReport
            ? `نسخه ${toPersianDigits(existingReport.version)} · نویسنده: ${getUser(existingReport.authorId)?.fullName || '—'}`
            : 'تنظیم پیش‌نویس گزارش، پیوست مستندات و ارسال برای گیرندگان مجاز'
        }
        actions={
          <>
            {existingReport && <ReportStatusLabel status={existingReport.status} />}
            <Link
              href={activeProjectId ? `/projects/${activeProjectId}/reports` : "/reports"}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 bg-white text-sm text-slate-700 hover:bg-slate-50"
            >
              <ArrowRight className="w-4 h-4" />
              <span>فهرست گزارش‌ها</span>
            </Link>
          </>
        }
      />

      {error && <ErrorBanner message={error} />}

      {/* Source Link Banner */}
      {existingReport && (sourceMeeting || existingReport.sourceChatMessageId) && (
        <div className="bg-[#F0FAF8] border border-[#99DDD6] rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 font-bold text-[#0B5D56]">
              {sourceMeeting ? <Mic className="w-4 h-4" /> : <MessageSquare className="w-4 h-4" />}
              <span>
                منبع متصل:{' '}
                {sourceMeeting
                  ? `صورت‌جلسه «${sourceMeeting.title}»`
                  : 'پیام صوتی چت داخلی'}
              </span>
            </div>
            {sourceSegment && (
              <p className="text-slate-600">
                بخش مرجع ({sourceSegment.speakerName}): «{sourceSegment.text}»
              </p>
            )}
          </div>
          {sourceMeeting && (
            <Link
              href={`/projects/${sourceMeeting.projectId}/meetings/${sourceMeeting.id}`}
              className="px-3 py-1.5 rounded-lg bg-white border border-[#0E7C7B]/30 text-[#0D7A72] font-semibold whitespace-nowrap shrink-0"
            >
              مشاهده صورت‌جلسه منبع
            </Link>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Main Draft Editor */}
        <div className="lg:col-span-8 space-y-6">
          <form
            onSubmit={handleSaveDraft}
            className="bg-white border border-slate-200 rounded-xl p-6 space-y-5"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {!existingReport && (
                <div>
                  <label htmlFor="rep-proj" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    پروژه
                  </label>
                  <select
                    id="rep-proj"
                    value={activeProjectId}
                    onChange={e => {setProjectId(e.target.value); setRecipientId(''); setAttachments([]);}}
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
                <label htmlFor="rep-type" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  نوع گزارش
                </label>
                <select
                  id="rep-type"
                  value={reportType}
                  onChange={(e) => setReportType(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  <option value="صورت‌جلسه">صورت‌جلسه</option>
                  <option value="بازدید کارگاه">بازدید کارگاه</option>
                  <option value="جمع‌بندی تماس">جمع‌بندی تماس</option>
                  <option value="گزارش هفتگی">گزارش هفتگی</option>
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="rep-title" className="block text-xs font-semibold text-slate-700 mb-1.5">
                عنوان گزارش *
              </label>
              <input
                id="rep-title"
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="مثلاً: صورت‌جلسه هماهنگی اصلاح بازشوهای نمای شرقی"
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#0E7C7B]"
              />
            </div>

            <div>
              <label htmlFor="rep-summary" className="block text-xs font-semibold text-slate-700 mb-1.5">
                متن و جمع‌بندی گزارش
              </label>
              <textarea
                id="rep-summary"
                rows={5}
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#0E7C7B]"
              />
            </div>

            {/* Project Files Attachment Selector */}
            <details className="space-y-2 pt-2 border-t border-slate-100">
              <summary className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-slate-700">
                <Paperclip className="w-3.5 h-3.5 text-[#0E7C7B]" />
                <span>پیوست فایل‌های پروژه · {attachments.length}</span>
              </summary>
              <div className="flex flex-wrap gap-2">
                {projectFiles.map((f) => {
                  const selected = attachments.some((a) => a.fileId === f.id);
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => toggleAttachment(f)}
                      className={`px-3 py-1.5 rounded-lg border text-xs transition-colors ${
                        selected
                          ? 'border-[#0E7C7B] bg-[#E6F6F3] text-[#0D7A72] font-semibold'
                          : 'border-slate-200 bg-slate-50 text-slate-600'
                      }`}
                    >
                      {f.name} ({f.fileType})
                    </button>
                  );
                })}
              </div>
            </details>

            {/* Submit & Save Bar */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-4 border-t border-slate-100">
              <button
                type="submit"
                disabled={saving || submitting || (!!existingReport && !canResubmit)}
                className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg border border-slate-300 bg-white text-slate-700 text-sm font-semibold hover:bg-slate-50 disabled:opacity-50"
              >
                <Save className="w-4 h-4" />
                <span>{saving ? 'در حال ذخیره...' : 'ذخیره پیش‌نویس'}</span>
              </button>

              {(!existingReport || canResubmit) && (
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="گیرنده مجاز بررسی"
                    value={effectiveRecipientId}
                    onChange={(e) => setRecipientId(e.target.value)}
                    className="px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                  >
                    {eligibleRecipients.map((r) => (
                      <option key={r.userId} value={r.userId}>
                        ارسال برای: {r.fullName} ({r.roleLabel})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => void handleSubmitForReview()}
                    disabled={saving || submitting || !effectiveRecipientId}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0E7C7B] text-white text-sm font-medium hover:bg-[#0A6261] disabled:opacity-50"
                  >
                    <Send className="w-4 h-4" />
                    <span>
                      {existingReport?.status === 'needs_revision'
                        ? 'ارسال مجدد نسخه اصلاح‌شده'
                        : 'ارسال برای بررسی'}
                    </span>
                  </button>
                </div>
              )}
            </div>
          </form>

          {/* Linked Decisions & Change Requests attached to this report */}
          {existingReport && (
            <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <h2 className="text-base font-bold text-[#0F2537]">
                تصمیم‌ها و درخواست‌های تغییر متصل به این گزارش
              </h2>

              {state.designInbox?.filter(c => c.reportId === existingReport.id).map(c =>
                <Link className="block rounded-lg bg-teal-50 p-3 text-sm text-teal-900" key={c.id} href={`/projects/${c.projectId}/decisions/${c.id}`}>{c.title} · باز کردن پرونده</Link>)}
              {linkedDecisions.length > 0 && (
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                  {linkedDecisions.map((d) => (
                    <div
                      key={d.id}
                      className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                    >
                      <div>
                        <div className="text-xs font-bold text-[#0E7C7B]">{d.code}</div>
                        <div className="text-sm font-semibold text-[#0F2537]">{d.title}</div>
                        <div className="text-xs text-slate-500 mt-0.5">
                          اثر پیشنهادی: {d.proposedEffectLabel} · مسئول پیشنهادی:{' '}
                          {getUser(d.proposedAssigneeId)?.fullName || 'تعیین‌نشده'}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <DecisionStatusLabel status={d.status} />
                        <Link
                          href={`/approvals?decisionId=${d.id}`}
                          className="text-xs font-semibold text-[#0E7C7B] hover:underline"
                        >
                          مشاهده در بررسی
                        </Link>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <form
                onSubmit={handleAddLinkedDecision}
                className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3"
              >
                <div className="text-xs font-bold text-[#0F2537]">
                  افزودن درخواست تغییر جدید متصل به این گزارش
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    type="text"
                    required
                    value={decTitle}
                    onChange={(e) => setDecTitle(e.target.value)}
                    placeholder="عنوان تغییر (مثلاً: تمدید ۲ روزه دیتیل نمای شرقی)"
                    className="px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                  />
                  <input
                    type="text"
                    required
                    value={decReason}
                    onChange={(e) => setDecReason(e.target.value)}
                    placeholder="دلیل و توجیه فنی تغییر *"
                    className="px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                  />
                  {decImpact === 'schedule' && <><select
                    value={decAffectedTaskId}
                    onChange={(e) => setDecAffectedTaskId(e.target.value)}
                    aria-label="فعالیت متأثر در گانت"
                    className="px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="">ایجاد فعالیت جدید در گانت</option>
                    {projectTasks.map((t) => (
                      <option key={t.id} value={t.id}>
                        تغییر روی فعالیت: {t.title}
                      </option>
                    ))}
                  </select>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="number"
                      value={decDeltaDays}
                      onChange={(e) => setDecDeltaDays(Number(e.target.value))}
                      aria-label="تغییر مدت به روز کاری"
                      placeholder="روز کاری"
                      className="px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                    />
                    <select
                      value={decAssigneeId}
                      onChange={(e) => setDecAssigneeId(e.target.value)}
                      aria-label="مسئول پیشنهادی"
                      className="px-2.5 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                    >
                      <option value="">مسئول پیشنهادی</option>
                      {state.users.filter(u => canExecuteTask(state, u.id, activeProjectId)).map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.fullName}
                        </option>
                      ))}
                    </select>
                  </div></>}
                </div>
                <div className="flex flex-wrap gap-2 items-center justify-between">
                  <select
                    value={decImpact}
                    onChange={(e) => setDecImpact(e.target.value as DecisionImpactType)}
                    aria-label="نوع اثر"
                    className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="schedule">اثر زمان‌بندی</option>
                    <option value="design">اثر طراحی</option>
                    <option value="coordination">هماهنگی بین‌رشته‌ای</option>
                    <option value="cost">اثر هزینه</option>
                  </select>
                  <button
                    type="submit"
                    disabled={addingDecision}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#0E7C7B] text-white text-xs font-semibold hover:bg-[#0A6261]"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>ثبت تغییر متصل به گزارش</span>
                  </button>
                </div>
              </form>
            </section>
          )}
        </div>

        {/* Side Column: Review History & Preserved Versions */}
        {existingReport && (
          <aside className="lg:col-span-4 space-y-4">
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <div className="flex items-center gap-2 text-sm font-bold text-[#0F2537]">
                <History className="w-4 h-4 text-[#0E7C7B]" />
                <span>تاریخچه بررسی و نسخه‌ها</span>
              </div>

              {existingReport.reviewHistory.length === 0 ? (
                <p className="text-xs text-slate-500">این گزارش هنوز برای بررسی ارسال نشده است.</p>
              ) : (
                <div className="space-y-2.5">
                  {existingReport.reviewHistory.map((h) => {
                    const reviewer = getUser(h.reviewerId);
                    const actionLabel =
                      h.action === 'submitted'
                        ? 'ارسال برای بررسی'
                        : h.action === 'resubmitted'
                          ? 'ارسال مجدد پس از اصلاح'
                          : h.action === 'approved'
                            ? 'تأیید گزارش'
                            : h.action === 'rejected'
                              ? 'رد گزارش'
                              : 'درخواست اصلاح';
                    return (
                      <div
                        key={h.id}
                        className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs space-y-1"
                      >
                        <div className="flex items-center justify-between font-bold text-[#0F2537]">
                          <span>
                            {actionLabel} (نسخه {toPersianDigits(h.version)})
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {reviewer?.fullName} · {formatJalaliDateTime(h.createdAt)}
                        </div>
                        {h.reason && (
                          <div className="mt-1 p-2 rounded bg-rose-50 text-rose-800 border border-rose-200">
                            دلیل: {h.reason}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {existingReport.versions.length > 0 && (
                <div className="pt-3 border-t border-slate-100 space-y-2">
                  <div className="text-xs font-bold text-slate-600">نسخه‌های ثبت‌شده:</div>
                  {existingReport.versions.map((v) => (
                    <div
                      key={v.version}
                      className="text-[11px] text-slate-600 flex items-center justify-between"
                    >
                      <span>
                        نسخه {toPersianDigits(v.version)} · {v.title}
                      </span>
                      <span className="tabular-nums text-slate-400">
                        {formatJalaliDateTime(v.savedAt)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}
