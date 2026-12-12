'use client';
import { canExecuteTask } from '@/lib/rbac';


import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { useJointwork } from '@/components/JointworkProvider';
import { CaseSchedule } from '@/components/design/CaseSchedule';
import { ReviewControls } from '@/components/design/ReviewControls';
import { CaseStatus, fieldsFrom, inputClass, panelClass, primaryClass, secondaryClass, useProjectEndpoint } from '@/components/design/controls';
import { ErrorBanner, PageHeader, ProjectSubNav } from '@/components/ui/JointworkPrimitives';
import { DESIGN_ITEM_KINDS, type DesignCase, type DesignDocumentPage } from '@/lib/designChangeTypes';


type CaseData = {
  project: { id: string; title: string; scheduleVersion: number };
  cases: DesignCase[];
  references: (DesignDocumentPage & { citation: string })[];
  recommendations?: { teams: { teamId: string; required: boolean; reasons: string[] }[]; tasks: { taskId: string; matches: string[] }[] };
};

export default function ChangeCasePage() {
  const params = useParams();
  const projectId = String(params.id);
  const caseId = String(params.decisionId);
  const [query, setQuery] = useState('');
  const [selectedTeam, setSelectedTeam] = useState('');
  const [bimVersionId, setBimVersionId] = useState('');
  const { state, can, getUser, refresh } = useJointwork();
  const { data, busy, error, send } = useProjectEndpoint<CaseData>('/api/design-changes', projectId,
    `&${new URLSearchParams({ caseId, q: query }).toString()}`);
  const item = data?.cases.find(c => c.id === caseId && c.projectId === projectId);
  if (!state) return null;
  if (!item) return <div className="space-y-3"><ProjectSubNav projectId={projectId} />{error ? <ErrorBanner message={error} /> : <p role="status">در حال بارگذاری پرونده</p>}</div>;

  const canApprove = can(projectId, 'approve_changes');
  const closed = item.status === 'approved' || item.status === 'rejected';
  const editable = canApprove && !closed && !item.clientId;
  const members = state.memberships.filter((entry) => entry.projectId === projectId);
  const teams = state.teams.filter((entry) => entry.projectId === projectId);
  const memberOptions = (teamId: string, excluded?: string) => members.filter((entry) =>
    entry.teamId === teamId && entry.projectRole !== 'client' && entry.userId !== excluded)
    .map(({ userId }) => ({ id: userId, label: getUser(userId)?.fullName || userId }));
  const sendCase = async (payload: Record<string, unknown>) => {
    const result = await send({ ...payload, caseId });
    if (result) await refresh();
    return result;
  };
  const submitCase = (action: string) => async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    await sendCase({ action, ...fieldsFrom(event.currentTarget) });
  };
  const versions = state.bimVersions.filter((entry) => entry.projectId === projectId);
  const version = versions.find((entry) => entry.id === bimVersionId);
  const clientOptions = members.filter((entry) => entry.projectRole === 'client');
  const mayRevise = !closed && !item.clientId && (item.authorId === state.currentUser.id || canApprove) &&
    ['draft', 'needs_evidence', 'revision'].includes(item.status);

  return <div className="space-y-5">
    <PageHeader title={item.title} subtitle={data?.project.title} badge={<CaseStatus status={item.status} />} actions={
      <Link className={secondaryClass} href={`/projects/${projectId}/decisions`}>فهرست پرونده‌ها</Link>
    } />
    <ProjectSubNav projectId={projectId} />
    {error && <div className="sticky top-16 z-20"><ErrorBanner message={error} /></div>}
    <nav aria-label="بخش‌های پرونده" className="flex flex-wrap gap-2">
      <a className={secondaryClass} href="#evidence">شواهد</a><a className={secondaryClass} href="#reviews">بررسی تخصصی</a>
      <a className={secondaryClass} href="#schedule">اثر بر برنامه</a><a className={secondaryClass} href="#history">سابقه</a>
    </nav>
    <section className={panelClass}>
      <p className="text-xs text-slate-600">شناسهٔ پرونده <bdi>{item.id.slice(0,12)}</bdi> · {item.impactType === 'cost' ? 'اثر مالی' : item.impactType === 'coordination' ? 'هماهنگی' : 'تغییر'} · {item.scheduleSpec ? 'با اثر زمانی' : 'بدون اثر زمانی'}</p>
      {item.reportId && <Link className="text-sm text-teal-800 underline" href={`/reports/${item.reportId}`}>گزارش مبدأ · نسخهٔ {item.reportVersion}</Link>}
      {item.messageId && <p className="text-xs">پیام مبدأ · <bdi>{item.messageId}</bdi></p>}
      {item.location && <p className="text-sm">محل اجرا · {item.location}</p>}
      {state.tasks.filter(t => t.projectId === projectId && item.decisionId && t.sourceDecisionId === item.decisionId).map(t =>
        <Link className="block rounded-lg bg-teal-50 p-3 text-sm" key={t.id} href={`/projects/${projectId}/tasks/${t.id}`}>{t.title} · {getUser(t.assigneeId)?.fullName || 'در انتظار تخصیص'} · {t.status === 'completed' ? 'تحویل تأیید شد' : t.status === 'pending_review' ? 'منتظر تأیید تحویل' : 'پیگیری اجرا'}</Link>)}
      <p className="text-sm">{item.description}</p>
      {canApprove && <Link className="inline-block text-xs text-teal-800 underline" href={`/research/evaluation?projectId=${projectId}&caseId=${item.id}`}>ساخت پیش‌نویس ناشناس برای پژوهش</Link>}
      <p className="text-sm text-slate-600">{DESIGN_ITEM_KINDS[item.kind]} · تاریخ مرجع {new Date(item.referenceAt).toLocaleDateString('fa-IR')}</p>
      {item.condition && <p className="rounded-lg bg-amber-50 p-2 text-sm">شرط · {item.condition}{item.conditionResolution ? ` · نتیجهٔ بررسی: ${item.conditionResolution}` : ''}</p>}
      {mayRevise && <details>
        <summary className="cursor-pointer text-sm text-teal-800">اصلاح شرح و شرط</summary>
        <form className="mt-2 space-y-2" onSubmit={submitCase('revise')}>
          <label className="block text-sm">عنوان<input name="title" defaultValue={item.title} required className={inputClass} /></label>
          <label className="block text-sm">شرح<textarea name="description" defaultValue={item.description} required className={inputClass} /></label>
          <label className="block text-sm">شرط<input name="condition" defaultValue={item.condition} className={inputClass} /></label>
          <button disabled={busy} className={secondaryClass}>ثبت اصلاح</button>
        </form>
      </details>}
    </section>
    <div id="evidence" className="grid scroll-mt-24 gap-4 lg:grid-cols-2">
      <section className={panelClass}>
        <h2 className="font-bold">شاهدهای ثبت‌شده</h2>
        {!item.evidence.length && <p className="text-sm text-slate-600">هنوز شاهدی ثبت نشده یا شاهد برای شما قابل مشاهده نیست.</p>}
        {item.evidence.map((source, index) => <article className="space-y-2 rounded-lg border p-3 text-sm" key={index}>
          <blockquote className="border-r-2 border-teal-500 pr-3">{source.quote}</blockquote>
          {source.type === 'meeting' && (() => {
            const meeting = state.meetings.find((entry) => entry.id === source.meetingId && entry.projectId === projectId);
            return <div className="space-y-2">
              <Link className="text-teal-800 underline" href={`/projects/${projectId}/meetings/${source.meetingId}#segment-${source.segmentId}`}>رفتن به قطعهٔ جلسه · ثانیهٔ {source.startSec}</Link>
              {meeting?.audioFileId && <audio controls preload="none" className="w-full"
                src={`/api/audio/${meeting.audioFileId}?projectId=${projectId}#t=${source.startSec},${source.endSec}`} />}
            </div>;
          })()}
          {source.type === 'document' && <div className="flex flex-wrap items-center gap-3">
            <a className="text-teal-800 underline" href={`/api/files/${source.fileId}?version=${source.version}&inline=1#page=${source.page}`} target="_blank" rel="noreferrer">مشاهدهٔ سند · نسخهٔ {source.version}، صفحهٔ {source.page}</a>
            {editable && <button type="button" disabled={busy} className={secondaryClass}
              onClick={() => void sendCase({ action: 'remove_document', pageId: source.pageId, quote: source.quote })}>حذف شاهد</button>}
          </div>}
          {source.type === 'request' && <p className="text-xs text-slate-600">متن ثبت‌شدهٔ درخواست</p>}
        </article>)}
        {item.verifiedAt && <p className="text-sm text-teal-900">شاهد بازبینی شده است · {getUser(item.verifiedBy)?.fullName ?? 'بازبین مجاز'}</p>}
        {editable && <form onSubmit={submitCase('verify')} className="space-y-2">
          {item.condition && <label className="block text-sm">نتیجهٔ رفع شرط<textarea name="conditionResolution" defaultValue={item.conditionResolution} className={inputClass} /></label>}
          <button disabled={busy || !item.evidence.length} className={primaryClass}>ثبت بازبینی شاهد</button>
        </form>}
      </section>
      <section className={panelClass}>
        <h2 className="font-bold">اسناد معتبر در تاریخ تصمیم</h2>
        <form className="flex gap-2" onSubmit={(event) => {
          event.preventDefault();
          setQuery(String(fieldsFrom(event.currentTarget).query || ''));
        }}>
          <input name="query" aria-label="عبارت جست‌وجوی اسناد" defaultValue={query || item.title} className={inputClass} />
          <button className={secondaryClass}>جست‌وجو</button>
        </form>
        {!data?.references.length && <p className="text-sm text-slate-600">سند منطبق پیدا نشد. نسخه‌ها و متن صفحه را در بخش اسناد ثبت یا عبارت جست‌وجو را تغییر دهید.</p>}
        {data?.references.map((page) => <article key={page.id} className="space-y-2 rounded-lg border p-3 text-sm">
          <a href={`/api/files/${page.fileId}?version=${page.version}&inline=1#page=${page.page}`} target="_blank" rel="noreferrer" className="font-semibold text-teal-900 underline">{page.citation}</a>
          <details className="space-y-2">
            <summary className="cursor-pointer">متن صفحه{editable && ' و انتخاب شاهد'}</summary>
            <p className="max-h-56 overflow-auto whitespace-pre-wrap rounded-lg bg-slate-50 p-2" onPointerUp={event => {
              const p = event.currentTarget;
              requestAnimationFrame(() => {
                const selection = window.getSelection();
                const field = p.parentElement?.querySelector('textarea');
                if (field && selection && p.contains(selection.anchorNode) && p.contains(selection.focusNode) && selection.toString().trim())
                  field.value = selection.toString().trim();
              });
            }}>{page.text}</p>
            {editable && <form className="space-y-2" onSubmit={(event) => {
              event.preventDefault();
              void sendCase({ action: 'attach_document', pageId: page.id, ...fieldsFrom(event.currentTarget) });
            }}>
              <label className="block">عبارت دقیق شاهد<textarea name="quote" className={inputClass} maxLength={1400} required /></label>
              <button disabled={busy} className={secondaryClass}>افزودن به شاهدها</button>
            </form>}
          </details>
        </article>)}
        {item.bimLink && <p className="text-sm"><Link className="text-teal-800 underline" href={`/projects/${projectId}/bim?${new URLSearchParams(item.bimLink)}`}>باز کردن مدل · نسخهٔ {item.bimLink.versionId} · عنصر <bdi>{item.bimLink.elementId}</bdi></Link></p>}
        {editable && versions.length > 0 && <form className="space-y-2" onSubmit={submitCase('link_bim')}>
          <label className="block text-sm">نسخهٔ مدل<select name="versionId" required className={inputClass} value={bimVersionId} onChange={(e) => setBimVersionId(e.target.value)}>
            <option value="">انتخاب نسخه</option>{versions.map((entry) => <option key={entry.id} value={entry.id}>{entry.modelName} · نسخهٔ {entry.versionNumber}</option>)}
          </select></label>
          <label className="block text-sm">عنصر مدل<select name="elementId" className={inputClass} required>
            <option value="">انتخاب عنصر</option>{version?.elements.map((element) => <option key={element.globalId} value={element.globalId}>{element.name} · {element.globalId}</option>)}
          </select></label>
          <button disabled={busy || !version} className={secondaryClass}>ثبت پیوند BIM</button>
        </form>}
      </section>
    </div>
    <section id="reviews" className={`${panelClass} scroll-mt-24`}>
      <h2 className="font-bold">بررسی تخصصی</h2>
      {!item.reviews.length && <p className="text-sm text-slate-600">هنوز ارجاعی ثبت نشده است.</p>}
      {data?.recommendations?.teams.length ? <div className="flex flex-wrap gap-2">
        {data.recommendations.teams.map((entry) => <button type="button" className={secondaryClass} key={entry.teamId} disabled={!editable}
          onClick={() => setSelectedTeam(entry.teamId)}>{teams.find((team) => team.id === entry.teamId)?.name} · {entry.reasons.join('، ')}</button>)}
      </div> : null}
      {editable && <form className="grid items-end gap-2 rounded-lg bg-slate-50 p-3 sm:grid-cols-2" onSubmit={submitCase('assign_review')}>
        <label className="text-sm">تیم بررسی<select name="teamId" required className={inputClass} value={selectedTeam} onChange={(e) => setSelectedTeam(e.target.value)}>
          <option value="">انتخاب تیم</option>{teams.map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}
        </select></label>
        <label className="text-sm">سرپرست یا مسئول نظر<select name="reviewerId" required className={inputClass} key={selectedTeam}>
          <option value="">انتخاب مسئول</option>{memberOptions(selectedTeam).map((entry) => <option key={entry.id} value={entry.id}>{entry.label}</option>)}
        </select></label>
        <label className="text-sm sm:col-span-2">خلاصهٔ قابل اشتراک با همکار بیرونی<input name="sharedSummary" className={inputClass} defaultValue={item.sharedSummary} /></label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="required" value="true" defaultChecked />نظر این تیم برای تصویب لازم است</label>
        <button className={primaryClass} disabled={busy || !selectedTeam}>ارسال برای بررسی</button>
      </form>}
      <div className="grid gap-3 md:grid-cols-2">
        {item.reviews.map((review) => <article className="space-y-2 rounded-lg border p-3 text-sm" key={review.teamId}>
          <h3 className="font-semibold">{teams.find((team) => team.id === review.teamId)?.name || 'تیم بررسی'} · {review.required ? 'لازم' : 'مشورتی'}</h3>
          <p>مسئول · {getUser(review.reviewerId)?.fullName || 'عضو پروژه'}</p>
          <ReviewControls review={review} userId={state.currentUser.id} teammates={memberOptions(review.teamId, review.reviewerId)}
            busy={busy} closed={closed || Boolean(item.clientId)} send={sendCase} />
        </article>)}
      </div>
    </section>
    <div id="schedule" className="scroll-mt-24">
      <CaseSchedule key={item.updatedAt} item={item} tasks={state.tasks.filter((task) => task.projectId === projectId)}
        scheduleVersion={data?.project.scheduleVersion ?? 0} advice={data?.recommendations?.tasks ?? []}
        assignees={members.filter((member) => canExecuteTask(state, member.userId, projectId)).map((member) =>
          ({ id: member.userId, name: getUser(member.userId)?.fullName ?? 'عضو پروژه' }))}
        editable={editable} busy={busy} send={sendCase} />
    </div>
    {canApprove && !closed && <section className={panelClass}>
      <h2 className="font-bold">تأیید و ابلاغ</h2>
      {item.clientId ? <p className="text-sm">پاسخ کارفرما · {item.clientResponse?.result === 'approved' ? 'تأیید شد' :
        item.clientResponse ? item.clientResponse.note : 'در انتظار پاسخ'}</p> : clientOptions.length > 0 && <form onSubmit={submitCase('request_client')} className="space-y-2">
        <label className="block text-sm">کارفرمای دریافت‌کننده<select className={inputClass} name="clientId" required><option value="">انتخاب نماینده</option>{clientOptions.map((entry) => <option key={entry.userId} value={entry.userId}>{getUser(entry.userId)?.fullName}</option>)}</select></label>
        <label className="block text-sm">خلاصهٔ قابل اشتراک<textarea className={inputClass} name="sharedSummary" required defaultValue={item.sharedSummary} /></label>
        <button className={secondaryClass} disabled={busy}>ارسال برای تصمیم کارفرما</button>
      </form>}
      <form onSubmit={async (event) => {
        event.preventDefault();
        const fields = fieldsFrom(event.currentTarget);
        const btn = (event.nativeEvent as SubmitEvent).submitter;
        if (btn instanceof HTMLButtonElement) await sendCase({ ...fields, action: btn.value });
      }} className="space-y-2">
        <label className="block text-sm">دلیل رد یا اصلاح<input name="note" className={inputClass} /></label>
        <div className="flex gap-2">
          <button className={secondaryClass} disabled={busy} value="return">بازگشت برای اصلاح</button>
          <button className={secondaryClass} disabled={busy} value="reject">رد پرونده</button>
        </div>
      </form>
      <button className={primaryClass} disabled={busy || item.status !== 'ready' ||
        Boolean(item.scheduleSpec && item.preview?.baseScheduleVersion !== data?.project.scheduleVersion) ||
        Boolean(item.taskLinks.length && item.linkedScheduleVersion !== data?.project.scheduleVersion)}
        onClick={() => void sendCase({ action: 'approve' })}>
        {item.scheduleSpec ? 'تصویب و اعمال برنامه' : 'تصویب بدون تغییر گانت'}
      </button>
    </section>}
    <section id="history" className={`${panelClass} scroll-mt-24`}>
      <h2 className="font-bold">سابقهٔ پرونده</h2>
      <ul className="divide-y text-sm">{[...item.history].reverse().map((entry, index) => <li className="py-2" key={index}>
        <strong>{entry.action}</strong> · {getUser(entry.userId)?.fullName || 'عضو پروژه'} · {new Date(entry.at).toLocaleString('fa-IR')}
        {entry.note && <p className="text-slate-600">{entry.note}</p>}
      </li>)}</ul>
    </section>
  </div>;
}
