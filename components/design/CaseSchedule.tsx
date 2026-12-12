'use client';

import { useState } from 'react';
import type { DesignCase } from '@/lib/designChangeTypes';
import type { ScheduleChangeSpec, Task } from '@/lib/types';
import { fieldsFrom, inputClass, panelClass, primaryClass, secondaryClass } from './controls';

export function CaseSchedule({ item, tasks, scheduleVersion, advice, assignees, editable, busy, send }: {
  item: DesignCase;
  tasks: Task[];
  scheduleVersion: number;
  advice: { taskId: string; matches: string[] }[];
  assignees: { id: string; name: string }[];
  editable: boolean;
  busy: boolean;
  send: (payload: Record<string, unknown>) => Promise<unknown>;
}) {
  const [links, setLinks] = useState(item.taskLinks);
  const [pick, setPick] = useState('');
  const [operation, setOperation] = useState<ScheduleChangeSpec['kind'] | 'none'>(item.scheduleSpec?.kind || 'none');
  const versionChanged = item.linkedScheduleVersion !== undefined && scheduleVersion !== item.linkedScheduleVersion;
  const taskName = (id: string) => tasks.find((task) => task.id === id)?.title || 'فعالیت خارج از برنامه';
  const add = (taskId: string, reason = '') => {
    if (taskId && !links.some((link) => link.taskId === taskId)) setLinks([...links, { taskId, reason }]);
    setPick('');
  };
  return <section className={panelClass}>
    <h2 className="font-bold">پیوند فعالیت‌ها و اثر بر گانت</h2>
    <p className="text-sm text-slate-600">نسخهٔ جاری برنامه {scheduleVersion}{item.linkedScheduleVersion !== undefined ? ` · نسخهٔ پیوندها ${item.linkedScheduleVersion}` : ''}</p>
    {versionChanged && <p role="alert" className="rounded-lg bg-amber-50 p-2 text-sm text-amber-900">برنامه تغییر کرده است. فعالیت‌ها و پیش‌نمایش را دوباره بررسی و ثبت کنید.</p>}
    <form className="space-y-3" onSubmit={(event) => {
      event.preventDefault();
      void send({ action: 'save_schedule', ...fieldsFrom(event.currentTarget), links, scheduleVersion });
    }}>
      {editable && advice.length > 0 && <div className="flex flex-wrap gap-2">
        {advice.map((entry) => <button key={entry.taskId} type="button" className={secondaryClass}
          onClick={() => add(entry.taskId, `واژه‌های مشترک: ${entry.matches.join('، ')}`)}>+ {taskName(entry.taskId)}</button>)}
      </div>}
      {editable && <div className="flex items-end gap-2">
        <label className="w-full text-sm">افزودن فعالیت<select className={inputClass} value={pick} onChange={(e) => setPick(e.target.value)}>
          <option value="">انتخاب فعالیت</option>{tasks.map((task) => <option key={task.id} value={task.id}>{task.title}</option>)}
        </select></label>
        <button className={secondaryClass} type="button" disabled={!pick} onClick={() => add(pick)}>افزودن</button>
      </div>}
      {links.map((link) => <div key={link.taskId} className="rounded-lg border p-3">
        <p className="text-sm font-semibold">{taskName(link.taskId)}</p>
        {editable ? <div className="mt-1 flex gap-2">
          <input required className={inputClass} aria-label={`دلیل ارتباط ${taskName(link.taskId)}`} placeholder="دلیل ارتباط" value={link.reason}
            onChange={(e) => setLinks(links.map((entry) => entry.taskId === link.taskId ? { ...entry, reason: e.target.value } : entry))} />
          <button className={secondaryClass} type="button" onClick={() => setLinks(links.filter((entry) => entry.taskId !== link.taskId))}>حذف</button>
        </div> : <p className="text-sm">{link.reason}</p>}
      </div>)}
      {editable && <>
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="text-sm">عملیات زمان‌بندی<select name="operation" value={operation} className={inputClass} onChange={(e) => setOperation(e.target.value as typeof operation)}>
            <option value="none">ثبت پیوندها بدون تغییر برنامه</option><option value="extend_task">تغییر مدت فعالیت</option>
            <option value="shift_task">جابه‌جایی شروع فعالیت</option><option value="add_task">افزودن فعالیت</option>
          </select></label>
          <label className="text-sm">مسئول اجرا<select name="assigneeId" required={operation === 'add_task'} defaultValue={item.assigneeId || ''} className={inputClass}>
            <option value="">تعیین نشده</option>{assignees.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
          </select></label>
          {operation === 'add_task' && <label className="text-sm">عنوان فعالیت جدید<input name="taskTitle" defaultValue={item.scheduleSpec?.newTaskTitle} required className={inputClass} /></label>}
          {(operation === 'extend_task' || operation === 'shift_task') && <label className="text-sm">فعالیت هدف<select name="targetTaskId" defaultValue={item.scheduleSpec?.targetTaskId || ''} className={inputClass} required>
            <option value="">انتخاب از پیوندها</option>{links.map((entry) => <option key={entry.taskId} value={entry.taskId}>{taskName(entry.taskId)}</option>)}
          </select></label>}
          {operation !== 'none' && <label className="text-sm">تعداد روز<input type="number" name="days" min={operation === 'add_task' ? 1 : -365} max={365} step={1}
            defaultValue={item.scheduleSpec?.durationDeltaDays ?? item.scheduleSpec?.shiftDays ?? item.scheduleSpec?.newTaskDurationDays ?? 1} required className={inputClass} /></label>}
        </div>
        {operation === 'add_task' && <p className="text-xs text-slate-600">فعالیت‌های پیوندخورده پیش‌نیاز فعالیت جدید خواهند بود.</p>}
        <button className={primaryClass} disabled={busy}>ثبت پیوندها و محاسبهٔ پیش‌نمایش</button>
      </>}
    </form>
    {item.preview && <>
      <p className="rounded-lg bg-teal-50 p-3 text-sm">پایان قبل {item.preview.projectEndBefore} · بعد {item.preview.projectEndAfter} · اختلاف {item.preview.projectEndDeltaDays} روز کاری</p>
      {item.preview.conflicts?.map((conflict, i) => <p key={i} className="text-sm text-amber-800">تعارض تاریخ قفل‌شده · {conflict.lockedTaskTitle}</p>)}
      <ul className="space-y-1 text-sm">{item.preview.affectedTasks.map((task) => <li key={task.taskId}>{task.title} · {task.beforeEnd} ← {task.afterEnd}</li>)}</ul>
    </>}
  </section>;
}
