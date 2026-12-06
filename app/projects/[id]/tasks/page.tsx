'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Plus, Search, Lock, ClockAlert } from 'lucide-react';
import { useJointwork } from '@/components/JointworkProvider';
import {
  EmptyState,
  PageHeader,
  PermissionDenied,
  PriorityLabel,
  ProjectSubNav,
  TaskStatusLabel,
} from '@/components/ui/JointworkPrimitives';
import { formatJalaliShort, toPersianDigits } from '@/lib/jalali';
import type { TaskPriority, TaskStatus } from '@/lib/types';

export default function ProjectTasksPage() {
  const params = useParams();
  const projectId = String(params?.id || '');
  const { state, getUser } = useJointwork();

  const [query, setQuery] = useState('');
  const [assigneeFilter, setAssigneeFilter] = useState('all');
  const [priorityFilter, setPriorityFilter] = useState<'all' | TaskPriority>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | TaskStatus>('all');

  const project = state?.projects.find((p) => p.id === projectId);
  const phases = useMemo(
    () =>
      state?.phases
        .filter((ph) => ph.projectId === projectId)
        .sort((a, b) => a.order - b.order) ?? [],
    [state, projectId]
  );

  const filteredTasks = useMemo(() => {
    if (!state) return [];
    return state.tasks.filter((t) => {
      if (t.projectId !== projectId) return false;
      if (assigneeFilter !== 'all' && t.assigneeId !== assigneeFilter) return false;
      if (priorityFilter !== 'all' && t.priority !== priorityFilter) return false;
      if (statusFilter !== 'all' && t.status !== statusFilter) return false;
      if (query.trim()) {
        const q = query.trim().toLowerCase();
        if (!t.title.toLowerCase().includes(q) && !t.description.toLowerCase().includes(q)) {
          return false;
        }
      }
      return true;
    });
  }, [state, projectId, assigneeFilter, priorityFilter, statusFilter, query]);

  if (!state) return null;
  if (!project) return <PermissionDenied />;

  const conflicts = state.scheduleConflictsByProject[projectId] ?? [];
  const conflictIds = new Set(conflicts.flatMap((c) => [c.lockedTaskId, c.predecessorTaskId]));

  return (
    <div className="space-y-6">
      <PageHeader
        title={`فهرست کارهای پروژه · ${project.title}`}
        subtitle="گروه‌بندی بر اساس فازهای پروژه همراه با فیلتر مسئول، اولویت، وضعیت، نشان قفل زمانی و لینک بررسی علت تأخیر"
        actions={
          <Link
            href={`/projects/${projectId}/tasks/new`}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0E7C7B] text-white text-sm font-medium hover:bg-[#0A6261]"
          >
            <Plus className="w-4 h-4" />
            <span>ثبت کار جدید</span>
          </Link>
        }
      />

      <ProjectSubNav projectId={projectId} />

      {/* Filters */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="جستجوی عنوان یا شرح کار..."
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
          {state.users.map((u) => (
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

      {filteredTasks.length === 0 ? (
        <EmptyState
          title="کاری با این فیلتر یافت نشد"
          description="فیلترها را تغییر دهید یا کار جدیدی در پروژه ثبت کنید."
        />
      ) : (
        <div className="space-y-5">
          {phases.map((ph) => {
            const phTasks = filteredTasks.filter((t) => t.phaseId === ph.id);
            if (phTasks.length === 0) return null;
            return (
              <section
                key={ph.id}
                className="bg-white border border-slate-200 rounded-xl overflow-hidden"
              >
                <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                  <h2 className="text-sm font-bold text-[#0F2537]">{ph.title}</h2>
                  <span className="text-xs text-slate-500 tabular-nums">
                    {toPersianDigits(phTasks.length)} فعالیت
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-right text-xs sm:text-sm">
                    <thead className="border-b border-slate-200 text-xs text-slate-500">
                      <tr>
                        <th className="py-3 px-4 font-semibold">عنوان کار</th>
                        <th className="py-3 px-4 font-semibold">مسئول</th>
                        <th className="py-3 px-4 font-semibold">اولویت</th>
                        <th className="py-3 px-4 font-semibold">بازه زمانی</th>
                        <th className="py-3 px-4 font-semibold">پیشرفت</th>
                        <th className="py-3 px-4 font-semibold">وضعیت</th>
                        <th className="py-3 px-4 font-semibold">عملیات</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {phTasks.map((t) => {
                        const isLocked = t.lockType && t.lockType !== 'none';
                        const hasConflict = conflictIds.has(t.id);
                        return (
                          <tr
                            key={t.id}
                            className={`hover:bg-slate-50/70 ${hasConflict ? 'bg-rose-50/40' : ''}`}
                          >
                            <td className="py-3.5 px-4">
                              <div className="flex items-center gap-2 flex-wrap">
                                <Link
                                  href={`/projects/${projectId}/tasks/${t.id}`}
                                  className="font-bold text-[#0F2537] hover:text-[#0E7C7B]"
                                >
                                  {t.title}
                                </Link>
                                {isLocked && (
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-semibold">
                                    <Lock className="w-3 h-3" />
                                    {t.lockType === 'start' ? 'قفل شروع' : 'قفل پایان'}
                                  </span>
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
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
