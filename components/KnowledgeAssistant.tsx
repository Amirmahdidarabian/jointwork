'use client';
import { useRef, useState } from 'react';
import { Sparkles, X, ArrowUpLeft } from 'lucide-react';
import Link from 'next/link';
import { useJointwork } from './JointworkProvider';
import { areas, areaForPath, collections } from '@/lib/knowledgeRoutes';
import type { Hit, SearchResult } from '@/lib/knowledge';
import { toPersianDigits as fa } from '@/lib/jalali';

function sourceUrl(hit:Hit){
  if(hit.fileId)return '/api/files/'+encodeURIComponent(hit.fileId)+'?version='+hit.version+'&inline=1#page='+hit.page;
  if(hit.doc)return '/api/knowledge?file='+encodeURIComponent(hit.doc)+'#page='+hit.page;
}

export function KnowledgeAssistant({pathname,id}:{pathname:string;id:string}){
  const area=areaForPath(pathname);
  const {title,groups,example}=areas[area];
  const {apiFetch,state}=useJointwork();
  const project=state?.projects.find(p=>p.id===id);
  const modal=useRef<HTMLDialogElement>(null);
  const query=useRef<HTMLInputElement>(null);
  const current=useRef<AbortController|null>(null);
  const [scope,setScope]=useState('page');
  const [busy,setBusy]=useState(false);
  const [result,setResult]=useState<SearchResult>();
  const [error,setError]=useState('');
  function reset(){
    current.current?.abort();current.current=null;setResult(undefined);setError('');setBusy(false);
  }
  async function search(){
    const q=query.current?.value.trim();
    if(!q||q.length<2){setError('حداقل دو حرف بنویسید.');return;}
    reset();
    const controller=new AbortController();
    current.current=controller;setBusy(true);
    try {
      const filter=scope==='project'?{kind:'project',projectId:id}:scope==='page'?{area}:{group:Number(scope)};
      const res=await apiFetch('/api/knowledge',{method:'POST',signal:controller.signal,
        headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'search',q,summarize:true,...filter})});
      const data=await res.json();
      if(!res.ok)throw Error(data.error);
      if(!controller.signal.aborted)setResult(data);
    } catch(e) {
      if(!controller.signal.aborted)setError(e instanceof Error?e.message:'جست‌وجو انجام نشد.');
    } finally {if(!controller.signal.aborted)setBusy(false);}
  }
  const picked=result?.items.filter(h=>result.selectedIds?.includes(h.id))||[];
  const items=picked.length?picked:result?.items.slice(0,4)||[];
  return <>
    <button type="button" aria-label="دستیار این صفحه" title="دستیار این صفحه" aria-haspopup="dialog"
      className="inline-flex items-center gap-1.5 rounded-lg text-teal-800 bg-teal-50 hover:bg-teal-100 p-2 text-sm font-bold"
      onClick={()=>{modal.current?.showModal();query.current?.focus();}}>
      <Sparkles size={17}/><span className="hidden lg:inline">دستیار</span>
    </button>
    <dialog className="m-auto w-[min(94vw,640px)] max-h-[88dvh] rounded-2xl bg-white text-slate-800 shadow-xl backdrop:bg-slate-900/40 p-0"
      ref={modal} aria-labelledby="knowledge-assistant-title" onClose={reset}>
      <div className="p-4 sm:p-6 space-y-4 text-sm">
        <div className="flex items-center justify-between gap-2">
          <h2 id="knowledge-assistant-title" className="font-bold text-lg text-[#0F2537]">دستیار {title}</h2>
          <button type="button" className="p-2 rounded-lg hover:bg-slate-100" aria-label="بستن دستیار" onClick={()=>modal.current?.close()}><X size={18}/></button>
        </div>
        <form className="space-y-3" onSubmit={e=>{e.preventDefault();void search();}}>
          <select aria-label="منابع دستیار" className="w-full min-w-0 border border-slate-300 rounded-lg p-2 bg-white"
            value={scope} onChange={e=>{reset();setScope(e.target.value);}}>
            <option value="page">منابع مرتبط با این صفحه</option>
            {project&&<option value="project">شواهد تأییدشدهٔ {project.title}</option>}
            <option value="0">همهٔ منابع عمومی</option>
            {groups.map(n=><option key={n} value={n}>{collections[n]}</option>)}
          </select>
          {scope==='page' && <p className="leading-7 text-slate-600">{groups.map(n=>collections[n]).join(' · ')}</p>}
          {scope==='project'&&<p className="text-teal-800">فقط متن صفحات معتبر و قابل مشاهده برای شما به مدل محلی داده می‌شود.</p>}
          <div className="flex gap-2">
            <input ref={query} aria-label="پرسش از دستیار" className="flex-1 w-full min-w-0 border border-slate-300 rounded-xl p-3 focus:outline-teal-700" minLength={2} maxLength={260}
              required placeholder={scope==='project'?'واژه‌ای از صفحهٔ تأییدشده':'مثلاً '+example} onChange={reset}/>
            <button disabled={busy} className="shrink-0 rounded-xl px-4 bg-teal-700 text-white font-bold disabled:opacity-60">بپرس</button>
          </div>
        </form>
        <div aria-live="polite" className="space-y-3">
          {busy&&<p role="status">در حال جست‌وجو و بررسی متن با مدل محلی…</p>}
          {error&&<p role="alert" className="text-red-700">{error}</p>}
          {result?.message&&<p className="text-amber-900 leading-6">{result.message}</p>}
          {result && !items.length&&<p>نتیجه‌ای پیدا نشد. عبارت کوتاه‌تر یا منبع دیگری را امتحان کنید.</p>}
          {!!items.length&&<p className="font-bold text-teal-800">{picked.length?'گزیدهٔ مدل محلی':'نتایج جست‌وجو'} {result?.model&&<bdi>{result.model}</bdi>}</p>}
          {items.map(h=><article key={h.id} className="rounded-xl bg-slate-50 p-3 space-y-2 break-words">
            <h3 className="font-bold">{h.title}</h3>
            <p className="leading-7 whitespace-pre-wrap">{h.text.slice(0,850)}{h.text.length>850?'…':''}</p>
            <p className="text-xs text-slate-600">{h.source} · <bdi>{h.id}</bdi></p>
            {sourceUrl(h)&&<a target="_blank" rel="noreferrer" className="text-teal-800 font-bold" href={sourceUrl(h)}>مشاهدهٔ اصل سند · صفحه {fa(h.page||1)}</a>}
          </article>)}
        </div>
        <div className="border-t pt-3 flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs text-slate-600">گزیده‌ها از متن منابع انتخاب می‌شوند.</span>
          <Link className="inline-flex items-center font-bold gap-1 text-teal-800" href={'/knowledge'+(id?'?projectId='+encodeURIComponent(id):'')}>همهٔ منابع و فرم‌ها <ArrowUpLeft size={16}/></Link>
        </div>
      </div>
    </dialog>
  </>;
}