'use client';

import { useParams } from 'next/navigation';
import { useJointwork } from '@/components/JointworkProvider';
import { ErrorBanner, PageHeader, ProjectSubNav } from '@/components/ui/JointworkPrimitives';
import { fieldsFrom, inputClass, panelClass, primaryClass, secondaryClass, useProjectEndpoint } from '@/components/design/controls';
import type { ResponsibilityRule } from '@/lib/designChangeTypes';

export default function ResponsibilitiesPage() {
  const projectId = String(useParams().id);
  const { state, can } = useJointwork();
  const { data, busy, error, send } = useProjectEndpoint<{ rules: ResponsibilityRule[] }>('/api/design-changes', projectId);
  const teams = state?.teams.filter((team) => team.projectId === projectId) || [];
  const editable = can(projectId, 'approve_changes');
  return <div className="space-y-4">
    <PageHeader title="جدول مسئولیت پروژه" subtitle="موضوع را به تیم لازم یا مشورتی پیوند دهید." />
    <ProjectSubNav projectId={projectId} />
    {error && <ErrorBanner message={error} />}
    {editable && <form className={`${panelClass} sm:grid sm:grid-cols-2 sm:gap-3`} onSubmit={async (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      if (await send({ action: 'save_rule', ...fieldsFrom(form) })) form.reset();
    }}>
      <label className="text-sm">موضوع یا کلیدواژه<input name="keyword" required className={inputClass} placeholder="مثلاً تیغه یا مسیر لوله" /></label>
      <label className="text-sm">تیم<select name="teamId" required className={inputClass}>
        <option value="">انتخاب تیم</option>{teams.map((team) => <option value={team.id} key={team.id}>{team.name}</option>)}
      </select></label>
      <label className="flex gap-2 text-sm"><input name="required" type="checkbox" value="true" defaultChecked />نظر این تیم برای تصویب لازم است</label>
      <button className={primaryClass} disabled={busy}>ثبت قاعده</button>
    </form>}
    <section className={panelClass}>
      <h2 className="font-bold">قواعد ارجاع</h2>
      {!data?.rules.length && <p className="text-sm text-slate-600">قاعده‌ای برای این پروژه ثبت نشده است.</p>}
      <ul className="divide-y">{data?.rules.map((rule) => <li key={rule.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
        <span>{rule.keyword} ← {teams.find((team) => team.id === rule.teamId)?.name} · {rule.required ? 'لازم' : 'مشورتی'}</span>
        {editable && <button className={secondaryClass} disabled={busy} onClick={() => void send({ action: 'remove_rule', ruleId: rule.id })}>حذف قاعده</button>}
      </li>)}</ul>
    </section>
  </div>;
}
