'use client';

import { useId, useRef, useState } from 'react';
import { FileUp, List, Network, PanelsTopLeft, Search, X } from 'lucide-react';
import { PeopleBankChart, peopleBankSearchKey } from '@/components/PeopleBankChart';
import { useJointwork } from '@/components/JointworkProvider';
import { ErrorBanner } from '@/components/ui/JointworkPrimitives';
import { toPersianDigits } from '@/lib/jalali';
import type { PeopleBankImportPreview } from '@/lib/peopleBankImport';
import type { User } from '@/lib/types';

const actionClass = 'inline-flex items-center gap-2 rounded-lg bg-[#0E7C7B] px-3.5 py-2 text-sm font-medium text-white hover:bg-[#0A6261] disabled:opacity-50';
const outlineClass = 'inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50';

export function PeopleBankImport() {
  const { apiFetch, refresh, showToast } = useJointwork();
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const fileId = useId();
  const [source, setSource] = useState<'sample' | 'xlsx'>('sample');
  const [file, setFile] = useState<File>();
  const [preview, setPreview] = useState<PeopleBankImportPreview>();
  const [busy, setBusy] = useState<'preview' | 'import'>();
  const [error, setError] = useState('');

  function reset() {
    setSource('sample');
    setFile(undefined);
    setPreview(undefined);
    setError('');
  }

  async function run(action: 'preview' | 'import') {
    setBusy(action);
    setError('');
    if (action === 'preview') setPreview(undefined);
    try {
      const body = new FormData();
      body.set('action', action);
      body.set('source', source);
      if (source === 'xlsx' && file) body.set('file', file);
      const res = await apiFetch('/api/teams/import', { method: 'POST', body });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'ورود گروهی انجام نشد.');
      if (action === 'preview') {
        setPreview(data);
        return;
      }
      await refresh();
      showToast(`${toPersianDigits(data.created)} نفر ثبت شد. ${toPersianDigits(data.skipped)} نفر قبلاً در بانک افراد بودند.`);
      dialog.current?.close();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خواندن یا ثبت فهرست ممکن نشد.');
    } finally {
      setBusy(undefined);
    }
  }

  return (
    <>
      <button type="button" className={outlineClass} onClick={() => dialog.current?.showModal()}>
        <FileUp className="size-4 text-[#0E7C7B]" aria-hidden="true" />
        ورود گروهی افراد
      </button>
      <dialog ref={dialog} aria-labelledby={titleId} onClose={reset}
        onCancel={event => { if (busy) event.preventDefault(); }}
        className="m-auto max-h-[90vh] w-[min(94vw,680px)] rounded-xl border border-slate-200 bg-white p-0 backdrop:bg-slate-900/40">
        <div className="space-y-4 p-5 sm:p-6">
          <header className="flex items-start justify-between gap-3">
            <div>
              <h2 id={titleId} className="text-lg font-bold text-[#0F2537]">ورود گروهی به بانک افراد</h2>
              <p className="mt-1 text-sm text-slate-600">نام، سمت، شرح وظایف و خروجی مورد انتظار را به‌عنوان مخاطب ثبت کنید.</p>
            </div>
            <button type="button" disabled={!!busy} aria-label="بستن" className="rounded-md p-2 hover:bg-slate-100"
              onClick={() => dialog.current?.close()}><X className="size-5" /></button>
          </header>
          <fieldset disabled={!!busy} className="space-y-3 rounded-lg border border-slate-200 p-4 text-sm">
            <legend className="px-1 font-bold text-slate-700">منبع فهرست</legend>
            <label className="flex items-center gap-2">
              <input type="radio" name="people-bank-source" checked={source === 'sample'}
                onChange={() => { setSource('sample'); setPreview(undefined); setError(''); }} />
              فهرست نمونهٔ چارت Jointwork (۲۰۱ نفر، ۲۰۳ ردیف سمت)
            </label>
            <label className="flex items-center gap-2">
              <input type="radio" name="people-bank-source" checked={source === 'xlsx'}
                onChange={() => { setSource('xlsx'); setPreview(undefined); setError(''); }} />
              بارگذاری فایل اکسل
            </label>
            {source === 'xlsx' && <div className="space-y-1">
              <label htmlFor={fileId} className="block text-xs font-semibold">فایل XLSX</label>
              <input id={fileId} type="file" accept=".xlsx" className="w-full text-sm"
                onChange={event => { setFile(event.target.files?.[0]); setPreview(undefined); setError(''); }} />
              <p className="text-xs text-slate-600">فایل شرح وظایف Jointwork قابل ورود است. ستون‌های نام و عنوان سمت در شیت اول الزامی‌اند.</p>
              {file && <p dir="auto" className="break-all text-xs text-slate-600">{file.name}</p>}
            </div>}
          </fieldset>
          {error && <ErrorBanner message={error} />}
          {preview && <div className="space-y-2">
            <p className="text-sm text-slate-700" role="status">
              {toPersianDigits(preview.rows)} ردیف سمت، {toPersianDigits(preview.newPeople)} نفر جدید، {toPersianDigits(preview.existingPeople)} نفر از قبل ثبت‌شده
            </p>
            <ul className="max-h-64 divide-y divide-slate-100 overflow-auto rounded-lg border border-slate-200" aria-label="پیش‌نمایش افراد">
              {preview.people.map(person => <li key={person.fullName} className="flex justify-between gap-3 px-3 py-2 text-sm">
                <div>
                  <div className="font-semibold text-slate-900">{person.fullName}</div>
                  <div className="text-xs text-slate-600">{person.positions.map(position => position.title).join('، ')}</div>
                </div>
                {person.exists && <span className="shrink-0 text-xs text-slate-600">ثبت‌شده</span>}
              </li>)}
            </ul>
          </div>}
          <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4">
            <button type="button" className={preview ? outlineClass : actionClass}
              disabled={!!busy || (source === 'xlsx' && !file)} onClick={() => void run('preview')}>
              {busy === 'preview' ? 'در حال خواندن فایل…' : 'پیش‌نمایش'}
            </button>
            {preview && preview.newPeople > 0 && <button type="button" className={actionClass}
              disabled={!!busy} onClick={() => void run('import')}>
              {busy === 'import' ? 'در حال ثبت…' : `ثبت ${toPersianDigits(preview.newPeople)} نفر`}
            </button>}
          </div>
        </div>
      </dialog>
    </>
  );
}

