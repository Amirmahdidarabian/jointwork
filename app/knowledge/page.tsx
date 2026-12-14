'use client';
import {useEffect,useRef,useState} from 'react';
import {useSearchParams} from 'next/navigation';
import Link from 'next/link';
import {BookOpen,Search,ArrowUpLeft,Download,LoaderCircle,FileText,FolderOpen,ShieldCheck} from 'lucide-react';
import {useJointwork} from '@/components/JointworkProvider';
import {PageHeader,EmptyState,ErrorBanner} from '@/components/ui/JointworkPrimitives';
import {toPersianDigits as fa} from '@/lib/jalali';
import { usedIn } from '@/lib/knowledgeRoutes';
import type {SearchResult,Hit} from '@/lib/knowledge';

type Group={id:number;title:string;documents:number;guides:number;folder:string};
type Source={id:string;title:string;group:number;pages:number;ocr:number;excluded:number;url:string};
type Catalog={admin:boolean;labels:Record<string,string>;disabled:string[];groups:Group[];files:Record<string,string>;sources:Source[];localAI:boolean};
const kinds:Record<string,string>={'':'همهٔ محتوا',document:'متن منابع',guide:'راهنمای کار',wbs:'فعالیت‌های نمونه',form:'فرم‌ها',help:'راهنمای سامانه',pending:'منابع موردنیاز',project:'شواهد پروژه'};
const field='rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 min-w-0 max-w-full';
const pill='rounded-lg px-3 py-2 text-sm hover:bg-teal-50 hover:text-teal-900';
const suggestions=['پارکینگ','کنترل فاکتور','برنامه مبنا','تحویل کار','واگذاری کار','متره از مدل'];
export default function Knowledge(){
  const {state,apiFetch}=useJointwork();
  const project=useSearchParams().get('projectId') || '';
  const id=state?.projects.find(p=>p.id===project)?.id || '';
  return <Library key={id} id={id} request={apiFetch}/>;
}
function Library({id,request}:{id:string;request:(url:string,init?:RequestInit)=>Promise<Response>}){
  const {state,can}=useJointwork();
  const [data,setData]=useState<Catalog>();
  const [group,setGroup]=useState(0);
  const [kind,setKind]=useState('');
  const [q,setQ]=useState('');
  const [error,setError]=useState('');
  const [date,setDate]=useState('');
  const [ai,setAI]=useState(false);
  const [busy,setBusy]=useState(false);
  const [result,setResult]=useState<SearchResult>();
  const [mode,setMode]=useState('find');
  const [updating,setUpdating]=useState(false);
  const [filter,setFilter]=useState('');
  const [project,setProject]=useState(id);
  const seq=useRef(0);
  useEffect(()=>{
    const abort=new AbortController();
    request('/api/knowledge',{signal:abort.signal}).then(async r=>{
      const d=await r.json();if(!r.ok)throw Error(d.error);setData(d);
    }).catch(e=>{if(!abort.signal.aborted)setError(e.message);});
    return ()=>abort.abort();
  },[request]);
  const privateMode=mode==='private';
  function reset(){
    seq.current++;setBusy(false);setError('');setResult(undefined);
  }
  async function search(text:string){
    reset();setQ(text);if(text.trim().length<2){setError('دست‌کم دو حرف وارد کنید.');return;}
    const run=seq.current;
    setBusy(true);
    try{
      const payload=privateMode?{kind:'project',projectId:project,date:date||undefined,summarize:ai}:{group,kind,summarize:ai};
      const response=await request('/api/knowledge',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'search',q:text,...payload})});
      const json=await response.json();
      if(!response.ok)throw Error(json.error);
      if(run===seq.current)setResult(json);
    }catch(e){if(run===seq.current)setError(e instanceof Error?e.message:'جست‌وجو انجام نشد.');}
    finally{if(run===seq.current)setBusy(false);}
  }
  async function toggle(source:string,enabled:boolean){
    if (!data || updating) return;
    setError('');setUpdating(true);
    try{
      const response=await request('/api/knowledge',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'toggle',source,enabled})});
      const json=await response.json();
      if(!response.ok)throw Error(json.error);
      setData({...data,disabled:json.disabled});
    }catch(e){setError(e instanceof Error?e.message:'تغییر وضعیت ممکن نشد.');}
    finally{setUpdating(false);}
  }
  const sources=data?.sources || [];
  const files=Object.entries(data?.files||{});
  const label=(key:string,name:string)=>sources.find(s=>s.id===key)?.title || data?.labels[key] || name.split('/').pop()!;
  const selected=data?.groups.find(g=>g.id===group);
  const available=files.filter(([key,name])=>(!selected || name.startsWith(selected.folder+'/')) &&
    (!filter.trim() || (label(key,name)+' '+name).toLowerCase().includes(filter.trim().toLowerCase())));
  const url=(key:string)=>'/api/knowledge?file='+encodeURIComponent(key);
  function open(hit:Hit){
    if(hit.fileId)return '/api/files/'+encodeURIComponent(hit.fileId)+'?version='+hit.version+'&inline=1#page='+hit.page;
    if(hit.doc)return url(hit.doc)+'#page='+hit.page;
    const file=files.find(([,p])=>p.endsWith('/'+hit.source.split(' • ')[0]));
    return file?url(file[0]):'';
  }
  const scope=id?'?projectId='+id:'';
  return <div className="space-y-5">
    <PageHeader title="بانک دانش" subtitle="جست‌وجو در منابع ساخت، فرم‌ها و راهنمای کار با سامانه"
      actions={<div className="flex items-center gap-4 flex-wrap"><Link href={'/ask'+scope} className="inline-flex items-center gap-2 text-sm font-bold rounded-lg bg-teal-700 text-white px-3 py-2"><Search size={16}/>پرسش مهندسی</Link><Link href={'/rate-library'+scope} className="inline-flex items-center gap-2 text-sm font-bold text-teal-800"><BookOpen size={17}/> نرخ و ردیف فهرست‌بها</Link></div>}/>
    <div className="flex flex-wrap gap-1 border-b border-slate-200 pb-2">
      {Object.entries({find:'جست‌وجوی عمومی',private:'شواهد پروژه',browse:'منابع و دانلودها'}).map(([v,t])=>
        <button key={v} className={pill+(v===mode?' bg-teal-100 text-teal-900 font-bold':' text-slate-600')} aria-pressed={mode===v}
        onClick={()=>{if(mode===v)return;reset();setQ('');setMode(v);setFilter('');setKind('');setGroup(0);}}>{t}</button>)}
    </div>
    {!data && !error && <p role="status">دریافت فهرست منابع…</p>}
    {error && <ErrorBanner message={error}/>}
    {data && mode!=='browse' && <>
      <form className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 space-y-4" onSubmit={e=>{e.preventDefault();void search(q);}}>
        <div className="flex items-center flex-wrap gap-2">
        {privateMode?<><select className={field} aria-label="پروژهٔ اسناد" required value={project} onChange={e=>{reset();setProject(e.target.value);}}>
          <option value="">انتخاب پروژه</option>{state?.projects.map(p=><option key={p.id} value={p.id}>{p.title}</option>)}</select>
          <label className="flex flex-wrap items-center gap-2 text-sm text-slate-600">معتبر در تاریخ<input type="date" className={field} value={date} onChange={e=>{reset();setDate(e.target.value);}}/></label>
          {project && can(project,'manage_files') && can(project,'approve_changes') && <Link className="text-sm text-teal-800 font-bold" href={'/projects/'+project+'/files/evidence'}>ثبت و بازبینی صفحه</Link>}</>:
          <><select className={field} aria-label="حوزه" value={group} onChange={e=>{reset();setGroup(+e.target.value);}}><option value="0">همهٔ حوزه‌ها</option>
            {data.groups.map(g=><option key={g.id} value={g.id}>{g.title}</option>)}</select>
          <select className={field} aria-label="نوع محتوا" value={kind} onChange={e=>{reset();setKind(e.target.value);}}>
            {Object.entries(kinds).filter(([v])=>v!=='project').map(([v,t])=><option key={v} value={v}>{t}</option>)}</select>
          </>}
          {data.localAI && <label className="flex gap-2 items-center text-sm text-slate-600"><input type="checkbox" checked={ai} onChange={e=>{reset();setAI(e.target.checked);}}/> انتخاب نقل‌قول با مدل محلی</label>}
        </div>
        <div className="flex gap-2 flex-wrap">
          <input className="flex-1 w-full min-w-0 basis-52 rounded-xl bg-slate-50 border border-slate-300 p-3 focus:outline-teal-600"
            aria-label="عبارت جست‌وجو" required minLength={2} maxLength={260} value={q} placeholder={privateMode?'واژه‌ای از صفحهٔ ثبت‌شده…':'مثلاً چگونه یک کار به مهندس سازه واگذار کنم؟'} onChange={e=>{reset();setQ(e.target.value);}}/>
          <button className="flex flex-auto sm:flex-none items-center justify-center rounded-xl bg-teal-700 px-5 py-3 gap-2 text-white font-bold hover:bg-teal-800 disabled:opacity-60" disabled={busy}>
            {busy?<LoaderCircle className="animate-spin" size={18}/>:<Search size={18}/>}جست‌وجو</button>
        </div>
        {privateMode?<p className="flex gap-2 text-sm text-slate-600"><ShieldCheck size={18} className="shrink-0"/>فقط صفحه‌های ثبت‌شده با نسخهٔ معتبر و مجوز خواندن جست‌وجو می‌شوند. تاریخ خالی یعنی اکنون.</p>:
          <div className="flex flex-wrap items-center gap-2 text-slate-600">{suggestions.map(x=><button type="button" className={pill+' bg-slate-50'} key={x} onClick={()=>void search(x)}>{x}</button>)}</div>}
      </form>
      {busy && <p role="status">در حال بررسی منابع…</p>}
      {!result && !busy && !privateMode && <section><h2 className="font-bold mb-3">مرور {fa(data.groups.length)} حوزه</h2>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{data.groups.map(g=>
          <button key={g.id} onClick={()=>{setGroup(g.id);setMode('browse');setFilter('');}} className="text-right bg-white rounded-xl border border-slate-200 p-4 hover:border-teal-600">
            <span className="flex items-center gap-2 font-bold"><FolderOpen size={18} className="text-teal-700"/>{g.title}<ArrowUpLeft size={16} className="ms-auto text-slate-400"/></span>
            <span className="block mt-2 text-sm text-slate-500">{fa(g.guides)} راهنما و الگو{g.documents?' · '+fa(g.documents)+' سند PDF':''}</span>
            <span className="block mt-2 text-xs leading-6 text-teal-800">{g.id===15?'دستیار همهٔ صفحات':usedIn(g.id).join('، ')}</span>
          </button>)}</div></section>}
      {result && <section aria-live="polite" className="space-y-3">
        {result.message && <p>{result.message}</p>}
        {result.answer && <div className="rounded-xl border border-teal-200 bg-teal-50 p-4"><h2 className="font-bold text-teal-900">گزیدهٔ مرتبط {result.model&&<bdi>{result.model}</bdi>}</h2><p className="whitespace-pre-line leading-8">{result.answer}</p></div>}
        <p className="text-sm text-slate-600">{result.engine==='hybrid'?'جست‌وجوی واژگانی و معنایی':privateMode?'شواهد مجاز همین پروژه':'جست‌وجوی واژگانی'} · {fa(result.items.length)} نتیجهٔ برتر</p>
        {!result.items.length && <EmptyState title="نتیجه‌ای پیدا نشد" description={privateMode?'نسخه، تاریخ و ثبت متن صفحه را بررسی کنید.':'واژه کوتاه‌تر یا حوزه دیگری را امتحان کنید.'}/>}
        {result.items.map(hit=>{
          const file=open(hit),pdf=!!(hit.doc||hit.fileId);
          const target=hit.route?.includes('{id}')?id?hit.route.replace('{id}',id):'':hit.route;
          return <article className="rounded-xl bg-white border border-slate-200 p-4 space-y-2" key={hit.id}>
            <div className="flex flex-wrap gap-2 items-center text-xs text-slate-600"><span className="rounded bg-slate-100 px-2 py-1">{kinds[hit.kind]}</span>
              <span>{data.groups.find(g=>g.id===hit.group)?.title}</span>
              {hit.method==='ocr' && <span className="text-amber-900 bg-amber-50 px-2">متن اسکن‌شده، اعداد را با اصل تطبیق دهید</span>}</div>
            <h3 className="font-bold text-lg">{hit.title}</h3>
            <p className="max-h-60 overflow-y-auto whitespace-pre-wrap break-words leading-8 text-slate-700">{hit.text}</p>
            <div className="flex flex-wrap items-center gap-3 text-sm text-teal-800">
              <span className="text-xs text-slate-500">{hit.source} · <bdi>{hit.id}</bdi></span>
              {file && <a className="font-bold hover:underline" href={file} target={pdf?'_blank':undefined} rel="noreferrer">{pdf?'اصل سند · صفحه '+fa(hit.page||1):'دریافت الگو'}</a>}
              {target && <Link className="font-bold hover:underline" href={target}>باز کردن ابزار</Link>}
              {hit.route?.includes('{id}') && !id && <span>برای باز کردن ابزار یک پروژه از منو انتخاب کنید.</span>}
            </div>
          </article>})}
      </section>}
    </>}
    {data && mode==='browse' && <section className="space-y-4">
      <div className="flex flex-wrap gap-2"><select className={field} aria-label="مرور حوزه" value={group} onChange={e=>{setFilter('');setGroup(+e.target.value);}}>
        <option value="0">همهٔ حوزه‌ها</option>{data.groups.map(g=><option key={g.id} value={g.id}>{g.title}</option>)}</select>
        <input value={filter} onChange={e=>setFilter(e.target.value)} className={field+' flex-auto'} placeholder="جست‌وجو در نام فایل‌ها…" aria-label="نام فایل"/>
        <button onClick={()=>{reset();setMode('find');setQ('');setKind('');}} className={pill+' text-teal-800 bg-white'}>جست‌وجوی متنی در این حوزه</button>
      </div>
      {data.admin && <p className="text-xs text-slate-600">مدیر سامانه می‌تواند یک سند را از نتایج عمومی همهٔ کاربران کنار بگذارد. فایل در آرشیو می‌ماند و هر زمان می‌توان آن را برگرداند.</p>}
      <p className="text-sm text-slate-600">{fa(available.length)} فایل · پیش از استناد، ویرایش و تاریخ ابلاغ را با مرجع پروژه کنترل کنید. فایل pending.csv فهرست مدارک تکمیلی است.</p>
      <div className="rounded-xl border bg-white border-slate-200 divide-y divide-slate-100">{available.map(([k,n])=>{
        const src=sources.find(s=>s.id===k);
        const hidden=data.disabled.includes(k);
        return <div key={k} className="flex flex-wrap items-center gap-2 pe-3">
          <a className="flex flex-1 min-w-0 basis-56 items-center gap-3 p-3 hover:bg-slate-50" href={url(k)} target={src?'_blank':undefined} rel="noreferrer">
          <FileText size={18} className="shrink-0 text-teal-700"/><div className="min-w-0"><bdi className="font-bold break-words">{label(k,n)}</bdi>
          {src?<div className="text-xs text-slate-500">{hidden && <strong className="text-amber-900">فقط آرشیو · </strong>}{fa(src.pages)} صفحه · {fa(src.ocr)} اسکن · {fa(src.excluded)} صفحهٔ کم‌متن یا کم‌کیفیت کنار گذاشته شد</div>:
            <div className="text-sm text-slate-500">{data.groups.find(g=>n.startsWith(g.folder+'/'))?.title || 'فهرست کل'} · <bdi>{n.split('/').pop()}</bdi></div>}</div>
          <Download size={17} className="shrink-0 ms-auto text-teal-700"/></a>
          {src && data.admin && <button type="button" className={pill+' text-teal-800 text-xs'} disabled={updating} onClick={()=>void toggle(k,hidden)}>{hidden?'افزودن به جست‌وجو':'کنار گذاشتن از جست‌وجو'}</button>}
        </div>})}</div>
    </section>}
  </div>;
}