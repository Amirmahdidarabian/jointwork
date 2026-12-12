'use client';

import Link from 'next/link';
import type { DesignCase } from '@/lib/designChangeTypes';
import { ErrorBanner } from '@/components/ui/JointworkPrimitives';
import { CaseStatus, panelClass, primaryClass, useProjectEndpoint } from './controls';

export function DesignCaseList({ projectId }: { projectId: string }) {
  const { data, error } = useProjectEndpoint<{ cases: DesignCase[] }>('/api/design-changes', projectId);
  return <section className={panelClass}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div><h2 className="font-bold">پرونده‌های تغییر با شاهد</h2><p className="text-sm text-slate-600">بازبینی شاهد، ارجاع تخصصی و پیوند به برنامه</p></div>
      <Link className={primaryClass} href={`/projects/${projectId}/decisions/new`}>پروندهٔ جدید</Link>
    </div>
    {error && <ErrorBanner message={error} />}
    {!data && !error && <p role="status" className="text-sm text-slate-600">در حال خواندن پرونده‌ها</p>}
    {data?.cases.length === 0 && <p className="text-sm text-slate-600">پرونده‌ای برای نمایش وجود ندارد.</p>}
    <ul className="divide-y">
      {data?.cases.map((item) => <li key={item.id} className="flex items-center justify-between gap-2 py-2 text-sm">
        <Link className="font-semibold text-teal-800 hover:underline" href={`/projects/${projectId}/decisions/${item.id}`}>{item.title}</Link>
        <CaseStatus status={item.status} />
      </li>)}
    </ul>
  </section>;
}
