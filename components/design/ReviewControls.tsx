'use client';

import type { DesignCaseReview } from '@/lib/designChangeTypes';
import { SPECIALIST_OPINIONS } from '@/lib/designChangeTypes';
import { fieldsFrom, inputClass, secondaryClass } from './controls';

export function ReviewControls({ review, userId, teammates, busy, closed, send }: {
  review: DesignCaseReview;
  userId: string;
  teammates: { id: string; label: string }[];
  busy: boolean;
  closed: boolean;
  send: (payload: Record<string, unknown>) => Promise<unknown>;
}) {
  return <div className="space-y-3">
    {review.memberNote && <p className="rounded-lg bg-slate-50 p-2 text-sm">گزارش عضو تیم · {review.memberNote}</p>}
    {review.note && <p className="text-sm">نظر نهایی · {review.opinion ? SPECIALIST_OPINIONS[review.opinion] : ''} · {review.note}</p>}
    {closed ? null : review.reviewerId === userId ? <>
      {teammates.length > 0 && <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => {
        event.preventDefault();
        void send({ action: 'delegate_review', teamId: review.teamId, ...fieldsFrom(event.currentTarget) });
      }}>
        <label className="text-sm">عضو مسئول بررسی<select name="memberId" required className={inputClass} defaultValue={review.delegatedToId || ''}>
          <option value="">انتخاب عضو</option>
          {teammates.map((entry) => <option key={entry.id} value={entry.id}>{entry.label}</option>)}
        </select></label>
        <button className={secondaryClass} disabled={busy}>ارجاع درون تیم</button>
      </form>}
      <form className="space-y-2" onSubmit={(event) => {
        event.preventDefault();
        void send({ action: 'opinion', teamId: review.teamId, ...fieldsFrom(event.currentTarget) });
      }}>
        <label className="block text-sm">جمع‌بندی تخصصی<select name="opinion" defaultValue={review.opinion || 'agree'} className={inputClass}>
          {Object.entries(SPECIALIST_OPINIONS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select></label>
        <input name="note" aria-label="توضیح نظر تخصصی" required className={inputClass} defaultValue={review.note} placeholder="توضیح یا شرط انجام کار" />
        {review.delegatedToId && !review.memberNote && <p className="text-xs text-slate-600">در انتظار نتیجهٔ عضو تیم.</p>}
        <button className={secondaryClass} disabled={busy || Boolean(review.delegatedToId && !review.memberNote)}>ثبت نظر تیم</button>
      </form>
    </> : review.delegatedToId === userId ? <form className="space-y-2" onSubmit={(event) => {
      event.preventDefault();
      void send({ action: 'member_note', teamId: review.teamId, ...fieldsFrom(event.currentTarget) });
    }}>
      <label className="block text-sm">نتیجهٔ بررسی<textarea name="note" required defaultValue={review.memberNote} className={inputClass} /></label>
      <button className={secondaryClass} disabled={busy}>ارسال نتیجه به سرپرست</button>
    </form> : null}
  </div>;
}
