'use strict';
(async function connect(){
 const projectId=new URLSearchParams(location.search).get('projectId');
 const url=action=>'/api/gantt-v14?projectId='+encodeURIComponent(projectId||'')+(action==='status'?'&action=status':'');
 const fail=message=>{
  const box=document.createElement('div');
  box.style.cssText='padding:30px;text-align:center;font-size:16px';
  box.textContent=message;
  document.body.replaceChildren(box);
 };
 try{
  if(!projectId)throw Error('پروژه را از داخل Jointwork انتخاب کنید.');
  const container=window.frameElement;
  if(!container?.ganttRequest)throw Error('???? ?? ?? ????? ????? ??? ????.');
  const request=(action,options)=>container.ganttRequest(action,options);
  const response=await request('load',{credentials:'same-origin',cache:'no-store'});
  const initial=await response.json();
  if(!response.ok)throw Error(initial.error||'خواندن گانت ممکن نشد.');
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
   el.style.cssText='padding:8px;color:#0f766e;text-align:center';document.body.prepend(el);
  }
  const script=document.createElement('script');script.src='app.js?v=14.1-session2';document.body.appendChild(script);
 }catch(e){fail(e.message||'اتصال به Jointwork برقرار نشد.');}
})();
