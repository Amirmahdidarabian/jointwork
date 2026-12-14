'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { useJointwork } from '@/components/JointworkProvider';
import { ErrorBanner, PageHeader } from '@/components/ui/JointworkPrimitives';
import { fieldsFrom, inputClass, KindOptions, panelClass, primaryClass, secondaryClass, useProjectEndpoint } from '@/components/design/controls';
import { DESIGN_ITEM_KINDS, type DesignCase, type DesignDocumentPage, type ResearchLabel, type ResearchScenario } from '@/lib/designChangeTypes';

type Metrics = { mode: string; evidenceCorrect: boolean; kindCorrect: boolean; teams: { f1: number }; tasks: { f1: number } };
type Scenario = ResearchScenario & { owner: boolean; locked: boolean; metrics: Metrics[] };
type Evaluation = { history: {version:number; capturedAt:string; tasks:{id:string; title:string}[]}[]; canCreate: boolean; scenarios: Scenario[] };

function exportCsv(scenario: Scenario) {
  const rows = [
    ['شرط', 'مدل', 'زمان مدل (ms)', 'نوع صحیح', 'شاهد صحیح', 'F1 تخصص‌ها', 'F1 فعالیت‌ها'],
    ...scenario.metrics.map((metric,i) => {
      const run = scenario.runs[i];
      return [metric.mode, run?.model, run?.elapsedMs, metric.kindCorrect, metric.evidenceCorrect, metric.teams.f1, scenario.scheduleVersion ? metric.tasks.f1 : ''];
    }),
    [],
    ['شناسهٔ ناشناس آزمودنی', 'روش', 'ترتیب', 'زمان (ثانیه)', 'تعداد اصلاحات'],
    ...scenario.observations.map((item) => [item.subject, item.mode, item.order, item.elapsedSec, item.corrections]),
  ];
  const csv = rows.map((row) => row.map((cell) => {
    const text = String(cell ?? '');
    return '"' + (/^[=+\-@\t\r]/.test(text) ? "'" : '') + text.replaceAll('"', '""') + '"';
  }).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `jointwork-${scenario.id}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function LabelForm({ scenario, initial, busy, onSave, label }: {
  scenario: Scenario; initial?: ResearchLabel; busy: boolean; onSave: (label: ResearchLabel) => void; label: string;
}) {
  return <form className="space-y-2 rounded-lg border p-3" onSubmit={(event) => {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    onSave({
      kind: String(fields.get('kind')) as ResearchLabel['kind'],
      evidenceId: String(fields.get('evidenceId') || ''),
      teams: fields.getAll('teams').map(String),
      tasks: fields.getAll('tasks').map(String),
    });
  }}>
    <div className="grid gap-2 sm:grid-cols-2">
      <label className="text-sm">نوع گفته<select name="kind" defaultValue={initial?.kind} className={inputClass}><KindOptions /></select></label>
      <label className="text-sm">شاهد<select name="evidenceId" defaultValue={initial?.evidenceId || ''} className={inputClass}>
        <option value="">بدون شاهد معتبر</option><option value="scenario_excerpt">متن اصلی سناریو</option>{scenario.documents.map((item) => <option key={item.id} value={item.id}>{item.citation}</option>)}
      </select></label>
      <fieldset className="min-w-0 space-y-1 text-sm">
        <legend>تخصص‌های مرتبط</legend>
        <div className="max-h-40 space-y-1 overflow-y-auto rounded-lg border border-slate-300 p-2">
          {scenario.candidates.teams.map((item) => <label key={item.id} className="flex items-start gap-2 py-1">
            <input type="checkbox" name="teams" value={item.id} defaultChecked={initial?.teams.includes(item.id)} />{item.label}
          </label>)}
        </div>
      </fieldset>
      <fieldset className="min-w-0 space-y-1 text-sm">
        <legend>فعالیت‌های مرتبط</legend>
        <div className="max-h-40 space-y-1 overflow-y-auto rounded-lg border border-slate-300 p-2">
          {scenario.candidates.tasks.length === 0 && <p className="text-slate-600">فعالیتی در سناریو ثبت نشده است.</p>}
          {scenario.candidates.tasks.map((item) => <label key={item.id} className="flex items-start gap-2 py-1">
            <input type="checkbox" name="tasks" value={item.id} defaultChecked={initial?.tasks.includes(item.id)} />{item.title}
          </label>)}
        </div>
      </fieldset>
    </div>
    <button disabled={busy} className={primaryClass}>{label}</button>
  </form>;
}

export default function EvaluationPage() {
  const { state, getUser } = useJointwork();
  const search = useSearchParams();
  const router = useRouter();
  const pick = search.get('projectId');
  const [day, setDay] = useState('');
  const [documents, setDocuments] = useState<{ pageId: string; citation: string; text: string }[]>([]);
  const projectId = pick || state?.projects[0]?.id || '';
  const { data, busy, error, send } = useProjectEndpoint<Evaluation>('/api/research-evaluation', projectId);
  const { data: index } = useProjectEndpoint<{ documents?: never; pages: (DesignDocumentPage & { citation: string })[] }>('/api/design-changes', projectId);
  const reviewers = state?.memberships.filter((entry) => entry.projectId === projectId &&
    ['project_manager', 'team_lead', 'team_member'].includes(entry.projectRole) && entry.userId !== state.currentUser.id) ?? [];
  const caseId = search.get('projectId') === projectId ? search.get('caseId') : null;
  const {data:source} = useProjectEndpoint<{cases:DesignCase[]}>('/api/design-changes',caseId ? projectId : '', '&caseId='+encodeURIComponent(caseId || ''));
  const original = source?.cases.find(c => c.projectId === projectId && c.id === caseId);
  const originalDay = original ? new Date(Date.parse(original.referenceAt) + 12600000).toISOString().slice(0,10) : '';
  const date = day || originalDay;
  const refTime = original && date === originalDay ? original.referenceAt :
    date ? new Date(date+'T23:59:59.999+03:30').toISOString() : '';
  const snapshot = data?.history?.filter(s => s.capturedAt <= refTime).at(-1);
  const tasks = snapshot?.tasks ?? [];
  const redact = (text:string) => (state?.users ?? []).reduce((v,u,i) =>
    u.fullName ? v.replaceAll(u.fullName,'فرد '+(i+1)) : v,text).replace(/[\w.+-]+@[\w.-]+/g,'[ایمیل]').replace(/[۰-۹0-9]{8,}/g,'[شماره]');
  const visiblePages = index?.pages.filter(p => p.effectiveFrom <= refTime && p.availableFrom <= refTime && p.approvedAt <= refTime) ?? [];
  const pages = visiblePages.filter(p => !visiblePages.some(other => other.fileId === p.fileId && other.version > p.version));
  const [pageId, setPageId] = useState('');

  if (!state) return null;
  return <div className="space-y-4">
    <PageHeader title="ارزیابی دستیار تصمیم و تغییرات" subtitle="پاسخ مرجع مستقل، اجرای همسان مدل و مقایسهٔ زمان و اصلاحات کاربران" />
    <label className="block max-w-lg text-sm">پروژه<select className={inputClass} value={projectId} onChange={(e) => {
      router.replace('/research/evaluation?projectId=' + e.target.value); setDay(''); setDocuments([]); setPageId('');
    }}>
      {state.projects.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
    </select></label>
    {!projectId && <p className="text-sm text-slate-600">برای ارزیابی، یک پروژه با دسترسی پژوهش انتخاب کنید.</p>}
    {error && <ErrorBanner message={error} />}
    {data?.canCreate && <details key={projectId + (original?.id || '')} open={!!original} className={panelClass}>
      <summary className="cursor-pointer font-bold">ایجاد سناریوی پژوهشی</summary>
      {original && <div className="my-3 space-y-2 rounded-lg bg-amber-50 p-3 text-sm">
        <p>نام اعضا، ایمیل و شماره‌های طولانی در پیش‌نویس جایگزین شده‌اند. نام پروژه، محل، فعالیت‌ها و شواهد را پیش از ثبت کنترل کنید.</p>
        <button className={secondaryClass} type="button" onClick={() => setDocuments(original.evidence.flatMap(e => e.type === 'document' &&
          pages.some(p => p.id === e.pageId) ? [{pageId:e.pageId,citation:'شاهد نسخهٔ '+ e.version+' صفحهٔ '+e.page,text:redact(e.quote)}] : []))}>انتقال شاهدهای معتبر از پرونده</button>
      </div>}
      <form className="mt-3 space-y-3"  onSubmit={async (event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const fields = new FormData(form);
        if (await send({ ...Object.fromEntries(fields), action: 'create', documents, referenceAt:refTime, scheduleVersion:snapshot?.version ?? 0,
          reviewerIds: fields.getAll('reviewerIds'), taskIds: fields.getAll('taskIds'), deidentified: fields.has('consent') })) {
          form.reset(); setDocuments([]); setPageId('');
        }
      }}>
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="text-sm">نام سناریو<input name="title" defaultValue={original ? redact(original.title) : ''} required className={inputClass} /></label>
          <label className="text-sm">تاریخ مرجع<input name="referenceAt" type="date" value={date} onChange={e => {setDay(e.target.value); setDocuments([]);setPageId('');}} required className={inputClass} /></label>
          <label className="text-sm">دو ارزیاب مستقل<select name="reviewerIds" multiple required size={4} className={inputClass}>
            {reviewers.map((entry) => <option key={entry.userId} value={entry.userId}>{getUser(entry.userId)?.fullName}</option>)}
          </select></label>
          <label className="text-sm">فعالیت‌های نسخهٔ برنامه<select name="taskIds" key={date} defaultValue={original?.taskLinks.map(t => t.taskId)} multiple size={4} className={inputClass}>
            {tasks.map((entry) => <option key={entry.id} value={entry.id}>{entry.title}</option>)}
          </select></label>
        </div>
        <label className="block text-sm">متن ناشناس‌شدهٔ سناریو<textarea name="input" defaultValue={original ? redact(original.description) : ''} required rows={4} className={inputClass} /></label>
        <div className="flex items-end gap-2">
          <label className="flex-1 text-sm">انتخاب شاهد نسخه‌دار<select className={inputClass} value={pageId} onChange={(e) => setPageId(e.target.value)}>
            <option value="">انتخاب شاهد</option>{pages.map((page) => <option key={page.id} value={page.id}>{page.citation}</option>)}
          </select></label>
          <button className={secondaryClass} type="button" disabled={!pageId || documents.some((item) => item.pageId === pageId)}
            onClick={() => { setDocuments([...documents, { pageId, citation: `شاهد ${documents.length + 1}`, text: '' }]); setPageId(''); }}>افزودن شاهد</button>
        </div>
        {documents.map((doc) => <div key={doc.pageId} className="space-y-2 rounded-lg border p-3">
          <p className="text-xs text-slate-600">{index?.pages.find((page) => page.id === doc.pageId)?.citation}</p>
          <label className="block text-sm">عنوان ناشناس شاهد<input required className={inputClass} value={doc.citation}
            onChange={(e) => setDocuments(documents.map((item) => item.pageId === doc.pageId ? { ...item, citation: e.target.value } : item))} /></label>
          <label className="block text-sm">متن ناشناس‌شدهٔ شاهد<textarea required className={inputClass} value={doc.text} maxLength={2000}
            onChange={(e) => setDocuments(documents.map((item) => item.pageId === doc.pageId ? { ...item, text: e.target.value } : item))} /></label>
          <button className={secondaryClass} type="button" onClick={() => setDocuments(documents.filter((item) => item.pageId !== doc.pageId))}>حذف شاهد</button>
        </div>)}
        <p className="rounded-lg bg-slate-50 p-3 text-sm">{snapshot ? 'نسخهٔ گانت در تاریخ مرجع · ' + snapshot.version : 'در این تاریخ نسخهٔ ثبت‌شده‌ای از گانت نداریم. ارزیابی پیوند فعالیت‌ها ممکن نیست.'} · {documents.length} شاهد انتخابی</p>
        <label className="flex gap-2 text-sm"><input type="checkbox" name="consent"  required />داده برای پژوهش مجاز است و اطلاعات شناسایی‌پذیر جایگزین شده‌اند.</label>
        <button className={primaryClass} disabled={busy}>ثبت و ثابت‌کردن سناریو</button>
      </form>
    </details>}
    {data?.scenarios.length === 0 && <p className="text-sm text-slate-600">هنوز سناریوی قابل دسترسی وجود ندارد.</p>}
    {data?.scenarios.map((scenario) => {
      const own = scenario.annotations.find((entry) => entry.userId === state.currentUser.id);
      return <section className={panelClass} key={scenario.id}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-bold">{scenario.title}</h2>
          <p className="text-xs text-slate-600">{scenario.scheduleVersion ? 'نسخهٔ ثابت گانت '+scenario.scheduleVersion : 'بدون نسخهٔ تاریخی گانت'} · {new Date(scenario.referenceAt).toLocaleDateString('fa-IR')}</p>
        </div>
        <p className="whitespace-pre-line rounded-lg bg-slate-50 p-3 text-sm">{scenario.input}</p>
        <details><summary className="cursor-pointer text-sm text-teal-800">شاهدهای سناریو</summary>
          {scenario.documents.map((doc) => <div className="my-2 border-r-2 border-teal-600 pr-3 text-sm" key={doc.id}><strong>{doc.citation}</strong><p>{doc.text}</p></div>)}
        </details>
        {!scenario.owner && !scenario.locked && <LabelForm scenario={scenario} initial={own?.label} busy={busy}
          label={own ? 'اصلاح برچسب مستقل' : 'ثبت برچسب مستقل'}
          onSave={(label) => void send({ action: 'label', id: scenario.id, label })} />}
        {scenario.owner && !scenario.reference && (scenario.annotations.length < 2 ? <p className="text-sm text-slate-600">پاسخ مرجع بعد از ثبت هر دو ارزیابی مستقل آزاد می‌شود.</p> :
          <div className="space-y-2">
            <div className="grid gap-2 sm:grid-cols-2">
              {scenario.annotations.map((entry, i) => <div className="rounded-lg border p-3 text-sm" key={entry.userId}>
                <strong>برچسب ارزیاب {i + 1}</strong>
                <p>{DESIGN_ITEM_KINDS[entry.label.kind]} · {entry.label.evidenceId === 'scenario_excerpt'
                  ? 'متن اصلی سناریو' : scenario.documents.find((doc) => doc.id === entry.label.evidenceId)?.citation || 'بدون شاهد'}</p>
                <p>{entry.label.teams.map((id) => scenario.candidates.teams.find((team) => team.id === id)?.label).join('، ')}</p>
                <p>{entry.label.tasks.map((id) => scenario.candidates.tasks.find((task) => task.id === id)?.title).join('، ')}</p>
              </div>)}
            </div>
            <LabelForm scenario={scenario} busy={busy} initial={scenario.annotations[0]?.label} label="ثبت پاسخ مرجع"
              onSave={(label) => void send({ action: 'reference', id: scenario.id, label })} />
          </div>)}
        {scenario.owner && scenario.reference && <>
          <div className="flex flex-wrap gap-2">
            <button className={primaryClass} disabled={busy} onClick={() => void send({ action: 'run', id: scenario.id })}>اجرای جفتی همان مدل</button>
            <button className={secondaryClass} onClick={() => exportCsv(scenario)}>خروجی CSV</button>
          </div>
          {scenario.metrics.map((metric,i) => <p className="rounded-lg bg-teal-50 p-2 text-sm" key={i}>
            اجرای {Math.floor(i/2)+1} ·
            {metric.mode === 'with_retrieval' ? 'با بازیابی' : 'بدون بازیابی'} · نوع {metric.kindCorrect ? 'درست' : 'نادرست'} · شاهد {metric.evidenceCorrect ? 'درست' : 'نادرست'} · F1 تخصص {metric.teams.f1.toFixed(2)} · F1 فعالیت {scenario.scheduleVersion ? metric.tasks.f1.toFixed(2) : 'قابل محاسبه نیست'}
          </p>)}
          <form className="grid gap-2 rounded-lg border p-3 sm:grid-cols-2 lg:grid-cols-3" onSubmit={async (event) => {
            event.preventDefault();
            const form = event.currentTarget;
            if (await send({ action: 'observation', id: scenario.id, ...fieldsFrom(form) })) form.reset();
          }}>
            <label className="text-sm">شناسهٔ ناشناس آزمودنی<input name="subject" required className={inputClass} /></label>
            <label className="text-sm">روش<select name="mode" className={inputClass}><option value="usual">معمول</option><option value="assisted">با دستیار</option></select></label>
            <label className="text-sm">ترتیب<select name="order" className={inputClass}><option value="1">اول</option><option value="2">دوم</option></select></label>
            <label className="text-sm">زمان تا خروجی (ثانیه)<input name="elapsedSec" type="number" min={1} required className={inputClass} /></label>
            <label className="text-sm">تعداد اصلاحات<input name="corrections" type="number" min={0} required className={inputClass} /></label>
            <button className={secondaryClass} disabled={busy}>ثبت نتیجهٔ آزمون کاربر</button>
          </form>
          {scenario.observations.length > 0 && <p className="text-xs text-slate-600">{scenario.observations.length} نتیجهٔ آزمون کاربر ثبت شده است.</p>}
        </>}
      </section>;
    })}
  </div>;
}
