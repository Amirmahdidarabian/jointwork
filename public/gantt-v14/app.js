'use strict';
const $=s=>document.querySelector(s), $$=s=>Array.from(document.querySelectorAll(s)),clone=a=>JSON.parse(JSON.stringify(a)),esc=s=>String(s??'').replace(/[<>"&']/g,x=>'&#'+x.charCodeAt(0)+';')
function ic(k,n=18){return '<svg aria-hidden="true" width="'+n+'" height="'+n+'" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" fill="none">'+(icons[k]||[]).map(([tag,attrs])=>'<'+tag+' '+Object.entries(attrs).map(([key,v])=>key+'="'+v+'"').join(' ')+'/>').join('')+'</svg>'}
const act=(a,label='',icon='',extra='')=>'<button type="button" data-act="'+a+'" '+extra+'>'+(icon?ic(icon):'')+label+'</button>'
for(let e of $$('[data-i]')){e.insertAdjacentHTML('afterbegin',ic(e.dataset.i));if(e.title)e.setAttribute('aria-label',e.title)}
const palette=[
['#10977f','#59cdb3','#bcefe2','#103e37'],['#397ace','#85b6fa','#c9e0ff','#183f74'],['#8758d5','#b49aee','#e2d6ff','#452780'],['#db8239','#ffb56f','#ffe0bc','#783d11'],['#db5972','#f490a2','#ffd2db','#782238'],['#218caa','#68c9df','#bceaf7','#184f68'],['#809235','#bbcf62','#e7efb4','#435313']]
const paint=i=>['strong','tone','light','deep'].map((k,j)=>'--'+k+':'+(palette[Number(i)]||palette[0])[j]).join(';')
const today=nowDay(),offset=(day(today)+5)%7
const storageKey='jwGantt.v3',dlg=$('#dialog'),board=$('#board'),pop=$('#pop'),tip=$('#tip'),mobile=()=>innerWidth<=830||board.clientWidth<=720
const stat=t=>t.pc===100?'تکمیل شده':t.pause&&!t.resume?'متوقف':t.pc||t.actual!=null?'در حال اجرا':'شروع نشده'
function uidProject(){return globalThis.crypto?.randomUUID?.()||'jw-'+Date.now()+'-'+Math.random().toString(36).slice(2)}
function withId(obj){
 if(!/^[a-zA-Z0-9_-]{12,48}$/.test(obj.projectId||'')){
  const key='jwRagLegacy11.'+projectMode(obj);let id;
  try{id=localStorage.getItem(key);if(!id){id=uidProject();localStorage.setItem(key,id)}}catch{}
  obj.projectId=id||uidProject()
 }
 return obj
}
function seed(empty=false){
 let start=today-(offset+14)*DAY+480
 let p={projectId:uidProject(),name:empty?'پروژه جدید':'پروژه مسکونی آفتاب',g:false,off:[5],start:empty?today+480:start,open:'08:00',close:'16:00',holidays:[],report:today,target:null,tasks:[],versions:[],log:[],base:{},nextId:1}
 if(empty)return p
 function put(name,parent,duration,owner,progress,color,dep,at,kind){
 let a={id:p.nextId++,name,parent,duration,owner,progress,color,kind:kind||(parent?'task':'group'),deps:dep?[{id:dep,type:'FS',lag:0}]:[]}
 if(at!=null){a.constraint='early';a.at=start+at*DAY}
 p.tasks.push(a)
 }
 put('طراحی و برنامه‌ریزی',0,0,'',0,0)
 put('برداشت و نقشه‌برداری',1,5,'علی کریمی',100)
 put('طراحی معماری',1,8,'سارا احمدی',100,null,2)
 put('تأیید نقشه‌ها',1,4,'رضا نوری',65,null,3)
 put('تجهیز کارگاه',0,0,'',0,1)
 put('آماده‌سازی زمین',5,7,'مهدی رضایی',85,null,null,9)
 put('استقرار تجهیزات',5,6,'نیما مرادی',30,null,6)
 put('تحویل کارگاه',5,0,'علی کریمی',0,null,7,null,'mile')
 put('عملیات فونداسیون',0,0,'',0,2)
 put('گودبرداری',9,7,'مهدی رضایی',0,null,8)
 put('آرماتوربندی',9,9,'نگار عباسی',0,null,10)
 put('بتن‌ریزی پی',9,5,'رضا نوری',0,null,11)
 put('اجرای سازه',0,0,'',0,3)
 put('ساخت اسکلت فلزی',13,11,'نیما مرادی',0,null,null,32)
 put('نصب ستون‌ها و تیرها',13,8,'علی کریمی',0,null,14)
 put('بازرسی و تحویل سازه',13,0,'سارا احمدی',0,null,15,null,'mile')
 p.tasks[14].deps.push({id:12,type:'FS',lag:0})
 p.tasks[9].optimistic=5;p.tasks[9].pessimistic=10;p.tasks[10].optimistic=7;p.tasks[10].pessimistic=12
 p.base=snapshot(p);p.versions.push({date:today,name:'برنامه اولیه',data:p.base})
 return p
}
let storeOK=true
function loadDB(){if(window.JWGanttHost)return window.JWGanttHost.initial.plan;try{let s=localStorage.getItem(storageKey);if(s){let d=JSON.parse(s);schedule(d);return d}}catch{storeOK=false}let fresh=JointworkRoster.sample(seed(true));delete fresh.projectId;return fresh}
let largeStructure='flat',largeLayout='auto',largePanelOpen=false;try{let stored=JSON.parse(localStorage.getItem('jwLargeView4'));if(['flat','hierarchy'].includes(stored?.structure))largeStructure=stored.structure;if(['auto','balanced','chart','list'].includes(stored?.layout))largeLayout=stored.layout}catch{};let workspacePage='gantt',peopleState={page:0,q:'',section:'',unit:'',selected:null};
let chatPreview=null;
let db=withId(loadDB()),scenario=null,p=db,calc,undo=[],redo=[],folded=initialFold(db),filter={},query='',zoom=0,shift=0,scaleW=0,gridStart=0,railW=0,rowsNow=[],drag=null
let opts={deps:true,base:false,float:false,critical:false,holiday:true,columns:['owner','duration'],compact:true,label:'percent',near:2,report:false,deadline:true}
try{let x=JSON.parse(localStorage.getItem('jwOpts3'));if(x)opts={...opts,...x};opts.compact=localStorage.getItem('jwDensity')!=='comfortable'}catch{}
function setPage(page){
 if(!['gantt','people','architecture'].includes(page))return;
 if(dlg.open)closeModal();
 workspacePage=page;document.body.classList.toggle('people-view',page==='people');document.body.classList.toggle('architecture-view',page==='architecture');
 $('#gantt-page').hidden=page!=='gantt';$('#people-page').hidden=page!=='people';$('#architecture-page').hidden=page!=='architecture';
 for(let [id,val] of [['#nav-gantt','gantt'],['#nav-people','people'],['#nav-architecture','architecture']]){let b=$(id),on=page===val;b.classList.toggle('selected',on);if(on)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current')}
 window.JWFlow.show(page==='architecture');updateWorkspaceHeader();if(page==='gantt'){render();board.scrollTop=0}else if(page==='people')renderPeople();
}
function resetLarge(){filter={};query='';$('#large-search').value='';$('#search').value=''}
function archiveSlot(mode){return 'jwProjectSlot.v1.'+mode}
function projectMode(q=db){return q.sampleType==='roster'?'roster':'small'}
function switchSample(want,confirm=true){
 if(window.JWGanttHost)return toast('پروژهٔ واقعی از منوی اصلی Jointwork انتخاب می‌شود.');
 if(projectMode()===want){setPage('gantt');return}
 if(scenario){toast('ابتدا از سناریو خارج شوید یا آن را اعمال کنید.');return}
 const doSwitch=()=>{
  let next;
  try{
   const disk=JSON.parse(localStorage.getItem(storageKey)||'null');
   if(storeOK&&(disk?.rev??null)!==headToken)throw Error('نسخه در برگهٔ دیگری تغییر کرده است. قبل از جابه‌جایی صفحه را بازخوانی کنید.');
   let saved=localStorage.getItem(archiveSlot(want));
   next=saved?JSON.parse(saved):want==='roster'?JointworkRoster.sample(seed(true)):seed();
   withId(next);schedule(next);let backup=JSON.stringify(db);
   localStorage.setItem(archiveSlot(projectMode()),backup);
   next.rev=Date.now();localStorage.setItem(storageKey,JSON.stringify(next));headToken=next.rev;storeOK=true;
  }catch(e){throw Error('جابه‌جایی انجام نشد: '+e.message+'؛ ابتدا پشتیبان JSON بگیرید.')}
  db=p=next;scenario=null;undo=[];redo=[];chatPreview=null;folded=initialFold(p);resetLarge();shift=0;zoom=0;peopleState.page=0;peopleState.selected=null;closeModal();window.dispatchEvent(new Event('jwprojectchange'));setPage('gantt');toast('پروژه باز شد؛ نسخهٔ قبلی جداگانه حفظ شد.');
 };
 if(confirm)modal('جابه‌جایی پروژه',info('پروژه فعلی در ذخیره جداگانه حفظ می‌شود. پروژه '+(want==='roster'?'جامع Jointwork با تاریخ‌ها و مدت‌های نمونه':'کوچک/قبلی')+' باز خواهد شد. هیچ فعالیتی حذف نمی‌شود.'),doSwitch,'باز کردن پروژه');else doSwitch();
}
function selectionOptions(el,values,selected,empty){
 let uniq=[...new Set(values.filter(Boolean))];let current=String(selected||'');let opts=[['',empty],...uniq.map(x=>[x,x])];if(current&&!uniq.includes(current))opts.push([current,current]);
 const signature=JSON.stringify(opts);if(el.dataset.sig!==signature){el.replaceChildren(...opts.map(([v,label])=>{let o=document.createElement('option');o.value=v;o.textContent=label;return o}));el.dataset.sig=signature}el.value=current;
}
function saveLargeView(){try{localStorage.setItem('jwLargeView4',JSON.stringify({structure:largeStructure,layout:largeLayout}))}catch{}}
function isFlat(){return p.tasks.length>60&&largeStructure==='flat'}
function setLargePanel(open,focusSearch=false){
 largePanelOpen=!!open;
 $('#large-panel').hidden=!largePanelOpen;
 $('#large-panel-toggle').setAttribute('aria-expanded',String(largePanelOpen));
 $('#large-panel-chevron').innerHTML=ic(largePanelOpen?'chevron-up':'chevron-down',15);
 if(largePanelOpen&&focusSearch)$('#large-search').focus();
}
function largeControls(on,visible){
 const box=$('#large-tools');box.hidden=!on;
 if(!on)return;
 setLargePanel(largePanelOpen);
 let activeCount=Object.values(filter).filter(Boolean).length+(query?1:0);
 $('#large-filter-count').hidden=!activeCount;$('#large-filter-count').textContent=fa(activeCount);
 $('#large-clear-short').hidden=!activeCount;
 $('#large-flat').setAttribute('aria-pressed',String(largeStructure==='flat'));$('#large-hierarchy').setAttribute('aria-pressed',String(largeStructure==='hierarchy'));$('#large-layout').value=largeLayout;
 let seq=calc.seq,sec=[...new Set(seq.map(t=>t.rosterSection).filter(Boolean))],units=seq.filter(t=>!filter.section||t.rosterSection===filter.section).map(t=>t.rosterUnit||t.discipline);
 selectionOptions($('#large-section'),sec,filter.section,'همه بخش‌ها');
 selectionOptions($('#large-unit'),units,filter.unit,'همه واحدها');
 selectionOptions($('#large-owner'),seq.filter(t=>(!filter.section||t.rosterSection===filter.section)&&(!filter.unit||(t.rosterUnit||t.discipline)===filter.unit)).map(t=>t.owner),filter.owner,'همه مسئولان');
 $('#large-status').value=filter.mode||'';$('#large-search').value=query;
 let roles=new Set(seq.filter(t=>t.positionId).map(t=>t.positionId)),people=new Set(seq.map(t=>t.personId||t.owner).filter(Boolean));
 $('#large-overview').textContent=fa(seq.length)+' فعالیت و نقطه عطف · '+fa(people.size)+' مسئول'+(roles.size?' · '+fa(roles.size)+' جایگاه':'');
 $('#large-data-note').textContent=p.sampleType==='roster'?'برنامه نمونه':'';
 $('#visible-count').textContent=visible.length?fa(visible.length)+' ردیف قابل نمایش':'ردیفی یافت نشد';
}
function initialFold(q){return q.tasks.length>60?new Set(q.tasks.filter(t=>t.kind==='group'&&(t.parent||t.rosterGroup==='position')).map(t=>t.id)):new Set()}
function roleName(t){return t.rosterRole||''}
function updateWorkspaceHeader(){
 let large=p.tasks.length>60;document.body.classList.toggle('large-gantt',large);
 $('#v3-project-guide').hidden=!!window.JWGanttHost||projectMode()==='roster';
 $('#switch-sample').textContent=projectMode()==='roster'?'پروژه کوچک / قبلی':'پروژه جامع';
 $('#people-sample').textContent=projectMode()==='roster'?'بازگشت به گانت جامع':'باز کردن پروژه جامع';
 if(p.tasks.length>60)$('#search').hidden=true;
 const chat=$('#toggle-large-chat');
 chat.hidden=workspacePage!=='gantt';
 chat.setAttribute('aria-expanded',String(document.body.classList.contains('large-chat-open')));
 const density=$('[data-act="density"]');
 density.setAttribute('aria-pressed',String(opts.compact));
 density.textContent=opts.compact?'فشرده':'معمولی';
 density.title=opts.compact?'افزایش ارتفاع ردیف‌ها':'کاهش ارتفاع ردیف‌ها';
}
function setAssistant(open){
 document.body.classList.toggle('large-chat-open',open);
 updateWorkspaceHeader();
 if(open)$('#gchat-input').focus();
 else $('#toggle-large-chat').focus();
}
function renderPeople(){
 if(workspacePage!=='people')return;
 let a=JointworkRoster.rows(p),sum=JointworkRoster.summary(p),state=peopleState,m=JointworkRoster.norm;
 const stats=$('#people-stats');stats.innerHTML=[['افراد',sum.people],['جایگاه‌ها',sum.positions],['واحدها',sum.units],['شرح وظایف',sum.duties]].map(([k,v])=>'<div class="people-stat"><span>'+k+'</span><strong>'+nf(v)+'</strong></div>').join('');
 $('#people-origin').textContent=window.JWGanttHost?'اعضای واقعی پروژه از بانک افراد Jointwork · '+fa(sum.positions)+' جایگاه':'منبع: بانک نمونه Jointwork؛ '+fa(sum.positions)+' جایگاه. نام‌های اولیه فرضی‌اند؛ اطلاعات این پروژه قابل ویرایش است.';
 selectionOptions($('#people-section'),a.map(x=>x.section),state.section,'همه بخش‌ها');
 selectionOptions($('#people-unit'),a.filter(x=>!state.section||x.section===state.section).map(x=>x.unit),state.unit,'همه واحدها');
 let list=a.filter(x=>(!state.section||x.section===state.section)&&(!state.unit||x.unit===state.unit)&&(!state.q||[x.name,x.role,x.unit,x.section,x.duty,x.deliverable].some(v=>m(v).includes(m(state.q)))));
 let pageSize=25,max=Math.max(1,Math.ceil(list.length/pageSize));state.page=Math.min(Math.max(0,state.page),max-1);let page=list.slice(state.page*pageSize,(state.page+1)*pageSize);
 if(!list.some(x=>x.id===state.selected))state.selected=page[0]?.id||null;
 let counts=new Map();for(let t of calc.seq){if(t.positionId){let c=counts.get(t.positionId)||{total:0,done:0};c.total++;if(t.pc===100)c.done++;counts.set(t.positionId,c)}}
 $('#people-count').textContent=nf(list.length)+' جایگاه مطابق فیلتر';$('#people-page-count').textContent=fa(state.page+1)+' / '+fa(max);$('#people-prev').disabled=state.page===0;$('#people-next').disabled=state.page>=max-1;
 $('#people-list').innerHTML=page.length?page.map(r=>{let c=counts.get(r.id)||{total:0,done:0},initial=r.name.split(/\s+/).slice(0,2).map(x=>x[0]).join('‌');return '<button type="button" class="person-row '+(state.selected===r.id?'person-selected':'')+'" data-person-id="'+esc(r.id)+'" aria-pressed="'+(state.selected===r.id)+'"><span class="person-main"><span class="person-avatar">'+esc(initial)+'</span><span class="person-name"><b>'+esc(r.name)+'</b><small>'+esc(r.role)+'</small></span></span><span class="person-unit">'+esc(r.unit)+'</span><span class="person-total">'+nf(c.total)+'<small>'+nf(c.done)+' تکمیل</small></span></button>'}).join(''):'<div class="people-empty">نتیجه‌ای یافت نشد.</div>';
 let r=a.find(x=>x.id===state.selected),detail=$('#people-detail');if(!r){detail.innerHTML='<div class="people-empty">یک جایگاه را انتخاب کنید.</div>';return}
 let links=calc.seq.filter(t=>t.positionId===r.id),same=a.filter(x=>x.personId===r.personId&&x.id!==r.id);
 detail.innerHTML='<div class="person-detail-head"><div class="person-avatar large">'+esc(r.name.split(/\s+/).slice(0,2).map(x=>x[0]).join('‌'))+'</div><div><h2>'+esc(r.name)+'</h2><p>'+esc(r.role)+'</p><small>'+esc(r.section)+' / '+esc(r.unit)+'</small></div></div><div class="person-detail-actions"><button type="button" class="edge" id="person-edit">ویرایش</button><button type="button" class="edge danger" id="person-remove">حذف جایگاه</button></div><div class="person-detail-block"><h3>شرح وظایف اصلی</h3><ul>'+r.subtasks.map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul></div><div class="person-detail-block"><h3>خروجی مورد انتظار</h3><p>'+esc(r.deliverable||'تعیین نشده')+'</p></div>'+(same.length?'<div class="person-detail-block"><h3>سایر جایگاه‌های همین فرد</h3>'+same.map(x=>'<button type="button" class="edge person-other" data-person-id="'+esc(x.id)+'">'+esc(x.role)+'</button>').join('')+'</div>':'')+'<div class="person-detail-block"><h3>فعالیت‌های متصل به گانت <span>'+nf(links.length)+'</span></h3>'+(links.length?links.map(t=>'<button class="person-task" type="button" data-task-jump="'+t.id+'"><span>'+esc(t.name)+'</span><span>'+nf(t.pc)+'٪</span><small>'+esc(fmt(t.s))+' تا '+esc(fmt(t.f))+'</small></button>').join(''):'<p class="muted">برای این جایگاه هنوز فعالیتی به برنامه فعلی تخصیص نیافته است.</p>')+'</div><button class="primary person-add-tasks" id="person-gantt" type="button">'+(links.length?'نمایش فعالیت‌ها در گانت':'افزودن وظایف این جایگاه به گانت')+'</button>';
 $('#person-edit').onclick=()=>editPerson(r.id);
 $('#person-remove').onclick=()=>modal('حذف جایگاه',info('فقط جایگاه بدون فعالیت متصل حذف می‌شود. اطلاعات گانت حذف نمی‌شود.'),()=>{let next=JointworkRoster.removePosition(p,r.id);peopleState.selected=null;apply(next,'حذف جایگاه '+r.role)},'حذف','',true);
 $('#person-gantt').onclick=()=>{if(links.length){filter={};query='';setPage('gantt');for(let t of links){let x=calc.by.get(t.id);while(x?.parent){folded.delete(x.parent);x=calc.by.get(x.parent)}}filter.owner=r.name;filter.position=r.id;render();reveal(links[0].id)}else addRoleTasks(r.id)};
}
function editPerson(id=''){
 if(window.JWGanttHost)return toast('بانک افراد از بخش تیم و اعضای Jointwork مدیریت می‌شود.');
 let r=JointworkRoster.rows(p).find(x=>x.id===id)||{name:'',role:'',section:'',unit:'',subtasks:[''],deliverable:''};
 modal(id?'ویرایش جایگاه':'افزودن جایگاه',grid(f('personName','نام فرد',r.name)+f('personRole','عنوان سمت',r.role)+f('personSection','بخش',r.section)+f('personUnit','واحد',r.unit)+area('personDuties','شرح وظایف (هر سطر یک وظیفه)',r.subtasks.join('\n'),5)+area('personOutput','خروجی مورد انتظار',r.deliverable,3)+info(id?'تغییر نام فرد در جایگاه‌های هم‌نامِ متصل اعمال می‌شود. تغییر شرح وظیفه، برنامه تصویب‌شدهٔ موجود را بازنویسی نمی‌کند.':'جایگاه جدید فقط به بانک این پروژه اضافه می‌شود تا بعداً فعالیت‌هایش در گانت ایجاد شوند.')),()=>{let next=JointworkRoster.savePosition(p,id,{name:v('personName'),role:v('personRole'),section:v('personSection'),unit:v('personUnit'),subtasks:v('personDuties').split('\n'),deliverable:v('personOutput')});if(!id)peopleState.selected=next.people.at(-1).id;apply(next,'ذخیره جایگاه و شرح وظایف')},'ذخیره')
}
function addRoleTasks(id){
 let r=JointworkRoster.rows(p).find(x=>x.id===id);if(!r)return;
 modal('افزودن وظایف به گانت',grid(info('برای «'+esc(r.name)+'» '+fa(r.subtasks.length)+' فعالیت'+(r.deliverable?' و یک نقطه تحویل':'')+' به ساختار بخش/واحد/جایگاه اضافه می‌شود. روابط میان وظایف این فرد، فرض اولیه‌اند؛ مبنای پروژه بازنویسی نمی‌شود.')+digits('roleDuration','مدت نمونه هر وظیفه (روز کاری)',2,.05,3650)),()=>{let d=val('roleDuration');if(!(d>0&&d<=3650))throw Error('مدت معتبر وارد کنید.');let v=JointworkRoster.addPositions(p,[id],{duration:d});if(!v.added.length)throw Error('این جایگاه قبلاً به گانت متصل شده است.');apply(v.next,'ایجاد وظایف '+r.name);filter={};query='';setPage('gantt');let t=calc.by.get(v.added[0]);while(t?.parent){folded.delete(t.parent);t=calc.by.get(t.parent)}render();reveal(v.added[0])},'تأیید و ایجاد')
}
function initWorkspace(){
 $('#nav-gantt').onclick=()=>setPage('gantt');$('#nav-people').onclick=()=>setPage('people');$('#nav-architecture').onclick=()=>setPage('architecture');
 $('#v3-open-roster').onclick=()=>switchSample('roster');
 $('#switch-sample').onclick=()=>switchSample(projectMode()==='roster'?'small':'roster');
 $('#people-sample').onclick=()=>switchSample('roster');$('#people-add').onclick=()=>editPerson();
 $('#toggle-large-chat').onclick=()=>setAssistant(!document.body.classList.contains('large-chat-open'));
 for(let [id,k] of [['#large-section','section'],['#large-unit','unit'],['#large-owner','owner'],['#large-status','mode']])$(id).onchange=e=>{filter[k]=e.target.value;delete filter.position;if(k==='section'){delete filter.unit;delete filter.owner}if(k==='unit')delete filter.owner;render();board.scrollTop=0};
 $('#large-search').oninput=e=>{query=e.target.value.trim();$('#search').value=query;render();board.scrollTop=0};
 $('#large-flat').onclick=()=>{largeStructure='flat';saveLargeView();render();board.scrollTop=0};
 $('#large-hierarchy').onclick=()=>{largeStructure='hierarchy';saveLargeView();render();board.scrollTop=0};
 $('#large-layout').onchange=e=>{tableRatio=null;largeLayout=e.target.value;saveLargeView();render()};
 $('#large-reset').onclick=()=>{resetLarge();render();board.scrollTop=0};
 $('#large-clear-short').onclick=()=>{resetLarge();render();board.scrollTop=0};
 $('#large-panel-toggle').onclick=()=>setLargePanel(!largePanelOpen);

 $('#people-search').oninput=e=>{peopleState.q=e.target.value;peopleState.page=0;renderPeople()};
 $('#people-section').onchange=e=>{peopleState.section=e.target.value;peopleState.unit='';peopleState.page=0;renderPeople()};
 $('#people-unit').onchange=e=>{peopleState.unit=e.target.value;peopleState.page=0;renderPeople()};
 $('#people-clear').onclick=()=>{peopleState.q=peopleState.section=peopleState.unit='';peopleState.page=0;$('#people-search').value='';renderPeople()};
 $('#people-prev').onclick=()=>{peopleState.page--;peopleState.selected=null;renderPeople()};$('#people-next').onclick=()=>{peopleState.page++;peopleState.selected=null;renderPeople()};
 $('#people-page').addEventListener('click',e=>{let x=e.target.closest('[data-person-id]'),jump=e.target.closest('[data-task-jump]');if(x){let id=x.dataset.personId;peopleState.selected=id;let pos=JointworkRoster.rows(p).find(r=>r.id===id);if(pos&&!$('#people-list').querySelector('[data-person-id="'+CSS.escape(id)+'"]')){peopleState.section=pos.section;peopleState.unit=pos.unit;peopleState.q='';$('#people-search').value='';peopleState.page=0}renderPeople();if(innerWidth<900)$('#people-detail').scrollIntoView({block:'start',behavior:'smooth'})}if(jump){let id=+jump.dataset.taskJump;filter={};query='';setPage('gantt');let t=calc.by.get(id);while(t?.parent){folded.delete(t.parent);t=calc.by.get(t.parent)}render();reveal(id)}});
}

const short=(v,g=p.g)=>{let b=parts(v,g);return fa(b.d+' '+b.name)},fmt=(v,g=p.g)=>v==null?'—':dateStr(v,g),round=n=>Math.round(n*100)/100,nf=n=>n==null||!Number.isFinite(n)?'—':fa(round(n).toLocaleString('en-US')),sign=n=>n==null?'—':(n>0?'+':'')+nf(n),progress=a=>nf(Math.round(a.pc))+'٪'
let timer
function toast(s){let t=$('#toast');t.textContent=s;t.hidden=false;clearTimeout(timer);timer=setTimeout(()=>t.hidden=true,3500)}
let headToken=db.rev??null
function persist(){try{db.rev=Date.now();headToken=db.rev;localStorage.setItem(storageKey,JSON.stringify(db));storeOK=true}catch{storeOK=false;toast('ذخیره در مرورگر ممکن نشد. یک پشتیبان بگیرید.')}}
function apply(next,title,focus=null,phaseAudit=null){
 let test=schedule(next)
 if(!scenario&&storeOK&&!window.JWGanttHost){
 let disk=null;try{disk=JSON.parse(localStorage.getItem(storageKey))?.rev??null}catch{}
 if(disk!==headToken)throw Error('نسخه در برگهٔ دیگری تغییر کرده است. پیش از ادامه صفحه را بازخوانی کنید.')
 }
 if(day(test.finish)-day(test.first)>18250)throw Error('بازه برنامه بیش از ۵۰ سال است.')

 let changedProject=p.projectId!==next.projectId;
 const previous=focus&&!changedProject?p.tasks.find(t=>t.id===focus):null,updated=focus?next.tasks.find(t=>t.id===focus):null;
 let changes={};
 if(previous&&updated)for(const key of ['name','duration','progress','remaining','owner','budget','spent','constraint','risk','block','review','deps','deadline','at']){
  if(JSON.stringify(previous[key])!==JSON.stringify(updated[key]))changes[key]={before:previous[key]??null,after:updated[key]??null}
 }
 if(phaseAudit)changes.phase={target_days:phaseAudit.targetDays,old_days:phaseAudit.oldDays,new_days:phaseAudit.newDays,exact:phaseAudit.exact,descendant_durations:phaseAudit.changes};
 next.log=[{time:new Date().toISOString(),title,task_id:focus,changes},...(next.log||[])].slice(0,150)
 if(window.JWGanttHost&&!scenario)next=window.JWGanttHost.commit(next,title);
 undo.push(p);if(undo.length>40)undo.shift();redo=[]
 p=next;if(scenario)scenario=p;else{db=p;if(!window.JWGanttHost)persist()}
 if(changedProject)window.dispatchEvent(new Event('jwprojectchange'));
 if(focus){let a=test.by.get(focus);if(a?.kind==='group'&&next.tasks.length>60)largeStructure='hierarchy';while(a?.parent){folded.delete(a.parent);a=test.by.get(a.parent)}query='';filter={};$('#search').value=''}
 closeModal();render();if(focus)reveal(focus);const warning=focus?test.by.get(focus)?.executionAlerts?.find(x=>x.severity==='error'):null;toast(warning?title+' — '+warning.message:title)
}
function back(forward){let from=forward?redo:undo;if(!from.length)return;if(window.JWGanttHost&&!scenario){const next=window.JWGanttHost.commit(from.at(-1),forward?'انجام دوباره':'واگرد');(forward?undo:redo).push(p);from.pop();db=p=next;render();return}(forward?undo:redo).push(p);let oldProject=p.projectId;p=from.pop();if(oldProject!==p.projectId)window.dispatchEvent(new Event('jwprojectchange'));if(scenario)scenario=p;else{db=p;persist()}render()}
const columns={owner:['مسئول',74],duration:['مدت',73],pc:['پیشرفت',79],s:['شروع',105],f:['پایان',105],state:['وضعیت',115],wbs:['WBS',64],delta:['انحراف مبنا',88],overdue:['تأخیر تحقق',96],tf:['شناوری کل',93],ff:['شناوری آزاد',99],left:['مانده',76],plan:['برنامه‌ای',85],budget:['بودجه',116],resource:['منبع',100],pred:['پیش‌نیاز',92],loc:['موقعیت',95],review:['تأیید',113],priority:['اولویت',80],lateStart:['دیرترین شروع',115],lateEnd:['دیرترین پایان',115],baseStart:['شروع مبنا',105],baseEnd:['پایان مبنا',105],actual:['شروع واقعی',108],finished:['پایان واقعی',108]}
function avatar(a){
 if(!a.owner)return ''
 let n=a.owner.trim().split(/\s+/),i=Array.from(a.owner).reduce((s,c)=>s+c.charCodeAt(0),0)%7
 return '<span class="av" title="'+esc(a.owner)+'" style="'+paint(i)+';background:var(--light);color:var(--deep)">'+esc(n.slice(0,2).map(w=>w[0]).join('‌'))+'</span>'
}
function value(a,k){
 if(a.empty)return '—'
 switch(k){
 case'owner':return avatar(a)
 case'duration':return a.kind==='mile'?'۰ روز':nf(a.length/a.calObj.h)+' روز'
 case'left':return a.left==null?'—':nf(a.left/a.calObj.h)
 case'pc':return progress(a)
 case'plan':return a.plan==null?'—':nf(Math.round(a.plan))+'٪'
 case'state':return stat(a)
 case'pred':return fa(a.deps.map(r=>calc.by.get(r.id).wbs+' '+r.type).join('، '))||'—'
 case'baseStart':return fmt(p.base[a.id]?.s)
 case'baseEnd':return fmt(p.base[a.id]?.f)
 case'lateStart':return fmt(a.ls)
 case'lateEnd':return fmt(a.lf)
 case's':case'f':case'actual':case'finished':return fmt(a[k])
 case'delta':return sign(a.delta)
 case'overdue':return a.overdue?.active?nf(a.overdue.work)+' روز':a.baselineOverdue?.active?nf(a.baselineOverdue.work)+' روز (مبنا)':a.deadlineOverdue?.active?nf(a.deadlineOverdue.work)+' روز (تعهد)':'—'
 case'budget':case'tf':case'ff':return nf(a[k])
 default:return esc(fa(a[k]??'—'))
 }
}
function filterRows(){
 let on=query||Object.values(filter).some(Boolean)
 if(!on&&isFlat())return calc.all.filter(a=>a.kind!=='group');
 if(!on)return calc.all.filter(a=>{let x=a;while(x.parent){if(folded.has(x.parent))return false;x=calc.by.get(x.parent)}return true})
 let keep=new Set()
 for(let a of calc.all){
 if(query&&![a.name,a.owner,a.loc,a.wbs,a.discipline,a.code,a.rosterRole,a.rosterUnit,a.rosterSection].some(b=>JointworkRoster.norm(b||'').includes(JointworkRoster.norm(query))))continue
 let f=filter.mode
 if(filter.position&&filter.position!==a.positionId||filter.section&&filter.section!==a.rosterSection||filter.unit&&filter.unit!==(a.rosterUnit||a.discipline)||filter.owner&&filter.owner!==a.owner||filter.group&&!(a.id==filter.group||a.wbs.startsWith(calc.by.get(+filter.group)?.wbs+'.')))continue
 if(f&&!(f==='critical'?a.critical:f==='near'?a.tf>0&&a.tf<=opts.near:f==='driving'?a.driving:f==='late'?a.late:f==='warn'?a.warnings.length:f==='block'?a.block:f==='mile'?a.kind==='mile':f==='upcoming'?a.f>=p.report&&a.s<p.report+(+filter.days||21)*DAY&&a.pc<100:f==='resources'?a.warnings.some(w=>w.startsWith('تداخل')):a.kind!=='group'&&stat(a)===f))continue
 let x=a;while(x){keep.add(x.id);x=calc.by.get(x.parent)}
 }
 return calc.all.filter(a=>keep.has(a.id)&&(!isFlat()||a.kind!=='group'))
}
let viewContext=null;
let tableRatio=null;
function tableBounds(width){
 const min=width<740?Math.min(140,width*.44):Math.min(365,width*.44);
 return {min:Math.round(min),max:Math.round(width-Math.min(width*.34,285))};
}
function installSplitter(){
 const grip=document.createElement('span');
 const width=board.clientWidth;
 const {min,max}=tableBounds(width);
 const clamp=value=>Math.max(min,Math.min(max,Math.round(value)));
 grip.id='rail-split';
 grip.title='تغییر عرض جدول با کشیدن یا کلیدهای جهت‌دار؛ دوبار کلیک برای بازنشانی';
 grip.tabIndex=0;
 grip.setAttribute('role','separator');
 grip.setAttribute('aria-label','عرض جدول فعالیت‌ها');
 grip.setAttribute('aria-orientation','vertical');
 grip.setAttribute('aria-valuemin',min);
 grip.setAttribute('aria-valuemax',max);
 grip.setAttribute('aria-valuenow',railW);
 const resize=value=>{
  tableRatio=value===null?null:clamp(value)/width;
  render();
 };
 grip.onkeydown=e=>{
  if(!['ArrowLeft','ArrowRight','Home','End','Enter'].includes(e.key))return;
  e.preventDefault();
  const values={ArrowLeft:railW+24,ArrowRight:railW-24,Home:min,End:max,Enter:null};
  resize(values[e.key]);
  $('#rail-split')?.focus({preventScroll:true});
 };
 grip.ondblclick=()=>resize(null);
 grip.onpointerdown=e=>{
  if(e.button!==0)return;
  grip.setPointerCapture(e.pointerId);
  const x=e.clientX;
  const start=railW;
  const right=$('#rail').getBoundingClientRect().right;
  const size=event=>clamp(start+x-event.clientX);
  grip.onpointermove=event=>{
   board.classList.add('resizing');
   board.style.setProperty('--preview-x',right-size(event)+'px');
  };
  grip.onlostpointercapture=()=>{
   board.classList.remove('resizing');
   grip.onpointermove=null;
  };
  grip.onpointerup=event=>{
   board.classList.remove('resizing');
   if(Math.abs(x-event.clientX)>2)resize(size(event));
  };
 };
 $('#head').appendChild(grip);
}

function render(){
 tip.hidden=true;calc=schedule(p);window.dispatchEvent(new Event("jwragsource"))
 if(chatPreview&&(JSON.stringify(p)!==chatPreview.snapshot||!!scenario!==chatPreview.wasScenario))chatPreview=null;
 let previewRows=new Map((chatPreview?.plan.affected||[]).filter(a=>a.oldStart!==a.newStart||a.oldFinish!==a.newFinish).map(a=>[a.id,a]));
 const ui=$('#project');ui.innerHTML='<span>'+esc(p.name)+'</span>'+ic('chevron-down',17);updateWorkspaceHeader();if(workspacePage==='people'){renderPeople();return}if(workspacePage==='architecture')return;
 for(let [a,on] of [['undo',undo.length],['redo',redo.length],['zoomout',zoom>0],['zoomin',zoom<4]])$('[data-act="'+a+'"]').disabled=!on
 for(let [a,on] of [['critical',opts.critical],['filter',Object.values(filter).some(Boolean)],['scenario',scenario]])$('[data-act="'+a+'"]').classList.toggle('active',!!on)
 $('#scale').innerHTML=['مقیاس','ماهانه','هفتگی','روزانه','ساعتی'][zoom]+ic('chevron-down',14)
 let notice=$('#notice');let filterNotice=p.tasks.length<=60&&Object.values(filter).some(Boolean);notice.hidden=!scenario&&!chatPreview&&!filterNotice
 notice.innerHTML=(scenario?'<b>سناریوی آزمایشی</b> پایان '+short(calc.finish)+' · تغییر '+sign(calc.main.diff(schedule(db).finish,calc.finish)/calc.main.h)+' روز '+act('compare','بررسی و اعمال','check','class="primary"')+act('drop','خروج از سناریو'):'')+(chatPreview?'<span class="chat-preview-label">پیش‌نمایش پیشنهادی · خط نارنجی فقط آزمایشی است</span>':'')+(filterNotice?act('unfilter','حذف فیلتر','x'):'')
 let large=p.tasks.length>60,boardWidth=board.clientWidth,narrow=boardWidth<740,
 listOnly=large&&largeLayout==='list',
 smallCols=mobile()?[]:opts.columns.filter(k=>columns[k]),
 cols=large?(narrow&&listOnly?[]:narrow?[]:(opts.columns.join(',')==='owner,duration'?['owner','duration','pc']:opts.columns.filter(k=>columns[k]))):smallCols;
 let fraction=largeLayout==='chart'?.43:largeLayout==='balanced'?.53:.46;
 let side=large?(listOnly?boardWidth:Math.max(136,Math.min(boardWidth-130,Math.max(narrow?Math.round(boardWidth*.51):415,Math.round(boardWidth*fraction))))):mobile()?Math.min(300,Math.max(142,boardWidth*.51)):Math.min(boardWidth*.60,Math.max(320,Math.min(boardWidth*.31,490))+cols.reduce((sum,k)=>sum+columns[k][1],0));
 if(tableRatio!==null&&!listOnly){
  const {min,max}=tableBounds(boardWidth);
  side=Math.max(min,Math.min(max,boardWidth*tableRatio));
 }
 let inlineDetails=large&&(narrow||side<520);
 if(inlineDetails)cols=cols.filter(k=>!['owner','duration','pc'].includes(k));
 let colWidth=k=>large&&k==='owner'?Math.max(135,Math.min(215,Math.round(side*.23))):columns[k][1],
 cw=cols.reduce((sum,k)=>sum+colWidth(k),0);
 if(large&&!listOnly&&side-cw<220&&cols.includes('owner')){cols=cols.filter(k=>k!=='owner');inlineDetails=true;cols=cols.filter(k=>!['duration','pc'].includes(k));cw=cols.reduce((sum,k)=>sum+colWidth(k),0)}
 const rh=inlineDetails?(opts.compact?44:54):opts.compact?(mobile()?38:32):46;
 const bh=opts.compact?16:22;
 $('.tools .left').classList.toggle('table-mode',listOnly);
 board.classList.toggle('roomy',!opts.compact);
 board.classList.toggle('inline-details',inlineDetails);
 board.classList.toggle('readable-large',large);board.classList.toggle('list-only',listOnly);
 board.style.setProperty('--row',rh+'px');board.style.setProperty('--bar',bh+'px');
 board.style.setProperty('--side',Math.round(side)+'px');
 railW=Math.round(side);let aw=Math.max(1,boardWidth-railW);
 $('#timeline').hidden=listOnly;
 let days=Math.max(1,day(calc.finish)-day(calc.first)+1),minStart=calc.first,maxFinish=calc.finish
 if(chatPreview)for(let a of previewRows.values()){minStart=Math.min(minStart,a.newStart);maxFinish=Math.max(maxFinish,a.newFinish)}
 if(opts.base)for(let a of calc.all){let base=p.base?.[a.id];if(base){minStart=Math.min(minStart,base.s);maxFinish=Math.max(maxFinish,base.f)}}
 board.style.setProperty('--tw',aw+'px');board.scrollLeft=0;
 rowsNow=filterRows();largeControls(large,rowsNow);
 let anyOpen=calc.all.some(a=>a.kind==='group'&&!folded.has(a.id))
 let fullOwner=a=>a.owner?'<span class="owner-copy" title="'+esc(a.owner+(a.rosterRole?' · '+a.rosterRole:''))+'"><span class="owner-name">'+esc(a.owner)+'</span></span>':'<span class="unassigned">—</span>';
 let colHTML=a=>cols.map(k=>'<div class="col col-'+k+'" style="width:'+colWidth(k)+'px">'+(a?(large&&k==='owner'?fullOwner(a):value(a,k)):columns[k][0])+'</div>').join('');
 let extra=cw+250>railW&&!mobile()&&!inlineDetails;
 if(extra){$('#rail').classList.add('wide');$('#rail').style.setProperty('--rw',cw+286+'px')}else $('#rail').classList.remove('wide');
 $('#head').className='r';$('#head').innerHTML='<div class="no">#</div><div class="name">'+(isFlat()?'':act('foldall','',anyOpen?'chevrons-down-up':'chevrons-up-down','title="باز و بسته کردن فازها"'))+(large&&largeStructure==='hierarchy'?'گروه / فعالیت':'نام فعالیت')+'</div>'+colHTML();
 if(!listOnly)installSplitter();
 let list='';
 for(let [idx,a] of rowsNow.entries()){
  let g=a.kind==='group',m=a.kind==='mile',style=paint(a.color),btn='data-act="'+(large?'detail':'edit')+'" data-id="'+a.id+'"',indent=isFlat()?0:Math.min(large?42:100,Math.max(0,a.depth-1)*(mobile()?9:15));
  let name=large&&g&&a.rosterGroup==='position'?a.owner||a.name:a.name;
  let meta=large&&inlineDetails?'<span class="task-meta">'+(g?'':esc(a.owner||'بدون مسئول')+' · ')+(m?'نقطه عطف':nf(a.length/a.calObj.h)+' روز')+' · '+progress(a)+'</span>':'';
  let title=large?'<span class="task-copy"><span class="task-title">'+esc(name)+'</span>'+meta+'</span>':'<span class="task-title">'+esc(a.name)+'</span>';
  list+='<div class="r '+(g?'group group-'+(a.rosterGroup||'phase'):m?'milestone-row':'task-row')+(a.executionConflict?' execution-conflict':a.executionAlerts?.some(x=>x.severity==='error')?' execution-overdue':'')+'" data-row="'+a.id+'" style="'+style+'"><div class="no">'+fa(idx+1)+'</div><div class="name" style="padding-right:'+(indent+(mobile()?4:8))+'px">'+(g?act('fold','',folded.has(a.id)?'chevron-left':'chevron-down','class="fold" data-id="'+a.id+'" title="زیرکارها"'):(large?'':'<span style="width:'+(mobile()?2:9)+'px;flex:none"></span>'))+'<button class="tree" '+btn+' title="'+esc(a.name+(a.rosterRole?' · '+a.rosterRole:''))+'">'+(g?'<i class="stripe"></i>':m?'<i class="mini dia" style="background:var(--strong);flex:none"></i>':'<i class="status '+(a.pc===100?'done':'')+'">'+ic(a.pc===100?'circle-check':a.pc?'circle-dot':'circle-dashed',16)+'</i>')+title+'</button>'+(a.overdue?.active||a.baselineOverdue?.active||a.deadlineOverdue?.active?'<span class="overdue-chip" title="'+esc(GanttAssistant.deviationText(p,a))+'">'+nf((a.overdue?.active?a.overdue:a.baselineOverdue?.active?a.baselineOverdue:a.deadlineOverdue).work)+' روز</span>':'')+(a.warnings.length?'<span class="warn '+(a.executionAlerts?.some(x=>x.severity==='error')?'execution-danger':'')+'" title="'+esc(a.warnings.join(' • '))+'">'+ic('triangle-exclamation-point',16)+'</span>':'')+(['fixed','end'].includes(a.constraint)?ic('lock-keyhole',14):'')+act('more','','ellipsis','class="more" data-id="'+a.id+'" title="عملیات تسک"')+'</div>'+colHTML(a)+'</div>';
 }
 $('#body').innerHTML=list+(!list?'<div class="empty">فعالیتی پیدا نشد</div>':'')+act('add','افزودن تسک','plus','class="newrow"');
 let heights=large?[...$('#body').querySelectorAll('[data-row]')].map(e=>e.getBoundingClientRect().height||rh):rowsNow.map(()=>rh);
 viewContext={aw,minStart,maxFinish,large,bh,rh,heights,previewRows,small:mobile()};
 renderTimeline();
 let warns=calc.seq.filter(a=>a.warnings.length).length,over=calc.seq.filter(a=>a.overdue?.active||a.baselineOverdue?.active||a.deadlineOverdue?.active).length,conflicts=calc.edges.filter(e=>e.executionConflict).length
 $('#foot').innerHTML='<div class="footpart"><span>'+fa(calc.seq.length)+' فعالیت</span><span>'+short(calc.first)+' تا '+short(calc.finish)+' '+fa(parts(calc.finish,p.g).y)+'</span>'+(over?act('warnings',fa(over)+' گذشته از موعد','triangle-exclamation-point','class="execution-danger"'):'')+(conflicts?act('warnings',fa(conflicts)+' تعارض رابطه','triangle-exclamation-point','class="execution-danger"'):'')+(warns?act('warnings',fa(warns)+' هشدار','triangle-exclamation-point','class="danger"'):'')+(!storeOK?'ذخیره محلی غیرفعال':'')+'</div><div class="footpart">'+[['sum','فاز'],['fillbar','پیشرفت'],['dia','نقطه عطف'],['now','امروز']].map(([k,v])=>'<span class="leg"><i class="mini '+k+'"></i>'+v+'</span>').join('')+'</div>'
}
// Calendar axis uses absolute date boundaries and a shared fractional-day origin.
function viewportGeometry(level=zoom){
 const v=viewContext;
 return JointworkTimeline.geometry({width:v.aw,minStart:v.minStart,maxFinish:v.maxFinish,zoom:level,small:v.small});
}
function renderTimeline(){
 if(!viewContext)return;
 let {aw,large,bh,rh,heights,previewRows}=viewContext;
 let geom=viewportGeometry(),range=Math.max(-36525,Math.min(36525,shift));shift=range;
 scaleW=geom.scale;gridStart=geom.base+shift*DAY;
 $('#scale').innerHTML=['مقیاس','ماهانه','هفتگی','روزانه','ساعتی'][zoom]+ic('chevron-down',14);
 $('#fit-all').classList.toggle('active',zoom===0&&shift===0);
 $('[data-act="zoomout"]').disabled=zoom===0;$('[data-act="zoomin"]').disabled=zoom===4;
 const rect=(x,w)=>'left:'+x+'px;width:'+w+'px;',pos=t=>(t-gridStart)/DAY*scaleW;
 const axis=JointworkTimeline.axis({start:gridStart,width:aw,scale:scaleW,zoom,g:p.g,today});
 // Never show a clipped number that could be mistaken for a different day.
 const cell=(c,lower)=>{
  const label=lower?c.label.replace(' – ','–'):c.label;
  const minWidth=lower&&axis.unit==='day'?18:Math.max(18,label.length*7+9);
  const tiny=c.w<minWidth;
  return '<div class="cell '+(lower?'lower '+(c.today?'now':''):'upper')+(tiny?' edge-cut'+(c.w<13?' very-narrow':''):'')+'" style="'+rect(c.x,c.w)+'" title="'+esc(c.title)+'" aria-label="'+esc(c.title)+'"><span '+(lower&&axis.unit!=='month'?'dir="ltr"':'dir="rtl"')+'>'+esc(label)+'</span></div>';
 };
 $('#timehead').innerHTML=axis.upper.map(c=>cell(c,false)).join('')+axis.lower.map(c=>cell(c,true)).join('');
 let bg='',grid='',bars='',paths='',points=new Map(),ph=0;
 for(const c of axis.lower)if(c.x>.01)bg+='<i class="vline" style="left:'+c.x+'px"></i>';
 for(const c of axis.upper)if(c.x>.01)bg+='<i class="vline month" style="left:'+c.x+'px"></i>';
 if(opts.holiday&&scaleW>4)for(let d=Math.floor(axis.first);d<axis.last;d++)if(!calc.main.work(d))bg+='<i class="holiday" style="'+rect(pos(d*DAY),scaleW)+'"></i>';
 for(const [v,cls] of [[today,''],[p.report,'report']])if(pos(v+DAY/2)>=0&&pos(v+DAY/2)<aw&&(!cls||opts.report&&v!==today))bg+='<i class="todayline '+cls+'" style="left:'+pos(v+DAY/2)+'px"></i>';
 for(let [idx,a] of rowsNow.entries()){
 let g=a.kind==='group',m=a.kind==='mile',style=paint(a.color),w=opts.critical&&a.critical,rowH=heights[idx],cy=ph+rowH/2,btn='data-act="'+(large?'detail':'edit')+'" data-id="'+a.id+'"',l=zoom===4||m?pos(a.s):pos(day(a.s)*DAY),r=zoom===4||m?pos(a.f):pos((day(a.f)+1)*DAY);
 ph+=rowH;
 let wi=Math.max(4,r-l);
 grid+='<div class="lane '+(g?'group':m?'milestone-row':'task-row')+(a.executionConflict?' execution-conflict':a.executionAlerts?.some(x=>x.severity==='error')?' execution-overdue':'')+'" data-row="'+a.id+'" style="height:'+rowH+'px"></div>';
 if(a.empty)continue
 let pv=previewRows.get(a.id);
 if(pv){let x=zoom===4||m?pos(pv.newStart):pos(day(pv.newStart)*DAY),z=zoom===4||m?pos(pv.newFinish):pos((day(pv.newFinish)+1)*DAY);
  if(x<=aw&&z>=0)bars+='<span aria-hidden="true" class="chat-ghost '+(m?'ghost-mile':'')+'" title="پیشنهاد: '+esc(fmt(pv.newStart))+' تا '+esc(fmt(pv.newFinish))+'" style="left:'+(m?x-4:x)+'px;top:'+(cy+bh/2+2)+'px;'+(!m?'width:'+Math.max(5,z-x)+'px;':'')+'"></span>'}
 points.set(a.id,{l:m?l-9:l,r:m?r+9:r,y:cy})
 let crit=w?paint(4):style
 if(opts.base&&p.base[a.id]){let b=p.base[a.id],x=pos(b.s),xx=pos(b.f);bars+='<span class="bline" style="'+rect(x,Math.max(6,xx-x))+'top:'+(cy+bh/2+3)+'px"></span>'}
 if(opts.actual&&a.actual!=null&&!m){
 let x=pos(a.actual),end=pos(a.finished??Math.min(a.f,p.report+calc.main.close))
 if(a.pause!=null){let xx=pos(a.pause);bars+='<span class="bline actual" style="'+rect(x,Math.max(1,xx-x))+'top:'+(cy-bh/2-5)+'px"></span>';x=a.resume!=null?pos(a.resume):end}
 if(end>x)bars+='<span class="bline actual" style="'+rect(x,end-x)+'top:'+(cy-bh/2-5)+'px"></span>'
 }
 if(opts.float&&a.tf>0)bars+='<span class="float" style="'+rect(r,Math.max(2,pos(a.lf)-r))+'top:'+cy+'px"></span>'
 if(opts.deadline&&a.deadline)bars+='<span class="mark" style="left:'+pos(a.deadline)+'px;top:'+(cy-12)+'px"></span>'
 if(l>aw||r<0)continue
 let label=opts.label==='name'?esc(a.name):opts.label==='owner'?esc(a.owner):opts.label==='none'?'':progress(a)
 let outside=wi<(opts.label==='percent'?Math.max(22,label.length*6+5):Math.max(35,label.length*7+10))
 bars+='<button type="button" class="bar '+(g?'summary':m?'mile':'')+(a.executionConflict?' execution-conflict':a.executionAlerts?.some(x=>x.severity==='error')?' execution-overdue':'')+'" '+btn+' title="'+esc(a.warnings.join(' • ')||a.name)+'" aria-label="'+esc(a.name)+'" style="'+crit+';left:'+(m?l-8.5:l)+'px;top:'+(cy-(g?5:m?8.5:bh/2))+'px;'+(!m?'width:'+wi+'px;':'')+'">'+(m||g?'':'<span class="progress" style="width:'+a.pc+'%;'+(a.pc===100?'border-radius:7px':'')+'"></span>'+(!outside?'<span class="percent">'+label+'</span>':'')+'<span class="end"></span>')+'</button>'
 if(!large&&!g&&(m||outside)&&r+110<aw&&!a.succ.length&&!mobile())bars+='<span class="barlabel" style="left:'+(r+16)+'px;top:'+(cy-11)+'px">'+(m?esc(a.name):label)+'</span>'
 }
 if(opts.deps)for(let e of calc.edges){
 let a=points.get(e.pre.id),b=points.get(e.to.id);if(!a||!b)continue
 let dir=e.type[0]==='F'?1:-1,to=e.type[1]==='F'?1:-1,x=dir===1?a.r:a.l,z=to===1?b.r:b.l,y=a.y,v=b.y,bend=(v>y?1:-1)*(rh/2),pad=10
 let X=x+dir*pad,Z=z+to*pad
 let d=dir!==to&&(z-x)*dir>22?'M'+x+' '+y+'H'+(x+z)/2+'V'+v+'H'+z:'M'+x+' '+y+'H'+X+'V'+(y+bend)+'H'+Z+'V'+v+'H'+z
 paths+='<path stroke="'+(e.executionConflict?'#d13438':e.executionBlocked?'#b87822':opts.critical&&e.pre.critical&&e.to.critical?'#d2425c':'#7c8b9e')+'" d="'+d+' M'+(z+to*4)+' '+(v-3.5)+'L'+z+' '+v+'L'+(z+to*4)+' '+(v+3.5)+'"/>'
 }

 $('#plot').innerHTML=grid+bg+'<svg class="deps" width="'+aw+'" height="'+ph+'" fill="none" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round">'+paths+'</svg>'+bars
 $('#plot').style.height=ph+44+'px'

}
function changeZoom(level,x=null,fit=false){
 if(!viewContext||board.classList.contains('list-only'))return;
 const target=Math.max(0,Math.min(4,level));
 if(target===zoom&&!fit)return;
 const cursor=Math.min(viewContext.aw,Math.max(0,x??viewContext.aw/2));
 const next=viewportGeometry(target);
 shift=target===0||fit?0:JointworkTimeline.anchoredShift(gridStart,scaleW,next.base,next.scale,cursor);
 zoom=target;tip.hidden=true;pop.hidden=true;renderTimeline();
}
function jump(t){shift+=(t-gridStart)/DAY;renderTimeline()}
function reveal(id){
 let a=calc.by.get(id);if(!a||workspacePage!=='gantt')return;
 let dt=a.s;if(!board.classList.contains('list-only')&&(dt<gridStart||dt>=gridStart+(board.clientWidth-railW)/scaleW*DAY))jump(day(dt)*DAY-DAY);
 let el=$('#body [data-row="'+id+'"]');if(el){let r=el.getBoundingClientRect(),b=board.getBoundingClientRect(),head=$('#head').getBoundingClientRect().height;if(r.top<b.top+head||r.bottom>b.bottom){board.scrollTop+=r.top-b.top-head-Math.max(0,(board.clientHeight-head-r.height)*.45)}}
}
render();initWorkspace();if(document.fonts?.ready)document.fonts.ready.then(()=>{if(p.tasks.length>60&&workspacePage==='gantt')render()})
let saveFn=null,editing=null,calInput=null,calBase=0,activeTab=0,working=null
const read=k=>dlg.querySelector('[name="'+k+'"]'),v=k=>read(k)?.value.trim()||'',val=k=>v(k)===''?null:+num(v(k)),checked=k=>!!read(k)?.checked
const f=(k,label,x='',type='text',props='',cls='')=>'<label class="'+cls+'">'+label+'<input name="'+k+'" type="'+type+'" value="'+esc(x)+'" '+props+'></label>'
const area=(k,label,x='',rows=2)=>'<label class="full">'+label+'<textarea name="'+k+'" rows="'+rows+'">'+esc(x)+'</textarea></label>'
const option=(a,b,c)=>'<option value="'+esc(a)+'" '+(String(a)===String(c)?'selected':'')+'>'+esc(b)+'</option>'
const sel=(k,label,ls,x,cls='')=>'<label class="'+cls+'">'+label+'<select name="'+k+'">'+ls.map(o=>Array.isArray(o)?option(o[0],o[1],x):option(o,o,x)).join('')+'</select></label>'
const chk=(k,label,x=false)=>'<label class="check"><input type="checkbox" name="'+k+'" '+(x?'checked':'')+'>'+esc(label)+'</label>'
const info=s=>'<div class="desc">'+s+'</div>',grid=s=>'<div class="formgrid">'+s+'</div>',digits=(k,l,x,min=0,max=100000000000000)=>f(k,l,x??'','number','step="any" min="'+min+'" max="'+max+'"')
const df=(k,l,t)=>'<label>'+l+'<span class="dates"><input name="'+k+'" value="'+(t!=null?fmt(t):'')+'" placeholder="'+(p.g?'YYYY/MM/DD':'۱۴۰۵/۰۱/۰۱')+'" autocomplete="off">'+act('calendar','','calendar-days','data-for="'+k+'" aria-label="انتخاب '+esc(l)+'"')+'</span></label>'
const dateVal=k=>parseDate(v(k),p.g),dtVal=(k,h)=>{let n=dateVal(k);return n==null?null:n+tm(v(k+'Time')||h)}
const stats=arr=>'<div class="metrics">'+arr.map(([k,value])=>'<div>'+k+'<b>'+esc(value)+'</b></div>').join('')+'</div>'
function closeModal(){dlg.classList.remove('task-detail-dialog');if(dlg.open)dlg.close();dlg.innerHTML='';editing=null;saveFn=null;calInput=null}
function error(msg){if(dlg.open&&$('.err'))$('.err').textContent=msg;else toast(msg)}
function modal(title,content,cb=null,label='ذخیره',extra='',danger=false,tabs=[]){
 dlg.classList.remove('task-detail-dialog');
 tip.hidden=true;pop.hidden=true;saveFn=cb
 dlg.innerHTML='<div class="modalhead">'+esc(title)+act('cancel','','x','title="بستن"')+'</div>'+(tabs.length?'<div class="tabs">'+tabs.map((t,i)=>act('tab',t,'','data-index="'+i+'"')).join('')+'</div>':'')+'<div class="scroll">'+content+'</div><div class="err" role="alert"></div><div class="actions">'+extra+'<div class="fill"></div>'+act('cancel',cb?'انصراف':'بستن')+(cb?act('save',label,'','class="primary '+(danger?'danger':'')+'"'):'')+'</div>'
 if(!dlg.open)dlg.showModal();$('.scroll').scrollTop=0
 if(tabs.length)tab(0)
}
function tab(k){activeTab=k;$$('.tabs button').forEach((e,i)=>e.classList.toggle('sel',k===i));$$('.panel').forEach((e,i)=>e.hidden=i!==k);$('.scroll').scrollTop=0;$('.calendar')?.remove()}
function confirmAction(title,msg,cb,label='تأیید',danger=false){editing=null;modal(title,'<p>'+esc(msg)+'</p>',cb,label,'',danger)}
function calOpen(k,newBase=null){
 $('.calendar')?.remove();calInput=read(k)
 try{calBase=newBase??dateVal(k)??today}catch{calBase=today}
 calBase=(day(calBase)-parts(calBase,p.g).d+1)*DAY
 let d=parts(calBase,p.g),offset=(day(calBase)+5)%7,html='<div class="inline">'+act('calprev','','chevron-right')+'<b class="fill" style="text-align:center">'+d.name+' '+fa(d.y)+'</b>'+act('calnext','','chevron-left')+'</div><div class="calgrid">'+'شیکسدچپج'.replace('ک','').split('').map(t=>'<span>'+t+'</span>').join('')+'<span hidden></span>'.repeat(0)+'<div style="grid-column:span '+offset+';'+(!offset?'display:none':'')+'"></div>'
 let i=0
 for(;i<32;i++){let dt=calBase+i*DAY;if(parts(dt,p.g).m!==d.m)break
 html+=act('pick',fa(i+1),'','data-t="'+dt+'" class="'+(v(k)===fmt(dt)?'primary':dt===today?'active':'')+'"')}
 let c=document.createElement('div');c.className='calendar';c.dataset.next=calBase+i*DAY;c.innerHTML=html+'</div><div class="inline">'+act('pick','امروز','','data-t="'+today+'"')+act('pick','پاک کردن')+'</div>';dlg.append(c)
 let r=calInput.getBoundingClientRect();c.style.left=Math.max(5,Math.min(innerWidth-c.offsetWidth-6,r.right-c.offsetWidth))+'px';c.style.top=Math.max(5,Math.min(innerHeight-c.offsetHeight-8,r.bottom+3))+'px'
}
function subIds(id){let ids=new Set([id]);for(let a of calc.all)if(ids.has(a.parent))ids.add(a.id);return ids}
function relationRow(r={}){
 let ls=calc.all.filter(a=>a.kind!=='group'&&editing?.id!==a.id).map(a=>[a.id,fa(a.wbs)+' · '+a.name])
 return '<div class="dep">'+sel('depId','پیش‌نیاز',[['','انتخاب کنید'],...ls],r.id)+sel('depType','رابطه',['FS','SS','FF','SF'],r.type)+digits('lag','فاصله (روز)',r.lag||0,-3650,3650)+act('deldep','','trash','title="حذف رابطه" class="danger"')+'</div>'
}
function newExecutionAlerts(before,after){
 return after.seq.flatMap(a=>a.executionAlerts.filter(x=>x.severity==='error'&&!before.by.get(a.id)?.executionAlerts.some(y=>y.kind===x.kind&&y.message===x.message)).map(x=>({id:a.id,name:a.name,message:x.message})));
}
function edit(id=0,parent=0,kind='task',ref=null){
 let old=p.tasks.find(t=>t.id===id),a=calc.by.get(id),confirmed=null;
 let t=old?clone(old):{id:p.nextId,name:'',kind,parent,duration:1,progress:0,at:Math.max(today+tm(p.open),p.start),constraint:'early',deps:ref?[{id:ref,type:'FS',lag:0}]:[],color:parent?null:calc.all.filter(x=>!x.parent).length%7}
 if(ref)t.constraint='auto'
 editing=t
 let isG=t.kind==='group',hiddenIds=id?subIds(id):new Set(),groups=calc.all.filter(a=>a.kind==='group'&&!hiddenIds.has(a.id)).map(a=>[a.id,fa(a.wbs)+' · '+a.name])
 let choices=[['task','فعالیت'],['mile','نقطه عطف'],['group','فاز یا گروه']],roster=JointworkRoster.rows(p)
 let basic=f('name','نام فعالیت',t.name,'text','maxlength="160" autocomplete="off"','full')+sel('kind','نوع ردیف',old&&isG?[choices[2]]:old?choices.slice(0,2):choices,t.kind)+sel('parent','زیرمجموعهٔ',[['0','سطح اصلی پروژه'],...groups],t.parent)+f('owner','مسئول',t.owner??'','text','list="people"')+sel('position','تخصیص از بانک افراد',[['','مسئول آزاد / بدون جایگاه'],...roster.map(r=>[r.id,r.name+' · '+r.role])],t.positionId||'')+sel('priority','اولویت',['عادی','زیاد','فوری','کم'],t.priority)+'<datalist id="people">'+[...new Set([...p.tasks.map(a=>a.owner),...roster.map(r=>r.name)].filter(Boolean))].map(o=>option(o,o,'')).join('')+'</datalist>'
 basic+='<div class="full formgrid forleaf">'+digits('duration','مدت (روز کاری)',t.duration,0,10000)+digits('progress','پیشرفت فیزیکی (٪)',t.progress,0,100)+df('at','تاریخ شروع / قید',t.at??a?.s)+sel('constraint','نحوهٔ زمان‌بندی',[['auto','خودکار از پیش‌نیازها'],['early','شروع از این تاریخ به بعد'],['fixed','شروع ثابت'],['end','پایان ثابت']],t.constraint||'auto')+'</div>'
 basic+='<div class="full inline"><span>رنگ نوار</span><div class="palette">'+palette.map((c,i)=>act('color','','','data-k="'+i+'" title="رنگ '+fa(i+1)+'" style="'+paint(i)+'" class="'+(i===(t.color??a?.color??calc.by.get(parent)?.color??0)?'picked':'')+'"')).join('')+'</div>'+act('inherit','رنگ فاز')+'</div><div id="live" class="full"></div>'
 let timing=df('calcFinish','پایان دلخواه برای تنظیم مدت',null)+act('setduration','محاسبهٔ مدت تا این تاریخ','calendar-check','class="edge" style="align-self:end"')+f('atTime','ساعت قید',t.at!=null?clock(t.at):p.open,'time')+sel('cal','تقویم',[['project','روزهای کاری پروژه'],['office','شنبه تا چهارشنبه'],['all','همهٔ روزهای هفته']],t.cal)+df('deadline','مهلت تحویل',t.deadline)+f('deadlineTime','ساعت تحویل',t.deadline!=null?clock(t.deadline):p.close,'time')+f('reason','دلیل قفل یا تغییر',t.reason,'text','','full')+df('actual','شروع واقعی',t.actual)+f('actualTime','ساعت شروع واقعی',t.actual!=null?clock(t.actual):p.open,'time')+df('finished','پایان واقعی',t.finished)+f('finishedTime','ساعت پایان واقعی',t.finished!=null?clock(t.finished):p.close,'time')+df('pause','شروع توقف',t.pause)+df('resume','ازسرگیری',t.resume)+digits('remaining','باقی‌مانده (روز)',t.remaining)+digits('weight','وزن در پیشرفت فاز',t.weight??1,.001)+info('در زمان‌بندی خودکار، تاریخ شروع از تقویم و روابط محاسبه می‌شود. برای کار در حال اجرا، روزهای باقی‌مانده از پایان روز گزارش محاسبه می‌شوند.')
 let relations='<div class="depsbox">'+t.deps.map(relationRow).join('')+'</div>'+act('adddep','افزودن پیش‌نیاز','plus','class="edge full"')+info('FS پایان به شروع، SS شروع به شروع، FF پایان به پایان، SF شروع به پایان. فاصلهٔ منفی یعنی هم‌پوشانی. مبنای فاصله، تقویم پروژه است.')+(a?.succ.length?'<div class="full"><b>پس‌نیازها</b>'+a.succ.map(e=>'<div class="entry">'+esc(e.to.name)+' · '+e.type+' · '+nf(e.lag)+' روز</div>').join('')+'</div>':'')
 let prog=sel('method','روش اندازه‌گیری',[['manual','درصد دستی'],['qty','مقدار تأییدشده'],['steps','گام‌های وزنی']],t.method)+digits('planned','درصد برنامه‌ای دستی',t.planned,0,100)+digits('qty','مقدار مصوب',t.qty)+digits('done','مقدار پذیرفته‌شده',t.done)+f('unit','واحد',t.unit)+digits('rate','نرخ تولید روزانه',t.rate)+area('steps','گام‌ها، هر خط یک گام با وزن و وضعیت',(t.steps||[]).map(s=>(s.ok?'+':'-')+s.weight+' '+s.name).join('\n'))+info('نمونهٔ گام تکمیل‌شده «+۳۰ تحویل نقشه» و گام باز «-۷۰ اجرا». در روش مقداری، نرخ تولید برای برآورد مدت باقی‌مانده استفاده می‌شود.')+area('reportNote','گزارش اجرا و مدرک',t.reportNote)
 let risk=digits('optimistic','مدت خوش‌بینانه (روز)',t.optimistic)+digits('pessimistic','مدت بدبینانه (روز)',t.pessimistic)+info('برای تحلیل ریسک، مدت عادی بین این دو عدد قرار بگیرد.')+f('block','مانع یا علت تأخیر',t.block)+f('blockOwner','مسئول رفع مانع',t.blockOwner)+df('need','مهلت رفع مانع',t.need)+sel('review','وضعیت تأیید',['نیاز به بررسی ندارد','در انتظار بررسی','تأیید شده','رد شده'],t.review)+f('reviewer','بازبین',t.reviewer)+f('approver','صاحب حق تأیید',t.approver)+chk('requireApproval','تأیید برای تحویل به جانشین الزامی است',t.requireApproval)+area('ready','شرایط آمادگی و مجوزها',t.ready)+area('risk','ریسک، اثر و اقدام جبرانی',t.risk)+f('weekly','تعهد هفتگی',t.weekly)+sel('met','نتیجه تعهد',['ثبت نشده','به‌موقع','محقق نشد'],t.met)
 let costs=f('resource','منبع / ماشین مشترک',t.resource)+digits('load','درصد ظرفیت مصرفی',t.load??100,1,100)+digits('labor','نفرساعت',t.labor)+digits('machine','ماشین‌ساعت',t.machine)+digits('budget','بودجه (تومان)',t.budget)+digits('committed','تعهد خرید',t.committed)+digits('spent','هزینهٔ واقعی',t.spent)+digits('etc','هزینهٔ باقی‌مانده',t.etc)+area('material','مصالح، خرید و مصرف',t.material)
 let details=f('code','کد مرجع',t.code)+f('loc','بلوک، طبقه یا زون',t.loc)+f('discipline','رشته',t.discipline)+f('contractor','پیمانکار',t.contractor)+area('description','شرح فعالیت و حدود کار',t.description)+area('deliverable','خروجی و معیار پذیرش',t.deliverable)+area('evidence','مرجع نقشه، صورت‌جلسه، RFI یا شناسهٔ BIM',t.evidence)
 let panels=[basic,timing,relations,prog,risk,costs,details,'<div class="full" id="analysis"></div>']
 modal(id?'ویرایش '+(isG?'فاز':'تسک'):'افزودن تسک',panels.map((s,i)=>'<section class="panel formgrid" data-panel="'+i+'">'+s+'</section>').join(''),()=>{let n=readTask(),result=schedule(n),a=result.by.get(t.id),warnings=newExecutionAlerts(calc,result),key=JSON.stringify(n.tasks);
  if(warnings.length&&confirmed!==key){confirmed=key;$('.err').textContent='هشدار کنترل اجرا: '+warnings[0].message+(warnings.length>1?' (و '+fa(warnings.length-1)+' هشدار دیگر)':'')+'؛ برای ثبت واقعیت با وجود تعارض، دوباره تأیید کنید.';$('[data-act="save"]').textContent='تأیید و ذخیره با هشدار';return}
  apply(n,(old?'ویرایش':'ثبت')+' «'+a.name+'»',a.id)},old?'ذخیره تغییرات':'افزودن',id?act('delete','حذف','trash','class="danger" data-id="'+id+'"')+act('locate','','scan-line','data-id="'+id+'" title="نمایش در گانت"'):'',false,['مشخصات','زمان','روابط','پیشرفت','موانع','هزینه','مدارک','تحلیل'])
 const banner=document.createElement('div');banner.id='execution-review';banner.className='execution-review';banner.setAttribute('role','status');banner.hidden=true;$('.err').before(banner);syncTask();if(!old)read('name').focus()
}
function readTask(pre=false){
 let t=clone(editing),n=clone(p)
 t.name=v('name')||(pre?'فعالیت جدید':'');if(!t.name)throw Error('نام فعالیت الزامی است.')
 t.kind=v('kind');t.parent=+v('parent')
 for(let k of ['owner','code','priority','loc','contractor','discipline','description','deliverable','evidence'])t[k]=v(k);if(t.kind!=='group')JointworkRoster.assign(p,t,v('position'),t.owner)
 if(t.kind!=='group'){
 for(let k of ['duration','progress','optimistic','pessimistic','remaining','qty','done','planned','weight','rate','labor','machine','load','budget','etc','spent','committed']){if(!read(k).checkValidity())throw Error('مقدار «'+read(k).parentElement.textContent+'» معتبر نیست.');t[k]=val(k)}
 for(let k of ['constraint','reason','cal','method','unit','block','blockOwner','review','reviewer','approver','risk','weekly','met','reportNote','resource','material','ready'])t[k]=v(k)
 t.requireApproval=checked('requireApproval');t.at=t.constraint==='auto'?null:dtVal('at',p.open)
 if(t.at==null&&t.constraint!=='auto')throw Error('تاریخ مربوط به قید را وارد کنید.')
 t.actual=dtVal('actual',p.open);t.finished=dtVal('finished',p.close);t.deadline=dtVal('deadline',p.close)
 for(let k of ['pause','resume','need'])t[k]=dateVal(k)
 if(t.resume!=null&&(t.pause==null||t.resume<t.pause)||t.pause!=null&&(t.actual==null||day(t.pause)<day(t.actual)))throw Error('ترتیب شروع واقعی، توقف و ازسرگیری را بررسی کنید.')
 t.steps=v('steps').split('\n').filter(Boolean).map(l=>{let m=num(l).match(/^([+-]?)([0-9.]+)\s+(.+)$/);if(!m||!(+m[2]>0))throw Error('برای هر گام وزن و عنوان بنویسید.');return {name:m[3],weight:+m[2],ok:m[1]==='+'}})
 if(t.kind==='task'&&(t.optimistic!=null||t.pessimistic!=null)&&!(t.optimistic>0&&t.optimistic<=t.duration&&t.pessimistic>=t.duration))throw Error('در تب موانع، بازهٔ خوش‌بینانه و بدبینانه را متناسب با مدت اصلاح کنید.')
 if(t.kind==='mile'){t.duration=0;t.method='manual';t.progress=t.progress===100?100:0}
 if(t.method==='qty'&&!(t.qty>0)||t.method==='steps'&&!t.steps.length)throw Error('مقدار مصوب یا فهرست گام‌ها را در بخش پیشرفت تکمیل کنید.')
 if(editing.progress===100&&t.progress<100&&t.remaining===0&&editing.remaining===0)t.remaining=null;
 if(t.method==='qty'&&t.rate>0&&t.remaining==null)t.remaining=Math.max(0,(t.qty-t.done)/t.rate)
 t.deps=$$('.dep').map(el=>{let [id,type,lag]=[...el.querySelectorAll('select,input')].map(e=>e.value);if(!+id)throw Error('پیش‌نیاز را انتخاب کنید.');return {id:+id,type,lag:+lag}})
 }else t.deps=[]
 let i=n.tasks.findIndex(a=>a.id===t.id);if(i<0){n.nextId++;n.tasks.push(t)}else n.tasks[i]=t
 return n
}
function syncTask(){
 if(!editing||!read('kind'))return
 let g=v('kind')==='group',m=v('kind')==='mile'
 $('.forleaf').hidden=g;$$('.tabs button').forEach((b,i)=>b.hidden=g&&i>0&&i<6)
 read('duration').disabled=m;read('progress').disabled=!m&&v('method')!=='manual';read('at').disabled=false
 try{
 let n=readTask(true),nc=schedule(n),a=nc.by.get(editing.id),affected=nc.seq.filter(b=>b.id!==a.id&&calc.by.has(b.id)&&(calc.by.get(b.id).s!==b.s||calc.by.get(b.id).f!==b.f))
 const banner=$('#execution-review'),controlWarnings=a.executionAlerts||[],otherNew=newExecutionAlerts(calc,nc).filter(w=>w.id!==a.id);
 if(banner){banner.hidden=!controlWarnings.length&&!otherNew.length;banner.textContent=[...controlWarnings.slice(0,2).map(x=>x.message),...otherNew.slice(0,1).map(x=>x.name+': '+x.message),...(controlWarnings.length>2||otherNew.length>1?['جزئیات کامل در تب تحلیل'] : [])].join(' • ')}
 $('[data-act="save"]').textContent=p.tasks.some(t=>t.id===editing.id)?'ذخیره تغییرات':'افزودن';
 $('#live').innerHTML=stats([['شروع',short(a.s)],['پایان',short(a.f)],['پیشرفت',progress(a)]])+(affected.length?info(fa(affected.length)+' فعالیت دیگر تغییر می‌کند. جزئیات در تب تحلیل.'):'')+a.warnings.map(w=>'<p class="danger">'+esc(w)+'</p>').join('')
 let base=p.base[a.id]
 $('#analysis').innerHTML=stats([['شناسه',fa(a.id)],['ساختار کار',fa(a.wbs)],['وضعیت',stat(a)],['شروع زودترین',fmt(a.s)],['پایان زودترین',fmt(a.f)],['شروع دیرترین',fmt(a.ls)],['پایان دیرترین',fmt(a.lf)],['شناوری کل (روز)',nf(a.tf)],['شناوری آزاد (روز)',nf(a.ff)],['شروع مبنا',fmt(base?.s)],['پایان مبنا',fmt(base?.f)],['انحراف پایان نسبت مبنا',sign(a.delta)],['تأخیر تحقق تا گزارش',GanttAssistant.lateText(a.overdue)],['حداقل پایان برآوردی',fmt(a.earliestRemainingFinish)],['برآورد حداقل انحراف پایان (روز کاری)',nf(a.estimatedOverrun)],['برنامه‌ای ٪',nf(a.plan)],['شکاف پیشرفت',a.plan==null?'—':sign(a.pc-a.plan)],['مانده (روز)',a.left==null?'—':nf(a.left/a.calObj.h)],['مسیر تعیین‌کننده',a.driving?'بله':'خیر'],['بحرانی',a.critical?'بله':'خیر'],['پایان پروژه',fmt(nc.finish)],['PV',nf(a.pv)],['EV',nf(a.ev)],['AC',nf(a.spent)],['SPI',a.pv?nf(a.ev/a.pv):'—'],['CPI',a.spent?nf(a.ev/a.spent):'—'],['برآورد نهایی',a.spent!=null&&a.etc!=null?nf(a.spent+a.etc):'—']])+info('پیشرفت برنامه‌ای به‌صورت خطی روی تقویم مبنا برآورد می‌شود، مگر درصد دستی ثبت شود.')+affected.map(b=>'<p class="entry">'+esc(b.name)+' · '+short(calc.by.get(b.id).f)+' ← '+short(b.f)+'</p>').join('')+a.warnings.map(w=>'<p class="danger">'+esc(w)+'</p>').join('')
 $('.err').textContent=''
 }catch(e){$('#live').textContent=e.message;$('#analysis').textContent=e.message;const banner=$('#execution-review');if(banner){banner.hidden=false;banner.textContent=e.message;}}
}
function removeTask(id){
 let a=calc.by.get(id),ids=subIds(id),rels=calc.all.filter(b=>!ids.has(b.id)&&b.deps.some(e=>ids.has(e.id)))
 confirmAction('حذف '+(a.kind==='group'?'فاز':'تسک'),'«'+a.name+'»'+(ids.size>1?' و '+fa(ids.size-1)+' زیرمجموعه':'')+' حذف شود؟ '+(rels.length?'وابستگی در '+fa(rels.length)+' ردیف بعدی هم حذف می‌شود.':''),()=>{let n=clone(p);n.tasks=n.tasks.filter(t=>!ids.has(t.id));for(let t of n.tasks)t.deps=t.deps.filter(r=>!ids.has(r.id));apply(n,'حذف «'+a.name+'»')},'حذف',true)
}
function menu(el,items,id=0){
 pop.innerHTML=items.map(e=>e?act(e[0],esc(e[1]),e[2],'data-id="'+id+'" class="'+(e[3]||'')+'"'):'<hr>').join('')
 pop.hidden=false;let b=el.getBoundingClientRect()
 pop.style.left=Math.min(innerWidth-pop.offsetWidth-8,Math.max(8,b.right-pop.offsetWidth))+'px'
 pop.style.top=Math.max(5,Math.min(innerHeight-pop.offsetHeight-6,b.bottom+4))+'px'
}
function project(){
 let holidays=p.holidays.map(d=>fmt(d*DAY)).join('، ')
 modal('تنظیمات پروژه',grid(f('name','نام پروژه',p.name,'text','maxlength="120"','full')+area('goals','اهداف پروژه',p.goals||'',2)+area('scope','محدوده و استثناهای پروژه',p.scope||'',2)+df('start','آغاز پروژه',p.start)+df('target','موعد تعهد پروژه',p.target)+df('report','تاریخ گزارش',p.report)+sel('g','تقویم نمایش',[['fa','شمسی'],['en','میلادی']],p.g?'en':'fa')+f('open','آغاز شیفت',p.open,'time')+f('close','پایان شیفت',p.close,'time')+'<h3>روزهای تعطیل هفتگی</h3><div class="checkline">'+['شنبه','یکشنبه','دوشنبه','سه‌شنبه','چهارشنبه','پنجشنبه','جمعه'].map((st,i)=>chk('off'+((i+6)%7),st,p.off.includes((i+6)%7))).join('')+'</div>'+area('holidays','تعطیلات استثنایی با جداکنندهٔ ویرگول',holidays)+info('تاریخ‌ها با تقویم فعلی خوانده می‌شوند. تغییر نوع تقویم پس از ذخیره اعمال می‌شود. مبنای روز جاری تهران است.')),()=>{
 let n=clone(p)
 if(!v('name')||!v('start')||!v('report')||!v('open')||!v('close'))throw Error('نام، شروع پروژه، تاریخ گزارش و شیفت الزامی است.')
 n.name=v('name');n.goals=v('goals');n.scope=v('scope');n.open=v('open');n.close=v('close');n.start=dateVal('start')+tm(n.open);n.target=v('target')?dateVal('target')+tm(n.close):null;n.report=dateVal('report');n.g=v('g')==='en'
 n.off=[0,1,2,3,4,5,6].filter(i=>checked('off'+i));n.holidays=v('holidays').split(/[،,\n]/).map(s=>s.trim()).filter(Boolean).map(s=>day(parseDate(s,p.g)))
 shift=0;apply(n,'تنظیمات پروژه ذخیره شد')
 })
}
function views(){
 let names={actual:'بازهٔ اجرای واقعی',deps:'فلش وابستگی‌ها',holiday:'پس‌زمینهٔ تعطیلات',critical:'مسیر بحرانی',base:'نوار برنامهٔ مبنا',float:'شناوری کل',deadline:'نشان مهلت',compact:'ردیف فشرده',report:'خط تاریخ گزارش'}
 modal('نمایش گانت',grid(Object.entries(names).map(([k,s])=>chk(k,s,opts[k])).join('')+sel('label','برچسب نوار',[['percent','درصد پیشرفت'],['name','عنوان'],['owner','مسئول'],['none','بدون برچسب']],opts.label)+digits('near','آستانهٔ نزدیک بحرانی (روز)',opts.near,0,365)+'<h3>ستون‌های جدول</h3>'+info('در نمای بزرگ، نام مسئول و سمت به صورت کامل خوانده می‌شود؛ در فضای باریک مشخصات زیر نام فعالیت قرار می‌گیرند.')+'<div class="checkline">'+Object.entries(columns).map(([k,[s]])=>'<label class="chip"><input type="checkbox" name="col-'+k+'" '+(opts.columns.includes(k)?'checked':'')+'>'+s+'</label>').join('')+'</div>'),()=>{
 for(let k in names)opts[k]=checked(k)
 opts.label=v('label');opts.near=val('near')??2;opts.columns=Object.keys(columns).filter(k=>checked('col-'+k));saveOpts();closeModal();render()
 },'اعمال',act('baseline','مدیریت مبنا','flag'))
}
function saveOpts(){try{localStorage.setItem('jwOpts3',JSON.stringify(opts));localStorage.setItem('jwDensity',opts.compact?'compact':'comfortable')}catch{}}
function filters(){
 let fs=[['','همه'],['critical','بحرانی'],['near','نزدیک به بحرانی'],['driving','تعیین‌کنندهٔ تحویل'],['late','دارای تأخیر'],['warn','دارای هشدار'],['block','مانع باز'],['mile','نقاط عطف'],['resources','تداخل منابع'],['upcoming','برنامهٔ پیش رو'],'تکمیل شده','شروع نشده','در حال اجرا','متوقف']
 modal('فیلتر فعالیت‌ها',grid(sel('mode','وضعیت یا نوع',fs,filter.mode)+sel('owner','مسئول',[['','همه'],...new Set(p.tasks.map(a=>a.owner).filter(Boolean))],filter.owner)+sel('group','فاز',[['','همه'],...calc.all.filter(a=>a.kind==='group').map(a=>[a.id,a.name])],filter.group)+digits('days','افق برنامهٔ پیش رو (روز)',filter.days||21,1,730)),()=>{
 filter={mode:v('mode'),owner:v('owner'),group:v('group')};if(filter.mode==='upcoming')filter.days=val('days');closeModal();render();board.scrollTop=0
 },'اعمال فیلتر',act('unfilter','پاک کردن'))
}
function baseline(){
 let versions=p.versions||[]
 modal('برنامهٔ مبنا',grid(info('هر مبنا نسخه‌ای از شروع، پایان و پیشرفت فعلی فعالیت‌هاست. انتخاب یک نسخه فقط مرجع مقایسه را تغییر می‌دهد.')+f('bname','عنوان مبنای جدید','نسخه '+fa(versions.length+1),'text','maxlength="100"','full')+'<div class="full">'+versions.map((b,i)=>'<div class="entry inline"><span>'+esc(b.name)+' · '+fmt(b.date)+'</span><div class="fill"></div>'+act('usebase',i===(p.baseIdx??0)?'مبنای جاری':'انتخاب','','data-index="'+i+'" class="'+(i===(p.baseIdx??0)?'active':'edge')+'"')+'</div>').join('')+'</div>'),()=>{
 if(!v('bname'))throw Error('عنوان نسخه را وارد کنید.')
 let n=clone(p);n.base=snapshot(p);n.baseIdx=n.versions.length;n.versions.push({date:today,name:v('bname'),data:n.base});opts.base=true;apply(n,'مبنای جدید ثبت شد')
 },'ثبت مبنای جدید')
}
function scenarioStart(){
 if(scenario){compare();return}
 scenario=clone(db);p=scenario;undo=[];redo=[];window.dispatchEvent(new Event('jwprojectchange'));render();toast('تغییرات تا زمان تأیید فقط در سناریو اعمال می‌شوند.')
}
function compare(){
 if(!scenario)return
 let old=schedule(db),next=schedule(scenario)
 let diffs=next.all.filter(a=>{let b=old.by.get(a.id);return !b||b.s!==a.s||b.f!==a.f||b.pc!==a.pc||b.tf!==a.tf||JSON.stringify(db.tasks.find(x=>x.id===a.id))!==JSON.stringify(p.tasks.find(x=>x.id===a.id))})
 let removed=old.all.filter(x=>!next.by.has(x.id)),sum=arr=>arr.reduce((s,t)=>s+(t.budget||0),0)
 modal('مقایسه با برنامهٔ جاری',stats([['تحویل قبلی',fmt(old.finish)],['تحویل پیشنهادی',fmt(next.finish)],['تغییر (روز)',sign(next.main.diff(old.finish,next.finish)/next.main.h)],['تغییر بودجه',sign(sum(next.seq)-sum(old.seq))],['هشدارها',fa(next.seq.filter(a=>a.warnings.length).length)],['حذف‌شده',fa(removed.length)]])+'<h3>فعالیت‌های متأثر</h3>'+diffs.map(a=>{let b=old.by.get(a.id);return '<div class="entry"><b>'+esc(a.name)+'</b><p>'+(b?'پایان قبلی '+fmt(b.f)+' · پایان جدید '+fmt(a.f)+' · تغییر شناوری '+sign(a.tf-b.tf):'فعالیت جدید')+'</p>'+a.warnings.map(w=>'<span class="danger">'+esc(w)+'</span>').join(' ')+'</div>'}).join('')+removed.map(a=>'<p class="danger">حذف '+esc(a.name)+'</p>').join('')+area('reason','شرح تصمیم و تأییدکننده',''),()=>{
 let n=scenario,t=v('reason');if(!window.JWGanttHost&&storeOK&&(JSON.parse(localStorage.getItem(storageKey))?.rev??null)!==headToken)throw Error('نسخهٔ پایه در برگهٔ دیگری تغییر کرده است. ابتدا از سناریو خروجی بگیرید و صفحه را بازخوانی کنید.');p=db;scenario=null;try{apply(n,'اعمال سناریو '+t)}catch(e){scenario=p=n;throw e}undo=[];redo=[];window.dispatchEvent(new Event('jwprojectchange'))
 },'تأیید و اعمال')
}
function saveFile(data,file,mime){
 const url=URL.createObjectURL(new Blob([data],{type:mime}));let a=document.createElement('a');a.href=url;a.download=file;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),3000)
}
function csv(){
 let keys=Object.keys(columns)
 let rows=[['شناسه','نام فعالیت',...keys.map(k=>columns[k][0])],...rowsNow.map(a=>[a.id,a.name,...keys.map(k=>k==='owner'?a.owner:value(a,k).replace(/&#(\d+);/g,(_,code)=>String.fromCharCode(+code)))])]
 saveFile('\uFEFF'+rows.map(r=>r.map(s=>{s=String(s??'');return '"'+(/^[=+@\-]/.test(s)?"'":'')+s.replaceAll('"','""')+'"'}).join(',')).join('\r\n'),'Gantt.csv','text/csv;charset=utf-8')
}
$('#restore').onchange=async e=>{
 try{
 let file=e.target.files[0];if(!file)return
 if(file.size>10000000)throw Error()
 let n=JSON.parse(await file.text())
 if(!Array.isArray(n.tasks)||!Array.isArray(n.versions)||!Array.isArray(n.log)||!Array.isArray(n.off)||!Array.isArray(n.holidays)||!n.base||typeof n.name!=='string'||!Number.isFinite(n.start)||!Number.isFinite(n.report)||n.tasks.length>3000)throw Error()
 for(let t of n.tasks){
 if(!Array.isArray(t.deps)||!t.deps.every(x=>Number.isSafeInteger(x.id)&&Number.isFinite(x.lag))||typeof t.name!=='string'||t.owner&&typeof t.owner!=='string')throw Error()
 for(let key of ['at','actual','finished','deadline','resume','pause','duration','progress','remaining','weight','budget','planned'])if(t[key]!=null&&(!Number.isFinite(t[key])||Math.abs(t[key])>1e15))throw Error()
 }
 const validTime=x=>Number.isFinite(x)&&Math.abs(x)<DAY*100000
 if(!validTime(n.start)||!validTime(n.report)||n.target!=null&&!validTime(n.target))throw Error()
 for(let b of [n.base,...n.versions.map(x=>x.data)])for(let [key,t] of Object.entries(b))if(!Number.isSafeInteger(+key)||!validTime(t.s)||!validTime(t.f))throw Error()
 n.nextId=Math.max(0,...n.tasks.map(t=>t.id),...Object.keys(n.base).map(Number))+1
 schedule(n);confirmAction('بازیابی پشتیبان','برنامه «'+n.name+'» با '+fa(n.tasks.length)+' ردیف جایگزین برنامه فعلی شود؟',()=>{clearView();n.projectId=uidProject();apply(n,'برنامه بازیابی شد')},'بازیابی')
 }catch{toast('فایل پشتیبان معتبر نیست.')}finally{e.target.value=''}
}
function clearView(){query='';$('#search').value='';folded.clear();filter={};shift=0;zoom=board.clientWidth<1080?0:2}
function printPage(){
 let old=[shift,zoom,opts.columns];shift=0;zoom=0;opts.columns=[]
 document.body.classList.add('printing');render()
 window.onafterprint=()=>{document.body.classList.remove('printing');[shift,zoom,opts.columns]=old;render();window.onafterprint=null};window.print()
}
function fixBindings(){let group=+v('parent');if(group&&editing)editing.color=null}
function showActivityDetail(id){
 const t=calc.by.get(id);if(!t)return;
 const raw=p.tasks.find(x=>x.id===id)||t,base=p.base?.[id],g=t.kind==='group',m=t.kind==='mile';
 const tag=g?'گروه / فاز':m?'نقطه عطف':'فعالیت';
 const text=(x)=>x==null||x===''?'—':esc(x);
 const date=x=>x==null?'—':esc(fmt(x));
 const field=(label,value)=>'<div class="detail-field"><span>'+esc(label)+'</span><b>'+value+'</b></div>';
 const section=(label,content)=>'<section class="task-detail-section"><h3>'+esc(label)+'</h3>'+content+'</section>';
 const paragraph=x=>'<p class="task-detail-text">'+esc(x)+'</p>';
 const rel=(t.deps||[]).map(d=>'<li><span>'+esc(calc.by.get(d.id)?.name||'فعالیت')+'</span><small dir="ltr">'+esc(d.type)+' · '+nf(d.lag||0)+'</small></li>').join('');
 const successors=(t.succ||[]).map(d=>'<li><span>'+esc(d.to?.name||'فعالیت')+'</span><small dir="ltr">'+esc(d.type)+' · '+nf(d.lag||0)+'</small></li>').join('');
 const org=[raw.rosterSection,raw.rosterUnit].filter(Boolean).filter((x,i,a)=>a.indexOf(x)===i).join(' / ');
 let content='<div class="detail-task-heading"><div class="detail-kicker">'+esc(tag)+' · '+esc(t.wbs||'')+' '+(t.critical?'<span class="critical-tag">بحرانی</span>':'')+'</div><h2>'+esc(t.name)+'</h2><span class="detail-state">'+esc(stat(t))+'</span></div>';
 content+=section('مسئولیت','<div class="detail-fields">'+field('مسئول',text(t.owner||'بدون مسئول'))+field('سمت',text(raw.rosterRole))+field('واحد / بخش',text(org||raw.discipline))+field('فاز مادر',text(calc.by.get(t.parent)?.name))+'</div>');
 content+=section('زمان و پیشرفت','<div class="detail-fields">'+field('شروع برنامه',date(t.s))+field('پایان برنامه',date(t.controlFinish??t.f))+(t.controlFinish!=null&&t.controlFinish!==t.f?field('پایان پیش‌بینی‌شده',date(t.f)):'')+field('مدت کاری',nf(t.length/t.calObj.h)+' روز')+field('پیشرفت',progress(t))+(base?field('پایان مبنا',date(base.f))+field('انحراف پایان نسبت مبنا',sign(t.delta)+' روز'):'')+(raw.actual!=null?field('شروع واقعی',date(raw.actual)):'')+(raw.finished!=null?field('پایان واقعی',date(raw.finished)):'')+(!g&&t.tf!=null?field('شناوری کل',nf(t.tf)+' روز'):'')+'</div><div class="detail-progress"><span style="width:'+Math.max(0,Math.min(100,t.pc||0))+'%"></span></div>');
 if(t.executionAlerts?.length)content+=section('کنترل اجرا تا '+fmt(p.report),'<div class="detail-fields">'+GanttAssistant.executionFacts(p,t).map(([k,v])=>field(k,text(v))).join('')+'</div>');
 if(raw.description&&raw.description!==t.name)content+=section('شرح فعالیت',paragraph(raw.description));
 if(raw.deliverable)content+=section('خروجی و معیار پذیرش',paragraph(raw.deliverable));
 if(rel||successors)content+=section('روابط و وابستگی‌ها',(rel?'<h4>پیش‌نیازها</h4><ul class="detail-relations">'+rel+'</ul>':'')+(successors?'<h4>جانشین‌ها</h4><ul class="detail-relations">'+successors+'</ul>':''));
 if(raw.block||raw.reason||raw.reportNote||raw.risk||t.warnings?.length)content+=section('موانع و یادداشت‌ها',[raw.block,raw.reason,raw.reportNote,raw.risk].filter(Boolean).map(paragraph).join('')+(t.warnings?.length?'<ul class="detail-warnings">'+t.warnings.map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul>':''));
 if(raw.evidence)content+=section('مدارک',paragraph(raw.evidence));
 modal('جزئیات فعالیت',content,null,'',act('edit','ویرایش فعالیت','pencil-line','class="primary" data-id="'+id+'"')+act('locate','نمایش در گانت','scan-line','class="edge" data-id="'+id+'"'));
 dlg.classList.add('task-detail-dialog');dlg.querySelector('.scroll').scrollTop=0;
}
function handle(b){
 let id=+b.dataset.id,a=b.dataset.act,i=+b.dataset.index,t=calc.by.get(id)
 if(a!=='calendar'&&!a.startsWith('cal')&&a!=='pick')$('.calendar')?.remove()
 pop.hidden=true;tip.hidden=true
 switch(a){
 case 'setduration':{
 let q=readTask(true),a=schedule(q).by.get(editing.id),vEnd=dateVal('calcFinish')
 if(vEnd==null||a.constraint==='end'||a.actual!=null||a.kind!=='task')throw Error('یک فعالیت بدون پایان ثابت و بدون شروع واقعی و تاریخ پایان دلخواه انتخاب کنید.')
 let c=a.calObj,d=c.diff(a.s,vEnd+c.close)/c.h
 if(d<=0||!c.work(day(vEnd)))throw Error('پایان باید روز کاری و بعد از شروع باشد.')
 read('duration').value=d;tab(0);return syncTask()
 }
 case 'add':return edit()
 case 'detail':return showActivityDetail(id)
 case 'edit':return edit(id)
 case 'child':return edit(0,id)
 case 'after':return edit(0,t.parent,'task',id)
 case 'delete':return removeTask(id)
 case 'save':return saveFn?.()
 case 'cancel':return closeModal()
 case 'tab':return tab(i)
 case 'locate':closeModal();return reveal(id)
 case 'calendar':return calOpen(b.dataset.for)
 case 'calprev':return calOpen(calInput.name,calBase-DAY)
 case 'calnext':return calOpen(calInput.name,+$('.calendar').dataset.next)
 case 'pick':calInput.value=b.dataset.t?fmt(+b.dataset.t):'';$('.calendar').remove();calInput.dispatchEvent(new Event('change',{bubbles:true}));return
 case 'adddep':$('.depsbox').insertAdjacentHTML('beforeend',relationRow());return
 case 'deldep':b.closest('.dep').remove();return syncTask()
 case 'color':editing.color=+b.dataset.k;$$('.palette button').forEach(x=>x.classList.toggle('picked',x===b));return
 case 'inherit':editing.color=null;$$('.palette button').forEach(x=>x.classList.remove('picked'));return
 case 'fold':folded.has(id)?folded.delete(id):folded.add(id);break
 case 'foldall':let groups=calc.all.filter(a=>a.kind==='group');folded=groups.some(a=>!folded.has(a.id))?new Set(groups.map(a=>a.id)):new Set();break
 case 'undo':return back(false)
 case 'redo':return back(true)
 case 'search':if(p.tasks.length>60)return setLargePanel(true,true);let input=$('#search');input.hidden=!input.hidden;if(!input.hidden){input.focus();return}input.value=query='';break
 case 'density':{
 const offset=board.scrollTop/viewContext.rh;
 opts.compact=!opts.compact;
 saveOpts();
 render();
 board.scrollTop=offset*viewContext.rh;
 return;
 }
 case 'critical':opts.critical=!opts.critical;saveOpts();break
 case 'more':return menu(b,[['edit','ویرایش','pencil-line'],[t.kind==='group'?'child':'after',t.kind==='group'?'افزودن زیرکار':'افزودن جانشین','plus'],['locate','یافتن روی نمودار','scan-line'],['up','یک ردیف بالاتر','arrow-up'],['down','یک ردیف پایین‌تر','arrow-down'],null,['delete','حذف','trash','danger']],id)
 case 'up':case 'down':{let n=clone(p),items=n.tasks.filter(x=>x.parent===t.parent),j=items.findIndex(x=>x.id===id),other=items[j+(a==='up'?-1:1)];if(!other)return toast('به انتهای گروه رسیده‌اید.');let x=n.tasks.indexOf(items[j]),y=n.tasks.indexOf(other);[n.tasks[x],n.tasks[y]]=[n.tasks[y],n.tasks[x]];return apply(n,'ترتیب فعالیت‌ها تغییر کرد')}
 case 'view':return views()
 case 'filter':if(p.tasks.length>60)return setLargePanel(!largePanelOpen);return filters()
 case 'advanced-filter':return filters()
 case 'unfilter':filter={};closeModal();break
 case 'warnings':filter={mode:'warn'};break
 case 'scenario':return scenarioStart()
 case 'compare':return compare()
 case 'drop':return confirmAction('خروج از سناریو','تغییرات آزمایشی کنار گذاشته شوند؟',()=>{p=db;scenario=null;undo=[];redo=[];window.dispatchEvent(new Event('jwprojectchange'));closeModal();clearView();render()},'کنار گذاشتن',true)
 case 'scale':return menu(b,['کل برنامه','ماهانه','هفتگی','روزانه','ساعتی'].map((s,i)=>['scale'+i,s,zoom===i?'check':'']))
 case 'zoomin':case 'zoomout':case 'scale0':case 'scale1':case 'scale2':case 'scale3':case 'scale4':return changeZoom(a.startsWith('scale')?+a.slice(-1):zoom+(a==='zoomin'?1:-1),null,a==='scale0')
 case 'prev':case 'next':shift+=(a==='prev'?-1:1)*Math.max(1,Math.round((board.clientWidth-railW)/scaleW*.65));return renderTimeline()
 case 'today':return jump(today-(board.clientWidth-railW)/scaleW*DAY/2)
 case 'expand':{
 const expanded=document.body.classList.toggle('fullscreen');
 b.innerHTML=ic(expanded?'minimize':'maximize');
 b.title=expanded?'خروج از تمام صفحه':'تمام صفحه';
 b.setAttribute('aria-label',b.title);
 if(window.JWGanttHost)window.parent.postMessage({
   type:'jointwork-gantt-expand',projectId:new URLSearchParams(location.search).get('projectId'),expanded
 },location.origin);
 break;
 }
 case 'project':return menu(b,[['settings','تنظیمات پروژه و تقویم','settings'],['baseline','برنامه‌های مبنا','flag'],['analysis','تحلیل گانت','chart-no-axes-gantt'],['log','تاریخچهٔ تغییرات','rotate-ccw'],null,['new','شروع برنامهٔ خالی','square-plus'],['example','بارگذاری نمونه','folder-open']])
 case 'settings':return project()
 case 'new':case 'example':return confirmAction('جایگزینی برنامه','برنامهٔ فعلی جایگزین می‌شود. برای نگهداری جداگانه ابتدا از منوی خروجی پشتیبان بگیرید.',()=>{clearView();apply(seed(a==='new'),'برنامه جایگزین شد')},'ادامه',true)
 case 'baseline':return baseline()
 case 'usebase':{let n=clone(p);n.base=n.versions[i].data;n.baseIdx=i;opts.base=true;return apply(n,'مرجع مقایسه تغییر کرد')}
 case 'analysis':return analysisView()
 case 'simulate':return simulate()
 case 'log':return modal('تاریخچهٔ تغییرات',p.log.map(o=>'<div class="entry">'+esc(o.title)+'<br><small>'+esc(new Date(o.time).toLocaleString('fa-IR'))+'</small></div>').join('')||'هنوز تغییری ثبت نشده است.')
 case 'files':return menu(b,[['backup','پشتیبان JSON','download'],...(!window.JWGanttHost?[['restore','بازیابی از فایل','upload']]:[]),['csv','جدول CSV','file-spreadsheet'],['print','چاپ و PDF','printer'],null,['undo','واگرد','undo-2'],['redo','انجام دوباره','redo-2']])
 case 'backup':return saveFile(JSON.stringify(p,null,2),'Gantt-'+D(today)+'.json','application/json')
 case 'restore':if(window.JWGanttHost)return toast('بازیابی کل پروژه از مسیر پشتیبان‌گیری سرور انجام می‌شود.');return $('#restore').click()
 case 'csv':return csv()
 case 'print':return printPage()
 }
 render()
}
document.addEventListener('click',e=>{
 let b=e.target.closest('[data-act]')
 if(!b){let row=e.target.closest('#body .r[data-row]');if(row&&p.tasks.length>60){try{showActivityDetail(+row.dataset.row)}catch(err){error(err.message)}return}pop.hidden=true;if(!e.target.closest('.calendar'))$('.calendar')?.remove();return}
 if(b.classList.contains('bar')&&suppressClick){suppressClick=false;return}
 try{handle(b)}catch(err){error(err.message)}
})
dlg.addEventListener('input',e=>{if(editing){if(e.target.name==='at'&&v('constraint')==='auto')read('constraint').value='early';syncTask()}})
dlg.addEventListener('change',e=>{if(editing){if(e.target.name==='position'){let r=JointworkRoster.rows(p).find(x=>x.id===v('position'));if(r)read('owner').value=r.name}if(e.target.name==='parent')fixBindings();if(e.target.name==='at'&&v('constraint')==='auto')read('constraint').value='early';syncTask()}})
dlg.addEventListener('cancel',e=>{e.preventDefault();if($('.calendar'))$('.calendar').remove();else closeModal()})
document.addEventListener('keydown',e=>{
 if(dlg.open){if(e.key==='Enter'&&(e.ctrlKey||e.metaKey))try{saveFn?.()}catch(err){error(err.message)}return}
 if(e.key==='Escape'&&workspacePage==='gantt'){
  tip.hidden=true;
  if(!pop.hidden){pop.hidden=true;return}
  if(document.body.classList.contains('large-chat-open'))return setAssistant(false);
  if(largePanelOpen&&p.tasks.length>60)return setLargePanel(false);
  if(!$('#search').hidden&&p.tasks.length<=60)return $('[data-act=search]').click();
  if(document.body.classList.contains('fullscreen'))$('[data-act=expand]').click();
 }
 if(workspacePage!=='gantt'||['INPUT','TEXTAREA','SELECT'].includes(e.target.tagName)||e.target.isContentEditable)return
 if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){e.preventDefault();back(e.shiftKey)}
 if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='g'&&!isFlat()){
  e.preventDefault();
  $('[data-act=foldall]')?.click();
 }
 if(e.key==='Insert')edit()
})
$('#search').oninput=e=>{query=e.target.value.trim();render();board.scrollTop=0}
let oldRow=null,suppressClick=false,pan=null
function showTip(x,y,html){tip.innerHTML=html;tip.hidden=false;tip.style.left=Math.max(6,Math.min(x+16,innerWidth-tip.offsetWidth-10))+'px';tip.style.top=Math.max(6,Math.min(y+14,innerHeight-tip.offsetHeight-9))+'px'}
board.onpointermove=e=>{
 if(pan){
 let d=(pan.x-e.clientX)/pan.pixel
 if(Math.abs(pan.x-e.clientX)>3||pan.started){pan.started=true;if(Math.abs(shift-pan.old-d)>.0001){shift=pan.old+d;renderTimeline()}}
 return
 }
 if(drag){
 let dx=e.clientX-drag.x;if(!drag.active&&Math.abs(dx)<5)return
 let t=drag.a,c=t.calObj;drag.active=true;drag.el.classList.add('dragging')
 let delta=zoom===4?Math.round(dx/scaleW*24)*60:Math.round(dx/scaleW)*DAY
 drag.delta=delta
 let px=delta/DAY*scaleW
 if(drag.resize){drag.el.style.width=Math.max(6,drag.width+px)+'px';drag.duration=Math.max(1/c.h,(t.length+c.diff(t.f,t.f+delta))/c.h);showTip(e.clientX,e.clientY,nf(drag.duration)+' روز کاری')}
 else {drag.el.style.left=drag.l+px+'px';showTip(e.clientX,e.clientY,fmt(t.s+delta)+' • '+fa(clock(t.s+delta)))}
 return
 }
 let b=e.target.closest('.bar'),row=e.target.closest('[data-row]'),id=b?.dataset.id||row?.dataset.row
 if(oldRow!==id){$$('.hot').forEach(x=>x.classList.remove('hot'));if(id)$$('[data-row="'+id+'"]').forEach(x=>x.classList.add('hot'));oldRow=id}
 if((!b&&!e.target.closest('.tree'))||e.pointerType==='touch'){tip.hidden=true;return}
 let a=calc.by.get(+id)
 showTip(e.clientX,e.clientY,'<b>'+esc(a.name)+'</b>'+short(a.s)+' تا '+short(a.f)+' · '+progress(a)+'<br>'+esc(a.owner||'')+(a.tf!=null?' · شناوری '+nf(a.tf)+' روز':'')+(a.warnings.length?'<p class="danger">'+esc(a.warnings[0])+'</p>':'')+info(p.tasks.length>60?'برای مشاهده جزئیات کلیک کنید':'برای ویرایش کلیک کنید'))
}
let zoomWheel=0,lastZoomWheel=0,panWheel=0,wheelFrame=0;
$('#timeline').addEventListener('wheel',e=>{
 if(workspacePage!=='gantt'||board.classList.contains('list-only')||drag||pan||e.ctrlKey||e.metaKey)return;
 const intent=JointworkTimeline.wheelIntent(e,board.clientHeight);
 if(intent.kind==='zoom'){
  e.preventDefault();
  const now=performance.now(),delta=intent.delta;
  if(now-lastZoomWheel>240||Math.sign(zoomWheel)!==Math.sign(delta))zoomWheel=0;
  zoomWheel+=delta;lastZoomWheel=now;
  if(Math.abs(zoomWheel)>=45){const direction=zoomWheel<0?1:-1;zoomWheel=0;changeZoom(zoom+direction,e.clientX-$('#timeline').getBoundingClientRect().left)}
  return;
 }
 if(intent.kind==='pan'){
  e.preventDefault();panWheel+=intent.delta;
  if(!wheelFrame)wheelFrame=requestAnimationFrame(()=>{wheelFrame=0;shift+=panWheel/scaleW;panWheel=0;tip.hidden=true;pop.hidden=true;renderTimeline()});
 }
},{passive:false});
board.onpointerleave=()=>{if(!drag)tip.hidden=true;$$('.hot').forEach(x=>x.classList.remove('hot'));oldRow=null}
board.addEventListener('pointerdown',e=>{
 let b=e.target.closest('.bar');suppressClick=false
 if(!b&&e.target.closest('#plot,#timehead')&&e.button===0){
 pan={x:e.clientX,old:shift,pixel:scaleW,started:false};$('#timeline').setPointerCapture(e.pointerId);return
 }
 if(!b||e.button!==0||b.classList.contains('summary')||(!scenario&&window.JWGanttHost?.initial.editable===false))return
 let a=calc.by.get(+b.dataset.id)
 if(a.actual!=null||['fixed','end'].includes(a.constraint))return
 b.setPointerCapture(e.pointerId)
 drag={a,el:b,x:e.clientX,l:parseFloat(b.style.left),width:b.offsetWidth,resize:e.target.classList.contains('end')}
})
board.onpointercancel=()=>{board.classList.remove('resizing');pan=null;drag=null;render()}
board.onpointerup=()=>{pan=null;
 if(!drag)return
 let d=drag;drag=null;if(!d.active)return
 suppressClick=true;tip.hidden=true
 if(!d.delta){render();return}
 let n=clone(p),t=n.tasks.find(t=>t.id===d.a.id)
 if(d.resize){t.duration=d.duration;if(t.optimistic>t.duration||t.pessimistic<t.duration&&t.pessimistic!=null){render();return toast('مدت خارج از بازهٔ ریسک است. در فرم ویرایش، تب موانع را بررسی کنید.')}}else{t.at=d.a.s+d.delta;t.constraint='early'}
 try{let sc=schedule(n),a=sc.by.get(t.id);if(d.resize&&a.f===d.a.f||!d.resize&&a.s===d.a.s){render();return toast('تقویم یا پیش‌نیاز اجازهٔ تغییر بیشتر نمی‌دهد.')}
 apply(n,(d.resize?'تغییر مدت':'جابه‌جایی')+' «'+t.name+'»')}catch(err){render();toast(err.message)}
}
window.addEventListener('resize',()=>{pop.hidden=true;$('.calendar')?.remove();render()})
board.addEventListener('scroll',()=>{tip.hidden=true;pop.hidden=true;let r=$('#rail');if(r.classList.contains('wide')&&Math.abs(r.scrollTop-board.scrollTop)>1)r.scrollTop=board.scrollTop})
$('#rail').addEventListener('scroll',()=>{let r=$('#rail');if(r.classList.contains('wide')&&Math.abs(r.scrollTop-board.scrollTop)>1)board.scrollTop=r.scrollTop})
function analysisView(){
 const ts=calc.seq,sum=(k,list=ts)=>list.reduce((a,b)=>a+(Number(b[k])||0),0),work=ts.filter(t=>t.kind==='task'),weight=sum('weight',work)
 const commitments=ts.filter(t=>t.weekly),pending=commitments.filter(t=>t.met==='ثبت نشده'),risks=work.filter(t=>t.optimistic&&t.pessimistic&&t.actual==null&&t.pc===0),ev=sum('ev'),pv=sum('pv'),spent=sum('spent'),allMoney=work.length&&work.every(t=>t.budget!=null&&t.spent!=null&&t.pv!=null)
 let dates=[['تاریخ گزارش',fmt(p.report)],['تحویل پیش‌بینی‌شده',fmt(calc.finish)],['موعد تعهد',fmt(p.target)],['اختلاف با تعهد',p.target?sign(calc.main.diff(p.target,calc.finish)/calc.main.h)+' روز':'—'],['پیشرفت وزنی',weight?nf(work.reduce((a,t)=>a+t.pc*t.weight,0)/weight)+'٪':'—'],['تعداد هشدارها',nf(ts.filter(t=>t.warnings.length).length)]]
 let perf=[['بودجهٔ ثبت‌شده',sum('budget')?nf(sum('budget')):'—'],['هزینهٔ ثبت‌شده',spent?nf(spent):'—'],['تعهد خرید',sum('committed')?nf(sum('committed')):'—'],['شاخص زمان SPI',allMoney&&pv?nf(ev/pv):'—'],['شاخص هزینه CPI',allMoney&&spent?nf(ev/spent):'—'],['تحقق تعهدات PPC',commitments.length?nf(100*commitments.filter(t=>t.met==='به‌موقع').length/commitments.length)+'٪':'—']]
 let drivers=ts.filter(a=>a.driving).sort((a,b)=>a.s-b.s)
 let res=ts.filter(a=>a.warnings.length).map(a=>'<div class="entry"><b>'+esc(a.name)+'</b><p>'+esc(a.warnings.join(' • '))+'</p></div>').join('')
 modal('تحلیل گانت',stats(dates)+'<h3>فعالیت‌های تعیین‌کنندهٔ تحویل</h3><p>'+drivers.map(t=>esc(t.name)).join('، ')+'</p>'+stats(perf)+info('هزینه‌ها به تومان‌اند. برای شاخص‌های هزینه و زمان، همهٔ فعالیت‌ها به بودجه، مبنا یا درصد برنامه‌ای و هزینهٔ واقعی نیاز دارند. PPC از '+nf(commitments.length)+' تعهد ثبت‌شده در کل برنامه محاسبه می‌شود. '+nf(pending.length)+' مورد هنوز تعیین تکلیف نشده است.')+'<h3>ریسک زمان تحویل</h3>'+info('از میان فعالیت‌های شروع‌نشده، '+nf(risks.length)+' کار بازهٔ خوش‌بینانه و بدبینانه دارند. مدل، مدت آن‌ها را مستقل و با توزیع مثلثی در نظر می‌گیرد. سایر مدت‌ها و قیود ثابت‌اند.')+(risks.length?act('simulate','شبیه‌سازی ۳۰۰ سناریو','git-branch','class="edge"'):'')+'<div id="sims"></div>'+(res?'<h3>تعارض‌ها و موانع</h3>'+res:''))
}
function simulate(){
 let n=clone(p),ts=n.tasks.filter(t=>t.optimistic&&t.pessimistic&&t.actual==null&&pct(t)===0&&t.kind==='task'),m=ts.map(t=>t.duration),fin=[]
 for(let j=0;j<300;j++){
 ts.forEach((t,i)=>{let l=t.optimistic,h=t.pessimistic,u=Math.random();t.duration=h===l?h:u<(m[i]-l)/(h-l)?l+Math.sqrt(u*(h-l)*(m[i]-l)):h-Math.sqrt((1-u)*(h-l)*(h-m[i]))})
 fin.push(schedule(n).finish)
 }
 fin.sort((a,b)=>a-b)
 $('#sims').innerHTML=stats([['تحویل P50',fmt(fin[149])],['تحویل P80',fmt(fin[239])],['تحویل P90',fmt(fin[269])]])+info('در ۸۰٪ اجراهای این مدل، تحویل تا تاریخ P80 رخ داده است. این تاریخ‌ها تخمینی‌اند.')
}

// Local assistant: deterministic management reports plus approval-gated proposals.
(function initGanttChat(){
 const F=window.JWFlow,A=GanttAssistant,form=$('#gchat-form'),input=$('#gchat-input'),send=$('#gchat-send'),panel=$('#gchat-panel'),messages=$('#gchat-messages'),history=$('#gchat-history'),model=$('#gchat-model'),note=$('#gchat-note'),check=$('#gchat-check');
 const local=!!window.JWGanttHost||location.protocol==='http:'&&['127.0.0.1','localhost'].includes(location.hostname);
 let service=null,busy=false,pending=null,turns=[],previous='',saved='',lastReply=null,lastOutcome='',listPreference='titles';
 try{listPreference=localStorage.getItem('jwAssistantListPreference')==='details'?'details':'titles'}catch{}
 try{saved=localStorage.getItem('jwAssistantModel')||''}catch{}
 function fit(){input.style.height='28px';input.style.height=Math.min(input.scrollHeight,Math.max(28,Math.min(124,innerHeight*.2)))+'px';send.disabled=busy||!input.value.trim()}
 function show(on){panel.hidden=!on;history.hidden=on||!messages.children.length;if(on)messages.scrollTop=messages.scrollHeight}
 function el(tag,cls,txt){let e=document.createElement(tag);if(cls)e.className=cls;if(txt!=null)e.textContent=txt;return e}
 function message(kind,source=''){
  let e=el('div','gchat-msg '+kind);
  if(source){e.dataset.source=source;e.title=source}
  messages.append(e);while(messages.children.length>70)messages.firstElementChild.remove();return e;
 }
 function inlineText(parent,text){
  let bits=String(text).split(/(\*\*[^*\n]+\*\*)/g);
  for(let bit of bits){if(bit.startsWith('**')&&bit.endsWith('**')&&bit.length>4)parent.append(el('strong','',bit.slice(2,-2)));else parent.append(document.createTextNode(bit))}
 }
 function append(kind,text,source=''){
  let e=message(kind,source),body=el('div','gchat-message-body');
  if(kind==='user')body.textContent=text;
  else for(let line of String(text).split('\n')){
   let h=line.match(/^#{1,4}\s+(.+)$/),li=line.match(/^(?:[-*]\s+|•\s*)(.+)$/);
   if(h){let node=el('strong','gchat-prose-heading');inlineText(node,h[1]);body.append(node)}
   else if(li){let node=el('div','gchat-prose-bullet');node.append(el('span','gchat-prose-dot','•'));let value=el('span');inlineText(value,li[1]);node.append(value);body.append(node)}
   else{let node=el('div',line?'gchat-prose-line':'gchat-prose-space');inlineText(node,line);body.append(node)}
  }
  e.append(body);show(true);return e;
 }
 function renderQueryResponse(result,source){
  if(result.kind==='text')return append('answer',result.text,source);
  let msg=message('answer',source);msg.classList.add('gchat-structured');
  if(result.asOf)msg.append(el('small','gchat-result-count',result.asOf));
  if(result.kind==='list'){
   if(result.mode==='fields'&&result.asOf&&result.title.startsWith('فعالیت‌های '))msg.append(el('div','gchat-result-heading',result.title));
   if(!result.items.length){msg.append(el('div','','موردی یافت نشد.'));show(true);return msg}
   let list=el('ol','gchat-task-list'),start=0;
   let more=el('button','gchat-show-more edge','نمایش موارد بعدی');more.type='button';
   function chunk(){
    let end=Math.min(start+40,result.items.length);
    for(let i=start;i<end;i++){
     let t=result.items[i],li=el('li','gchat-task-result'),number=el('span','gchat-task-number',A.nf(i+1)+'.'),body=el('div','gchat-task-result-body'),name=el('button','gchat-task-title',t.title);
     name.type='button';name.title='مشاهدهٔ جزئیات فعالیت';name.addEventListener('click',()=>calc.by.has(t.id)?showActivityDetail(t.id):toast('این فعالیت دیگر در پروژه وجود ندارد.'));
     body.append(name);
     if(result.fields.length){
      let meta=el('div','gchat-task-result-meta');
      for(let k of result.fields.filter(k=>t[k])){let field=el('span','gchat-task-meta');field.append(el('small','',result.names[k]+': '),document.createTextNode(t[k]));meta.append(field)}
      if(meta.childElementCount)body.append(meta);
     }
     li.append(number,body);list.append(li)
    }
    start=end;more.hidden=start>=result.items.length;
   }
   if(result.mode==='details'){msg.append(el('div','gchat-result-heading',result.title),el('small','gchat-result-count',A.nf(result.items.length)+' از '+A.nf(result.total)+' فعالیت'+(result.extra?' · '+result.extra:'')))}
   msg.append(list,more);more.addEventListener('click',chunk);chunk();
  }else if(result.kind==='facts'){
   let facts=el('dl','gchat-facts');
   for(let [k,v] of result.facts){let row=el('div','gchat-fact '+(/هشدار اجرا|تأخیر تحقق|گذشت از|عقب‌ماندگی/.test(k)?'execution-fact':''));row.append(el('dt','',k),el('dd','',v));facts.append(row)}
   msg.append(facts);
   if(result.detail){let d=el('details','gchat-details gchat-answer-details');d.append(el('summary','','جزئیات بیشتر'),el('div','gchat-full-report',result.detail));msg.append(d)}
  }
  show(true);if(msg.getBoundingClientRect().height>messages.clientHeight)messages.scrollTop+=msg.getBoundingClientRect().top-messages.getBoundingClientRect().top-10;return msg;
 }

 function turn(role,content){turns.push({role,content:String(content).slice(0,1800)});turns=turns.slice(-12)}
 function badge(id,text,active){let e=$(id);e.textContent=text;e.classList.toggle('ready',active)}
 async function status(){
  if(local){check.hidden=false;check.disabled=true;try{let r=await window.JWGanttHost.request('status',{cache:'no-store',signal:AbortSignal.timeout(6000)}),v=await r.json();service=r.ok&&v.local===true?v:null}catch{service=null}check.disabled=false}
  if(!service){F.setConnection(null,null);badge('#gchat-laya',window.JWGanttHost?'Gemini · بدون اتصال':'Laya · بدون اتصال',false);badge('#gchat-ollama','Ollama · بدون اتصال',false);model.hidden=true;note.textContent=window.JWGanttHost?'سرویس مدل در دسترس نیست؛ محاسبات گانت فعال‌اند.':'نسخه وب: قواعد محلی. برای اتصال مدل‌ها، Start-Gantt-V14.1.cmd را روی سیستم خود اجرا کنید.';return}
  let l=service.laya.state,m=service.ollama.models||[],sel=model.value||saved;
  badge('#gchat-laya',window.JWGanttHost?('Gemini · '+(service.gemini?'متصل':'کلید تنظیم نشده')):'Laya · '+({ready:'فعال',installed:'نصب‌شده',loading:'بارگذاری',error:'خطا',missing:'نصب نیست'}[l]||'نامشخص'),window.JWGanttHost?!!service.gemini:['ready','installed'].includes(l));
  badge('#gchat-ollama','Ollama · '+(service.ollama.connected?(m.length?'متصل':'بدون مدل'):'قطع'),!!(service.ollama.connected&&m.length));
  model.replaceChildren();m.forEach(x=>{let o=el('option','',x.name);o.value=x.name;if(x.name.startsWith('gemini:'))o.textContent='Gemini API · '+x.name.slice(7);model.append(o)});if(m.some(x=>x.name===sel))model.value=sel;else model.value=service.ollama.default||'';model.hidden=!m.length;
  F.setConnection(service,model.value);note.textContent=l==='error'?'Laya بارگذاری نشد؛ در صورت ناقص بودن مدل، Setup-Laya.cmd را اجرا کنید. جست‌وجو و موتور گانت مستقل‌اند.':!service.ollama.connected?'Ollama را باز کنید و اتصال را بررسی کنید.':(window.JWGanttHost?'مدل محلی یا Gemini API را انتخاب کنید.':'پردازش روی همین سیستم؛ مدل‌های نصب‌شده');
 }
 check.addEventListener('click',status);model.addEventListener('change',()=>{saved=model.value;F.setConnection(service,saved);try{localStorage.setItem('jwAssistantModel',saved)}catch{}})
 // The browser is authoritative. Every changed project reference queues a fresh complete local index.
 let ragRetry=false,ragScope,ragRevision=0,ragProject=null,ragScenario=null,ragPayload=null,ragSyncTimer=null,ragSyncing=false,ragDirty=false;
 try{ragScope=localStorage.getItem('jwRagScope');if(!/^[a-zA-Z0-9_-]{12,100}$/.test(ragScope||'')){ragScope=crypto.randomUUID();localStorage.setItem('jwRagScope',ragScope)}}catch{ragScope='jw-'+Date.now()+'-'+Math.random().toString(36).slice(2)}
 const sessionDecisions=new Map();
 function recordDecision(plan,state){
  const key=p.projectId+(scenario?'_draft':'_main');
  const list=sessionDecisions.get(key)||[];
  const row={key:'decision:proposal-'+Date.now(),type:'decision',title:'پیشنهاد دستیار · '+plan.name,data:{name:plan.name,task_id:plan.id,decision:state,reason:plan.reason,text:plan.changed.join('، '),time:new Date().toISOString(),applied:false}};
  sessionDecisions.set(key,[row,...list.filter(d=>d.data.decision!=='در انتظار تأیید')].slice(0,40));
  ragPayload=null;queueRag();
 }
 function currentRag(){
  if(ragProject!==p||ragScenario!==!!scenario||!ragPayload){
   ragProject=p;ragScenario=!!scenario;ragRevision=Math.max(Date.now(),ragRevision+1);
   ragPayload={scope:ragScope.slice(0,40)+'_'+p.projectId+(scenario?'_draft':'_main'),revision:ragRevision,snapshot:A.ragSnapshot(p,calc,!!scenario)};
   const history=sessionDecisions.get(p.projectId+(scenario?'_draft':'_main'))||[];
   ragPayload.snapshot.records.push(...history);
   window.JWRagUI?.changed(ragPayload);
  }
  return ragPayload;
 }
 function ragBadge(v){
  window.JWRagUI?.update(v);
  if(v?.ready)badge('#gchat-rag',window.JWRagUI.label(v),v.vector?.state==='ready');
  else badge('#gchat-rag','RAG · نیاز به همگام‌سازی',false);
 }
 function queueRag(force=false){
  if(!local){badge('#gchat-rag','RAG · نسخه محلی لازم است',false);return}
  if(!force&&ragProject===p&&ragScenario===!!scenario&&ragPayload)return;
  currentRag();ragDirty=true;if(force)ragRetry=true;badge('#gchat-rag','RAG · در حال به‌روزرسانی',false);
  clearTimeout(ragSyncTimer);ragSyncTimer=setTimeout(syncRag,140);
 }
 async function syncRag(){
  if(ragSyncing)return;
  ragSyncing=true;
  try{
   while(ragDirty){
    ragDirty=false;const payload=currentRag(),retry=ragRetry;ragRetry=false;
    try{
     let r=await window.JWGanttHost.request('sync',{method:'POST',headers:{'Content-Type':'application/json','X-Jointwork-Local':'1'},body:JSON.stringify({...payload,retry,action:'sync',...(window.JWGanttHost&&scenario?{draft:p,baseRevision:window.JWGanttHost.revision}:{})}),signal:AbortSignal.timeout(30000)});
     if(!r.ok)throw Error('RAG sync failed');
     let x=await r.json();F.setSync({input:{scope:payload.scope,revision:payload.revision,records_count:payload.snapshot.records.length},output:x,status:'ok'});if(payload===ragPayload)ragBadge(x);
    }catch(e){F.setSync({input:{scope:payload.scope,revision:payload.revision},output:{error:e.message},status:'error'});if(payload===ragPayload)ragBadge(null)}
   }
  }finally{ragSyncing=false}
 }
 window.addEventListener('jwragsource',()=>queueRag());
 check.addEventListener('click',()=>queueRag(true));
 const same=(snapshot,wasScenario)=>JSON.stringify(p)===snapshot&&!!scenario===wasScenario;
 function dismiss(msg,applied=false){if(pending){
  if(pending.plan&&!applied)lastOutcome='پیشنهاد «'+pending.plan.name+'» اعمال نشده است. '+msg;
  if(pending.plan&&pending.scope===p.projectId+(scenario?'_draft':'_main')){
   if(applied){sessionDecisions.set(pending.scope,(sessionDecisions.get(pending.scope)||[]).filter(d=>d.data.decision!=='در انتظار تأیید'));ragPayload=null;queueRag()}
   else recordDecision(pending.plan,msg)
  }if(pending.run?.status==='waiting'){F.add(pending.run,'approval','لغو یا انقضای پیشنهاد',null,{message:msg},{status:'cancelled'});F.finish(pending.run,'cancelled')}pending.onDismiss?.();pending.actions.replaceChildren(el('small','gchat-source',msg));pending=null}if(chatPreview){chatPreview=null;render()}}
 function propose(c,snapshot,wasScenario,source,run){
  if(!same(snapshot,wasScenario))throw Error('برنامه تغییر کرده؛ دوباره درخواست دهید.');
  const step=F.start(run,'engine','محاسبهٔ اثر تغییر',{command:c,project:p.name});let v;try{v=A.preview(p,c);if(v.phase)v.phase.matchMethod=c.match_method||'exact';F.end(step,previewSummary(v))}catch(e){F.end(step,{error:e.message},'error');throw e}present(v,snapshot,wasScenario,source,false,run);
 }
 function previewSummary(v){return {name:v.name,reason:v.reason,changed:v.changed,affected:v.affected,oldFinish:v.oldFinish,newFinish:v.newFinish,delta:v.delta,warnings:v.warnings,phase:v.phase||null}}
 function miniTimeline(v){
  let wrap=el('div','gchat-mini-chart'),title=el('strong','','مقایسه زمانی · برنامه فعلی و پیشنهادی'),legend=el('div','gchat-chart-legend');legend.append(el('span','current','فعلی'),el('span','proposed','پیشنهادی'));wrap.append(title,legend);
  let rows=v.affected.filter(t=>t.oldStart!==t.newStart||t.oldFinish!==t.newFinish);
  if(!rows.length){wrap.append(el('small','gchat-mini','تاریخ‌ها ثابت‌اند؛ فقط اطلاعات فعالیت تغییر می‌کند.'));return wrap}
  let points=rows.flatMap(t=>[t.oldStart,t.oldFinish,t.newStart,t.newFinish]).filter(Number.isFinite),min=Math.min(...points),max=Math.max(...points),span=Math.max(DAY,max-min),scaled=n=>Math.max(0,Math.min(100,(n-min)/span*100));
  let scale=el('div','gchat-chart-scale');scale.append(el('span','',A.fmt(p,min)),el('span','',A.fmt(p,max)));wrap.append(scale);
  for(let t of rows.slice(0,12)){
   let row=el('div','gchat-chart-row');row.append(el('small','',t.name));let lane=el('div','gchat-chart-lane');
   for(let [key,start,end] of [['old',t.oldStart,t.oldFinish],['new',t.newStart,t.newFinish]])if(start!=null&&end!=null){let bar=el('i',key+(start===end?' milestone':''));bar.style.left=scaled(start)+'%';bar.style.width=Math.max(start===end?1.5:2,scaled(end)-scaled(start))+'%';bar.title=A.fmt(p,start)+' تا '+A.fmt(p,end);lane.append(bar)}
   row.append(lane);wrap.append(row);
  }
  if(rows.length>12)wrap.append(el('small','gchat-mini','بقیه ردیف‌ها در فهرست زمان‌بندی و نمودار اصلی دیده می‌شوند.'));
  return wrap;
 }
 function showRecovery(snapshot,wasScenario,source,run){
  if(!same(snapshot,wasScenario))throw Error('برنامه تغییر کرده؛ دوباره درخواست دهید.');
  let step=F.start(run,'engine','تحلیل گزینه‌های جبران',{project:p.name});let rec=A.recover(p);F.end(step,{target:rec.target,slip:rec.slip,explanation:rec.explanation,options:rec.options.map(previewSummary)});let card=el('article','gchat-recovery'),actions=el('div','gchat-recovery-options'),footer=el('div','gchat-recovery-footer');card.append(el('strong','','سناریوهای جبران زمان‌بندی'),el('small','gchat-source',source+' · محاسبه موتور گانت'));
  let stats=el('div','gchat-metrics');
  for(let [k,x] of [['تحویل فعلی',A.fmt(p,rec.m.finish)],['هدف کنترلی',A.fmt(p,rec.target)],['تأخیر نسبت به هدف',rec.slip==null?'—':A.nf(Math.max(0,rec.slip))+' روز کاری'],['گزینه قابل مقایسه',A.nf(rec.options.length)]]){let cell=el('div');cell.append(el('small','',k),el('b','',x));stats.append(cell)}card.append(stats,el('p','',rec.explanation));
  let top=Math.max(1,...rec.options.map(v=>v.saving));
  for(let [i,v] of rec.options.entries()){
   let item=el('div','gchat-option');item.append(el('strong','',v.name),el('span','gchat-saving',A.nf(v.saving)+' روز کاری جبران'),el('small','','تحویل '+A.fmt(p,v.newFinish)+' · تأخیر باقی‌مانده '+A.nf(v.residual)+' روز کاری'));
   let track=el('div','gchat-recovery-track'),fill=el('i','');fill.style.width=(v.saving/top*100)+'%';track.append(fill);item.append(track);
   item.append(el('div','gchat-mini',v.changed.join('\n')),el('small','gchat-mini',v.assumptions.join('\n')));
   let select=el('button','edge','پیش‌نمایش این گزینه');select.type='button';select.addEventListener('click',()=>{if(pending?.actions!==footer)return;if(!same(snapshot,wasScenario)){dismiss('برنامه تغییر کرده؛ دوباره درخواست دهید.');return}dismiss('گزینه انتخاب شد؛ هنوز تغییری اعمال نشده.');present(v,snapshot,wasScenario,source,true,run)});item.append(select);actions.append(item)
  }
  if(rec.options.length){let cancel=el('button','edge','لغو مقایسه');cancel.type='button';cancel.addEventListener('click',()=>{if(pending?.actions===footer)dismiss('مقایسه لغو شد؛ برنامه فعلی ثابت است.')});footer.append(cancel);pending={actions:footer,plan:null,run,onDismiss:()=>actions.querySelectorAll('button').forEach(b=>b.disabled=true)}}
  card.append(actions,footer);messages.append(card);F.add(run,'response','نمایش گزینه‌ها',null,{text:rec.explanation,options:rec.options.map(v=>v.name)});if(rec.options.length){F.add(run,'approval','انتخاب گزینه در گفتگو',null,{options:rec.options.map(v=>v.name)},{status:'waiting'});F.finish(run,'waiting')}else F.finish(run);show(true);turn('assistant',rec.explanation+' | '+rec.options.map(v=>v.name+': '+A.nf(v.saving)+' روز کاری').join('، '));
 }

 function present(v,snapshot,wasScenario,source,recovery,run){
  if(!same(snapshot,wasScenario))throw Error('برنامه تغییر کرده؛ دوباره درخواست دهید.');
  let card=el('article','gchat-proposal'),details=el('details','gchat-details'),list=el('div','gchat-affected');
  card.append(el('strong','','پیشنهاد تغییر · '+v.name),el('small','gchat-source',source+' · نیازمند تأیید'),el('p','',v.reason+'\n'+v.changed.join('\n')));
  let metric=el('div','gchat-metrics');for(let [k,x] of [['تحویل قبلی',A.fmt(p,v.oldFinish)],['تحویل جدید',A.fmt(p,v.newFinish)],['تغییر تحویل',A.sign(v.delta)+' روز کاری'],['ردیف‌های متأثر',A.nf(v.affected.length)]]){let cell=el('div');cell.append(el('small','',k),el('b','',x));metric.append(cell)}if(v.phase){
   const ph=v.phase,phaseMetrics=el('div','gchat-metrics phase-metrics');
   for(let [k,x] of [['مدت فعلی فاز',A.nf(ph.oldDays)+' روز کاری'],['مدت هدف',A.nf(ph.targetDays)+' روز کاری'],['مدت پیشنهادی',A.nf(ph.newDays)+' روز کاری'],['زیرکارهای اصلاحی',A.nf(ph.changes.length)]]){let cell=el('div');cell.append(el('small','',k),el('b','',x));phaseMetrics.append(cell)}
   if(ph.matchMethod==='phase-typo')card.append(el('p','gchat-warning','نام نزدیک پیدا شد: «'+v.name+'»؛ نام فاز را پیش از تأیید بررسی کنید.'));
   card.append(phaseMetrics);
   if(!ph.exact)card.append(el('div','gchat-warning','مدت هدف دقیق به‌دست نیامد. اختلاف سناریوی پیشنهادی با هدف '+A.sign(ph.newDays-ph.targetDays)+' روز کاری است.'));
   const changedDetails=el('details','gchat-details');changedDetails.open=true;changedDetails.append(el('summary','','مدت قبل و بعد زیرکارها'));
   let changeRows=el('div','gchat-affected');
   for(const x of ph.changes){let row=el('div');row.append(el('strong','',x.name),el('span','',(x.field==='remaining'?'مدت باقی‌مانده':'مدت برنامه‌ای')+' '+A.nf(x.old)+' ← '+A.nf(x.value)+' روز کاری'));changeRows.append(row)}changedDetails.append(changeRows);card.append(changedDetails);
   if(ph.excluded.length){let d=el('details','gchat-details');d.append(el('summary','','موارد حفظ‌شده · '+A.nf(ph.excluded.length)),el('div','gchat-mini',ph.excluded.map(x=>x.name+' — '+x.reason).join('\n')));card.append(d)}
  }
  card.append(metric,miniTimeline(v));
  details.open=!recovery&&!v.phase;details.append(el('summary','','زمان قبلی و پیشنهادی فعالیت‌ها'));for(let t of v.affected){let x=el('div');x.append(el('strong','',t.name+(t.critical?' · بحرانی':'')),el('span','',t.oldFinish==null?'فعالیت جدید · '+A.fmt(p,t.newStart)+' تا '+A.fmt(p,t.newFinish):'شروع '+A.fmt(p,t.oldStart)+' ← '+A.fmt(p,t.newStart)+'\nپایان '+A.fmt(p,t.oldFinish)+' ← '+A.fmt(p,t.newFinish)+(t.delta?' ('+A.sign(t.delta)+' روز کاری)':'')+(t.oldProgress!==t.newProgress?'\nپیشرفت '+A.nf(t.oldProgress)+'٪ ← '+A.nf(t.newProgress)+'٪':'')));list.append(x)}details.append(list);card.append(details);
  if(recovery)card.append(el('div','gchat-warning',v.assumptions.join('\n')));
  if(v.warnings.length)card.append(el('div','gchat-warning','هشدارهای جدید:\n'+v.warnings.join('\n')));
  card.append(el('small','gchat-mini','مبنا حفظ می‌شود. '+(wasScenario?'تغییر در سناریو اعمال خواهد شد.':'هنوز تغییری در گانت ثبت نشده است.')));
  let actions=el('div','gchat-proposal-actions'),yes=el('button','primary','تأیید و اعمال تغییر'),no=el('button','edge','لغو');
  yes.type=no.type='button';actions.append(yes,no);
  if(v.phase&&!v.phase.exact){let label=el('label','gchat-feasibility'),cb=el('input');cb.type='checkbox';label.append(cb,el('span','','می‌پذیرم مدت پیشنهادی دقیقاً برابر هدف نیست.'));yes.disabled=true;cb.addEventListener('change',()=>yes.disabled=!cb.checked);actions.prepend(label)}
  if(recovery){let label=el('label','gchat-feasibility'),cb=el('input');cb.type='checkbox';label.append(cb,el('span','','امکان اجرایی، منابع، هزینه و الزامات فنی این سناریو را بررسی و تأیید کردم.'));yes.disabled=true;cb.addEventListener('change',()=>yes.disabled=!cb.checked);card.append(label)}
  card.append(actions);messages.append(card);pending={actions,plan:v,run,scope:p.projectId+(scenario?'_draft':'_main'),confirm:()=>{if(yes.disabled)return false;yes.click();return true},onDismiss:()=>card.querySelectorAll('input').forEach(x=>x.disabled=true)};
  chatPreview={snapshot,wasScenario,plan:v};recordDecision(v,'در انتظار تأیید');render();F.add(run,'approval','پیشنهاد · نیازمند تأیید',previewSummary(v),{applied:false},{status:'waiting'});F.add(run,'response','نمایش پیش‌نمایش',null,{name:v.name,reason:v.reason,source,changed:v.changed});F.finish(run,'waiting');
  yes.addEventListener('click',()=>{if(pending?.plan!==v)return;if(!same(snapshot,wasScenario)){dismiss('برنامه تغییر کرده است؛ پیشنهاد را دوباره بسازید.');return}try{apply(v.next,'تأیید دستیار: '+v.reason+' «'+v.name+'»'+(recovery||v.phase?' | '+v.changed.join('؛ '):''),v.id,v.phase||null);F.add(run,'approval','تأیید کاربر',null,{applied:true});F.finish(run);dismiss('با تأیید شما اعمال شد.',true);let m='تغییر ثبت شد. '+(v.phase?'مدت واقعی برنامهٔ «'+v.name+'» اکنون '+A.nf(schedule(p).by.get(v.phase.id).length/schedule(p).main.h)+' روز کاری است؛ '+A.nf(v.phase.changes.length)+' زیرکار اصلاح شد. ':'')+'تحویل جدید '+A.fmt(p,schedule(p).finish)+' است. مبنا حفظ شد.';lastOutcome=m;append('answer',m,'موتور گانت');F.add(run,'response','تغییر ثبت شد',null,{text:m});turn('assistant',m)}catch(e){F.add(run,'approval','اعمال ناموفق',null,{error:e.message},{status:'error'});F.finish(run,'error');dismiss('اعمال نشد.');append('answer',e.message,'اعتبارسنجی')}})
  no.addEventListener('click',()=>{if(pending?.plan===v){dismiss('با انتخاب شما لغو شد.');append('answer','هیچ تغییری ثبت نشد.','موتور گانت');turn('assistant','پیشنهاد لغو شد.')}})
  show(true);turn('assistant','پیشنهاد تغییر '+v.name+' در انتظار تأیید است.')
 }
 async function plan(q,hint,options={},rewrite=null,forceLocal=false,run=null){
  if(hint?.intent==='edit'&&Number.isFinite(hint.patch?.duration)&&Object.keys(hint.patch).length===1&&p.tasks.some(t=>t.id===hint.task_id&&t.kind==='group')){
   F.add(run,'browser','محاسبه مستقیم مدت فاز و زیرکارها',{hint,options},{route:'engine-preview'});return {command:hint,source:'موتور گانت'}
  }
  if(forceLocal&&hint){F.add(run,'browser','بازاستفاده از فرمان محاسباتی',{hint,options},{route:'engine'});return {command:hint,source:'موتور گانت'}}
  // Known factual lists are always computed by the full scheduling engine.
  if(hint?.intent==='query'||hint?.intent==='clarify'){F.add(run,'browser','جست‌وجوی مستقیم در کل برنامه و محاسبه',{hint,options},{route:'engine'});return {command:hint,source:'موتور گانت'}}
  const fallback=()=>({command:hint||{intent:'clarify',question:rewrite?'برای بازنویسی پاسخ متنی، Ollama باید متصل باشد.':'برای پاسخ به سؤال آزاد، Ollama را اجرا کنید. گزارش‌های مستقیم گانت بدون مدل هم کار می‌کنند.'},source:'موتور گانت · حالت محلی'});
  if(!service&&local)await status();
  if(!service){F.add(run,'api','سرویس محلی در دسترس نیست',null,{route:'fallback'},{status:'skipped'});return fallback()}
  let apiStep;try{
   const payload=rewrite?null:currentRag();
   let request={message:q,hint,model:model.value,format_preference:options,history:turns.slice(0,-1).slice(-5)};
   if(rewrite)request.rewrite={answer:rewrite};else request.rag=payload;request.trace=!!run;
   apiStep=F.start(run,'api','POST /api/assistant/plan',{...request,rag:payload?{scope:payload.scope,revision:payload.revision,meta:payload.snapshot.meta,records_count:payload.snapshot.records.length}:null});
   let r=await window.JWGanttHost.request('plan',{method:'POST',headers:{'Content-Type':'application/json','X-Jointwork-Local':'1'},signal:AbortSignal.timeout(240000),body:JSON.stringify({...request,action:'plan',...(window.JWGanttHost&&scenario?{draft:p,baseRevision:window.JWGanttHost.revision}:{})})});
   let v=await r.json();F.ingest(run,v.trace);if(!r.ok)throw Error(v.error||'ارتباط دستیار یا همگام‌سازی داده برقرار نشد.');
   F.end(apiStep,{command:v.command,source:v.source,model:v.model,rag:v.rag,source_refs:v.source_refs});if(!v.command)throw Error('دستیار نتوانست پاسخ را دریافت کند.');
   if(v.rag&&payload===ragPayload)ragBadge(v.rag);
   return {command:v.command,refs:v.source_refs||[],source:v.source==='laya'?'Laya · موتور گانت':v.source==='ollama'?(v.laya_intent?'Laya + ':'')+'Ollama · '+v.model+(v.rag?' · RAG':''):v.source==='gemini'?'Gemini · '+v.model+' · RAG':v.source==='rules'?'موتور گانت · قواعد محلی':'دستیار محلی'};
  }catch(e){F.end(apiStep,{error:e.message},'error');if(hint){F.add(run,'browser','مسیر جایگزین',{hint},{route:'engine'});return fallback()}throw e}
 }

 form.addEventListener('submit',async e=>{
  e.preventDefault();let q=input.value.trim();if(!q||busy)return;
  let run=F.begin(q,p.name);F.add(run,'data','خواندن پروژهٔ فعال',{store:storageKey,scenario:!!scenario},{project:p.name,revision:p.rev??null,report:A.fmt(p,p.report),wbs_rows:calc.all.length,activities:calc.seq.length,positions:JointworkRoster.rows(p).length,baseline_rows:Object.keys(p.base||{}).length});append('user',q);turn('user',q);input.value='';
  if(A.confirmationText(q)){
   if(pending?.plan&&pending.confirm){
    if(pending.confirm()){F.add(run,'approval','تأیید صریح از چت',null,{confirmationReceived:true});F.finish(run);fit();return}
    const msg='پیشنهاد نیازمند بررسی و پذیرش شروط مشخص‌شده است. ابتدا گزینهٔ تأیید شرایط را در کارت پیشنهاد انتخاب کنید.';append('answer',msg,'نیازمند تأیید');F.add(run,'response','تأیید تکمیلی لازم است',null,{text:msg});F.finish(run);fit();return
   }
   if(!pending){const msg='پیشنهاد معلق برای تأیید وجود ندارد. '+(lastOutcome||'ابتدا درخواست تغییر را ارسال کنید تا پیش‌نمایش محاسبه شود.');append('answer',msg,'موتور گانت');F.add(run,'response','بدون پیشنهاد معتبر',null,{text:msg});F.finish(run);fit();return}
  }
  if(/^(?:خب )?(?:خروجی|نتیجه(?:ش)?|پیشنهاد|تغییر(?:ات)?) ?(?:چی شد|چه شد|چیست|چیه|رو بگو|را بگو|اعمال شد|ثبت شد)[.!؟?\s]*$|^(?:چی شد|چه شد|اعمال شد|ثبت شد)[.!؟?\s]*$/.test(A.norm(q))){
   if(pending?.plan){const v=pending.plan,msg='پیشنهاد هنوز اعمال نشده و در انتظار تأیید شماست. '+(v.phase?'مدت فاز «'+v.name+'»: '+A.nf(v.phase.oldDays)+' ← '+A.nf(v.phase.newDays)+' روز کاری؛ '+A.nf(v.phase.changes.length)+' زیرکار اصلاح می‌شود. ':'')+'پایان پیشنهادی پروژه '+A.fmt(p,v.newFinish)+' است.';
    const card=append('answer',msg,'موتور گانت'),btn=el('button','edge','مشاهدهٔ پیشنهاد و تأیید');btn.type='button';btn.addEventListener('click',()=>pending?.actions?.scrollIntoView({block:'center',behavior:'smooth'}));card.append(btn);turn('assistant',msg);F.add(run,'response','وضعیت پیشنهاد',null,{text:msg,applied:false});F.finish(run);fit();return
   }
   if(lastOutcome){append('answer',lastOutcome,'موتور گانت');turn('assistant',lastOutcome);F.add(run,'response','آخرین نتیجهٔ ثبت‌شده',null,{text:lastOutcome});F.finish(run);fit();return}
  }
  if(pending)dismiss('پیشنهاد قبلی لغو شد.');
  let snapshot=JSON.stringify(p),wasScenario=!!scenario,step=F.start(run,'browser','تحلیل درخواست',{message:q,previous,project:p.name,preference:listPreference});let request=A.resolveRequest(p,q,previous,lastReply,listPreference);F.end(step,request);
  if(request.preference!==listPreference){listPreference=request.preference;try{localStorage.setItem('jwAssistantListPreference',listPreference)}catch{}}
  let h=request.command,options=request.options,before=lastReply;busy=true;fit();
  // Formatting a prior factual result is immediate and needs no model round trip.
  let wait=append('answer','در حال بررسی…');
  try{
   if(request.rewrite&&before?.snapshot!==snapshot){wait.remove();append('answer','برنامه تغییر کرده است. سؤال اصلی را دوباره بپرسید.');F.add(run,'response','پاسخ قبلی منقضی شده',null,{text:'برنامه تغییر کرده است. سؤال اصلی را دوباره بپرسید.'});return}
   let r=await plan(q,h,options,request.rewrite?before?.text:null,request.replayed,run);wait.remove();if(!same(snapshot,wasScenario))throw Error('برنامه هنگام تحلیل تغییر کرد. درخواست را دوباره ارسال کنید.');let c=r.command;
   if(c.intent==='query'){
    if(!options.fields?.length&&!options.explicit&&Array.isArray(c.query_fields)&&c.query_fields.length){options.fields=c.query_fields;options.mode='fields'}
    if(c.topic==='task'&&options.fields?.some(k=>k.startsWith('toFinish'))&&!options.fields.some(k=>k.startsWith('toStart'))&&/تا\s/.test(q)&&!/شروع|آغاز|پایان|اتمام|تحویل|تموم|تمام|مهلت|ددلاین|موعد/.test(q))options.fields=options.fields.flatMap(k=>k.startsWith('toFinish')?[k.replace('toFinish','toStart'),k]:[k]);
    if(c.topic==='recovery'){lastReply=null;showRecovery(snapshot,wasScenario,r.source,run);previous=''}
    else{
     let step=F.start(run,'engine','محاسبهٔ گزارش',{command:c,options,project:p.name,report:p.report});let result;try{result=A.responseForQuery(p,c,options);F.end(step,result)}catch(e){F.end(step,{error:e.message},'error');throw e}renderQueryResponse(result,r.source);F.add(run,'response','گزارش نمایش داده شد',null,{text:result.text,source:r.source});turn('assistant',result.text);previous='';
     lastReply={kind:result.kind,command:clone(c),options:{...options,limit:result.limit??options.limit},ids:result.items?.map(t=>t.id)||[],text:result.text,snapshot};
    }
   }
   else if(c.intent==='explain'){
    let a=typeof c.answer==='string'?c.answer.trim().slice(0,10000):'پاسخ مدل خالی بود. سؤال را دوباره بپرسید.';
    let msg=append('answer',a,r.source);F.add(run,'response','پاسخ متنی',null,{text:a,source:r.source});turn('assistant',a);previous=a;
    lastReply={kind:'explain',command:null,options,ids:[],text:a,snapshot};
    if(options.source&&r.refs?.length){let d=el('details','gchat-details');d.open=!!options.source;d.append(el('summary','','رکوردهای بازیابی‌شده از پروژه'));d.append(el('div','gchat-mini',r.refs.map(x=>'• '+x.name+' ['+x.key+']').join('\n')));msg.append(d)}
   }
   else if(c.intent==='clarify'){let a=typeof c.question==='string'&&c.question.trim()?c.question.slice(0,1000):'جزئیات را مشخص کنید.';append('answer',a,r.source);F.add(run,'response','درخواست توضیح',null,{text:a,source:r.source});turn('assistant',a);previous=a;lastReply=c.duration_context?{kind:'duration-clarify',duration_context:c.duration_context,snapshot,options}:null}
   else{lastReply=null;lastOutcome='';propose(c,snapshot,wasScenario,r.source,run);previous=''}

  }catch(e){wait.remove();if(h?.intent==='edit'||h?.intent==='delay'||h?.intent==='create')lastOutcome='تغییری ثبت نشد. '+(e.message||'محاسبه انجام نشد.');append('answer',e.message||'درخواست کامل نشد.','نیاز به بررسی');F.add(run,'response','خطای پردازش',null,{error:e.message},{status:'error'});F.finish(run,'error')}
  finally{if(run?.status==='running')F.finish(run);busy=false;fit();if(service)status()}
 })
 input.addEventListener('input',fit);input.addEventListener('keydown',e=>{if(e.key==='Escape')return;e.stopPropagation();if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();if(!busy&&input.value.trim())form.requestSubmit()}});
 window.addEventListener('jwprojectchange',()=>{for(const [k,rows] of sessionDecisions)sessionDecisions.set(k,rows.filter(d=>d.data.decision!=='در انتظار تأیید'));dismiss('پروژه تغییر کرد');messages.replaceChildren();turns=[];previous='';lastReply=null;lastOutcome='';show(false)});$('#gchat-collapse').addEventListener('click',()=>setAssistant(false));history.addEventListener('click',()=>show(true));window.JWRagUI.bind(currentRag,()=>queueRag(true),local,ragBadge);F.bind(q=>{if(busy)return false;input.value=q;form.requestSubmit();return true},()=>{setPage('gantt');setAssistant(true);show(true)});fit();status();queueRag(true)
})()
