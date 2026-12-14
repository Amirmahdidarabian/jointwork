'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { ArrowUpLeft, BookOpen, BookOpenCheck, ChevronDown, ExternalLink, LoaderCircle, Search, X } from 'lucide-react';
import { useJointwork } from '@/components/JointworkProvider';
import { toPersianDigits as fa } from '@/lib/jalali';
import type { EngineeringResult, Excerpt } from '@/lib/engineeringSearch';

type Book = {id:string;title:string;pages:number;disabled:boolean};
const examples = ['ارتفاع جان‌پناه بام در مبحث چهارم','عمق نورگیری اتاق','کلاه ایمنی در کارگاه','ابعاد محل توقف خودرو'];

function Evidence({hit,answer}:{hit:Excerpt;answer?:string}) {
  const [show,setShow]=useState(!!answer);
  const [failed,setFailed]=useState(false);
  const image=hit.group===1 && hit.doc && hit.page
    ? '/api/ask?doc='+encodeURIComponent(hit.doc)+'&page='+hit.page : '';
  const crop=image+'&top='+hit.top+'&bottom='+hit.bottom;
  const pdf=hit.doc?'/api/knowledge?file='+encodeURIComponent(hit.doc)+'#page='+hit.page:'';
  return <article className={'rounded-2xl bg-white border p-4 sm:p-6 space-y-3 '+(answer?'border-teal-300 shadow-sm':'border-slate-200')}>
    {answer && <h2 className="flex items-center gap-2 text-teal-800 text-lg font-bold"><BookOpenCheck size={21}/>پاسخ از متن منبع</h2>}
    <div className="flex flex-wrap gap-2 items-center text-sm font-bold text-slate-700">
      <h3>{fa(hit.title)}</h3>
      {hit.page && <span className="text-teal-800">· صفحهٔ {fa(hit.page)} PDF</span>}
    </div>
    {(!answer||!image)&&<p className="whitespace-pre-line leading-8 break-words text-slate-800">{answer||hit.text}</p>}
    {image && hit.method!=='ocr' && <p className="text-xs text-amber-900">متن داخلی PDF ممکن است به‌هم‌ریخته باشد. تصویر صفحه را بررسی کنید.</p>}
    {hit.method==='ocr' && <p className="text-xs leading-6 text-amber-900">
      {hit.uncertain?'خوانایی بخشی از این اسکن پایین است. ':'متن از روی تصویر خوانده شده است. '}
      اعداد و استثناها را با تصویر بند تطبیق دهید.
    </p>}
    {image && show && (failed?<p className="text-sm text-amber-900">برای مشاهدهٔ تصویر، اصل صفحه را باز کنید.</p>:
      <a href={image} aria-label="بزرگ‌نمایی صفحهٔ اصلی" target="_blank" rel="noreferrer" className="block rounded-lg overflow-hidden border border-slate-200 cursor-zoom-in">
        <Image alt={'تصویر بند از '+hit.title+' صفحه '+hit.page} width={1440} height={450}
          unoptimized src={crop} onError={()=>setFailed(true)} className="w-full h-auto"/>
      </a>)}
    {answer && image && <details open={!hit.uncertain} className="leading-8 break-words text-slate-800">
      <summary className="text-sm cursor-pointer font-bold text-slate-600">متن استخراج‌شدهٔ پاسخ</summary>
      <p>{answer}</p>
    </details>}
    <div className="flex items-center flex-wrap gap-x-5 gap-y-2 text-sm text-teal-800 font-bold">
      {image && <button type="button" className="inline-flex items-center gap-1" aria-expanded={show} onClick={()=>setShow(!show)}>
        <ChevronDown size={16} className={show?'rotate-180':''}/>{show?'بستن تصویر':'تصویر همین بند'}
      </button>}
      {pdf?<a className="inline-flex items-center gap-1" href={pdf} target="_blank" rel="noreferrer"><ExternalLink size={15}/>اصل صفحه</a>:
        <span className="text-slate-500 font-normal">{hit.source}</span>}
    </div>
  </article>;
}