const PAGE_SIZE = 20;

export function PeopleBankDirectory({ people }: { people: User[] }) {
  const [view, setView] = useState<'list' | 'chart' | 'tree'>('list');
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(PAGE_SIZE);
  const term = peopleBankSearchKey(query);
  const results = people.filter(person => peopleBankSearchKey([
    person.fullName, person.jobTitle,
    ...(person.peopleBankPositions ?? []).flatMap(position => [position.title, position.unit, position.group]),
  ].join(' ')).includes(term));

  return (
    <section className="rounded-xl border border-slate-200 bg-white" aria-labelledby="people-bank-title">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <h2 id="people-bank-title" className="text-base font-bold text-[#0F2537]">
          افراد ثبت‌شده در بانک ({toPersianDigits(people.length)})
        </h2>
        <div className="flex w-full gap-1 [&>button]:min-h-11 [&>button]:flex-1 [&>button]:justify-center [&>button]:gap-1 [&>button]:px-1 [&>button]:text-[0.86rem] max-sm:[&_svg]:hidden sm:w-auto sm:gap-2 sm:[&>button]:flex-none sm:[&>button]:px-3" role="group" aria-label="شیوهٔ نمایش بانک افراد">
          <button type="button" aria-pressed={view === 'list'} className={view === 'list' ? actionClass : outlineClass}
            onClick={() => setView('list')}><List className="size-4" aria-hidden="true" /> فهرست</button>
          <button type="button" aria-pressed={view === 'chart'} className={view === 'chart' ? actionClass : outlineClass}
            onClick={() => setView('chart')}><PanelsTopLeft className="size-4" aria-hidden="true" /> نمای چارت</button>
          <button type="button" aria-pressed={view === 'tree'} className={view === 'tree' ? actionClass : outlineClass}
            onClick={() => setView('tree')}><Network className="size-4" aria-hidden="true" /> چارت درختی</button>
        </div>
      </div>
      <div className="space-y-3 border-t border-slate-100 p-2 sm:p-4">
        {people.length > 0 && <label className="flex items-center gap-2 rounded-lg border border-slate-200 px-3">
          <Search className="size-4 text-slate-500" aria-hidden="true" />
          <input type="search" value={query} className="w-full bg-transparent py-2 text-sm"
            onChange={event => { setQuery(event.target.value); setLimit(PAGE_SIZE); }}
            aria-label="جست‌وجوی نام، سمت یا واحد" placeholder="جست‌وجوی نام، سمت یا واحد" />
        </label>}
        {view !== 'list' ? <PeopleBankChart people={people} query={query} tree={view === 'tree'} /> : <>
          {!results.length && <p className="text-sm text-slate-600">{people.length ? 'فردی پیدا نشد.' : 'هنوز مخاطبی ثبت نشده است.'}</p>}
          <div className="divide-y divide-slate-100">
            {results.slice(0, limit).map(person => (
              <details key={person.id} className="py-2 text-sm">
                <summary className="cursor-pointer text-slate-700">
                  <span className="font-semibold text-[#0F2537]">{person.fullName}</span>
                  <span className="ms-2 text-xs">{person.jobTitle}</span>
                </summary>
                <div className="mt-2 space-y-2 ps-4">
                  {person.peopleBankPositions?.map((position, index) => (
                    <div key={index} className="rounded-lg bg-slate-50 p-3">
                      <p className="font-semibold">{position.title}</p>
                      {(position.group || position.unit) && <p className="text-xs text-slate-600">{[position.group, position.unit].filter(Boolean).join(' / ')}</p>}
                      {position.duties && <p className="mt-1 leading-6">{position.duties}</p>}
                      {position.outcome && <p className="mt-1 text-xs text-slate-600"><strong>خروجی مورد انتظار </strong>{position.outcome}</p>}
                    </div>
                  ))}
                  {!person.peopleBankPositions?.length && <p className="text-xs text-slate-600">برای این فرد شرح وظایف ثبت نشده است.</p>}
                </div>
              </details>
            ))}
          </div>
          {results.length > limit && <button type="button" className={outlineClass}
            onClick={() => setLimit(current => current + PAGE_SIZE)}>نمایش افراد بیشتر</button>}
        </>}
      </div>
    </section>
  );
}
