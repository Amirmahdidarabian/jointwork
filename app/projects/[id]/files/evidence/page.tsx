'use client';

import { useParams } from 'next/navigation';
import { useState, useRef } from 'react';
import { useJointwork } from '@/components/JointworkProvider';
import { ErrorBanner, PageHeader, ProjectSubNav } from '@/components/ui/JointworkPrimitives';
import { fieldsFrom, inputClass, panelClass, primaryClass, useProjectEndpoint } from '@/components/design/controls';
import type { DesignDocumentPage } from '@/lib/designChangeTypes';

export default function EvidenceIndexPage() {
  const projectId = String(useParams().id);
  const { state, can, apiFetch } = useJointwork();
  const extractedFor = useRef('');
  const [reading, setReading] = useState(false);
  const [notice, setNotice] = useState('');
  async function extract(form: HTMLFormElement, force: boolean) {
    const values = new FormData(form);
    const file = String(values.get('fileId') || '');
    const version = Number(values.get('version'));
    const page = Number(values.get('page'));
    const area = form.elements.namedItem('text');
    if (!file || !version || !page) { setNotice('سند، نسخه و شمارهٔ صفحه را انتخاب کنید.'); return; }
    if (!(area instanceof HTMLTextAreaElement)) return;
    if (area.value.trim()) { setNotice('برای حفظ پیش‌نویس، ابتدا متن فعلی را کپی و پاک کنید.'); return; }
    setReading(true);
    try {
      const r = await apiFetch('/api/knowledge',{method:'POST',headers:{'Content-Type':'application/json'},
        body: JSON.stringify({action:'extract',projectId,fileId:file,version,page,force})});
      const data = await r.json();
      const now = new FormData(form);
      if (['fileId','version','page'].some(k=>now.get(k)!==values.get(k)) || area.value.trim()) {
        setNotice('فرم تغییر کرد. متن استخراج‌شده جایگزین نشد.');return;
      }
      if (!r.ok) {setNotice(data.error);return;}
      area.value = data.text;
      extractedFor.current = JSON.stringify([file,version,page]);
      setNotice((data.method==='ocr'?'متن اسکن‌شده است. اعداد را دقیق تطبیق دهید. ':'')+'پیش از ثبت، متن را با اصل صفحه بازبینی کنید.');
    } catch {setNotice('استخراج انجام نشد. متن را دستی وارد کنید.');}
    finally {setReading(false);}
  }
  const [fileId, setFileId] = useState('');
  const { data, busy, error, send } = useProjectEndpoint<{ pages: (DesignDocumentPage & { citation: string })[] }>('/api/design-changes', projectId);
  const files = state?.files.filter((file) => file.projectId === projectId) || [];
  const file = files.find((entry) => entry.id === fileId);
  const editable = can(projectId, 'manage_files') && can(projectId, 'approve_changes');
  return <div className="space-y-4">
    <PageHeader title="فهرست شاهدهای نسخه‌دار" subtitle="متن صفحه را به نسخه و تاریخ اعتبار سند وصل کنید." />
    <ProjectSubNav projectId={projectId} />
    {error && <ErrorBanner message={error} />}
    {editable && <form className={panelClass} onSubmit={async (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      const now = new FormData(form);
      if (extractedFor.current && extractedFor.current !== JSON.stringify([now.get('fileId'),Number(now.get('version')),Number(now.get('page'))])) {
        setNotice('متن متعلق به صفحهٔ دیگری است. مشخصات را برگردانید یا متن را پاک و دوباره استخراج کنید.');
        return;
      }
      if (await send({ action: 'index_page', ...fieldsFrom(form) })) {
        const text = form.elements.namedItem('text');
        if (text instanceof HTMLTextAreaElement) text.value = '';
        extractedFor.current = '';
        setNotice('صفحه ثبت شد.');
      }
    }}>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="text-sm">سند<select className={inputClass} required name="fileId" value={fileId} onChange={(e) => setFileId(e.target.value)}>
          <option value="">انتخاب سند پروژه</option>{files.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
        </select></label>
        <label className="text-sm">نسخه<select className={inputClass} required name="version" key={fileId}><option value="">انتخاب نسخه</option>
          {file?.versions.map((entry) => <option key={entry.version} value={entry.version}>{entry.version} · {entry.fileName}</option>)}
        </select></label>
        <label className="text-sm">صفحه<input type="number" className={inputClass} name="page" required min={1} max={50000} /></label>
        <label className="text-sm">تاریخ تصویب<input type="date" className={inputClass} name="approvedAt" required /></label>
        <label className="text-sm">تاریخ شروع اعتبار<input type="date" className={inputClass} name="effectiveFrom" /></label>
        <label className="text-sm">تاریخ انتشار سند<input type="date" className={inputClass} name="availableFrom" /></label>
      </div>
      <div className="flex flex-wrap gap-3 items-center text-sm text-teal-900">
        <button type="button" className="rounded-lg border border-teal-300 p-2" disabled={reading || busy} onClick={e=>void extract(e.currentTarget.form!,false)}>{reading?'در حال خواندن…':'استخراج متن صفحه'}</button>
        <button type="button" className="underline" disabled={reading || busy} onClick={e=>void extract(e.currentTarget.form!,true)}>خواندن تصویر با OCR</button>
        <span className="text-slate-500">PDF، عکس یا TXT </span>
      </div>
      {notice && <p role="status" className="text-sm text-amber-900">{notice}</p>}
      <label className="block text-sm">متن این صفحه<textarea required name="text" onChange={e=>{if(!e.target.value.trim())extractedFor.current='';}} className={inputClass} rows={5} maxLength={10000} /></label>
      <p className="text-xs text-slate-600">برای مدارک قدیمی، تاریخ واقعی انتشار را وارد کنید. اگر خالی باشد، تاریخ بارگذاری نسخه مبناست.</p>
      <button disabled={busy || reading} className={primaryClass}>ثبت صفحه به‌عنوان شاهد</button>
    </form>}
    <section className={panelClass}>
      <h2 className="font-bold">صفحه‌های فهرست‌شده</h2>
      {!data?.pages.length && <p className="text-sm text-slate-600">صفحه‌ای برای نمایش وجود ندارد.</p>}
      <ul className="divide-y text-sm">{data?.pages.map((page) => <li key={page.id} className="py-2">
        <a href={`/api/files/${page.fileId}?version=${page.version}&inline=1#page=${page.page}`} target="_blank" rel="noreferrer" className="text-teal-900 underline">{page.citation}</a>
        <span> · تاریخ اعتبار {new Date(page.effectiveFrom).toLocaleDateString('fa-IR')}</span>
      </li>)}</ul>
    </section>
  </div>;
}
