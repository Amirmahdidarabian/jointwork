'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { ExternalLink, Search } from 'lucide-react';
import { useJointwork } from '@/components/JointworkProvider';
import {
  EmptyState,
  PageHeader,
  ProjectSubNav,
} from '@/components/ui/JointworkPrimitives';
import { formatJalaliDateTime } from '@/lib/jalali';

export function AuditHistoryView({ scopedProjectId }: { scopedProjectId?: string }) {
  const { state, getProject } = useJointwork();
  const [query, setQuery] = useState('');
  const [projectFilter, setProjectFilter] = useState(scopedProjectId || 'all');

  const events = useMemo(() => {
    if (!state) return [];
    return state.auditEvents.filter((ev) => {
      if (scopedProjectId && ev.projectId !== scopedProjectId) return false;
      if (!scopedProjectId && projectFilter !== 'all' && ev.projectId !== projectFilter) return false;
      if (query.trim()) {
        const q = query.trim().toLowerCase();
        if (
          !ev.title.toLowerCase().includes(q) &&
          !ev.actorLabel.toLowerCase().includes(q) &&
          !ev.referenceLabel.toLowerCase().includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [state, scopedProjectId, projectFilter, query]);

  if (!state) return null;

  const scopedProject = scopedProjectId ? getProject(scopedProjectId) : undefined;

  return (
    <div className="space-y-6">
      <PageHeader
        title={scopedProject ? `تاریخچهٔ تغییرات · ${scopedProject.title}` : 'تاریخچهٔ تغییرات'}
        subtitle="ثبت کامل رخدادها: چه کسی، چه زمانی، چه تغییری ایجاد کرد، مقادیر قبل و بعد و پیوند مستقیم به تصمیم، گزارش و جلسه منبع"
      />

      {scopedProjectId && <ProjectSubNav projectId={scopedProjectId} />}

      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="جستجو در نام کاربر، عنوان تغییر یا کد تصمیم..."
            aria-label="جستجوی تاریخچه"
            className="w-full pr-9 pl-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#0E7C7B]"
          />
        </div>

        {!scopedProjectId && (
          <select
            aria-label="فیلتر پروژه"
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
          >
            <option value="all">همه پروژه‌ها</option>
            {state.projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>
        )}
      </div>

      {events.length === 0 ? (
        <EmptyState
          title="رویدادی با این جستجو یافت نشد"
          description="پس از ثبت یا تأیید تغییرات، گزارش‌ها و دسترسی‌ها، تاریخچه کامل در اینجا نمایش داده می‌شود."
        />
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-right text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                <tr>
                  <th className="py-3.5 px-4 font-semibold">زمان</th>
                  <th className="py-3.5 px-4 font-semibold">انجام‌دهنده</th>
                  <th className="py-3.5 px-4 font-semibold">رویداد و مرجع</th>
                  <th className="py-3.5 px-4 font-semibold">مقدار قبل / بعد</th>
                  <th className="py-3.5 px-4 font-semibold">ردیابی زنجیره منبع</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {events.map((ev) => {
                  const proj = getProject(ev.projectId);
                  return (
                    <tr key={ev.id} className="hover:bg-slate-50/70">
                      <td className="py-3.5 px-4 text-xs text-slate-600 tabular-nums whitespace-nowrap">
                        {formatJalaliDateTime(ev.createdAt)}
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="font-semibold text-[#0F2537] text-xs">{ev.actorLabel}</div>
                        <div className="text-[11px] text-slate-400">{proj?.title}</div>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="font-bold text-[#0F2537] text-xs sm:text-sm">{ev.title}</div>
                        <div className="text-xs text-slate-500 mt-0.5">{ev.referenceLabel}</div>
                      </td>
                      <td className="py-3.5 px-4 text-xs">
                        {ev.beforeValue || ev.afterValue ? (
                          <div className="space-y-0.5">
                            {ev.beforeValue && (
                              <div className="text-slate-400">قبل: {ev.beforeValue}</div>
                            )}
                            {ev.afterValue && (
                              <div className="font-semibold text-[#0D7A72]">بعد: {ev.afterValue}</div>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-xs">
                        <div className="flex flex-wrap items-center gap-2">
                          {ev.sourceDecisionId && (
                            <Link
                              href={`/approvals?decisionId=${ev.sourceDecisionId}`}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#E6F6F3] text-[#0D7A72] font-semibold hover:bg-[#d2f0ea]"
                            >
                              <span>تصمیم مرتبط</span>
                              <ExternalLink className="w-3 h-3" />
                            </Link>
                          )}
                          {ev.sourceReportId && (
                            <Link
                              href={`/reports/${ev.sourceReportId}`}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-sky-50 text-sky-700 font-semibold hover:bg-sky-100"
                            >
                              <span>گزارش منبع</span>
                              <ExternalLink className="w-3 h-3" />
                            </Link>
                          )}
                          {ev.sourceMeetingId && (
                            <Link
                              href={`/projects/${ev.projectId}/meetings/${ev.sourceMeetingId}`}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-100 text-slate-700 font-semibold hover:bg-slate-200"
                            >
                              <span>صورت‌جلسه</span>
                              <ExternalLink className="w-3 h-3" />
                            </Link>
                          )}
                          {ev.sourceTaskId && (
                            <Link
                              href={`/projects/${ev.projectId}/tasks/${ev.sourceTaskId}`}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 text-slate-700 font-semibold hover:border-[#0E7C7B]"
                            >
                              <span>کار گانت</span>
                            </Link>
                          )}
                        </div>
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
