'use client';
import { reviewQueue } from '@/lib/workflow';

import React from 'react';
import Link from 'next/link';
import { CaseStatus } from '@/components/design/controls';
import { GanttChartSquare, ClipboardCheck, Lock, ClockAlert } from 'lucide-react';
import { useJointwork } from '@/components/JointworkProvider';
import {
  DecisionStatusLabel,
  EmptyState,
  GanttTimelineView,
  PageHeader,
  PriorityLabel,
  TaskStatusLabel,
} from '@/components/ui/JointworkPrimitives';
import { formatJalaliShort, toPersianDigits } from '@/lib/jalali';
import { computeWorkloadSummary } from '@/lib/recommendations';

export default function PersonalWorkspacePage() {
  const { state, getProject } = useJointwork();
  if (!state) return null;

  const me = state.currentUser;
  const myTasks = state.tasks.filter((t) => t.assigneeId === me.id);
  const myOpenTasks = myTasks.filter((t) => t.status !== 'completed');
  const myOverdueTasks = myTasks.filter((t) => t.status === 'overdue');
  const myPendingApprovals = reviewQueue(state);
  const myWorkload = computeWorkloadSummary(me, state.tasks);

  const projectNamesById = Object.fromEntries(state.projects.map((p) => [p.id, p.title]));

  return (
    <div className="space-y-6">
      <PageHeader
        title={`کارتابل شخصی · ${me.fullName}`}
        subtitle={`${me.jobTitle} · خلاصه کارهای محول‌شده، موعدهای نزدیک، اقلام در انتظار بررسی و برنامه گانت شخصی`}
        actions={
          <Link
            href="/workspace/gantt"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0E7C7B] text-white text-sm font-medium hover:bg-[#0A6261]"
          >
            <GanttChartSquare className="w-4 h-4" />
            <span>نمودار گانت شخصی کامل</span>
          </Link>
        }
      />
      {state.portalProjects?.length ? <section className="space-y-2 rounded-xl border bg-white p-4">
        <h2 className="font-bold">پنل پروژه‌های بیرونی</h2>
        {state.portalProjects.map((project) => <Link className="block text-sm text-teal-800 hover:underline" key={project.id} href={`/projects/${project.id}/client`}>{project.title} · {project.role === 'client' ? 'کارفرما' : 'بررسی تخصصی'}</Link>)}
      </section> : null}
      {state.designInbox?.some((item) => item.reviewer || item.assignee || item.author) && <section className="space-y-2 rounded-xl border bg-white p-4">
        <h2 className="font-bold">پرونده‌های تغییر من</h2>
        {state.designInbox.filter((item) => item.reviewer || item.assignee || item.author).map((item) => <div key={item.id} className="flex items-center justify-between gap-2 border-t py-2 text-sm">
          <Link className="text-teal-800 hover:underline" href={`/projects/${item.projectId}/decisions/${item.id}`}>
            {item.reviewer ? 'نظر تخصصی' : item.assignee ? 'اقدام محول‌شده' : 'درخواست ثبت‌شده'} · {item.title}
          </Link><CaseStatus status={item.status} />
        </div>)}
      </section>}


      {/* Personal Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500 font-semibold">کارهای فعال من</div>
          <div className="text-2xl font-extrabold text-[#0F2537] mt-1.5 tabular-nums">
            {toPersianDigits(myOpenTasks.length)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            از مجموع {toPersianDigits(myTasks.length)} کار محول‌شده
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500 font-semibold">کارهای دارای تأخیر</div>
          <div className="text-2xl font-extrabold text-rose-600 mt-1.5 tabular-nums">
            {toPersianDigits(myOverdueTasks.length)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">نیازمند پیگیری فوری یا ثبت دلیل</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500 font-semibold">وضعیت ظرفیت هفتگی</div>
          <div className="text-lg font-extrabold text-[#0E7C7B] mt-1.5">
            {myWorkload?.statusLabel || 'ظرفیت کافی'}
          </div>
          <div className="text-[11px] text-slate-500 mt-1 tabular-nums">
            {myWorkload
              ? `${toPersianDigits(myWorkload.allocatedHours)} از ${toPersianDigits(myWorkload.weeklyCapacityHours)} ساعت`
              : `${toPersianDigits(me.weeklyCapacityHours)} ساعت در هفته`}
          </div>
        </div>
        <Link
          href="/approvals"
          className="bg-white border border-slate-200 rounded-xl p-4 hover:border-[#0E7C7B] transition-colors"
        >
          <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
            <span>اقلام در انتظار بررسی</span>
            <ClipboardCheck className="w-4 h-4 text-[#0E7C7B]" />
          </div>
          <div className="text-2xl font-extrabold text-[#0F2537] mt-1.5 tabular-nums">
            {toPersianDigits(myPendingApprovals.count)}
          </div>
          <div className="text-[11px] text-[#0E7C7B] mt-1 font-medium">ورود به کارتابل بررسی</div>
        </Link>
      </div>

      {/* Assigned Work & Review Items */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
            <h2 className="text-sm font-bold text-[#0F2537]">کارهای محول‌شده به من</h2>
            <span className="text-xs text-slate-500 tabular-nums">
              {toPersianDigits(myTasks.length)} مورد
            </span>
          </div>
          {myTasks.length === 0 ? (
            <div className="p-6">
              <EmptyState title="کاری به شما محول نشده است" />
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {myTasks.map((t) => {
                const isLocked = t.lockType && t.lockType !== 'none';
                return (
                  <div
                    key={t.id}
                    className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <Link
                          href={`/projects/${t.projectId}/tasks/${t.id}`}
                          className="text-sm font-bold text-[#0F2537] hover:text-[#0E7C7B]"
                        >
                          {t.title}
                        </Link>
                        {isLocked && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-semibold">
                            <Lock className="w-3 h-3" />
                            تاریخ قفل‌شده
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-500 flex items-center gap-2 flex-wrap">
                        <span className="text-[#0E7C7B] font-medium">
                          {getProject(t.projectId)?.title}
                        </span>
                        <span>·</span>
                        <span className="tabular-nums">
                          موعد: {formatJalaliShort(t.endDate)} · پیشرفت: {toPersianDigits(t.progress)}٪
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <PriorityLabel priority={t.priority} />
                      <TaskStatusLabel status={t.status} />
                      {(t.status === 'overdue' || isLocked) && (
                        <Link
                          href={`/projects/${t.projectId}/tasks/${t.id}/delay`}
                          className="p-1.5 rounded-lg border border-rose-200 text-rose-700 hover:bg-rose-50"
                          title="بررسی علت تأخیر"
                        >
                          <ClockAlert className="w-4 h-4" />
                        </Link>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="lg:col-span-4 bg-white border border-slate-200 rounded-xl overflow-hidden h-fit">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
            <h2 className="text-sm font-bold text-[#0F2537]">تصمیم‌های اخیر پروژه‌ها</h2>
            <Link href="/approvals" className="text-xs font-semibold text-[#0E7C7B] hover:underline">
              مشاهده همه
            </Link>
          </div>
          <div className="divide-y divide-slate-100">
            {state.decisions.slice(0, 4).map((d) => (
              <Link
                key={d.id}
                href={`/approvals?decisionId=${d.id}`}
                className="block p-4 hover:bg-slate-50"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#0E7C7B]">{d.code}</span>
                  <DecisionStatusLabel status={d.status} />
                </div>
                <div className="text-xs font-bold text-[#0F2537] mt-1">{d.title}</div>
                <div className="text-[11px] text-slate-500 mt-0.5">{d.proposedEffectLabel}</div>
              </Link>
            ))}
          </div>
        </section>
      </div>

      {/* Personal Gantt Summary */}
      {myTasks.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-[#0F2537]">خلاصه نمودار گانت شخصی</h2>
            <Link
              href="/workspace/gantt"
              className="text-xs font-semibold text-[#0E7C7B] hover:underline"
            >
              نمایش با فیلتر پروژه و تاریخ
            </Link>
          </div>
          <GanttTimelineView
            tasks={myTasks}
            users={state.users}
            projectNamesById={projectNamesById}
            compact
          />
        </div>
      )}
    </div>
  );
}
