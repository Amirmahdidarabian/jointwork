'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useJointwork } from '@/components/JointworkProvider';
import type { MeetingRecord } from '@/lib/types';
import { type DesignItemKind } from '@/lib/designChangeTypes';
import { ErrorBanner } from '@/components/ui/JointworkPrimitives';
import { inputClass, KindOptions, panelClass, primaryClass, secondaryClass, useProjectEndpoint } from './controls';

type Candidate = { selected?: boolean; caseId?:string; title: string; segmentId: string; kind: DesignItemKind; condition: string };

export function MeetingDrafts({ meeting, seekTo }: { meeting: MeetingRecord; seekTo: (seconds: number) => void }) {
  const {state,refresh} = useJointwork();
  const storageKey = ['meeting-review',state?.currentUser.id,meeting.projectId,meeting.id].join(':');
  return <DraftList key={storageKey} storageKey={storageKey} meeting={meeting} seekTo={seekTo} refresh={refresh}/>;
}

function DraftList({ storageKey, meeting, seekTo, refresh }: {
  storageKey:string; meeting:MeetingRecord; seekTo:(seconds:number)=>void; refresh:()=>Promise<void>
}) {
  const [saved] = useState<{items:Candidate[];offset:number | null} | null>(() => {
    try { return JSON.parse(sessionStorage.getItem(storageKey) || 'null'); } catch { return null; }
  });
  const [saving,setSaving] = useState(false);
  const { busy, error, send } = useProjectEndpoint('/api/design-changes', '');
  const [candidates, setCandidates] = useState<Candidate[]>(saved?.items || []);
  const [offset, setOffset] = useState<number | null>(saved ? saved.offset : 0);
  const [searched, setSearched] = useState(!!saved);
  useEffect(() => {
    if (searched) {
      try {sessionStorage.setItem(storageKey,JSON.stringify({items:candidates,offset}));} catch {}
    }
  },[storageKey,searched,candidates,offset]);
  const update = (i:number, patch:Partial<Candidate>) =>
    setCandidates(current => current.map((c,j) => i === j ? {...c,...patch} : c));
  const save = async (indexes:number[]) => {
    setSaving(true);
    try {
      for (const i of indexes) {
        const c = candidates[i];
        const segment = meeting.transcriptSegments.find(s => s.id === c.segmentId);
        if (!segment || c.caseId) continue;
        const result = await send({projectId:meeting.projectId, action:'create',meetingId:meeting.id,
          segmentId:c.segmentId,kind:c.kind,title:c.title,condition:c.condition,description:segment.text},false);
        if (!result?.id) break;
        update(i,{caseId:result.id,selected:false});
      }
      await refresh();
    } finally {setSaving(false);}
  };
  if (!meeting.transcriptSegments.length) return null;

  return <section className={panelClass}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div><h2 className="font-bold">موارد قابل پیگیری این نشست</h2><p className="text-sm text-slate-600">عنوان و نوع گفته را کنار قطعهٔ صوت بازبینی کنید.</p></div>
      <button type="button" className={secondaryClass} disabled={busy || saving} onClick={async () => {
        const result = await send({ projectId: meeting.projectId, action: 'extract', meetingId: meeting.id, offset: offset ?? 0 }, false);
        if (result) {
          setCandidates(current => [...current,...result.candidates.filter((c:Candidate) =>
            !current.some(v => v.segmentId === c.segmentId && v.title === c.title))]);
          setOffset(result.nextOffset);
          setSearched(true);
        }
      }}>{busy ? 'در حال پردازش' : searched && offset !== null ? 'استخراج از ادامهٔ متن' : 'استخراج موارد با هوش مصنوعی'}</button>
    </div>
    {candidates.some(c => c.selected) && <button type="button" className={primaryClass} disabled={busy || saving}
      onClick={() => void save(candidates.flatMap((c,i) => c.selected ? [i] : []))}>ثبت گروهی موارد انتخابی</button>}
    {error && <ErrorBanner message={error} />}
    {searched && candidates.length === 0 && <p className="text-sm">مورد پیشنهادی پیدا نشد. از کنار قطعهٔ متن می‌توانید پرونده بسازید.</p>}
    {candidates.map((candidate, index) => {
      const segment = meeting.transcriptSegments.find((item) => item.id === candidate.segmentId);
      if (!segment) return null;
      if (candidate.caseId) return <Link key={candidate.caseId} className="block rounded-lg bg-teal-50 p-3 text-sm text-teal-900" href={`/projects/${meeting.projectId}/decisions/${candidate.caseId}`}>{candidate.title} · مشاهدهٔ پرونده</Link>;
      return <form key={`${candidate.segmentId}-${index}`} className="space-y-2 rounded-xl border bg-slate-50 p-3" onSubmit={async (event) => {
        event.preventDefault();
        await save([index]);
      }}>
        <label className="flex gap-2 text-sm"><input type="checkbox" checked={!!candidate.selected} onChange={e => update(index,{selected:e.target.checked})}/>انتخاب برای ثبت گروهی</label>
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="text-sm">عنوان<input className={inputClass} name="title" value={candidate.title} onChange={e => update(index,{title:e.target.value})} required /></label>
          <label className="text-sm">نوع گفته<select className={inputClass} name="kind" value={candidate.kind} onChange={e => update(index,{kind:e.target.value as DesignItemKind})}><KindOptions /></select></label>
        </div>
        <label className="block text-sm">شرط گفته‌شده<input className={inputClass} name="condition" value={candidate.condition} onChange={e => update(index,{condition:e.target.value})} /></label>
        <blockquote className="border-r-2 border-teal-500 pr-3 text-sm text-slate-700">{segment.text}</blockquote>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => seekTo(segment.startSec)} className={secondaryClass}>پخش شاهد از ثانیهٔ {segment.startSec}</button>
          <button disabled={busy || saving} className={primaryClass}>ثبت پیش‌نویس</button>
        </div>
      </form>;
    })}
  </section>;
}