export default function Ask() {
  const {apiFetch}=useJointwork();
  const [books,setBooks]=useState<Book[]>([]);
  const [book,setBook]=useState(0);
  const [page,setPage]=useState('1');
  const selectedBook=books.find(item=>Number(item.id.slice(1))===book);
  const [q,setQ]=useState('');
  const [result,setResult]=useState<EngineeringResult>();
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const request=useRef<AbortController|null>(null);
  const input=useRef<HTMLInputElement>(null);

  useEffect(()=>{
    const controller=new AbortController();
    apiFetch('/api/ask',{signal:controller.signal}).then(async res=>{
      const data=await res.json();
      if(!res.ok) throw Error(data.error);
      setBooks(data.books);
    }).catch(e=>{if(!controller.signal.aborted)setError(e.message);});
    return ()=>{controller.abort();request.current?.abort();};
  },[apiFetch]);

  function reset(){
    request.current?.abort();
    setResult(undefined);
    setError('');
    setBusy(false);
  }
  async function ask(question:string) {
    reset();
    setQ(question);
    if(question.trim().length<2){setError('پرسش را کامل کنید.');return;}
    const controller=new AbortController();
    request.current=controller;
    setBusy(true);
    try {
      const res=await apiFetch('/api/ask',{
        method:'POST',signal:controller.signal,headers:{'Content-Type':'application/json'},
        body:JSON.stringify({q:question,book})
      });
      const data=await res.json();
      if(!res.ok) throw Error(data.error);
      if(!controller.signal.aborted)setResult(data);
    } catch(e) {
      if(!controller.signal.aborted)setError(e instanceof Error?e.message:'درخواست انجام نشد.');
    } finally {if(!controller.signal.aborted)setBusy(false);}
  }
  const main=result?.items.find(i=>i.id===result.sourceId);
  const related=result?.items.filter(i=>i.id!==result.sourceId)||[];
  const compact=!!result||busy;
  return <div dir="rtl" className="mx-auto max-w-[820px] pb-10">
    <div className={compact?'pt-1':'pt-[clamp(2rem,14vh,10rem)]'}>
      <div className={'flex items-center justify-center '+(compact?'mb-4 gap-2':'mb-7 gap-3 flex-col')}>
        {!compact&&<div className="relative text-teal-700">
          <BookOpen strokeWidth={1.6} size={54}/>
          <Search strokeWidth={2.6} size={28} className="absolute -bottom-1 -left-2 bg-[#f5f7f9] rounded-full"/>
        </div>}
        <h1 className={'font-bold text-[#102c40] '+(compact?'text-xl':'text-4xl sm:text-5xl')}>پرسش <span className="text-teal-700">مهندسی</span></h1>
      </div>
      <form role="search" onSubmit={e=>{e.preventDefault();void ask(q);}}>
        <div className="flex items-center gap-2 rounded-[2rem] bg-white border border-slate-300 p-2 pr-5 shadow-[0_5px_22px_#15334a0d] focus-within:ring-2 focus-within:ring-teal-600">
          <input ref={input} type="text" aria-label="پرسش مهندسی" className="min-w-0 flex-1 outline-none text-slate-900 bg-transparent text-base sm:text-lg"
            placeholder="سؤال یا شمارهٔ بند را بنویسید…" value={q} maxLength={260} required
            onChange={e=>{reset();setQ(e.target.value);}}/>
          {q&&<button type="button" aria-label="پاک کردن پرسش" className="p-1 text-slate-500" onClick={()=>{reset();setQ('');input.current?.focus();}}><X size={19}/></button>}
          <button type="submit" disabled={busy} aria-label="جست‌وجوی پاسخ" className="flex shrink-0 items-center gap-2 p-3 sm:px-5 rounded-full bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-70">
            {busy?<LoaderCircle className="animate-spin" size={20}/>:<Search size={20}/>}<span className="hidden sm:inline font-bold">جست‌وجو</span>
          </button>
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-center gap-3 sm:gap-6 text-sm">
          <select aria-label="دامنهٔ جست‌وجو" className="max-w-full w-fit sm:max-w-[75%] text-slate-700 font-bold bg-transparent rounded-lg py-1 px-2"
            value={book} onChange={e=>{reset();setPage('1');setBook(Number(e.target.value));}}>
            <option value="0">همهٔ مباحث مقررات ملی</option>
            <option value="-1">همهٔ بانک‌های عمومی</option>
            {books.map(b=><option key={b.id} value={Number(b.id.slice(1))} disabled={b.disabled}>
              {fa(b.title)}{b.disabled?' (غیرفعال)':''}
            </option>)}
          </select>
          <Link href="/knowledge" className="text-teal-800 inline-flex items-center gap-1"><BookOpen size={16}/>بانک دانش</Link>
        </div>
      </form>
    </div>
    {selectedBook && !compact && <form className="flex items-center justify-center flex-wrap gap-3 text-sm text-slate-700 mt-8" onSubmit={e=>{
      e.preventDefault();
      window.open('/api/ask?doc='+selectedBook.id+'&page='+page,'_blank','noopener,noreferrer');
    }}>
      <label className="flex items-center gap-2">صفحهٔ PDF
        <input required type="number" min={1} max={selectedBook.pages} className="w-20 rounded-lg border px-2 py-1 bg-white" value={page} onChange={e=>setPage(e.target.value)}/>
        از {fa(selectedBook.pages)}
      </label>
      <button className="text-teal-800 font-bold">مشاهدهٔ تصویر صفحه</button>
    </form>}
    {error && <p role="alert" className="my-6 rounded-xl bg-rose-50 p-4 text-rose-800">{error}</p>}
    {!compact && book<=0 && <div className="flex flex-wrap justify-center gap-2 mt-9">
      {examples.map(x=><button type="button" key={x} className="rounded-full px-3 py-2 text-sm text-slate-700 bg-white border border-slate-200 inline-flex items-center gap-1 hover:border-teal-600 hover:text-teal-800" onClick={()=>void ask(x)}>
        <ArrowUpLeft className="text-teal-700" size={15}/>{x}
      </button>)}
    </div>}
    {busy && <div role="status" className="mt-8 text-center text-teal-800">در حال بررسی منابع و تطبیق پاسخ با متن…</div>}
    {result && <section aria-live="polite" className="mt-7 space-y-4">
      {!result.items.length && <p className="text-center rounded-xl p-6 bg-white">نتیجه‌ای پیدا نشد. چند واژهٔ اصلی سؤال را بنویسید یا دامنهٔ جست‌وجو را تغییر دهید.</p>}
      {result.message&&<p className="text-slate-700 leading-7">{result.message}</p>}
      {main && <Evidence key={main.id} hit={main} answer={result.answer}/>}
      {!!related.length && <h2 className="text-lg font-bold pt-2">{main?'منابع مرتبط':'نتایج جست‌وجو'}</h2>}
      {related.map(hit=><Evidence key={hit.id} hit={hit}/>)}
    </section>}
  </div>;
}