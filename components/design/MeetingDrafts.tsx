'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import type { MeetingRecord } from '@/lib/types';
import { DESIGN_ITEM_KINDS, type DesignItemKind } from '@/lib/designChangeTypes';
import { ErrorBanner } from '@/components/ui/JointworkPrimitives';
import { fieldsFrom, inputClass, KindOptions, panelClass, primaryClass, secondaryClass, useProjectEndpoint } from './controls';

type Candidate = { title: string; segmentId: string; kind: DesignItemKind; condition: string };

export function MeetingDrafts({ meeting, seekTo }: { meeting: MeetingRecord; seekTo: (seconds: number) => void }) {
  const router = useRouter();
  const { busy, error, send } = useProjectEndpoint('/api/design-changes', '');
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [offset, setOffset] = useState<number | null>(0);
  const [searched, setSearched] = useState(false);
  if (!meeting.transcriptSegments.length) return null;

  return <section className={panelClass}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div><h2 className="font-bold">موارد قابل پیگیری این نشست</h2><p className="text-sm text-slate-600">عنوان و نوع گفته را کنار قطعهٔ صوت بازبینی کنید.</p></div>
      <button type="button" className={secondaryClass} disabled={busy} onClick={async () => {
        const result = await send({ projectId: meeting.projectId, action: 'extract', meetingId: meeting.id, offset: offset ?? 0 }, false);
        if (result) {
          setCandidates((current) => offset === null ? result.candidates : [...current, ...result.candidates]);
          setOffset(result.nextOffset);
          setSearched(true);
        }
      }}>{busy ? 'در حال پردازش' : searched && offset !== null ? 'استخراج از ادامهٔ متن' : 'استخراج موارد با هوش مصنوعی'}</button>
    </div>
    {error && <ErrorBanner message={error} />}
    {searched && candidates.length === 0 && <p className="text-sm">مورد پیشنهادی پیدا نشد. از کنار قطعهٔ متن می‌توانید پرونده بسازید.</p>}
    {candidates.map((candidate, index) => {
      const segment = meeting.transcriptSegments.find((item) => item.id === candidate.segmentId);
      if (!segment) return null;
      return <form key={`${candidate.segmentId}-${index}`} className="space-y-2 rounded-xl border bg-slate-50 p-3" onSubmit={async (event) => {
        event.preventDefault();
        const result = await send({ ...fieldsFrom(event.currentTarget), projectId: meeting.projectId, action: 'create',
          meetingId: meeting.id, segmentId: segment.id, description: segment.text }, false);
        if (result?.id) router.push(`/projects/${meeting.projectId}/decisions/${result.id}`);
      }}>
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="text-sm">عنوان<input className={inputClass} name="title" defaultValue={candidate.title} required /></label>
          <label className="text-sm">نوع گفته<select className={inputClass} name="kind" defaultValue={candidate.kind}><KindOptions /></select></label>
        </div>
        <label className="block text-sm">شرط گفته‌شده<input className={inputClass} name="condition" defaultValue={candidate.condition} /></label>
        <blockquote className="border-r-2 border-teal-500 pr-3 text-sm text-slate-700">{segment.text}</blockquote>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => seekTo(segment.startSec)} className={secondaryClass}>پخش شاهد از ثانیهٔ {segment.startSec}</button>
          <button disabled={busy} className={primaryClass}>ثبت پیش‌نویس</button>
        </div>
      </form>;
    })}
  </section>;
}
