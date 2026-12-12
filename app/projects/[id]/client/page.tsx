'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useJointwork } from '@/components/JointworkProvider';
import { ErrorBanner, PageHeader } from '@/components/ui/JointworkPrimitives';
import { CaseStatus, fieldsFrom, inputClass, panelClass, primaryClass, secondaryClass, useProjectEndpoint } from '@/components/design/controls';
import { ReviewControls } from '@/components/design/ReviewControls';
import type { DesignCaseReview, DesignCaseStatus } from '@/lib/designChangeTypes';

interface PortalCase {
  id: string;
  title: string;
  summary: string;
  status: DesignCaseStatus;
  client: boolean;
  author: boolean;
  clientResponse?: { result: string; note: string };
  reviews: DesignCaseReview[];
  teammates: Record<string, { id: string; label: string }[]>;
}

export default function ClientPortal() {
  const projectId = String(useParams().id);
  const { state } = useJointwork();
  const { data, busy, error, send } = useProjectEndpoint<{
    project: { title: string }; role: 'client' | 'partner'; cases: PortalCase[];
  }>('/api/design-changes', projectId);
  const cases = data?.cases ?? [];
  if (!state) return null;
  return <div className="mx-auto max-w-5xl space-y-4">
    <PageHeader title={data?.role === 'partner' ? 'پنل بررسی تخصصی' : 'پنل کارفرما'}
      subtitle={data?.project.title} actions={<Link href="/workspace" className={secondaryClass}>کارتابل من</Link>} />
    {error && <ErrorBanner message={error} />}
    {data?.role === 'client' && <form className={panelClass} onSubmit={async (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      if (await send({ action: 'create', ...fieldsFrom(form) })) form.reset();
    }}>
      <h2 className="font-bold">درخواست جدید</h2>
      <label className="block text-sm">عنوان<input required maxLength={150} name="title" className={inputClass} /></label>
      <label className="block text-sm">شرح درخواست<textarea required rows={3} maxLength={3000} name="description" className={inputClass} /></label>
      <button disabled={busy} className={primaryClass}>ثبت درخواست</button>
    </form>}
    {data && cases.length === 0 && <p className="text-sm text-slate-600">پروندهٔ ارجاع‌شده‌ای وجود ندارد.</p>}
    {cases.map((item) => <article id={item.id} className={`${panelClass} scroll-mt-24`} key={item.id}>
      <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-bold">{item.title}</h2><CaseStatus status={item.status} /></div>
      <p className="whitespace-pre-line text-sm">{item.summary}</p>
      {item.client && item.status === 'client_review' && <form className="space-y-2" onSubmit={async (event) => {
        event.preventDefault();
        const btn = (event.nativeEvent as SubmitEvent).submitter;
        if (btn instanceof HTMLButtonElement) await send({ action: 'client_response', caseId: item.id,
          result: btn.value, ...fieldsFrom(event.currentTarget) });
      }}>
        <label className="block text-sm">نظر یا دلیل تصمیم<textarea name="note" className={inputClass} /></label>
        <div className="flex flex-wrap gap-2">
          <button value="approved" disabled={busy} className={primaryClass}>تأیید</button>
          <button value="revision" disabled={busy} className={secondaryClass}>درخواست اصلاح</button>
          <button value="rejected" disabled={busy} className={secondaryClass}>رد</button>
        </div>
      </form>}
      {item.author && (item.status === 'revision' || item.status === 'needs_evidence' || item.status === 'draft') &&
        <details><summary className="text-sm text-teal-800">اصلاح درخواست قبلی</summary>
          <form className="mt-2 space-y-2" onSubmit={async (event) => {
            event.preventDefault();
            await send({ action: 'revise', caseId: item.id, ...fieldsFrom(event.currentTarget) });
          }}>
            <input name="title" aria-label="عنوان درخواست" className={inputClass} defaultValue={item.title} required />
            <textarea name="description" aria-label="شرح درخواست" className={inputClass} defaultValue={item.summary} required />
            <button className={secondaryClass} disabled={busy}>ثبت اصلاح</button>
          </form>
        </details>}
      {item.clientResponse?.note && <p className="text-sm">نظر ثبت‌شده · {item.clientResponse.note}</p>}
      {item.reviews.map((review) => <ReviewControls key={review.teamId} review={review} userId={state.currentUser.id}
        teammates={item.teammates?.[review.teamId] || []} busy={busy} closed={item.status === 'approved' || item.status === 'rejected' || item.status === 'client_review'}
        send={(payload) => send({ ...payload, caseId: item.id })} />)}
    </article>)}
  </div>;
}
