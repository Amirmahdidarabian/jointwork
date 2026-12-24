(function(root){
 'use strict';
 const $=id=>document.getElementById('rag-'+id),nf=n=>Number(n||0).toLocaleString('fa-IR');
 const titles={task:'فعالیت و نقطهٔ عطف',group:'فاز و گروه',person:'جایگاه افراد',project:'پروژه',deliverable:'تحویل',risk:'ریسک و مانع',delay:'انحراف',change:'تغییر',decision:'تأیید و تصمیم',scenario:'سناریو',baseline:'مبنا',knowledge:'قواعد گانت'};
 let getPayload,retry,local,notify,poll,last=null,active=null;
 const make=(tag,text)=>{let e=document.createElement(tag);e.textContent=text;return e};
 function label(v){
  const x=v?.vector;
  if(!v?.ready)return 'RAG · همگام نشده';
  if(x?.state==='ready')return 'RAG · ترکیبی · '+nf(x.indexed)+' بردار';
  if(['building','queued'].includes(x?.state))return 'RAG · ساخت بردار '+nf(x.indexed)+' از '+nf(x.total);
  return 'RAG · فقط متنی · '+nf(v.records)+' رکورد';
 }
 async function post(url,body,timeout=30000){
  const r=await fetch(window.JWGanttHost?window.JWGanttHost.url(url):'/api/rag/'+url,{method:'POST',headers:{'Content-Type':'application/json','X-Jointwork-Local':'1'},body:JSON.stringify({...body,action:url}),signal:AbortSignal.timeout(timeout)});
  const data=await r.json();if(!r.ok)throw Error(data.error||'خطای سرویس محلی');return data
 }
 function changed(payload){
  active=payload;last=null;clearTimeout(poll);
  $('results').replaceChildren();$('summary').textContent='';$('error').textContent='';
  $('status').textContent='در حال همگام‌سازی…';$('counts').replaceChildren();$('progress').hidden=true;
  const owner=$('owner'),value=owner.value;owner.replaceChildren(new Option('همه مسئولان',''));
  const all=[...new Set(payload.snapshot.records.filter(r=>r.type==='task'&&r.data.owner).map(r=>r.data.owner))].sort((a,b)=>a.localeCompare(b,'fa'));
  for(const name of all)owner.add(new Option(name,name));if(all.includes(value))owner.value=value;
  $('project').textContent=payload.snapshot.meta.project+(payload.snapshot.meta.scenario?' · سناریوی آزمایشی':' · برنامه اصلی');
 }
 function update(data){
  if(data?.ready&&data.revision!==active?.revision)return;
  last=data;clearTimeout(poll);
  const x=data?.vector||{},building=['building','queued'].includes(x.state);
  $('status').textContent=label(data);$('open').textContent=label(data);
  $('progress').hidden=!building;
  if(building){$('progress').max=Math.max(1,x.total);$('progress').value=x.indexed}
  $('error').textContent=data?.stale?'نسخه جدیدتری در برگه دیگر ثبت شده است. صفحه را بازخوانی کنید.':x.state==='unavailable'?'برای فعال‌سازی Qdrant فایل Setup-RAG.cmd را اجرا کنید. '+(x.error||''):x.state==='error'?'اتصال Ollama و نصب bge-m3 را بررسی و دوباره همگام کنید. '+x.error:!data?.ready?'همگام‌سازی انجام نشد. سرور محلی را بررسی کنید.':'';
  $('details').textContent=x.state==='ready'?'Qdrant Local · BGE-M3 · '+nf(x.dimension)+' بُعد · '+nf(x.reused)+' بردار قبلی · '+nf(x.embedded)+' بردار جدید':building?'تا پایان نمایه‌سازی، جست‌وجوی متنی در دسترس است.':'';
  $('counts').replaceChildren(...Object.entries(data?.kinds||{}).map(([k,n])=>make('span',(titles[k]||k)+' '+nf(n))));
  if(building){
   const current=active;
   poll=setTimeout(async()=>{try{const result=await post('status',{scope:current.scope});if(active===current){if(result.revision>current.revision)notify({stale:true});else notify(result)}}catch{if(active===current)notify(null)}},1500)
  }
 }
 function bind(payload,again,on,callback){
  getPayload=payload;retry=again;local=on;notify=callback;
  for(const [k,v] of Object.entries(titles))$('kind').add(new Option(v,k));
  $('open').onclick=()=>{$('dialog').showModal();if(local){getPayload();if(last)update(last)}};
  $('close').onclick=()=>$('dialog').close();
  $('retry').onclick=()=>{if(local){$('error').textContent='';$('status').textContent='در حال بررسی…';retry()}};
  if(!local){$('status').textContent='برای بازیابی، نسخه محلی را با Start-Gantt-V14.cmd اجرا کنید.';$('retry').disabled=$('go').disabled=true}
  $('form').onsubmit=async e=>{
   e.preventDefault();if(!local||!$('question').value.trim())return;
   const source=getPayload(),filters={};
   if($('kind').value)filters.kind=$('kind').value;
   if($('owner').value)filters.owner=$('owner').value;
   if($('critical').checked)filters.critical=true;
   $('go').disabled=true;$('summary').textContent='در حال جست‌وجو…';$('results').replaceChildren();
   try{
    const {context:c,status}=await post('search',{rag:source,question:$('question').value.trim(),filters},125000);
    if(source!==active)return;
    notify(status);
    const all=[...c.tasks,...c.roster_positions,...c.evidence_records],r=c.retrieval;
    $('summary').textContent=(r.mode==='hybrid'?'بازیابی ترکیبی':'بازیابی متنی')+' · '+nf(c.source_refs.length)+' نتیجه از '+nf(r.eligible)+' رکورد مجاز'+(c.source_refs.length?'':' · مدرک مرتبط پیدا نشد');
    for(const ref of c.source_refs){
     let item=make('details',''),head=make('summary',ref.name),meta=make('small',ref.key+'  |  BM25 #'+(ref.lexical_rank??'—')+'  |  Vector #'+(ref.vector_rank??'—')+'  |  Cosine '+(ref.cosine??'—')+'  |  RRF '+ref.rrf);
     meta.dir='ltr';item.append(head,meta,make('pre',JSON.stringify(all.find(d=>d.source_key===ref.key),null,2)));$('results').append(item)
    }
   }catch(e){if(source===active)$('summary').textContent='جست‌وجو انجام نشد. '+e.message}finally{$('go').disabled=false}
  }
 }
 root.JWRagUI={bind,changed,update,label};
})(globalThis);
