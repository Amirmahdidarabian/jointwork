'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { useJointwork } from '@/components/JointworkProvider';
import {
  EmptyState,
  GanttTimelineView,
  PageHeader,
} from '@/components/ui/JointworkPrimitives';

export default function PersonalGanttPage() {
  const { state } = useJointwork();
  const [projectFilter, setProjectFilter] = useState('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  const myTasks = useMemo(() => {
    if (!state) return [];
    return state.tasks.filter((t) => {
      if (t.assigneeId !== state.currentUser.id) return false;
      if (projectFilter !== 'all' && t.projectId !== projectFilter) return false;
      if (fromDate && t.endDate < fromDate) return false;
      if (toDate && t.startDate > toDate) return false;
      return true;
    });
  }, [state, projectFilter, fromDate, toDate]);

  if (!state) return null;

  const projectNamesById = Object.fromEntries(state.projects.map((p) => [p.id, p.title]));
  const myConflicts = Object.values(state.scheduleConflictsByProject)
    .flat()
    .filter((c) => myTasks.some((t) => t.id === c.lockedTaskId || t.id === c.predecessorTaskId));

  return (
    <div className="space-y-6">
      <PageHeader
        title={`نمودار گانت شخصی · ${state.currentUser.fullName}`}
        subtitle="مشاهده تمامی کارهای محول‌شده به شما در پروژه‌های قابل دسترس همراه با فیلتر پروژه و بازه زمانی"
        actions={
          <Link
            href="/workspace"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 bg-white text-sm text-slate-700 hover:bg-slate-50"
          >
            <ArrowRight className="w-4 h-4" />
            <span>بازگشت به کارتابل شخصی</span>
          </Link>
        }
      />

      <div className="bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div>
          <label htmlFor="pg-proj" className="block text-xs font-semibold text-slate-600 mb-1">
            فیلتر پروژه
          </label>
          <select
            id="pg-proj"
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
            className="w-full px-3 py-2 text-xs sm:text-sm border border-slate-200 rounded-lg bg-white"
          >
            <option value="all">همه پروژه‌های قابل دسترس</option>
            {state.projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="pg-from" className="block text-xs font-semibold text-slate-600 mb-1">
            از تاریخ (میلادی برای فیلتر دقیق)
          </label>
          <input
            id="pg-from"
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="w-full px-3 py-2 text-xs sm:text-sm border border-slate-200 rounded-lg bg-white"
          />
        </div>
        <div>
          <label htmlFor="pg-to" className="block text-xs font-semibold text-slate-600 mb-1">
            تا تاریخ
          </label>
          <input
            id="pg-to"
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="w-full px-3 py-2 text-xs sm:text-sm border border-slate-200 rounded-lg bg-white"
          />
        </div>
      </div>

      {myTasks.length === 0 ? (
        <EmptyState
          title="فعالیتی در این بازه و فیلتر یافت نشد"
          description="فیلتر پروژه یا بازه زمانی را تغییر دهید."
        />
      ) : (
        <GanttTimelineView
          tasks={myTasks}
          users={state.users}
          conflicts={myConflicts}
          projectNamesById={projectNamesById}
        />
      )}
    </div>
  );
}
