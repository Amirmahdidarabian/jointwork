'use strict';
(async function connect(){
 const projectId=new URLSearchParams(location.search).get('projectId');
 const url=action=>'/api/gantt-v14?projectId='+encodeURIComponent(projectId||'')+(action==='status'?'&action=status':'');
 const status=document.createElement('div');
 status.setAttribute('role','status');
 status.style.cssText='padding:24px;text-align:center';
 status.textContent='در حال دریافت برنامهٔ پروژه…';
 document.querySelector('#app').hidden=true;
 document.body.prepend(status);
 const fail=message=>{
  const box=document.createElement('div');
  box.style.cssText='padding:30px;text-align:center;font-size:16px';
  box.textContent=message;
  const retry=document.createElement('button');
  retry.textContent='تلاش دوباره';
  retry.className='primary';
  retry.onclick=()=>location.reload();
  box.setAttribute('role','alert');
  box.append(document.createElement('br'),retry);
  document.body.replaceChildren(box);
 };
 const loadScript=async file=>{
  for(let attempt=0;attempt<2;attempt++){
   const script=document.createElement('script');
   script.src=file+'?v=boot2'+(attempt?'&retry='+Date.now():'');
   const loaded=await new Promise(resolve=>{
    script.onload=()=>resolve(true);
    script.onerror=()=>resolve(false);
    document.body.appendChild(script);
   });
   if(loaded)return;
   script.remove();
  }
  throw Error('دریافت فایل گانت ناموفق بود · '+file);
 };
 try{
  if(!projectId)throw Error('پروژه را از داخل Jointwork انتخاب کنید.');
  const container=window.frameElement;
  if(!container?.ganttRequest)throw Error('برای نمایش گانت، آن را از داخل صفحهٔ پروژه باز کنید.');
  const request=(action,options)=>container.ganttRequest(action,options);
     const files=['icons.js', 'engine.js', 'roster-data.js', 'roster-core.js', 'assistant-core.js', 'timeline-core.js', 'architecture.js', 'rag-ui.js'];
  // Fetch in parallel while the project loads. Execution still follows dependency order.
  for(const file of [...files,'app.js']){
   const hint=document.createElement('link');
   hint.rel='preload';
   hint.as='script';
   hint.href=file+'?v=boot2';
   document.head.appendChild(hint);
  }
  const response=await request('load',{credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout?.(45000)});
  if(!response.headers.get('content-type')?.includes('application/json'))throw Error('پاسخ نامعتبر از سرور گانت · HTTP '+response.status);
  const initial=await response.json();
  if(!response.ok)throw Error(initial.error||'خواندن گانت ممکن نشد.');
  if(!Array.isArray(initial?.plan?.tasks))throw Error('ساختار برنامهٔ پروژه نامعتبر است.');
  status.textContent='در حال آماده‌سازی نمودار…';
  let revision=initial.revision;
  window.JWGanttHost={initial,url,request,get revision(){return revision},commit(plan,title){
   if(!initial.editable)throw Error('این برنامه برای شما فقط قابل مشاهده است.');
   // Preserve the module’s synchronous validation/confirmation sequence. Only explicit saves call this endpoint.
   const xhr=container.ganttSave(JSON.stringify({action:'commit',revision,plan,title}));
   let data;
   try{data=JSON.parse(xhr.responseText);}catch{throw Error('پاسخ سرور نامعتبر است.');}
   if(xhr.status!==200)throw Error(data.error||'ثبت برنامه انجام نشد.');
   revision=data.revision;
   window.parent.postMessage({type:'jointwork-gantt-saved',projectId},location.origin);
   return data.plan;
  }};
  for(const id of ['switch-sample','people-sample','people-add']){
   const element=document.getElementById(id);
   if(element)element.style.display='none';
  }
  if(!initial.editable){
   const el=document.createElement('div');el.textContent='حالت مشاهده؛ ثبت تغییر به مجوز مدیریت و تأیید برنامه نیاز دارد.';
   el.className='viewer-note';document.querySelector('header').after(el);
  }
  let failure='';
  const capture=event=>{failure=event.message+' · '+event.filename.split('/').pop()+' · '+event.lineno};
  window.addEventListener('error',capture);
  try{
   for(const file of files){
    await loadScript(file);
    if(failure)throw Error(failure);
   }
   status.remove();
   document.querySelector('#app').hidden=false;
   await loadScript('app.js');
   if(!document.querySelector('#body .newrow'))throw Error(failure||'رسم ردیف‌های گانت متوقف شد.');
  }finally{
   window.removeEventListener('error',capture);
  }
 }catch(e){fail(e.name==='TimeoutError'?'زمان دریافت برنامه تمام شد.':e.message||'اتصال به Jointwork برقرار نشد.');}
})();
