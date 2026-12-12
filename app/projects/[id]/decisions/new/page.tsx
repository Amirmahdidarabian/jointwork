'use client';

import { Suspense } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { useJointwork } from '@/components/JointworkProvider';
import { ErrorBanner, PageHeader, ProjectSubNav } from '@/components/ui/JointworkPrimitives';
import { fieldsFrom, inputClass, KindOptions, panelClass, primaryClass, useProjectEndpoint } from '@/components/design/controls';

function NewCase() {
  const projectId = String(useParams().id);
  const search = useSearchParams();
  const router = useRouter();
  const { state, refresh } = useJointwork();
  const { error, busy, send } = useProjectEndpoint('/api/design-changes', '');
  const message = state?.chatMessages.find(m => m.id === search.get('messageId') && m.projectId === projectId);
  const meeting = state?.meetings.find((item) => item.projectId === projectId && item.id === search.get('meetingId'));
  const evidence = meeting?.transcriptSegments.find((item) => item.id === search.get('segmentId'));
  if (!state) return null;

  return <div className="space-y-5">
    <PageHeader title="ثبت پروندهٔ تغییر" />
    <ProjectSubNav projectId={projectId} />
    {error && <ErrorBanner message={error} />}
    {evidence && <blockquote className="rounded-xl border-r-4 border-teal-600 bg-teal-50 p-4 text-sm">
      <p>{evidence.text}</p><p className="mt-2 text-teal-900">{meeting?.title} · ثانیهٔ {evidence.startSec}</p>
    </blockquote>}
    <form className={panelClass} onSubmit={async (event) => {
      event.preventDefault();
      const result = await send({ ...fieldsFrom(event.currentTarget), action: 'create', projectId,
        messageId: search.get('messageId') || undefined, meetingId: meeting?.id, segmentId: evidence?.id }, false);
      if (result?.id) {await refresh(); router.push(`/projects/${projectId}/decisions/${result.id}`);}
    }}>
      <label className="block text-sm">عنوان<input name="title" required className={inputClass} /></label>
      <label className="block text-sm">نوع گفته<select name="kind" defaultValue="change_request" className={inputClass}><KindOptions /></select></label>
      <label className="block text-sm">شرح<textarea name="description" defaultValue={message?.text || evidence?.text} rows={4} required className={inputClass} /></label>
      <label className="block text-sm">شرط گفته‌شده<input name="condition" className={inputClass} /></label>
      <label className="block text-sm">طبقه و محل اجرا (اختیاری)<input name="location" maxLength={200} className={inputClass}/></label>
      {message && <p className="text-sm">متن پیام به عنوان شاهد با افراد مجاز پرونده به اشتراک گذاشته می‌شود.</p>}
      {!message && !evidence && <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="source" value="request" />شرح واردشده، متن اصلی درخواست است</label>}
      <button className={primaryClass} disabled={busy}>ذخیرهٔ پیش‌نویس</button>
    </form>
  </div>;
}

export default function NewCasePage() {
  return <Suspense fallback={null}><NewCase /></Suspense>;
}
