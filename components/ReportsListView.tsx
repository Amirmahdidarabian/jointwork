'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { Plus, Search, Send, FileText } from 'lucide-react';
import { useJointwork } from './JointworkProvider';
import {
  EmptyState,
  PageHeader,
  ProjectSubNav,
  REPORT_STATUS_META,
} from './ui/JointworkPrimitives';
import { formatJalaliShort, toPersianDigits } from '@/lib/jalali';

export function ReportsListView({ projectId }: { projectId?: string }) {
  const { state, getUser, getProject, apiFetch, refresh, showToast } = useJointwork();
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [sendingReportId, setSendingReportId] = useState<string | null>(null);
  const [selectedRecipientId, setSelectedRecipientId] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const reports = useMemo(() => {
    if (!state) return [];
    return state.reports.filter((r) => {
      if (projectId && r.projectId !== projectId) return false;
      if (statusFilter !== 'all' && r.status !== statusFilter) return false;
      if (query.trim()) {
        const q = query.trim().toLowerCase();
        return (
          r.title.toLowerCase().includes(q) ||
          r.reportType.toLowerCase().includes(q) ||
          r.summary.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [state, projectId, statusFilter, query]);

  if (!state) return null;

  const project = projectId ? getProject(projectId) : undefined;

  const handleSendForReview = async (reportId: string, repProjectId: string) => {
    if (!selectedRecipientId) return;
    setSubmitting(true);
    try {
      const res = await apiFetch('/api/reports', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: reportId,
          projectId: repProjectId,
          action: 'submit',
          recipientId: selectedRecipientId,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'خطا در ارسال گزارش');
      setSendingReportId(null);
      setSelectedRecipientId('');
      await refresh();
      showToast('گزارش با موفقیت برای بررسی ارسال شد.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'خطا در ارسال گزارش', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div>
      {projectId && <ProjectSubNav projectId={projectId} />}
      <PageHeader
        title="فهرست گزارش‌ها"
        subtitle={
          project
            ? `گزارش‌های فنی و صورت‌جلسه‌های پروژه ${project.title}`
            : 'مدیریت، جستجو و ارسال گزارش‌های پروژه‌های قابل دسترسی'
        }
        actions={
          <Link
            href={projectId ? `/reports/new?projectId=${projectId}` : '/reports/new'}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0E7C7B] text-white text-xs sm:text-sm font-semibold hover:bg-[#0A6261]"
          >
            <Plus className="w-4 h-4" />
            <span>ثبت گزارش جدید</span>
          </Link>
        }
      />

      <div className="bg-white border border-slate-200 rounded-xl p-4 mb-4 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute right-3 top-2.5" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="جستجو در عنوان، نوع یا خلاصه گزارش..."
            className="w-full rounded-lg border border-slate-200 pr-9 pl-3 py-2 text-xs sm:text-sm focus:border-[#0E7C7B] focus:outline-none"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-lg border border-slate-200 px-3 py-2 text-xs sm:text-sm bg-white focus:border-[#0E7C7B] focus:outline-none"
        >
          <option value="all">همه وضعیت‌ها</option>
          <option value="draft">پیش‌نویس</option>
          <option value="pending_review">در انتظار بررسی</option>
          <option value="needs_revision">نیاز به اصلاح</option>
          <option value="approved">تأییدشده</option>
          <option value="rejected">ردشده</option>
        </select>
      </div>

      {reports.length === 0 ? (
        <EmptyState
          title="گزارشی با این فیلتر یافت نشد"
          description="می‌توانید گزارش جدیدی ثبت کنید یا از تحلیل صورت‌جلسات، پیش‌نویس گزارش بسازید."
        />
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs sm:text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 text-xs">
                <tr>
                  <th className="py-3 px-4 font-semibold">عنوان گزارش</th>
                  {!projectId && <th className="py-3 px-4 font-semibold">پروژه</th>}
                  <th className="py-3 px-4 font-semibold">تهیه‌کننده</th>
                  <th className="py-3 px-4 font-semibold">نسخه / تاریخ</th>
                  <th className="py-3 px-4 font-semibold">وضعیت</th>
                  <th className="py-3 px-4 font-semibold">عملیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {reports.map((rep) => {
                  const author = getUser(rep.authorId);
                  const proj = getProject(rep.projectId);
                  const meta = REPORT_STATUS_META[rep.status];
                  const canSend = rep.status === 'draft' || rep.status === 'needs_revision';
                  const recipients = state.eligibleRecipientsByProject[rep.projectId] ?? [];

                  return (
                    <tr key={rep.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4">
                        <Link
                          href={`/reports/${rep.id}`}
                          className="font-semibold text-[#0F2537] hover:text-[#0E7C7B] flex items-center gap-2"
                        >
                          <FileText className="w-4 h-4 text-[#0E7C7B] shrink-0" />
                          <span>{rep.title}</span>
                        </Link>
                        <div className="text-[11px] text-slate-500 mt-0.5">{rep.reportType}</div>
                      </td>
                      {!projectId && (
                        <td className="py-3 px-4 text-slate-600">{proj?.title || '—'}</td>
                      )}
                      <td className="py-3 px-4 text-slate-600">{author?.fullName || '—'}</td>
                      <td className="py-3 px-4 text-slate-500 tabular-nums text-xs">
                        نسخه {toPersianDigits(rep.version)} · {formatJalaliShort(rep.updatedAt)}
                      </td>
                      <td className="py-3 px-4">
                        <span className={`inline-block px-2.5 py-1 rounded-md text-xs font-medium ${meta.className}`}>
                          {meta.label}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2 flex-wrap">
                          <Link
                            href={`/reports/${rep.id}`}
                            className="px-2.5 py-1 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          >
                            مشاهده
                          </Link>
                          {canSend && (
                            <button
                              type="button"
                              onClick={() => {
                                setSendingReportId(rep.id);
                                setSelectedRecipientId(recipients[0]?.userId || '');
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#E6F6F3] text-[#0D7A72] text-xs font-semibold hover:bg-[#d2f0ea]"
                            >
                              <Send className="w-3.5 h-3.5" />
                              <span>ارسال برای…</span>
                            </button>
                          )}
                        </div>
                        {sendingReportId === rep.id && (
                          <div className="mt-2 p-2.5 rounded-lg bg-slate-50 border border-slate-200 flex items-center gap-2">
                            <select
                              value={selectedRecipientId}
                              onChange={(e) => setSelectedRecipientId(e.target.value)}
                              className="flex-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-xs"
                            >
                              {recipients.map((r) => (
                                <option key={r.userId} value={r.userId}>
                                  {r.fullName} ({r.roleLabel})
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              disabled={submitting || !selectedRecipientId}
                              onClick={() => void handleSendForReview(rep.id, rep.projectId)}
                              className="px-2.5 py-1 rounded-md bg-[#0E7C7B] text-white text-xs font-semibold"
                            >
                              تأیید ارسال
                            </button>
                            <button
                              type="button"
                              onClick={() => setSendingReportId(null)}
                              className="px-2 py-1 rounded-md text-xs text-slate-500 hover:bg-slate-200"
                            >
                              انصراف
                            </button>
                          </div>
                        )}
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
