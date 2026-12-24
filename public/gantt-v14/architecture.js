/* Local, in-memory execution inspector. It observes the existing flow, never executes a mutation. */
(function(root){
 'use strict';
 const nodes=[
  {id:'input',label:'درخواست کاربر',en:'Chat input',glyph:'↵',type:'entry',x:30,y:46,desc:'متن دقیق پیام و پروژهٔ فعال.'},
  {id:'data',label:'پایگاه اطلاعات پروژه',en:'Project / People / Store',glyph:'▤',type:'data',x:30,y:225,desc:'دادهٔ جاری گانت، بانک افراد و برنامهٔ مبنا از Jointwork؛ وضعیت و تعداد ردیف‌های واقعی که برای تحلیل خوانده شده‌اند.'},
  {id:'browser',label:'تفسیر و مسیریابی',en:'Browser router',glyph:'⇄',type:'logic',x:230,y:46,desc:'تشخیص محلی سؤال، قالب پاسخ، بازپخش درخواست قبلی و تصمیم استفاده از موتور گانت یا سرور.'},
  {id:'api',label:'سرویس محلی',en:'Jointwork / API',glyph:'{ }',type:'logic',x:430,y:46,desc:'درخواست واقعی به سرور روی همین رایانه؛ تا دریافت پاسخ، این نود در حال اجراست.'},
  {id:'rag',label:'بازیابی اطلاعات',en:'Project retrieval + RAG',glyph:'▤',type:'data',x:630,y:46,desc:'رتبهٔ متنی و برداری، شواهد، شناسه و امتیاز شباهت رکوردها. ورودی همگام‌سازی به‌صورت خلاصه است.'},
  {id:'laya',label:'طبقه‌بندی نیت',en:'Intent rules',glyph:'I',type:'model',x:830,y:46,desc:'مسیریابی درخواست با قواعد موتور و انتخاب مدل مجاز.'},
  {id:'router',label:'انتخاب مسیر مدل',en:'Server router',glyph:'↳',type:'logic',x:830,y:225,desc:'انتخاب پاسخ قاعده‌محور، فراخوانی Gemini یا Ollama بر اساس نیت و اطلاعات موجود.'},
  {id:'ollama',label:'مدل مولد',en:'Ollama / Gemini',glyph:'AI',type:'model',x:630,y:225,desc:'درخواست ساختاریافته به مدل انتخاب‌شده و فرمان JSON برگشتی.'},
  {id:'validate',label:'اعتبارسنجی فرمان',en:'JSON validation',glyph:'✓',type:'logic',x:430,y:225,desc:'تفسیر خروجی ساختاریافته و ثبت خطای JSON یا فرمان نامعتبر. پاسخ متنی مسیر جداگانه دارد.'},
  {id:'command',label:'خروجی سرور',en:'API response',glyph:'→',type:'logic',x:230,y:225,desc:'فرمان نهایی که سرور به مرورگر برمی‌گرداند؛ شامل منبع و ارجاع‌های بازیابی.'},
  {id:'engine',label:'محاسبات گانت',en:'Schedule engine',glyph:'▥',type:'data',x:230,y:405,desc:'گزارش عددی از برنامهٔ جاری یا محاسبهٔ پیش‌نمایش تغییر و اثر آن؛ بدون حدس مدل.'},
  {id:'approval',label:'تأیید کاربر',en:'Approval gate',glyph:'✓',type:'gate',x:630,y:405,desc:'درخواست تغییر تنها با دکمهٔ تأیید در گفتگو اعمال می‌شود. در این نما هیچ فرمانی خودکار اجرا نمی‌شود.'},
  {id:'response',label:'پاسخ نهایی',en:'Chat output',glyph:'≡',type:'entry',x:830,y:405,desc:'متن یا نتیجهٔ واقعی که به کاربر نمایش داده شده؛ وضعیت انتظار، خطا یا تکمیل.'}
 ];
 const links=[['input','data'],['data','browser'],['input','browser'],['browser','api'],['api','rag'],['rag','laya'],['laya','router'],['rag','router'],['api','router'],['router','ollama'],['ollama','validate'],['validate','command'],['ollama','command'],['router','command'],['browser','engine'],['browser','response'],['command','engine'],['command','response'],['engine','approval'],['engine','response'],['approval','response']];
 const el=(tag,cls,text)=>{let e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=String(text);return e};
 const fmt=x=>new Intl.NumberFormat('fa-IR',{maximumFractionDigits:1}).format(x);
 const labels={ok:'موفق',running:'در حال اجرا',skipped:'رد شده',error:'خطا',waiting:'منتظر تأیید',cancelled:'لغو شده',done:'تکمیل',idle:'اجرا نشده'};
 const maxValue=180000;
 let runs=[],selectedRun=null,selectedNode='response',selectedEvent=0,tab='output',serial=0,runner=null,openChat=null,connection=null,sync=null,enabled=true,visible=false,zoom=1,positions={},drag=null,ui=null;
 function val(value){
  if(value===undefined)return null;
  try{const raw=JSON.stringify(value);if(raw.length>maxValue)return {truncated:true,characters:raw.length,preview:raw.slice(0,maxValue)};return JSON.parse(raw)}
  catch{return {unavailable:true}}
 }
 function safe(fn){try{return fn()}catch{return null}}
 function begin(message,project){
  if(!enabled)return null;
  const r={id:'run-'+Date.now()+'-'+(++serial),message,project,started:new Date().toISOString(),startedAt:performance.now(),status:'running',steps:[]};
  runs.unshift(r);while(runs.length>12)runs.pop();selectedRun=r.id;selectedEvent=-1;
  add(r,'input','پیام گفتگو',{project}, {message});
  return r;
 }
 function add(r,node,label,input,output,meta={}){
  if(!r||!runs.includes(r)||r.steps.length>=46)return null;
  const s={node,label,input:val(input),output:val(output),status:meta.status||'ok',ms:Number.isFinite(meta.ms)?meta.ms:null};
  r.steps.push(s);if(visible)safe(render);return s;
 }
 function start(r,node,label,input){let s=add(r,node,label,input,null,{status:'running'});return s?{r,s,time:performance.now()}:null}
 function end(t,output,status='ok'){if(!t)return;t.s.output=val(output);t.s.status=status;t.s.ms=Math.round((performance.now()-t.time)*10)/10;if(visible)safe(render)}
 function ingest(r,steps){if(!r||!Array.isArray(steps))return;for(const s of steps.slice(0,40)){if(!nodes.some(n=>n.id===s.node))continue;add(r,s.node,s.label,s.input,s.output,s)}}
 function finish(r,status='done'){if(!r)return;r.status=status;r.durationMs=Math.round(performance.now()-r.startedAt);if(visible)safe(render)}
 function setConnection(service,model){connection=service?{laya:service.laya,ollama:service.ollama,selected:model}:null;if(visible)safe(render)}
 function setSync(info){sync=val(info);if(visible)safe(render)}
 function bind(f,chat){runner=f;openChat=chat}
 function current(){return runs.find(r=>r.id===selectedRun)||runs[0]||null}
 function nodeState(n,r){let steps=r?.steps.filter(s=>s.node===n.id)||[];let last=steps.at(-1),status=last?.status||'idle';return {steps,last,status}}
 function selectNode(id){selectedNode=id;selectedEvent=-1;tab='output';render()}
 function section(rootEl,head,body){let s=el('section','flow-inspect-section');s.append(el('h3','',head),body);rootEl.append(s)}
 function format(value){if(value==null)return '—';try{return typeof value==='string'?value:JSON.stringify(value,null,2)}catch{return '—'}}
 function showCode(value){const pre=el('pre','flow-code',format(value));pre.tabIndex=0;return pre}
 function renderInspector(r){
  const n=nodes.find(x=>x.id===selectedNode)||nodes[0],state=nodeState(n,r),panel=ui.inspector;panel.replaceChildren();
  let h=el('div','flow-inspect-heading'),g=el('span','flow-glyph '+n.type,n.glyph),title=el('div');title.append(el('strong','',n.label),el('small','',n.en));h.append(g,title);panel.append(h,el('p','flow-desc',n.desc));
  let status=el('div','flow-inspect-status');status.append(el('span','flow-state '+state.status,labels[state.status]||state.status));
  if(state.steps.length)status.append(el('span','',fmt(state.steps.length)+' مرحله'));
  panel.append(status);
  if(!state.steps.length){
   if(selectedNode==='rag'&&sync){section(panel,'آخرین همگام‌سازی خودکار',showCode(sync))}
   else if(selectedNode==='ollama'||selectedNode==='laya'){section(panel,'وضعیت اتصال',showCode(connection?.[selectedNode]||{state:'not_connected'}))}
   panel.append(el('div','flow-empty-node',r?'این نود در اجرای انتخاب‌شده فراخوانی نشده است.':'برای مشاهدهٔ داده واقعی، یک سؤال اجرا کن.'));
   return;
  }
  let i=selectedEvent<0?state.steps.length-1:Math.min(selectedEvent,state.steps.length-1),s=state.steps[i];
  const list=el('select','flow-event-select');list.setAttribute('aria-label','مرحلهٔ اجرای نود');
  state.steps.forEach((v,j)=>{const o=el('option','',fmt(j+1)+' · '+v.label);o.value=String(j);o.selected=j===i;list.append(o)});
  list.onchange=()=>{selectedEvent=+list.value;renderInspector(current())};panel.append(list);
  let metric=el('div','flow-metrics');metric.append(el('span','flow-state '+s.status,labels[s.status]||s.status),el('span','',s.ms==null?'زمان ثبت نشده':fmt(s.ms)+' ms'));panel.append(metric);
  let controls=el('div','flow-tabs');for(let [k,label] of [['input','ورودی'],['output','خروجی']]){let b=el('button',tab===k?'active':'',label);b.type='button';b.onclick=()=>{tab=k;renderInspector(current())};b.setAttribute('aria-pressed',String(tab===k));controls.append(b)}
  let copy=el('button','flow-copy','کپی JSON');copy.type='button';copy.onclick=async()=>{try{await navigator.clipboard.writeText(format(s[tab]));copy.textContent='کپی شد'}catch{copy.textContent='کپی دستی از متن'}};controls.append(copy);
  panel.append(controls,showCode(s[tab]));
  if(s[tab]?.truncated)panel.append(el('small','flow-muted','حجم داده از سقف نمایش بیشتر است؛ پیش‌نمایش محدود شده.'));
 }
 function path(a,b,from,to){
  // Default-layout bypasses avoid traversing inactive cards.
  const key=from+'>'+to, defaults=nodes.every(n=>positions[n.id].x===n.x&&positions[n.id].y===n.y);
  if(defaults){
   const bypass={
    'browser>engine':'M230 90 C200 90 207 115 207 146 L207 449 L230 449',
    'engine>response':'M314 493 C314 512 334 509 356 509 L914 509 L914 493',
    'browser>response':'M314 134 C314 170 1009 155 1009 183 L1009 449 L998 449',
    'command>response':'M314 313 C314 353 914 356 914 405',
    'rag>router':'M714 134 C714 181 914 166 914 225',
    'api>router':'M514 134 C514 175 880 155 880 225',
    'router>command':'M914 313 C914 336 314 336 314 313',
    'ollama>command':'M714 313 C714 338 314 338 314 313'
   };
   if(bypass[key])return bypass[key];
  }
  const w=168,h=88,ax=a.x+w/2,ay=a.y+h/2,bx=b.x+w/2,by=b.y+h/2;
  let sx,sy,ex,ey,c1x,c1y,c2x,c2y;
  if(Math.abs(bx-ax)>=Math.abs(by-ay)){
   let d=bx>=ax?1:-1;sx=ax+d*w/2;sy=ay;ex=bx-d*w/2;ey=by;let k=Math.max(26,Math.abs(ex-sx)*.48);c1x=sx+d*k;c1y=sy;c2x=ex-d*k;c2y=ey;
  }else{let d=by>=ay?1:-1;sx=ax;sy=ay+d*h/2;ex=bx;ey=by-d*h/2;let k=Math.max(28,Math.abs(ey-sy)*.45);c1x=sx;c1y=sy+d*k;c2x=ex;c2y=ey-d*k}
  return 'M'+sx+' '+sy+' C'+c1x+' '+c1y+' '+c2x+' '+c2y+' '+ex+' '+ey;
 }
 function drawEdges(r){
  let seq=(r?.steps||[]).filter(s=>s.status!=='skipped').map(s=>s.node),used=new Set();
  for(let i=1;i<seq.length;i++)if(seq[i]!==seq[i-1])used.add(seq[i-1]+'>'+seq[i]);
  let pairs=[...links];for(let pair of used){let a=pair.split('>');if(!pairs.some(b=>a[0]===b[0]&&a[1]===b[1]))pairs.push(a)}
  ui.lines.innerHTML='<defs><marker id="flow-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0 0L10 5L0 10Z" fill="#a5b1bd"/></marker><marker id="flow-arrow-active" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0 0L10 5L0 10Z" fill="#088f75"/></marker></defs>';
  for(const [a,b] of pairs.sort((a,b)=>Number(used.has(a.join('>')))-Number(used.has(b.join('>'))))){
   if(!positions[a]||!positions[b])continue;
   const e=document.createElementNS('http://www.w3.org/2000/svg','path'),active=used.has(a+'>'+b);
   e.setAttribute('d',path(positions[a],positions[b],a,b));e.setAttribute('class','flow-link'+(active?' live':''));e.setAttribute('marker-end','url(#flow-arrow'+(active?'-active':'')+')');ui.lines.append(e)
  }
 }
 function updateScale(){if(!ui)return;ui.stage.style.transform='scale('+zoom+')';ui.surface.style.width=Math.max(ui.viewport.clientWidth,1030*zoom)+'px';ui.surface.style.height=Math.max(ui.viewport.clientHeight,520*zoom)+'px';ui.zoom.textContent=Math.round(zoom*100)+'٪'}
 function fit(){if(!ui||!ui.viewport.clientWidth)return;zoom=Math.min(1.15,Math.max(.5,Math.min((ui.viewport.clientWidth-12)/1030,(ui.viewport.clientHeight-12)/520)));updateScale();ui.viewport.scrollTop=ui.viewport.scrollLeft=0}
 function render(){
  if(!ui||!visible)return;
  const r=current();ui.runSelect.replaceChildren(el('option','','اجرایی ثبت نشده'));
  if(runs.length){ui.runSelect.replaceChildren(...runs.map(x=>{let o=el('option','',new Date(x.started).toLocaleTimeString('fa-IR',{hour:'2-digit',minute:'2-digit',second:'2-digit'})+' · '+x.message.slice(0,45));o.value=x.id;o.selected=x.id===r?.id;return o}))}
  ui.runInfo.textContent=r?(labels[r.status]||r.status)+(r.durationMs!=null?' · '+fmt(r.durationMs)+' ms':'')+' · '+fmt(r.steps.length)+' مرحله':'هنوز اجرایی ثبت نشده';
  ui.runInfo.className='flow-run-status '+(r?.status||'idle');
  ui.llm.textContent='مدل: '+(connection?.ollama?.connected?connection.selected||'متصل':'بدون اتصال');
  ui.laya.textContent='مسیریابی: '+({ready:'فعال',installed:'نصب‌شده',missing:'نصب نیست',error:'خطا',loading:'در حال بارگذاری'}[connection?.laya?.state]||'بدون اتصال');
  ui.runButton.disabled=!!runs.some(x=>x.status==='running');
  ui.exportButton.disabled=!r;ui.clearButton.disabled=!runs.length||runs.some(x=>x.status==='running');
  for(const n of nodes){let b=ui.cards[n.id],s=nodeState(n,r);b.dataset.state=s.status;b.classList.toggle('selected',n.id===selectedNode);b.style.left=positions[n.id].x+'px';b.style.top=positions[n.id].y+'px';b.querySelector('.flow-node-status').textContent=s.steps.length?(labels[s.status]||s.status)+(s.steps.length>1?' · '+fmt(s.steps.length):''):'اجرا نشده';b.setAttribute('aria-pressed',String(n.id===selectedNode))}
  drawEdges(r);renderInspector(r);
 }
 function exportRun(){let r=current();if(!r)return;let blob=new Blob([JSON.stringify({version:1,execution:r},null,2)],{type:'application/json'}),a=el('a');a.href=URL.createObjectURL(blob);a.download='jointwork-flow-'+r.id+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)}
 function init(){
  const shell=document.querySelector('#architecture-page');if(!shell)return;
  ui={viewport:shell.querySelector('#flow-viewport'),surface:shell.querySelector('#flow-surface'),stage:shell.querySelector('#flow-stage'),lines:shell.querySelector('#flow-lines'),inspector:shell.querySelector('#flow-inspector'),runSelect:shell.querySelector('#flow-runs'),runInfo:shell.querySelector('#flow-run-info'),llm:shell.querySelector('#flow-ollama-state'),laya:shell.querySelector('#flow-laya-state'),runButton:shell.querySelector('#flow-run'),exportButton:shell.querySelector('#flow-export'),clearButton:shell.querySelector('#flow-clear'),zoom:shell.querySelector('#flow-zoom'),cards:{}};
  for(let n of nodes){
   positions[n.id]={x:n.x,y:n.y};
   let card=el('button','flow-node '+n.type);card.type='button';card.dataset.node=n.id;card.setAttribute('aria-label',n.label+' '+n.en);
   let body=el('span','flow-node-body'),title=el('span','flow-node-title');title.append(el('strong','',n.label),el('small','',n.en));body.append(el('span','flow-glyph '+n.type,n.glyph),title);card.append(body,el('span','flow-node-status','اجرا نشده'));ui.stage.append(card);ui.cards[n.id]=card;
   card.onclick=()=>{if(!drag?.moved)selectNode(n.id)};
   card.addEventListener('pointerdown',e=>{if(e.button!==0)return;drag={id:n.id,x:e.clientX,y:e.clientY,old:{...positions[n.id]},moved:false};card.setPointerCapture(e.pointerId)});
   card.addEventListener('pointermove',e=>{if(drag?.id!==n.id)return;let dx=(e.clientX-drag.x)/zoom,dy=(e.clientY-drag.y)/zoom;if(Math.hypot(dx,dy)>4)drag.moved=true;if(!drag.moved)return;positions[n.id]={x:Math.min(850,Math.max(4,drag.old.x+dx)),y:Math.min(428,Math.max(4,drag.old.y+dy))};card.style.left=positions[n.id].x+'px';card.style.top=positions[n.id].y+'px';drawEdges(current())});
   card.addEventListener('pointerup',()=>{if(drag?.moved){setTimeout(()=>drag=null,80)}else drag=null});
   card.addEventListener('pointercancel',()=>drag=null);
  }
  ui.runSelect.onchange=()=>{selectedRun=ui.runSelect.value;selectedEvent=-1;render()};
  shell.querySelector('#flow-fit').onclick=fit;shell.querySelector('#flow-plus').onclick=()=>{zoom=Math.min(1.8,zoom+.15);updateScale()};shell.querySelector('#flow-minus').onclick=()=>{zoom=Math.max(.5,zoom-.15);updateScale()};
  shell.querySelector('#flow-reset-layout').onclick=()=>{for(const n of nodes)positions[n.id]={x:n.x,y:n.y};render();fit()};
  ui.exportButton.onclick=exportRun;
  ui.clearButton.onclick=()=>{if(runs.some(r=>r.status==='running'))return;runs=[];selectedRun=null;selectedEvent=-1;render()};
  shell.querySelector('#flow-capture').onchange=e=>{enabled=e.target.checked};
  shell.querySelector('#flow-chat-link').onclick=()=>openChat?.();
  shell.querySelector('#flow-question-form').onsubmit=e=>{e.preventDefault();const q=shell.querySelector('#flow-question'),text=q.value.trim();if(!text||!runner)return;if(!enabled){enabled=true;shell.querySelector('#flow-capture').checked=true}if(runner(text)!==false)q.value='';};
  ui.viewport.addEventListener('wheel',e=>{if(!e.altKey)return;e.preventDefault();zoom=Math.max(.5,Math.min(1.8,zoom+(e.deltaY<0?.08:-.08)));updateScale()},{passive:false});
  window.addEventListener('resize',()=>{if(visible)updateScale()});
 }
 function show(on){visible=on;if(on){if(!ui)init();render();requestAnimationFrame(fit)}}
 root.JWFlow={begin,add,start,end,ingest,finish,bind,show,setConnection,setSync,enabled:()=>enabled};
})(globalThis);
