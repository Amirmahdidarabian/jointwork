(function(root,factory){
 if(typeof module==='object'&&module.exports)module.exports=factory(require('./engine.js'),require('./roster-core.js'));
 else root.GanttAssistant=factory({schedule,calendar,day,DAY,dateStr,parseDate,tm},root.JointworkRoster);
})(globalThis,function(E,R){
 'use strict';
 const {schedule,calendar,day,DAY,dateStr,parseDate,tm}=E,copy=x=>JSON.parse(JSON.stringify(x)),norm=x=>String(x??'').replace(/[۰-۹]/g,c=>'۰۱۲۳۴۵۶۷۸۹'.indexOf(c)).replace(/[٠-٩]/g,c=>'٠١٢٣٤٥٦٧٨٩'.indexOf(c)).replace(/[يى]/g,'ی').replace(/ك/g,'ک').replace(/\u200c/g,' ').toLowerCase().replace(/\s+/g,' ').trim();
 const nf=x=>typeof x==='number'&&Number.isFinite(x)?String(Math.round(x*100)/100).replace(/\d/g,c=>'۰۱۲۳۴۵۶۷۸۹'[c]):'—',sign=x=>(x>0?'+':'')+nf(x),fmt=(p,x)=>Number.isFinite(x)?dateStr(x,p.g):'—';
 const topics=['project','task','critical','delays','warnings','milestones','budget','delivery','completed','tasks','resources','diagnosis','recovery','person','priority'];
 const has=(o,k)=>Object.prototype.hasOwnProperty.call(o,k)&&o[k]!=null;
 function number(x,k,min,max){if(typeof x!=='number'||!Number.isFinite(x)||x<min||x>max)throw Error(k+' معتبر نیست.');return x}
 function string(x,k,max,empty=false){if(typeof x!=='string'||x.length>max||!empty&&!x.trim())throw Error(k+' معتبر نیست.');return x.trim()}
 function task(p,id){if(!Number.isSafeInteger(id)||!p.tasks.some(t=>t.id===id))throw Error('شناسه فعالیت معتبر نیست.');return p.tasks.find(t=>t.id===id)}
 function date(p,x,k,h){if(typeof x!=='string'||!/^\d{4}[\/.-]\d{1,2}[\/.-]\d{1,2}$/.test(norm(x)))throw Error(k+' را به صورت سال/ماه/روز تعیین کنید.');return parseDate(x,p.g)+tm(h)}
 // Search the entire current WBS, not just the RAG top-k. Fuzzy resolution is read-only.
 const tokens=x=>norm(x).normalize('NFKC').replace(/[\u064b-\u065f\u0670]/g,'').match(/[\p{L}\p{N}]+/gu)||[];
 const folded=x=>tokens(x).join('');
 const editDistance=(a,b)=>{let r=Array.from({length:b.length+1},(_,i)=>i);for(let i=1;i<=a.length;i++){let n=[i];for(let j=1;j<=b.length;j++)n[j]=Math.min(n[j-1]+1,r[j]+1,r[j-1]+Number(a[i-1]!==b[j-1]));r=n}return r[b.length]};
 function matches(p,q){let words=tokens(q),a=p.tasks.filter(t=>{let w=tokens(t.name);return w.join('').length>=3&&words.some((_,i)=>w.every((k,j)=>k===words[i+j]))});return a.filter(t=>!a.some(u=>u.id!==t.id&&folded(u.name).length>folded(t.name).length&&folded(u.name).includes(folded(t.name))))}
 function taskMatch(p,q,{fuzzy=true}={}){
  const exact=matches(p,q);if(exact.length)return {tasks:exact,method:'exact'};
  if(!fuzzy)return {tasks:[],method:'none'};
  const w=tokens(q),found=[];
  for(const t of p.tasks){
   const tw=tokens(t.name),name=tw.join('');if(name.length<5||tw.length>12||name.length>100)continue;
   const max=name.length<10?1:2;let best=Infinity;
   for(let i=0;i<w.length;i++){
    let chunk='';for(let j=i;j<Math.min(w.length,i+tw.length+3);j++){
     chunk+=w[j];if(chunk.length>name.length+max)break;
     if(Math.abs(chunk.length-name.length)>max)continue;
     // Exact joined spelling or very small edit distance, never infer from a broad semantic similarity.
     const d=editDistance(name,chunk);if(d<=max&&d/name.length<=.20)best=Math.min(best,d);
    }
   }
   if(Number.isFinite(best))found.push({task:t,d:best});
  }
  found.sort((a,b)=>a.d-b.d);if(!found.length)return {tasks:[],method:'none'};
  return {tasks:found.filter(x=>x.d===found[0].d).map(x=>x.task),method:found[0].d===0?'spacing':'typo'};
 }
 const unsafeRead=q=>/اضافه کن|ایجاد کن|بساز|حذف|پاک کن|ثبت کن|تغییر بده|ویرایش|اصلاح کن/.test(q);
 const mutating=q=>/اضافه کن|ایجاد کن|بساز|ثبت کن|تغییر بده|اصلاح کن|عوض کن|حذف|پاک کن|ویرایش|بذار|بگذار|اعمال کن|عقب بنداز|به تعویق بنداز|به جای|(?:درصد|روز|مدت|پیشرفت|مسئول|تاریخ).*کن|عقب افتاده(?: است|$)/.test(q)&&!(/چند روز.*(?:عقب|تاخیر|تأخیر)|چقدر.*(?:عقب|تاخیر|تأخیر)/.test(q));
 // Read-only name correction: accept a unique close full-name match, never guess an ambiguous person.
 function personMatch(p,message){
  const words=x=>norm(x).match(/[\p{L}\p{N}]+/gu)||[],q=words(message),names=[...new Map([...R.rows(p).map(r=>r.name),...p.tasks.map(t=>t.owner)].filter(x=>typeof x==='string'&&x.trim()).map(x=>[words(x).join(' '),x])).values()];
  const distance=(a,b)=>{let prev=Array.from({length:b.length+1},(_,i)=>i);for(let i=1;i<=a.length;i++){let curr=[i];for(let j=1;j<=b.length;j++)curr[j]=Math.min(curr[j-1]+1,prev[j]+1,prev[j-1]+Number(a[i-1]!==b[j-1]));prev=curr}return prev[b.length]};
  const exact=names.filter(name=>{let w=words(name);return w.length&&w.join('').length>=4&&q.some((_,i)=>w.every((k,j)=>k===q[i+j]))});
  if(exact.length){let best=exact.filter(x=>!exact.some(y=>x!==y&&(' '+words(y).join(' ')+' ').includes(' '+words(x).join(' ')+' ')));return {names:best,exact:true}}
  let found=[];
  for(let name of names){let w=words(name);if(w.length<2||w.join('').length<7)continue;let score=Infinity;for(let i=0;i+w.length<=q.length;i++){let t=q.slice(i,i+w.length);if(!w.some((k,j)=>k.length>=3&&k===t[j]))continue;let d=w.reduce((z,k,j)=>z+distance(k,t[j]),0);if(d<=2)score=Math.min(score,d)}if(Number.isFinite(score))found.push({name,score})}
  found.sort((a,b)=>a.score-b.score);return {names:found.length?found.filter(x=>x.score===found[0].score).map(x=>x.name):[],exact:false}
 }
 // Compute complete days to a date using report date (exclusive) and destination date (inclusive).
 // These are elapsed calendar/working dates, not hours of work remaining on the task.
 function countdown(p,target,cal=calendar(p),completed=false){
  if(completed)return {state:'completed',calendar:0,working:0};
  if(!Number.isFinite(target)||!Number.isFinite(p.report))return {state:'missing',calendar:null,working:null};
  const from=day(p.report),to=day(target),delta=to-from,lo=Math.min(from,to),hi=Math.max(from,to);
  let work=0;for(let d=lo+1;d<=hi;d++)if(cal.work(d))work++;
  return {state:delta===0?'today':delta>0?'future':'overdue',calendar:delta,working:delta<0?-work:work};
 }
 function countdownText(c,unit='both'){
  if(c.state==='completed')return 'تکمیل‌شده';
  if(c.state==='missing')return 'تاریخ ثبت نشده';
  if(c.state==='today')return 'امروز';
  let parts=[];if(unit!=='working')parts.push(nf(Math.abs(c.calendar))+' روز تقویمی');if(unit!=='calendar')parts.push(nf(Math.abs(c.working))+' روز کاری');
  return parts.join(' · ')+(c.state==='overdue'?' از موعد گذشته':' مانده');
 }
 // Parse the data requested by the user independently of the entity or topic.
 function metricFields(message){
  const q=norm(message),fields=[];
  const days=/چند\s*(?:روز|وقت)|چقدر|چه مدت|مدت باقی|مانده|مونده|باقی\s*مانده|باقی\s*مونده|فرصت|زمان باقی|زمان مانده/.test(q);
  const countTasks=/چند\s*(?:تا\s*)?(?:تسک|فعالیت|کار|وظیفه|نقطه عطف)/.test(q)&&!/چند\s*روز/.test(q);
  const countdownQ=!countTasks&&days&&/مانده|مونده|باقی|تا\s|باقیمانده|فرصت|دیگه|دیگر/.test(q);
  const effort=/مدت\s*(?:کار(?:ی)?|اجرای فعالیت)?\s*(?:باقی\s*مانده|مانده)|چند روز (?:کار|اجرا) (?:مانده|مونده|باقی)|چند روز (?:کار|اجرا) لازم|چقدر کار (?:مانده|مونده|باقی)/.test(q)&&!/تا (?:پایان|تحویل|موعد|اتمام|شروع|هر)/.test(q);
  if(effort)fields.push('effortRemaining');
  else if(countdownQ&&!/چند روز (?:تاخیر|تأخیر|عقب)|چقدر (?:تاخیر|تأخیر|عقب)/.test(q)){
   let prefix=/تا\s*(?:شروع|آغاز)/.test(q)?'toStart':/مهلت|ددلاین|موعد تعهد|موعد قراردادی/.test(q)?'toDeadline':'toFinish';
   const unit=/روز کاری/.test(q)&&!/روز تقویمی/.test(q)?'Working':/روز تقویمی/.test(q)&&!/روز کاری/.test(q)?'Calendar':'';
   fields.push(prefix+unit);
  }
  if(/(?:درصد |میزان )?پیشرفت[^؟?]{0,20}(?:چقدر|چند درصد|چنده|چنتاست)|چند درصد.*پیشرفت|(?:با|همراه(?: با)?) (?:درصد )?پیشرفت/.test(q))fields.push('progress');
  if(/(?:تاریخ|زمان) (?:پایان|اتمام|تحویل).*?(?:کی|چه زمانی|چندم|چیه|رو بگو|را بگو)|(?:پایان|تحویل).*?(?:چه تاریخی|چه روزی|چندم|کی است)|(?:با|همراه(?: با)?) (?:تاریخ|موعد|زمان پایان)/.test(q))fields.push('finish');
  if(/(?:تاریخ|زمان) (?:شروع|آغاز).*?(?:کی|چه زمانی|چندم|چیه|رو بگو|را بگو)|(?:شروع|آغاز).*?(?:چه تاریخی|چه روزی|چندم|کی است)/.test(q))fields.push('start');
  if(!effort&&!countdownQ&&/مدت(?: زمان)?[^؟?]{0,20}(?:چقدر|چند روز|چنده)|چند روز (?:طول|زمان) می/.test(q))fields.push('duration');
  if(/چند روز.{0,50}(?:تاخیر|تأخیر|عقب|دیر)|چقدر.{0,50}(?:تاخیر|تأخیر|عقب|دیر)|میزان (?:تاخیر|تأخیر)|انحراف.*(?:چقدر|چند)|(?:تاخیر|تأخیر|انحراف).*چند روز/.test(q))fields.push('delay');
  if(/شناوری.*(?:چقدر|چند|چنده)|(?:با|همراه(?: با)?) شناوری/.test(q))fields.push('float');
  if(/(?:کی|چه زمانی|چه روزی|چندم).{0,30}(?:شروع|آغاز)|(?:شروع|آغاز).{0,30}(?:کی|چه زمانی|چه روزی|چندم)/.test(q)&&!countdownQ)fields.push('start');
  if(/(?:کی|چه زمانی|چه روزی|چندم).{0,30}(?:پایان|تموم|تمام|اتمام)|(?:پایان|تموم|تمام|اتمام).{0,30}(?:کی|چه زمانی|چه روزی|چندم)/.test(q)&&!countdownQ)fields.push('finish');
  if(/(?:مس[ئو]ول|عهده|دست) .*(?:کیه|کیست|کی است|چه کسی|کدام فرد)|چه کسی.*(?:مس[ئو]ول|انجام)|(?:مال|کار) کیه/.test(q))fields.push('owner');
  if(/پیش نیاز|پیشنیاز|قبل از.*(?:انجام|شروع)|وابسته به چه/.test(q))fields.push('predecessors');
  if(/پس نیاز|پسنیاز|بعد از.*(?:انجام|شروع)|چه.*(?:وابسته|بعد از)/.test(q))fields.push('successors');
  return [...new Set(fields)];
 }
 // A summary duration requires an engine preview of its descendants, never a raw write to the group.
 function durationRequest(p,q){
  q=norm(q).replace(/(\d+(?:\.\d+)?)\s*رو\s+ز/g,'$1 روز');const n=[...q.matchAll(/(\d+(?:\.\d+)?)\s*روز(?: کاری)?/g)];
  if(!n.length||/اگر|فرض کن|سناریو|روز تقویمی|چند روز|چقدر|چرا|دلیل|علت|عقب افتاد|تاخیر|تأخیر|به تعویق|پیشرفت|ساختن تسک|بساز|ایجاد کن|اضافه کن|حذف|پاک کن|مانده|باقی مانده|تاریخ شروع|تاریخ پایان/.test(q))return null;
  const set=/به جای|از\s+\d+(?:\.\d+)?\s*روز.{0,30}\d+(?:\.\d+)?\s*روز/.test(q)||/مدت|زمان/.test(q)&&/کن|شود|بشه|بشود|برسد|ببر|تغییر|اصلاح|طول بکشد|طول بکشه|افزایش|کاهش/.test(q);
  if(!set)return null;
  if(n.length>2)return {intent:'clarify',question:'برای تغییر مدت فقط یک مقدار هدف یا مقدار قبلی و جدید را مشخص کنید.'};
  const relative=n.length===1&&/اضافه|بیشتر|کمتر|افزایش|کاهش/.test(q)&&!/به\s*\d+(?:\.\d+)?\s*روز/.test(q);
  const target=Number(n.at(-1)[1]),change=relative?(/کاهش|کمتر/.test(q)?-target:target):null;
  if(!Number.isFinite(target)||target<=0||target>3650)return {intent:'clarify',question:'مدت معتبر بین ۰٫۰۵ تا ۳۶۵۰ روز کاری را مشخص کنید.'};
  let ids=matches(p,q),method='exact';
  const explicitID=q.match(/(?:شناسه(?: فاز| فعالیت| تسک)?|کد تسک|#)\s*[:#]?\s*(\d+)\b/);
  if(explicitID){const row=p.tasks.find(t=>t.id===Number(explicitID[1]));if(!row)return {intent:'clarify',question:'شناسهٔ '+explicitID[1]+' در برنامهٔ فعال وجود ندارد.'};if(ids.length&&!ids.some(t=>t.id===row.id))return {intent:'clarify',question:'شناسه و نام ذکرشده یکسان نیستند. ردیف صحیح را مشخص کنید.'};ids=[row]}
  if(!ids.length){
   // Conservative fuzzy phase match: at least one exact meaningful token, all other tokens within 2 edits.
   // Isolate phase resizing from ordinary fuzzy mutations; the exact matched title is shown before approval.
   let w=tokens(q),candidates=[];
   for(let t of p.tasks){let a=tokens(t.name);if(a.length>6)continue;
    let score=Infinity;
    if(t.kind==='group'){
     const full=a.join('');
     if(full.length>=5&&full.length<=80){
      for(let i=0;i<w.length;i++){let chunk='';for(let j=i;j<Math.min(w.length,i+a.length+2);j++){
       chunk+=w[j];if(chunk.length>full.length+3)break;if(Math.abs(chunk.length-full.length)>3)continue;
       const d=editDistance(full,chunk);
       const strong=full.length>=9&&chunk.length>=6&&full.slice(0,3)===chunk.slice(0,3)&&full.slice(-2)===chunk.slice(-2);
       if(d===0||d<=2&&d/full.length<=.20||d===3&&strong&&d/full.length<=.34)score=Math.min(score,d)
      }}
     }
    }
    for(let i=0;i+a.length<=w.length;i++){let b=w.slice(i,i+a.length);if(!a.some((x,j)=>x.length>=3&&x===b[j]))continue;
     let d=a.reduce((sum,x,j)=>sum+editDistance(x,b[j]),0);const closePhase=t.kind==='group'&&a.length===2&&a.some((x,j)=>x!==b[j]&&x.length>=4&&b[j].length>=4&&x.slice(0,2)===b[j].slice(0,2));if(d<=2||d===3&&closePhase)score=Math.min(score,d);}
    if(Number.isFinite(score))candidates.push({t,score});
   }
   candidates.sort((a,b)=>a.score-b.score);
   if(candidates.length){let top=candidates.filter(x=>x.score===candidates[0].score);if(top.some(x=>x.t.kind==='group')){ids=top.map(x=>x.t);method='phase-typo'}}
  }
  const duration_context={target,change,allowedIds:ids.map(t=>t.id)};
  if(ids.length>1)return {intent:'clarify',question:'چند ردیف با درخواست شما مطابق است: '+ids.slice(0,6).map(t=>t.name+' (شناسه '+nf(t.id)+')').join('، ')+'؛ شناسه یا نام دقیق یکی را مشخص کنید.',duration_context};
  if(ids.length!==1)return {intent:'clarify',question:'عنوان فعالیت را دقیق‌تر بنویسید یا شناسهٔ آن را اعلام کنید. هدف تغییر مدت '+(change==null?'به '+nf(target):sign(change))+' روز کاری حفظ شده است.',duration_context};
  return durationCommand(p,ids[0],target,change,method);
 }
 function durationCommand(p,t,target,change=null,method='exact'){
  const value=change==null?target:(t.kind==='group'?(()=>{let s=schedule(p);return s.by.get(t.id).length/s.main.h})():t.duration)+change;
  if(value<.05||value>3650)return {intent:'clarify',question:'مدت هدف معتبر نیست؛ مقدار نهایی بین ۰٫۰۵ تا ۳۶۵۰ روز کاری تعیین کنید.'};
  if(t.kind==='mile')return {intent:'clarify',question:'«'+t.name+'» نقطه عطف و دارای مدت صفر است. در صورت نیاز تاریخ آن را تغییر دهید.'};
  return {intent:'edit',task_id:t.id,patch:{duration:value},...(t.kind==='group'?{phase_resize:true,matched_name:t.name,match_method:method}:{})};
 }
 function hint(p,message,previous=''){
  const resize=durationRequest(p,message);if(resize)return resize;
  const q=norm(message),safe=(!mutating(q)||/^(?:کدام|کدوم|چه|چند).*(?:تسک|فعالیت|کار)|چند روز|چقدر|چرا|دلیل|علت/.test(q))&&(!/عقب افتاد|عقب ماند|به تعویق/.test(q)||/چند روز|چقدر|چرا|دلیل|علت|کدام|کدوم|چه فعالیت|چه تسک/.test(q)),match=taskMatch(p,q,{fuzzy:safe}),a=match.tasks,t=a.length===1?a[0]:null,n=q.match(/(\d+(?:\.\d+)?)\s*روز/),pct=q.match(/(\d+(?:\.\d+)?)\s*(?:٪|%|درصد)/);
  if(match.method!=='exact'&&a.length>1)return {intent:'clarify',question:'چند فعالیت با عبارت شما هم‌خوان است: '+a.slice(0,6).map(t=>t.name).join('، ')+'؛ کدام را می‌خواهید؟'};
  const action=/اضافه کن|ایجاد کن|بساز|ثبت کن|تغییر بده|اصلاح کن|عوض کن|بزن|کن|زیاد کن|کم کن|ببر/.test(q),delay=/عقب افتاد|عقب ماند|عقب بنداز|تاخیر|تأخیر|انحراف|به تعویق|گذشته از موعد|دیر شده|دیر کرده/.test(q);
  if(/جبران|بازیابی زمان|تسریع پروژه|سناریو.*(تاخیر|تأخیر|تحویل)|چطور.*(عقب افتادگی|تاخیر|تأخیر).*رفع|راهکار.*(تاخیر|تأخیر)|اجرای موازی.*پیشنهاد/.test(q))return {intent:'query',topic:'recovery',task_ids:[]};
  if(/علت|دلیل|چرا/.test(q)&&/عقب|تاخیر|تأخیر|پیشرفت|مانع/.test(q))return {intent:'query',topic:'diagnosis',task_ids:a.map(t=>t.id)};
  if(!/اضافه کن|ایجاد کن|بساز|ثبت کن|تغییر بده|اصلاح کن|عوض کن|حذف|پاک کن|ویرایش کن|عقب بنداز|زیاد کن|کم کن/.test(q)&&!delay&&!/اولویت|اولیت|اولویّت|کارهای مهم|فوری/.test(q)&&/وضعیت|تسک|فعالیت|وظیفه|وظایف|کارها|کارهای|پیشرفت|مسئول|بار کاری|مشغول|مهلت|مانده|مونده/.test(q)&&!a.length){
   const pm=personMatch(p,q);
   if(pm.names.length===1)return {intent:'query',topic:'person',person_name:pm.names[0],task_ids:[]};
   if(pm.names.length>1)return {intent:'clarify',question:'منظورتان کدام فرد است؟ '+pm.names.slice(0,5).join('، ')};
  }
  // Read-only, typo-tolerant priority questions. Do not treat changes to priority as queries.
  if(!/اضافه کن|ایجاد کن|بساز|ثبت کن|تغییر بده|اصلاح کن|عوض کن|ویرایش|حذف|پاک کن|قرار بده|بذار|بگذار|زیاد کن|کم کن|فوری کن|اولویت(?:ش|شان| ها)? (?:رو |را )?(?:زیاد|کم|فوری|عادی|بالا|پایین) کن/.test(q)&&(/اولویت|اولیت|اولویّت|کارهای مهم|تسک های مهم|کارهای فوری|تسک های فوری|فعالیت های فوری|کدوم.*(?:اول انجام|مهم تر|فوری تر)|چه.*(?:اول انجام|مهم تر|فوری تر)|از کجا شروع|(?:امروز|الان).*چه (?:کار|تسک)|چه (?:کار|تسک).*باید (?:اول|زودتر|الان|امروز)/.test(q))){
   let people=[...new Set(p.tasks.filter(t=>t.owner&&norm(q).includes(norm(t.owner))&&norm(t.owner).length>=4).map(t=>t.owner))];
   return {intent:'query',topic:'priority',task_ids:a.map(t=>t.id),...(people.length===1?{person_name:people[0]}:{})};
  }
  if(previous&&/^\d+(?:\.\d+)?\s*روز(?: کاری)?[.!؟?]?$/.test(q)){
   let old=matches(p,previous);if(old.length===1&&/چند روز کاری تأخیر/.test(previous))return {intent:'delay',task_id:old[0].id,delay_days:Number(n[1]),delay_mode:'auto'};
  }
  if(t&&!delay&&/به جای \d+(?:\.\d+)?\s*روز\s+\d+(?:\.\d+)?\s*روز/.test(q)){
   let m=q.match(/به جای \d+(?:\.\d+)?\s*روز\s+(\d+(?:\.\d+)?)\s*روز/);return {intent:'edit',task_id:t.id,patch:{duration:Number(m[1])}};
  }
  if(t&&delay&&n&&!/چقدر|چند روز|دلیل|علت/.test(q))return {intent:'delay',task_id:t.id,delay_days:Number(n[1]),delay_mode:/مدت|مانده|طول بکشه/.test(q)?'extend':'auto'};
  if(t&&delay&&!safe&&!n&&!/چقدر|چند روز|چند وقت|وضعیت|گزارش|دلیل|علت|[؟?]/.test(q)){
   let s=schedule(p),u=s.by.get(t.id);
   if(t.kind==='task'&&u.pc===0&&t.actual==null&&!['fixed','end'].includes(t.constraint)){
    let start=u.calObj.next(p.report+s.main.close),days=u.calObj.diff(u.s,start)/u.calObj.h;
    if(days>=.05&&days<=3650)return {intent:'delay',task_id:t.id,delay_days:days,delay_mode:'start',inferred:true};
   }
   let info=u.kind==='group'?'':u.delta!=null?'انحراف فعلی نسبت به مبنا: '+sign(u.delta)+' روز کاری. ':'';return {intent:'clarify',question:info+'برای «'+t.name+'» چند روز کاری تأخیر باید ثبت شود؟'};
  }
  if(action&&t&&!delay&&/پیشرفت/.test(q)&&pct)return {intent:'edit',task_id:t.id,patch:{progress:Number(pct[1])}};
  if(action&&t&&!delay&&/مدت/.test(q)&&n&&!/افزایش|اضافه|کمتر|بیشتر|مانده|زیاد|کم کن/.test(q))return {intent:'edit',task_id:t.id,patch:{duration:Number(n[1])}};
  let quoted=String(message).match(/[«“"]([^»”"]{1,160})[»”"]/);
  if(/تسک|فعالیت/.test(q)&&/بساز|ایجاد کن|اضافه کن/.test(q)&&quoted&&n&&a.length<=1){
   let patch={name:quoted[1],duration:Number(n[1])};if(t&&/پس از|بعد از/.test(q))patch.deps=[{id:t.id,type:'FS',lag:0}];else if(t)return null;return {intent:'create',patch}
  }
  if((!safe&&(action||delay))||/حذف|پاک کن|قفل|سناریو|اگر|فرض کن|بساز|اضافه کن|ایجاد کن|تغییر بده|اصلاح کن|ویرایش|عوض کن|تسک جدید/.test(q))return null;
  if(!a.length&&/پروژه|کل برنامه/.test(q)&&metricFields(q).some(k=>k.startsWith('to')))return {intent:'query',topic:'delivery',task_ids:[]};
  if(a.length&&safe&&(metricFields(q).length||/وضعیت|چه وضع|چطور پیش|پیشرفت|تاریخ شروع|تاریخ پایان|مسئول|شناوری|تاخیر|تأخیر|انحراف|عقب افتاد|وابسته|جزئیات|اطلاعات/.test(q)||q===norm(a[0].name)))return {intent:'query',topic:'task',task_ids:a.map(t=>t.id)};
  if(!a.length&&/(?:تسک|فعالیت|وظیفه|وظایف|کارها).*(?:برای|متعلق به|مربوط به)/.test(q)&&! /پروژه|همه|کل برنامه/.test(q))return null;
  if(!a.length&&!unsafeRead(q)&&/تسک|فعالیت|کارها|وظایف|کارهای/.test(q)){
   let filter=/شروع نشده|شروع نشدن|هنوز شروع|انجام نشده/.test(q)?'notStarted':/در حال اجرا|در حال انجام|مشغول اجرا/.test(q)?'doing':/متوقف|توقف/.test(q)?'paused':/تکمیل شده|تمام شده|انجام شده/.test(q)?'done':/ناتمام|باقی مانده|باقی مونده|هنوز مانده|هنوز مونده|کارهای باقی|تسک های باقی/.test(q)&&!/چند روز/.test(q)?'incomplete':null;
   if(filter)return {intent:'query',topic:'tasks',task_ids:[],filter};
  }
  let topic=/مسیر بحرانی|cpm|critical/.test(q)?'critical':delay?'delays':/منابع|تداخل/.test(q)?'resources':/هشدار|تعارض|مانع/.test(q)?'warnings':/نقطه عطف/.test(q)?'milestones':/بودجه|هزینه/.test(q)?'budget':/تحویل|پایان پروژه|اتمام پروژه|کی تموم/.test(q)?'delivery':/تکمیل شده|انجام شده/.test(q)?'completed':/فهرست|لیست.*(فعالیت|تسک)|چند فعالیت/.test(q)?'tasks':/پیشرفت|خلاصه|گزارش|وضعیت|چه وضع|چطوره|چطور پیش|بررسی پروژه/.test(q)?'project':null;
  return topic?{intent:'query',topic,task_ids:[]}:null;
 }
 const lateText=x=>x?.active?nf(x.work)+' روز کاری · '+nf(x.calendar)+' روز تقویمی':'۰ روز کاری · ۰ روز تقویمی';
 function executionFacts(p,t){
  const facts=[];
  if(t.overdue?.active)facts.push(['تأخیر تحقق تا تاریخ گزارش',lateText(t.overdue)]);
  if(t.baselineOverdue?.active&&(!t.overdue?.active||t.controlFinish!==p.base?.[t.id]?.f))facts.push(['گذشت از پایان مبنا',lateText(t.baselineOverdue)]);
  if(t.deadlineOverdue?.active)facts.push(['گذشت از مهلت تعهد',lateText(t.deadlineOverdue)]);
  if(t.progressGap>.01)facts.push(['عقب‌ماندگی پیشرفت',nf(t.progressGap)+' واحد درصد']);
  if(t.earliestRemainingFinish!=null){facts.push(['حداقل پایان برآوردی (اگر ادامه ممکن باشد)',fmt(p,t.earliestRemainingFinish)]);facts.push(['برآورد حداقل تأخیر پایان',nf(t.estimatedOverrun)+' روز کاری']);}
  for(const a of t.executionAlerts||[])if(['dependencyConflict','dependencyBlocked','missingRemaining','childIssues'].includes(a.kind))facts.push(['هشدار اجرا',a.message]);
  return facts;
 }
 function deviationText(p,t){
  const rows=[t.delta==null?'انحراف پایان نسبت به مبنا: ثبت نشده':'انحراف پایان نسبت به مبنا: '+sign(t.delta)+' روز کاری'];
  for(const [k,v] of executionFacts(p,t))rows.push(k+': '+v);
  return rows.join('؛ ');
 }
 function metrics(p,s=schedule(p)){let a=s.seq,w=a.filter(t=>t.kind==='task'),sum=w.reduce((n,t)=>n+t.weight,0),base=a.reduce((n,t)=>Math.max(n,p.base?.[t.id]?.f??-Infinity),-Infinity);return {count:a.length,done:a.filter(t=>t.pc===100).length,doing:a.filter(t=>t.pc<100&&(t.pc>0||t.actual!=null)).length,notStarted:a.filter(t=>t.pc===0&&t.actual==null).length,progress:sum?w.reduce((n,t)=>n+t.pc*t.weight,0)/sum:null,planned:sum&&w.every(t=>t.plan!=null)?w.reduce((n,t)=>n+t.plan*t.weight,0)/sum:null,base:Number.isFinite(base)?base:null,finish:s.finish,late:a.filter(t=>t.late).length,critical:a.filter(t=>t.critical).length,warnings:a.filter(t=>t.warnings.length).length,executionConflicts:a.filter(t=>t.executionConflict).length,overdue:a.filter(t=>t.overdue?.active||t.baselineOverdue?.active||t.deadlineOverdue?.active).length}}
 // Management decision support: all numeric findings and scenarios are computed from the current plan.
 function diagnose(p,s,t){
  const b=p.base?.[t.id],cut=p.report+s.main.close,notes=[];
  let blocked=!!t.block||t.pause!=null&&!t.resume;
  if(t.block)notes.push('مانع ثبت‌شده: '+t.block);
  if(t.pause!=null&&!t.resume)notes.push('توقف ثبت‌شده بدون تاریخ شروع مجدد');
  if(t.kind!=='group'&&t.pc===0&&t.actual==null&&t.s<cut)notes.push('شروع برنامه‌ای گذشته؛ شروع واقعی یا پیشرفت ثبت نشده');
  if(t.kind!=='group'&&t.pc>0&&t.actual==null)notes.push('پیشرفت ثبت شده، اما تاریخ شروع واقعی موجود نیست');
  if(t.kind!=='group'&&t.pc===100&&t.finished==null)notes.push('پایان واقعی ثبت نشده؛ مدت واقعی قابل محاسبه نیست');
  if(t.kind!=='group'&&t.pc<100&&t.plan!=null&&t.plan-t.pc>.01)notes.push('عقب‌ماندگی پیشرفت '+nf(t.plan-t.pc)+' واحد درصد');
  if(t.kind!=='group'&&b&&t.duration!=null&&t.duration>t.calObj.diff(b.s,b.f)/t.calObj.h+.01)notes.push('افزایش مدت فعلی نسبت به مدت مبنا');
  const incoming=t.deps.filter(d=>{let u=s.by.get(d.id);return u&&(u.delta>0||u.late||u.block||u.pause!=null&&!u.resume)});
  if(incoming.length)notes.push('ریسک انتقال تأخیر از '+incoming.slice(0,4).map(d=>s.by.get(d.id).name).join('، '));
  if(t.warnings.length)notes.push(...t.warnings);
  const gap=t.plan==null?null:t.plan-t.pc,over=t.pc<100&&(t.late||gap>0.01||blocked||t.warnings.length);
  const priority=(t.pc===100?0:(t.critical?50:0)+(t.driving?20:0)+(over?35:0)+(blocked?50:0)+(t.warnings.length?20:0)+Math.min(20,Math.max(0,gap||0)/5));
  return {id:t.id,name:t.name,owner:t.owner||'مسئول تعیین نشده',critical:!!t.critical,over,blocked,gap,notes,priority,action:blocked?'رفع مانع و ثبت تاریخ شروع مجدد':t.warnings.some(w=>w.includes('تداخل'))?'بازبینی تخصیص منابع و ظرفیت':t.pc>0&&t.actual==null?'ثبت شروع واقعی و مدت باقی‌مانده':t.pc===0&&t.s<cut?'تأیید شروع واقعی یا ثبت تاریخ شروع جدید':incoming.length?'هماهنگی با مسئول پیش‌نیازها':t.critical?'کنترل روزانه و بررسی ظرفیت تسریع':'بازبینی برآورد و تاریخ‌های واقعی'};
 }
 function management(p,s=schedule(p)){
  let m=metrics(p,s),cut=p.report+s.main.close,a=s.seq,open=a.filter(t=>t.pc<100),pp=m.planned==null||m.progress==null?null:m.progress-m.planned;
  // Strictest known commitment for recovery; do not treat absent baseline as zero.
  let commitments=[m.base,p.target].filter(Number.isFinite),target=commitments.length?Math.min(...commitments):null,slip=target==null?null:s.main.diff(target,s.finish)/s.main.h;
  let findings=open.map(t=>diagnose(p,s,t)),priority=findings.filter(x=>x.over||x.critical).sort((a,b)=>b.priority-a.priority).slice(0,5);
  let overdueStart=open.filter(t=>t.pc===0&&t.actual==null&&t.s<cut).length,missingActual=a.filter(t=>t.pc>0&&t.actual==null||t.pc===100&&t.finished==null).length;
  let level=!a.length?'نامشخص':m.executionConflicts||slip>0||pp<=-10||findings.some(x=>x.critical&&x.blocked)?'نیازمند اقدام فوری':m.late||m.warnings||pp< -2||overdueStart?'نیازمند پیگیری':target==null||pp==null||missingActual?'نیازمند تکمیل داده':'در مسیر برنامه';
  const lines=[p.name+' | گزارش مدیریتی تا '+fmt(p,p.report),'ارزیابی: '+level,
   nf(m.count)+' فعالیت و نقطه عطف؛ '+nf(m.done)+' تکمیل‌شده، '+nf(m.doing)+' در حال اجرا، '+nf(m.notStarted)+' شروع‌نشده',
   'پیشرفت وزنی '+nf(m.progress)+'٪'+(m.planned==null?'؛ مبنای مقایسه پیشرفت کامل نیست.':' در برابر '+nf(m.planned)+'٪ برنامه‌ای ('+sign(pp)+' واحد درصد)'),
   'تحویل پیش‌بینی‌شده '+fmt(p,m.finish)+'؛ مبنا '+fmt(p,m.base)+(Number.isFinite(p.target)?'؛ تعهد '+fmt(p,p.target):''),
   target==null?'تاریخ مبنا/تعهد برای ارزیابی قطعی تحویل ثبت نشده.':slip>0?'خطر تحویل: '+nf(slip)+' روز کاری عقب‌تر از هدف کنترلی.':slip<0?'تحویل '+nf(-slip)+' روز کاری زودتر از هدف کنترلی پیش‌بینی می‌شود.':'انحراف تحویل نسبت به هدف کنترلی صفر است؛ این به معنی نبود ریسک فعالیت‌ها نیست.',
   nf(m.late)+' فعالیت با انحراف پایان یا موعد گذشته؛ '+nf(open.filter(t=>t.critical).length)+' فعالیت بحرانی ناتمام؛ '+nf(m.warnings)+' ردیف دارای هشدار.',nf(m.overdue)+' فعالیت ناتمام از موعد گذشته؛ '+nf(m.executionConflicts)+' فعالیت دارای تعارض وابستگی ثبت‌شده.',
   ...(priority.length?['\nاولویت‌های اقدام مدیر پروژه:',...priority.map(x=>'• '+x.name+(x.critical?' (بحرانی)':'')+' — '+x.owner+'\n'+(x.notes.slice(0,2).join('؛ ')||'روی مسیر حساس زمان‌بندی')+'\nاقدام: '+x.action)]:[]),
   ...(missingActual||overdueStart?['\nکیفیت داده: '+nf(missingActual)+' ردیف با پیشرفت یا تکمیل بدون تاریخ واقعی کافی؛ '+nf(overdueStart)+' شروع گذشته بدون ثبت اجرا. پیش‌بینی قبل از تصمیم با اطلاعات کارگاه اصلاح شود.']:[]),
   '\nارزیابی بر اساس قواعد داخلی نرم‌افزار و داده‌های ثبت‌شده است؛ علت واقعی تأخیر بدون گزارش کارگاه قابل اثبات نیست.'];
  return {m,target,slip,level,priority,missingActual,overdueStart,text:lines.join('\n')};
 }
 // Rank using the complete current schedule, not the model's limited context.
 function priorities(p,s=schedule(p),scope={}){
  const cut=p.report+s.main.close,manual={فوری:45,زیاد:25,عادی:0,کم:-10};
  const ids=Array.isArray(scope.task_ids)&&scope.task_ids.length?new Set(scope.task_ids):null;
  const person=typeof scope.person_name==='string'&&scope.person_name.trim()?norm(scope.person_name):null;
  let rows=s.seq.filter(t=>t.pc<100&&(!person||norm(t.owner)===person)&&(!ids||ids.has(t.id)||[...ids].some(id=>{let u=t;while(u?.parent){if(u.parent===id)return true;u=s.by.get(u.parent)}return false}))).map(t=>{
   const d=diagnose(p,s,t),label=t.priority||'عادی',actual=t.actual!=null||t.pc>0;
   let days=Math.max(0,s.main.diff(cut,t.s)/s.main.h),due=Number.isFinite(t.deadline)?s.main.diff(cut,t.deadline)/s.main.h:Infinity;
   const pending=t.deps.filter(r=>s.by.get(r.id)?.pc<100&&r.type==='FS'&&(r.lag||0)>=0);
   let score=d.priority+(manual[label]||0)+(actual?15:0)+(days<=0?85:days<=3?65:days<=7?30:0)+(!pending.length?15:0)+(due<=3?25:0)+(t.delta>0?15:0)+(t.tf>0&&t.tf<=2?15:0);
   return {...d,score,label,days,due,pc:t.pc,start:t.s,finish:t.f,ready:!pending.length&&!d.blocked,pending:pending.map(r=>s.by.get(r.id).name),reasons:[...(d.blocked?['مانع اجرایی ثبت‌شده']:[]),...(t.critical?['مسیر بحرانی']:t.tf>=0&&t.tf<=2?['شناوری محدود']:[]),...(t.delta>0?['انحراف مثبت پایان']:[]),...(days<=0?['موعد شروع رسیده']:days<=3?['شروع در سه روز کاری آینده']:[]),...(due<=3?['موعد تعهد نزدیک یا گذشته']:[]),...(['فوری','زیاد'].includes(label)?['اولویت ثبت‌شده '+label]:[]),...(d.over?['عقب‌ماندگی یا هشدار ثبت‌شده']:[])]};
  });
  return rows.sort((a,b)=>b.score-a.score||a.start-b.start||a.finish-b.finish||a.id-b.id);
 }
 function priorityReport(p,s,c){
  const rows=priorities(p,s,c),top=rows.slice(0,10);
  if(!rows.length)return 'در محدودهٔ انتخاب‌شده فعالیت ناتمام برای اولویت‌بندی وجود ندارد.';
  return ['اولویت‌های اقدام تا '+fmt(p,p.report)+(c.person_name?' · '+c.person_name:''),nf(top.length)+' فعالیت اول از '+nf(rows.length)+' مورد ناتمام (حداکثر ۱۰ مورد نمایش داده می‌شود).',...top.map((x,i)=>nf(i+1)+'. '+x.name+'\nمسئول: '+x.owner+' · پیشرفت '+nf(x.pc)+'٪ · پایان '+fmt(p,x.finish)+'\nدلیل: '+(x.reasons.join('، ')||'ترتیب شروع و وضعیت برنامه')+'\n'+(x.pending.length?'ابتدا پیگیری پیش‌نیاز: '+x.pending.slice(0,3).join('، '):'اقدام: '+x.action)), 'اولویت نسبی بر اساس مسیر بحرانی، انحراف، موانع، موعد، پیش‌نیازها و اولویت ثبت‌شده محاسبه شده است. اولویت بالا به معنای مجوز شروع زودهنگام نیست؛ پیش‌نیازها و ظرفیت باید بررسی شوند.'].join('\n\n');
 }
 function durationText(p,s,t){
  let b=p.base?.[t.id],c=t.calObj,base=b?c.diff(b.s,b.f)/c.h:null,actual=t.actual==null?null:c.diff(t.actual,t.finished??p.report+s.main.close)/c.h;
  return '\nمدت مبنا '+nf(base)+' · مدت جاری '+nf(t.duration)+' روز کاری\nمدت سپری‌شده واقعی '+nf(actual)+' روز کاری'+(actual!=null&&t.finished==null?' تا تاریخ گزارش (شامل توقف احتمالی)':'')+'\nمدت باقی‌مانده '+nf(t.left/c.h)+' روز کاری'+(t.remaining==null?' (برآورد از پیشرفت)':' (ثبت‌شده)');
 }
 function delayDiagnosis(p,ids){
  let s=schedule(p),list=ids?.length?[...new Set(ids)].map(id=>{task(p,id);return s.by.get(id)}):s.seq.filter(t=>t.late||t.pc<100&&(t.plan>t.pc||t.block||t.warnings.length));
  if(!list.length)return 'در داده‌های فعلی انحراف یا مانع مشخصی برای تحلیل ثبت نشده است.';
  return 'شواهد ثبت‌شده، نه علت قطعی\n'+list.slice(0,18).map(t=>{let d=diagnose(p,s,t);return '• '+t.name+'\n'+(d.notes.join('؛ ')||'علت ثبت نشده؛ گزارش مسئول فعالیت لازم است.')+'\nاقدام پیشنهادی: '+d.action}).join('\n\n');
 }
 function comparePlans(p,next,changed,reason,name,focus,edited=[]){
  let before=schedule(p),after=schedule(next);
  if(day(after.finish)-day(after.first)>18250)throw Error('بازه برنامه بیش از ۵۰ سال است.');
  const ids=new Set(edited);
  let affected=after.all.filter(a=>{let b=before.by.get(a.id);return !b||b.s!==a.s||b.f!==a.f||b.pc!==a.pc||b.critical!==a.critical||ids.has(a.id)||JSON.stringify(b.warnings)!==JSON.stringify(a.warnings)}).map(a=>{let b=before.by.get(a.id);return {name:a.name,id:a.id,kind:a.kind,oldStart:b?.s??null,newStart:a.s,oldFinish:b?.f??null,newFinish:a.f,oldProgress:b?.pc??null,newProgress:a.pc,oldDuration:b?.kind==='group'?b.length/b.calObj.h:b?.duration??null,newDuration:a.kind==='group'?a.length/a.calObj.h:a.duration??null,oldRemaining:b?.left!=null?b.left/b.calObj.h:null,newRemaining:a.left!=null?a.left/a.calObj.h:null,critical:a.critical,delta:b?after.main.diff(b.f,a.f)/after.main.h:null}});
  let warnings=after.seq.flatMap(a=>a.warnings.filter(w=>!before.by.get(a.id)?.warnings.includes(w)).map(w=>a.name+' — '+w));
  return {next,id:focus,name,reason,changed,affected,warnings,oldFinish:before.finish,newFinish:after.finish,delta:after.main.diff(before.finish,after.finish)/after.main.h};
 }
 // Bounded search over a proportional scaling factor. The CPM engine, not addition of
 // child durations, measures the phase span for every candidate (parallel paths, calendars, lags).
 function resizePhase(p,id,target,before=schedule(p)){
  target=number(target,'مدت هدف فاز (روز کاری)',.05,3650);
  const phase=before.by.get(id);if(!phase||phase.kind!=='group')throw Error('فاز معتبر را مشخص کنید.');
  if(phase.empty)throw Error('فاز زیرکار اجرایی ندارد. ابتدا فعالیت‌های زیرمجموعه را ایجاد کنید.');
  const descendants=[];function visit(a){for(const b of a.children){if(b.kind==='group')visit(b);else descendants.push(b)}}visit(phase);
  const old=phase.length/before.main.h,goal=Math.round(target*before.main.h);
  if(Math.abs(phase.length-goal)<=1)throw Error('مدت فعلی «'+phase.name+'» همین '+nf(old)+' روز کاری است؛ تغییری لازم نیست.');
  let pool=[],excluded=[];
  for(const a of descendants){
   let why=null,entry=null;
   if(a.kind==='mile')why='نقطه عطف؛ مدت صفر';
   else if(a.pc===100||a.finished!=null)why='تکمیل‌شده؛ سوابق حفظ شد';
   else if(['fixed','end'].includes(a.constraint))why='قید تاریخ ثابت';
   else if(a.block||a.pause!=null&&!a.resume)why='مانع یا توقف باز؛ نیازمند برآورد مستقل';
   else if(a.actual!=null&&a.left>0)entry={id:a.id,name:a.name,field:'remaining',old:a.left/a.calObj.h,h:a.calObj.h,min:.05,max:3650};
   else entry={id:a.id,name:a.name,field:'duration',old:a.duration,h:a.calObj.h,min:Math.max(.05,Number.isFinite(a.optimistic)?Math.min(a.optimistic,a.duration):.05),max:Number.isFinite(a.pessimistic)?Math.max(a.pessimistic,a.duration):3650,missingActual:a.pc>0&&a.actual==null};
   if(entry)pool.push(entry);else excluded.push({id:a.id,name:a.name,reason:why||'غیرقابل‌تغییر'});
  }
  if(!pool.length)throw Error('هیچ زیرکار قابل‌تنظیمی در «'+phase.name+'» وجود ندارد. '+excluded.slice(0,5).map(x=>x.name+' ('+x.reason+')').join('، '));
  const map=new Map(p.tasks.map((t,i)=>[t.id,i])),targetDirection=Math.sign(goal-phase.length);
  const seen=new Map(),oldViolations=new Map(before.edges.map(e=>[e.pre.id+':'+e.to.id+':'+e.type,e.scheduleViolation||0]));let best=null,attempts=0;
  function candidate(factor){
   // Normalize to the engine's exact minute resolution. Preserve original risk bounds.
   factor=Math.max(.0001,Math.min(4096,factor));if(seen.has(factor))return seen.get(factor);if(attempts>=42)return null;seen.set(factor,null);attempts++;
   const next=copy(p),changes=[];
   for(const a of pool){
    const t=next.tasks[map.get(a.id)],min=Math.ceil(a.min*a.h),max=Math.floor(a.max*a.h);
    const minutes=Math.max(min,Math.min(max,Math.round(a.old*a.h*factor))),value=minutes/a.h;
    if(Math.round(a.old*a.h)===minutes)continue;
    t[a.field]=value;
    // Not-started explicit remaining duration must remain consistent with the proportional change.
    if(a.field==='duration'&&Number.isFinite(t.remaining))t.remaining=t.remaining===0?value:Math.max(1/a.h,Math.round(t.remaining*value/a.old*a.h)/a.h);
    changes.push({id:t.id,name:t.name,field:a.field,old:a.old,value,missingActual:!!a.missingActual});
   }
   try{
    let result=schedule(next),g=result.by.get(id),span=g.length;
    if(day(result.finish)-day(result.first)>18250)return null;
    if(result.edges.some(e=>e.scheduleViolation>(oldViolations.get(e.pre.id+':'+e.to.id+':'+e.type)||0)+1))return null;
    if(result.seq.some(t=>{const b=before.by.get(t.id);return b&&b.pc===100&&(t.s!==b.s||t.f!==b.f)}))return null;
    const gain=targetDirection*(span-phase.length);
    // Do not propose a scenario moving in the opposite direction or with no useful improvement.
    if(gain>0&&changes.length&&(!best||Math.abs(span-goal)<Math.abs(best.span-goal)||Math.abs(span-goal)===Math.abs(best.span-goal)&&Math.abs(factor-1)<Math.abs(best.factor-1)))best={factor,next,changes,span,s:g.s,f:g.f};
    const out={factor,span};seen.set(factor,out);return out;
   }catch{return null}
  }
  // Common case: exact ratio succeeds immediately. Otherwise bracket and bisect.
  const ratio=goal/Math.max(1,phase.length);candidate(ratio);
  if(!best||Math.abs(best.span-goal)>0){
   let lo=targetDirection>0?1:.0001,hi=targetDirection>0?Math.max(1.01,ratio):1;
   let low=targetDirection>0?{span:phase.length}:candidate(lo),high=targetDirection>0?candidate(hi):{span:phase.length};
   for(let i=0;targetDirection>0&&i<12&&hi<4096&&high&&high.span<goal;i++){
    hi=Math.min(4096,hi*2);high=candidate(hi);
    if(best&&Math.abs(best.span-goal)===0)break;
   }
   if(targetDirection>0&&!high){for(let j=0;j<20&&attempts<42&&(!best||Math.abs(best.span-goal)>0);j++){let mid=(lo+hi)/2,x=candidate(mid);if(!x||x.span>=goal){hi=mid;high=x||high}else{lo=mid;low=x}}}
   if(low&&high&&low.span<=goal&&high.span>=goal){
    for(let i=0;i<30&&attempts<42&&(!best||Math.abs(best.span-goal)>0);i++){
     const mid=(lo+hi)/2,x=candidate(mid);if(!x){hi=mid;continue}if(x.span<goal)lo=mid;else hi=mid;
    }
   }else if(!best||Math.abs(best.span-goal)>0){
    // Constraints and mixed calendars may prevent monotonic behavior; try bounded intermediate scales.
    for(let i=1;i<=12&&attempts<42;i++)candidate(1+(targetDirection>0?Math.max(ratio,hi)-1:lo-1)*i/12);
   }
  }
  if(!best)throw Error('با حفظ قیود، سوابق واقعی و حدود برآورد، تغییر مدت این فاز در جهت درخواستی ممکن نشد. ابتدا فعالیت‌های قفل‌شده یا برآورد مانده را بررسی کنید.');
  const after=schedule(best.next),estimated=after.seq.filter(t=>{let b=before.by.get(t.id);return b&&b.pc>0&&b.pc<100&&b.actual==null&&(t.s!==b.s||t.f!==b.f||t.duration!==b.duration)}).map(t=>({id:t.id,name:t.name,progress:t.pc})); 
  const achieved=best.span/before.main.h,exact=Math.abs(best.span-goal)===0,changed=[
   'مدت فاز: '+nf(old)+' ← '+nf(achieved)+' روز کاری (هدف '+nf(target)+' روز کاری)',
   nf(best.changes.length)+' زیرکار قابل تنظیم؛ ضریب تقریبی '+nf(best.factor)+'؛ '+nf(excluded.length)+' زیرکار/نقطه عطف بدون تغییر مستقیم',
   'روابط، قیدها، درصد پیشرفت، مبنا و تاریخ‌های واقعی حفظ شدند. مدت فعالیت‌های موازی جمع نشده است.',
   ...(estimated.length?['پیشرفت ثبت شده ولی شروع واقعی '+nf(estimated.length)+' فعالیت موجود نیست: '+estimated.map(t=>t.name).join('، ')+'. فقط برآورد و تاریخ‌های برنامه‌ای تغییر می‌کنند؛ تاریخ یا کار واقعی فرض نشده است.']:[]),
   ...(!exact?['هدف دقیق با قیود و جست‌وجوی محدود فعلی حاصل نشد؛ این سناریو فقط نزدیک‌ترین گزینهٔ یافت‌شده است. اختلاف با هدف: '+sign(achieved-target)+' روز کاری.']:[]),
   ...(best.s!==phase.s?['شروع فاز نیز تحت تأثیر شبکه تغییر می‌کند؛ پیش از تأیید تاریخ‌ها را بررسی کنید.']:[])
  ];
  let v=comparePlans(p,best.next,changed,'تنظیم متناسب مدت فاز',phase.name,id,[id,...best.changes.map(x=>x.id)]);
  v.phase={id,oldDays:old,targetDays:target,newDays:achieved,exact,scale:best.factor,oldStart:phase.s,newStart:best.s,oldFinish:phase.f,newFinish:best.f,changes:best.changes,excluded,estimated,attempts};
  return v;
 }
 function recover(p){
  const s=schedule(p),m=management(p,s),cut=p.report+s.main.close,ds=s.seq,options=[],seen=new Set();
  const locked=t=>['fixed','end'].includes(t.constraint),eligible=t=>t.kind==='task'&&t.pc<100&&!locked(t)&&!t.block&&!(t.pause!=null&&!t.resume)&&t.finished==null&&(t.actual!=null||t.pc===0&&t.s>=cut);
  const future=t=>eligible(t)&&t.actual==null&&t.pc===0&&t.s>=cut;
  // Finite search: conservative hypothetical bounds; no fabricated crew, cost, or productivity.
  let pool=ds.filter(eligible).sort((a,b)=>Number(b.driving)-Number(a.driving)||a.tf-b.tf||b.left-a.left).slice(0,ds.length>300?8:20);
  let moves=[],overlaps=[];
  for(let t of pool){
   let active=t.actual!=null,u=active?t.left/t.calObj.h:t.duration,floor=active?0.25:Math.max(.25,t.optimistic??.25),reduction=Math.min(Math.floor(u*.2*100)/100,Math.max(0,u-floor),1);
   if(reduction>=.25)moves.push({type:'crash',id:t.id,key:active?'remaining':'duration',old:u,value:Math.round((u-reduction)*100)/100,label:t.name+' — '+(active?'مدت باقی‌مانده':'مدت جاری')+' '+nf(u)+' ← '+nf(Math.round((u-reduction)*100)/100)+' روز کاری'});
   if(!future(t))continue;
   for(let r of t.deps){
    let u=s.by.get(r.id);if(!u||!future(u)||u.requireApproval||r.type!=='FS'||(r.lag||0)!==0||r.calendar==='source')continue;
    if((u.owner&&u.owner===t.owner)||(u.resource&&u.resource===t.resource))continue;
    const overlap=Math.min(1,Math.floor(Math.min(t.duration,u.duration)*.25*100)/100);
    if(overlap>=.25)overlaps.push({type:'overlap',id:t.id,pre:u.id,value:-overlap,label:u.name+' / '+t.name+' — هم‌پوشانی آزمایشی '+nf(overlap)+' روز کاری (FS با lag منفی)'});
   }
  }
  function evaluate(list){
   if(!list.length)return null;
   let key=list.map(x=>[x.type,x.id,x.pre??0].join(':')).sort().join(',');if(seen.has(key))return null;seen.add(key);
   let next=copy(p);
   for(let x of list){let t=task(next,x.id);if(x.type==='crash')t[x.key]=x.value;else{let r=t.deps.find(d=>d.id===x.pre&&d.type==='FS'&&(d.lag||0)===0);if(!r)return null;r.lag=x.value}}
   try{
    let v=comparePlans(p,next,list.map(x=>x.label),'سناریوی جبران تأخیر','جبران زمان‌بندی',list[0].id,list.map(x=>x.id));
    if(v.warnings.length||v.delta>=-0.01)return null;
    // Do not move an unstarted activity into already elapsed work or modify fixed/actual dates.
    if(v.affected.some(x=>{let t=s.by.get(x.id);return t&&t.kind!=='group'&&(t.pc===100||locked(t))&&(x.newStart!==x.oldStart||x.newFinish!==x.oldFinish)||t&&t.kind==='task'&&t.actual==null&&t.pc===0&&x.newStart<cut&&x.newStart<x.oldStart}))return null;
    let kind=list.every(x=>x.type==='crash')?'crash':list.every(x=>x.type==='overlap')?'overlap':'combined';
    return {...v,kind,moves:list,saving:-v.delta,residual:m.target==null?null:Math.max(0,s.main.diff(m.target,v.newFinish)/s.main.h),assumptions:[...(kind!=='overlap'?['تسریع فقط با تأیید ظرفیت نیروی انسانی/تجهیزات و هزینهٔ اضافی؛ سرعت و هزینه واقعی ثبت نشده.']:[]),...(kind!=='crash'?['هم‌پوشانی فقط پس از تأیید امکان اجرای فنی، ایمنی، تحویل بخش قابل اجرا و ظرفیت منابع؛ حفظ تأییدهای الزامی.']:[]),'نتیجه بر اساس مدل زمان‌بندی است؛ ریسک اجرا و هزینه تضمین نشده.']};
   }catch{return null}
  }
  if(m.slip!=null&&m.slip<=0)return {...m,options:[],explanation:'تاریخ تحویل فعلاً از هدف عبور نکرده است. جبران اجباری پیشنهاد نمی‌شود؛ اولویت‌های گزارش مدیریتی را پیگیری کنید.'};
  if(m.target==null)return {...m,options:[],explanation:'ابتدا مبنا یا موعد تحویل تعهدی ثبت کنید تا مقدار جبران قابل سنجش باشد.'};
  let singles=[...moves,...overlaps.slice(0,15)].map(x=>evaluate([x])).filter(Boolean).sort((a,b)=>b.saving-a.saving);
  const bestCrash=singles.find(x=>x.kind==='crash'),bestOverlap=singles.find(x=>x.kind==='overlap');
  if(bestCrash)options.push(bestCrash);
  if(bestOverlap)options.push(bestOverlap);
  // Explore joint changes on parallel critical paths, including cases with no individual gain.
  let shortlist=[...moves.slice(0,7),...overlaps.slice(0,4)],best=null;
  for(let i=0;i<shortlist.length;i++)for(let j=i+1;j<shortlist.length;j++){
   let x=shortlist[i],y=shortlist[j];if(x.id===y.id&&x.type===y.type&&x.type==='crash')continue;
   let v=evaluate([x,y]);if(v&&(!best||v.saving>best.saving))best=v;
  }
  if(best)options.push(best);
  // Different scenario types/candidate combinations kept distinct. A recovery estimate is not a guarantee.
  options.sort((a,b)=>b.saving-a.saving||a.moves.length-b.moves.length);
  options.forEach((v,i)=>{v.name=v.kind==='crash'?(v.moves.length>1?'تسریع چند فعالیت':'تسریع فعالیت با منابع بیشتر'):v.kind==='overlap'?(v.moves.length>1?'هم‌پوشانی چند فعالیت':'اجرای موازی کنترل‌شده'):'ترکیب تسریع و هم‌پوشانی';v.reason='سناریوی '+v.name});
  return {...m,options,explanation:options.length?'سناریوهای زیر فقط شبیه‌سازی‌اند؛ هزینه و امکان اجرایی باید بررسی شود.':'در جست‌وجوی محدود فعلی، گزینه بدون هشدار جدید و با صرفه‌جویی مثبت پیدا نشد. ظرفیت منابع، تخمین مانده و امکان تفکیک کارها را در جلسه کنترل برنامه بررسی کنید.'};
 }

 function answer(p,c){let s=schedule(p),a=s.seq,m=metrics(p,s),ls=(arr,f=t=>'• '+t.name+' — '+nf(t.pc)+'٪، پایان '+fmt(p,t.f))=>arr.length?arr.slice(0,60).map(f).join('\n')+(arr.length>60?'\nو '+nf(arr.length-60)+' مورد دیگر':''):'موردی ثبت نشده است.';
  if(c.topic==='priority')return priorityReport(p,s,c);
  if(c.topic==='diagnosis')return delayDiagnosis(p,c.task_ids);
  if(c.topic==='person'){
   let n=typeof c.person_name==='string'?c.person_name.trim():'',rr=R.rows(p).filter(r=>R.norm(r.name)===R.norm(n)),tt=s.seq.filter(t=>R.norm(t.owner)===R.norm(n));
   if(!n||!rr.length&&!tt.length)throw Error('نام فرد موجود در بانک یا برنامه را مشخص کنید.');
   let sum=tt.reduce((z,t)=>z+(t.weight||1),0),pc=sum?tt.reduce((z,t)=>z+t.pc*(t.weight||1),0)/sum:null;
   return '«'+n+'»'+(rr.length?'\nجایگاه‌ها: '+rr.map(r=>r.role+' / '+r.unit).join('؛ '):'')+'\n'+nf(tt.length)+' فعالیت و نقطه عطف متصل · '+nf(tt.filter(t=>t.pc===100).length)+' تکمیل‌شده · پیشرفت وزنی '+nf(pc)+'٪\n'+(tt.length?tt.slice(0,40).map(t=>'• '+t.name+' — '+nf(t.pc)+'٪، پایان '+fmt(p,t.f)+(t.critical?' · بحرانی':'')).join('\n'):'هنوز فعالیتی در گانت فعلی به این فرد تخصیص نیافته است.');
  }

  if(c.topic==='recovery')return recover(p).explanation;
  if(!topics.includes(c.topic))throw Error('نوع گزارش معتبر نیست.');
  if(c.topic==='task'){if(!Array.isArray(c.task_ids)||!c.task_ids.length||c.task_ids.length>20)throw Error('فعالیت مورد نظر را مشخص کنید.');return [...new Set(c.task_ids)].map(id=>{task(p,id);let t=s.by.get(id);return '«'+t.name+'»\nوضعیت: '+(t.pc===100?'تکمیل‌شده':t.pause&&!t.resume?'متوقف':t.pc||t.actual!=null?'در حال اجرا':'شروع‌نشده')+'\nپیشرفت '+nf(t.pc)+'٪'+(t.plan==null?'':' | برنامه‌ای '+nf(t.plan)+'٪')+'\nشروع '+fmt(p,t.s)+' · پایان '+fmt(p,t.f)+'\nمدت '+nf(t.length/t.calObj.h)+' روز کاری\nمسئول '+(t.owner||'تعیین نشده')+(t.kind==='group'?'':'\nشروع واقعی '+fmt(p,t.actual)+' · پایان واقعی '+fmt(p,t.finished)+durationText(p,s,t)+'\nانحراف و تأخیر: '+deviationText(p,t)+'\nشناوری '+nf(t.tf)+' روز کاری'+(t.critical?' · بحرانی':'')+'\nپیش‌نیاز: '+(t.deps.map(d=>s.by.get(d.id).name+' '+d.type).join('، ')||'ندارد')+'\nفعالیت وابسته: '+(t.succ.map(d=>d.to.name).join('، ')||'ندارد'))+(t.warnings.length?'\nهشدار: '+t.warnings.join('، '):'')}).join('\n\n')}
  if(!a.length)return 'هنوز فعالیتی ثبت نشده است.';
  switch(c.topic){
  case 'project':return management(p,s).text;
  case 'critical':return 'فعالیت‌های بحرانی\n'+ls(a.filter(t=>t.critical))
  case 'delays':return 'انحراف‌های ثبت‌شده نسبت به مبنا یا موعد\n'+ls(a.filter(t=>t.late||t.delta>0),t=>'• '+t.name+' — '+(deviationText(p,t)))
  case 'warnings':case 'resources':return 'هشدارها\n'+ls(a.filter(t=>t.warnings.some(w=>c.topic==='warnings'||w.includes('تداخل'))),t=>'• '+t.name+' — '+t.warnings.filter(w=>c.topic==='warnings'||w.includes('تداخل')).join('، '))
  case 'delivery':return 'تحویل پیش‌بینی‌شده '+fmt(p,s.finish)+'\nپایان مبنا '+fmt(p,m.base)+'\nموعد تعهد '+fmt(p,p.target)
  case 'budget':return ['budget','spent','committed'].map((k,i)=>['بودجه','هزینهٔ واقعی','تعهد خرید'][i]+' '+(a.some(t=>t[k]!=null)?nf(a.reduce((s,t)=>s+(Number(t[k])||0),0))+' تومان':'ثبت نشده')).join('\n')
  default:return ls(a.filter(t=>c.topic==='milestones'?t.kind==='mile':c.topic==='completed'?t.pc===100:true))
  }
 }
 // Presentation and conversation are separate from the scheduling command.
 const listTopics=new Set(['priority','critical','delays','warnings','resources','milestones','completed','tasks','person']);
 function presentation(q,preference='titles',previous=null){
  q=norm(q);let mode='auto',fields=[],limit=null,explicit=false;
  const titles=/فقط\s*(?:عنوان|اسم|نام)|(?:تنها|صرفا|صرفاً)\s*(?:عنوان|اسم|نام)|(?:عنوان|اسم|نام)[^؟?]{0,20}(?:فقط|تنها)|بدون (?:توضیح|جزئیات)|توضیحات? اضافه (?:نمی|نخوا|نده)|توضیح(?:ات)? نده/.test(q);
  const detailed=/با جزئیات|جزئیات کامل|کامل توضیح|توضیح کامل|با توضیح|دلیل(?:ش|شان| ها)? (?:رو |را )?(?:بگو|هم بگو)|با دلیل/.test(q);
  if(titles&&/(?:عنوان|اسم|نام).*و (?:نام )?مس[ئو]ول/.test(q)){mode='fields';fields=['owner'];explicit=true}
  else if(titles){mode='titles';explicit=true}
  else if(detailed){mode='details';explicit=true}
  else{
   if(/(?:با|همراه(?: با)?) (?:نام )?مس[ئو]ول|مسئول(?: هرکدوم| هر کدام| هر تسک)? (?:رو |را )?هم/.test(q))fields.push('owner');
   if(/(?:با|همراه(?: با)?) (?:تاریخ|موعد|زمان پایان)|تاریخ (?:پایان|تحویل).*هم/.test(q))fields.push('finish');
   if(/(?:با|همراه(?: با)?) (?:درصد )?پیشرفت|پیشرفت.*هم/.test(q))fields.push('progress');
   if(/(?:با|همراه(?: با)?) مدت|مدت.*هم/.test(q))fields.push('duration');
   if(fields.length){mode='fields';explicit=true}
   else if(/خلاصه|مختصر|کوتاه(?:تر| تر)?/.test(q)){mode='brief';explicit=true}
  }
  let metricsWanted=metricFields(q);
  if(/^(?:فقط )?روز (?:کاری|تقویمی)(?: (?:بگو|رو بگو|را بگو|نشون بده))?[.!؟? ]*$/.test(q)){const unit=q.includes('کاری')?'Working':'Calendar';metricsWanted=(previous?.fields||[]).filter(k=>k.startsWith('to')).map(k=>k.replace(/Working$|Calendar$/,'')+unit);}
  if(metricsWanted.length){fields=[...new Set([...fields,...metricsWanted])];mode='fields';explicit=true}
  let n=q.match(/(?:فقط\s+|اولین\s+|حداکثر\s+|^|\s)(\d{1,4})\s*(?:تا|مورد|تسک|فعالیت)(?:\s|$|[؟?.،])/);
  if(n){limit=Math.max(1,Math.min(3000,Number(n[1])));explicit=true}
  if(/(?:همه|تمام) (?:موارد|تسک ها|فعالیت ها|تسکها|فعالیتها)|^(?:همه|تمامش|همش)(?: رو| را)?(?: بده| بگو| نمایش بده)?[.!؟? ]*$/.test(q)){limit=3000;explicit=true}
  const more=/^(?:بیشتر|بقیه|ادامه|موارد بعدی|تسک های بعدی)(?: رو| را)?(?: بده| بگو| نشون بده| نمایش بده)?[.!؟? ]*$/.test(q);
  if(more){limit=Math.min(3000,(previous?.limit||10)+10);explicit=true}
  const source=/منابع|رکوردهای بازیابی|مستندات پاسخ|منبع(?:ش| پاسخ)? (?:رو |را )?(?:بگو|نشون بده)/.test(q);
  if(source)explicit=true;
  return {mode,fields,limit,explicit,source,more,question:q,preference:preference==='details'?'details':'titles'};
 }
 function confirmationText(q){return /^(?:بله|آره|اره|باشه|تایید(?: می ?ک+نم)?|تأیید(?: می ?ک+نم)?|انجام بده|اعمال کن|اوکی|yes|ok)[.!؟?\s]*$/.test(norm(q))}
 function resolveRequest(p,q,previous='',last=null,preference='titles'){
  const opt=presentation(q,preference,last?.options),h=hint(p,q,previous),n=norm(q);
  if(last?.kind==='duration-clarify'&&last.duration_context&&last.snapshot===JSON.stringify(p)&&!h){
   let ctx=last.duration_context,raw=n.match(/^(?:شناسه\s*|کد\s*|#\s*)?(\d+)[.!؟?]?$/),rows=raw?p.tasks.filter(t=>t.id===Number(raw[1])):p.tasks.filter(t=>folded(t.name)===folded(n));
   if(rows.length===1&&(!ctx.allowedIds?.length||ctx.allowedIds.includes(rows[0].id)))return {command:durationCommand(p,rows[0],ctx.target,ctx.change,'selected'),options:opt,replayed:true,preference};
   if(raw)return {command:{intent:'clarify',question:'شناسهٔ واردشده با فعالیت مورد درخواست مطابق نیست. شناسه یا عنوان درست را مشخص کنید.',duration_context:ctx},options:opt,replayed:true,preference};
  }
  const unsafe=/اضافه کن|ایجاد کن|بساز|ثبت کن|تغییر بده|اصلاح کن|عوض کن|حذف|پاک کن|ویرایش کن|به جای|بذار|بگذار|اعمال کن|عقب بنداز/.test(n);
  const explicitTask=taskMatch(p,n,{fuzzy:!unsafe}).tasks.length>0;
  const countdownAsked=opt.fields.some(k=>k.startsWith('to'));
  const bothDates=h?.intent==='query'&&h.topic==='task'&&countdownAsked&&!/شروع|آغاز|پایان|اتمام|تحویل|تموم|تمام|مهلت|ددلاین|موعد/.test(n)&&/تا\s/.test(n);
  if(bothDates)opt.fields=opt.fields.flatMap(k=>k.startsWith('toFinish')?[k.replace('toFinish','toStart'),k]:[k]);
  const topical=!!h&&h.intent==='query'&&(h.topic!=='project'||/پروژه|کل برنامه|وضعیت پروژه/.test(n));
  // An ordinal refers to the previous displayed result, never to arbitrary task IDs.
  const ref=n.match(/(?:مورد|شماره|ردیف|تسک|فعالیت)\s*(\d{1,4})|(?:اولی|دومی|سومی|چهارمی|پنجمی)(?=\s|$|[؟?.])/);
  if(ref&&!unsafe&&!explicitTask&&last?.ids?.length&&!/فهرست|لیست|همه|کل پروژه/.test(n)){
   const ordinal=ref[1]?Number(ref[1]):['اولی','دومی','سومی','چهارمی','پنجمی'].indexOf(ref[0])+1,id=last.ids[ordinal-1];
   if(id&&p.tasks.some(t=>t.id===id)){
    const c={intent:'query',topic:/اولویت|چرا.*مهم/.test(n)?'priority':'task',task_ids:[id]};
    return {command:c,options:{...opt,mode:opt.fields.length?'fields':'details',limit:1},replayed:true,preference};
   }
  }
  const newScope=!h&&/(?:تسک|فعالیت|وظیفه|وظایف|کارها).*(?:برای|متعلق به|مربوط به|مسئولیت)|(?:برای|متعلق به|مربوط به).*(?:تسک|فعالیت|وظیفه|وظایف)/.test(n);
  const followupMetric=/^(?:فقط )?روز (?:کاری|تقویمی)|^(?:تا |چند روز تا )?(?:شروعش|پایانش|اتمامش|تحویلش|هرکدوم|هر کدام|همین|قبلی)|^(?:چند روز|چقدر) (?:دیگه |دیگر )?(?:مانده|مونده|باقی)/.test(n);
  const freshMetric=metricFields(n).length>0&&!followupMetric;
  const formatOnly=/^(?:فقط|تنها|صرفا|صرفاً|بدون توضیح|بدون جزئیات|توضیح اضافه|توضیحات اضافه|با نام|با مسئول|با تاریخ|با درصد|با پیشرفت|با مدت|با جزئیات|با توضیح|همراه|جزئیات|خلاصه|مختصر|کوتاه|بیشتر|بقیه|ادامه|موارد بعدی|تسک های بعدی|همه|تمامش|همش|منبع|رکوردهای بازیابی|حداکثر|اولین|\d+\s*(?:مورد|تا))/.test(n)||followupMetric;
  const formatting=formatOnly&&opt.explicit&&!unsafe&&!explicitTask&&!topical&&!newScope&&!freshMetric&&h?.intent!=='clarify';
  if(formatting){
   if(last?.command?.intent==='query'&&last.command.topic!=='recovery'){
    const old=last.options||{};
    let merged={...old,...opt,mode:opt.mode==='auto'?(old.mode||'auto'):opt.mode,fields:opt.mode==='auto'?(old.fields||[]):opt.fields,limit:opt.limit??old.limit??null,source:opt.source,preference:opt.preference,question:old.question||opt.question};
    return {command:copy(last.command),options:merged,replayed:true,preference:opt.mode==='titles'?'titles':preference};
   }
   if(last?.kind==='explain')return {command:null,options:opt,rewrite:true,preference:opt.mode==='titles'?'titles':preference};
   return {command:{intent:'clarify',question:'کدام فهرست یا پاسخ را می‌خواهید؟'},options:opt,preference:opt.mode==='titles'?'titles':preference};
  }
  return {command:h,options:opt,replayed:false,preference:opt.mode==='titles'?'titles':preference};
 }
 function responseForQuery(p,c,opt={}){
  const s=schedule(p),mode=opt.mode==='auto'||!opt.mode?(opt.preference==='details'?'details':'titles'):opt.mode;
  const status=t=>(t.pc===100?'تکمیل‌شده':t.pause&&!t.resume?'متوقف':t.pc>0||t.actual!=null?'در حال اجرا':'شروع‌نشده')+(t.late?' · تأخیردار':'')+(t.executionConflict?' · تعارض وابستگی':'');
  const names={overdue:'تأخیر تحقق تا گزارش',baselineOverdue:'گذشت از مبنا',deadlineOverdue:'گذشت از مهلت تعهد',progressGap:'عقب‌ماندگی پیشرفت',executionWarning:'هشدار اجرا',earliestFinish:'حداقل پایان برآوردی',predecessors:'پیش‌نیازها',successors:'فعالیت‌های وابسته',owner:'مسئول',status:'وضعیت',progress:'پیشرفت',finish:'پایان',start:'شروع',duration:'مدت',reason:'دلیل',action:'اقدام',delay:'انحراف و تأخیر',float:'شناوری کل',effortRemaining:'کار باقی‌مانده',toFinish:'تا پایان برنامه',toFinishWorking:'تا پایان برنامه',toFinishCalendar:'تا پایان برنامه',toStart:'تا شروع برنامه',toStartWorking:'تا شروع برنامه',toStartCalendar:'تا شروع برنامه',toDeadline:'تا مهلت تعهد',toDeadlineWorking:'تا مهلت تعهد',toDeadlineCalendar:'تا مهلت تعهد'};
  const timeFields=opt.fields||[],withCountdown=timeFields.some(k=>k.startsWith('to'));
  const compact=t=>{
   const due=countdown(p,t.f,t.calObj,t.pc===100),start=countdown(p,t.s,t.calObj,false),deadline=countdown(p,t.deadline,t.calObj,t.pc===100);
   const started=t.actual!=null||t.pc>0,work=t.kind==='group'?null:t.left/t.calObj.h;
   return {id:t.id,title:t.name,predecessors:t.deps.map(d=>s.by.get(d.id)?.name).filter(Boolean).join('، ')||'ندارد',successors:t.succ.map(d=>d.to.name).join('، ')||'ندارد',owner:t.owner||'تعیین نشده',finish:fmt(p,t.f),start:fmt(p,t.s),progress:nf(t.pc)+'٪',duration:nf(t.kind==='group'?t.length/s.main.h:t.duration??t.length/t.calObj.h)+' روز کاری',status:status(t),critical:!!t.critical,delay:deviationText(p,t),baselineDelta:t.delta==null?'—':sign(t.delta)+' روز کاری',overdue:lateText(t.overdue),baselineOverdue:lateText(t.baselineOverdue),deadlineOverdue:lateText(t.deadlineOverdue),progressGap:t.progressGap==null?'—':nf(t.progressGap)+' واحد درصد',earliestFinish:fmt(p,t.earliestRemainingFinish),executionWarning:(t.executionAlerts||[]).map(x=>x.message).join('؛ '),controlFinish:fmt(p,t.controlFinish),executionFacts:executionFacts(p,t),float:Number.isFinite(t.tf)?nf(t.tf)+' روز کاری':'—',reason:'',action:'',effortRemaining:t.pc===100?'تکمیل‌شده':work==null?'—':nf(work)+' روز کاری',toFinish:countdownText(due),toFinishWorking:countdownText(due,'working'),toFinishCalendar:countdownText(due,'calendar'),toStart:started?'شروع شده':countdownText(start),toStartWorking:started?'شروع شده':countdownText(start,'working'),toStartCalendar:started?'شروع شده':countdownText(start,'calendar'),toDeadline:countdownText(deadline),toDeadlineWorking:countdownText(deadline,'working'),toDeadlineCalendar:countdownText(deadline,'calendar')};
  };
  const makeList=(items,fields,{title='فعالیت‌ها',total=items.length,limit=items.length,extra=''}={})=>{
   fields=fields.filter(k=>Object.hasOwn(names,k));
   const asOf=fields.some(k=>k.startsWith('to')||['delay','overdue','baselineOverdue','deadlineOverdue','progressGap','executionWarning','earliestFinish'].includes(k))?'تاریخ گزارش: '+fmt(p,p.report):'';
   const text=items.length?items.map((t,i)=>nf(i+1)+'. '+t.title+(fields.length?'\n'+fields.filter(k=>t[k]).map(k=>names[k]+': '+t[k]).join(' · '):'')).join('\n'):'موردی یافت نشد.';
   return {kind:'list',title,extra,total,limit,items,fields,names,text,mode,asOf};
  };

  if(listTopics.has(c.topic)){
   let rows=[],label='',extra='';
   if(c.topic==='priority'){rows=priorities(p,s,c).map(x=>({...compact(s.by.get(x.id)),reason:x.reasons.join('، ')||'ترتیب شروع و وضعیت برنامه',action:x.pending.length?'پیگیری پیش‌نیاز: '+x.pending.slice(0,3).join('، '):x.action}));label='فعالیت‌های در اولویت'}
   else if(c.topic==='person'){
    const name=typeof c.person_name==='string'?c.person_name.trim():'',rr=R.rows(p).filter(r=>R.norm(r.name)===R.norm(name)),tt=s.seq.filter(t=>R.norm(t.owner)===R.norm(name));
    if(!name||!rr.length&&!tt.length)throw Error('نام فرد موجود در بانک یا برنامه را مشخص کنید.');
    rows=tt.map(compact);label='فعالیت‌های '+name;extra=nf(tt.filter(t=>t.pc===100).length)+' تکمیل‌شده از '+nf(tt.length);
    if(opt.mode!=='titles'&&opt.mode!=='fields'&&opt.mode!=='details'&&/وضعیت|پیشرفت|بار کاری|مشغول/.test(opt.question||'')&&!/لیست|فهرست|تسک ها|وظایف/.test(opt.question||'')){
     let sum=tt.reduce((z,t)=>z+(t.weight||1),0),pc=sum?tt.reduce((z,t)=>z+t.pc*(t.weight||1),0)/sum:null;
     let facts=[['مسئول',name],['فعالیت‌ها',nf(tt.length)],['تکمیل‌شده',nf(tt.filter(t=>t.pc===100).length)],['پیشرفت وزنی',nf(pc)+'٪'],['فعالیت تأخیردار',nf(tt.filter(t=>t.late).length)],['فعالیت ناتمام از موعد گذشته',nf(tt.filter(t=>t.overdue?.active||t.baselineOverdue?.active||t.deadlineOverdue?.active).length)],['فعالیت دارای تعارض وابستگی',nf(tt.filter(t=>t.executionConflict).length)]];
     return {kind:'facts',facts,items:tt.map(compact),text:facts.map(x=>x[0]+': '+x[1]).join('\n'),detail:answer(p,c),mode};
    }
   }else{
    let f={critical:t=>t.critical,delays:t=>t.late||t.delta>0,warnings:t=>t.warnings.length,resources:t=>t.warnings.some(w=>w.includes('تداخل')),milestones:t=>t.kind==='mile',completed:t=>t.pc===100,tasks:()=>true}[c.topic];
    const statusFilters={notStarted:t=>t.pc===0&&t.actual==null,doing:t=>t.pc<100&&(t.pc>0||t.actual!=null)&&!(t.pause&&!t.resume),paused:t=>!!t.pause&&!t.resume,done:t=>t.pc===100,incomplete:t=>t.pc<100};
    if(c.topic==='tasks'&&Object.hasOwn(statusFilters,c.filter))f=statusFilters[c.filter];
    rows=s.seq.filter(f).map(t=>({...compact(t),reason:c.topic==='warnings'||c.topic==='resources'?t.warnings.filter(w=>c.topic==='warnings'||w.includes('تداخل')).join('، '):c.topic==='delays'?deviationText(p,t):''}));
    label={critical:'فعالیت‌های بحرانی',delays:'فعالیت‌های تأخیردار',warnings:'فعالیت‌های دارای هشدار',resources:'تداخل منابع',milestones:'نقاط عطف',completed:'فعالیت‌های تکمیل‌شده',tasks:({notStarted:'فعالیت‌های شروع‌نشده',doing:'فعالیت‌های در حال اجرا',paused:'فعالیت‌های متوقف‌شده',done:'فعالیت‌های تکمیل‌شده',incomplete:'فعالیت‌های ناتمام'}[c.filter]||'فهرست فعالیت‌ها')}[c.topic];
   }
   if(/چند\s*(?:تا\s*)?(?:تسک|فعالیت|کار|وظیفه|نقطه عطف)|تعداد (?:تسک|فعالیت|کار|وظیفه|نقطه عطف)/.test(opt.question||'')&&!/چند روز|فهرست|لیست|عنوان|نام/.test(opt.question||'')){const facts=[[label,nf(rows.length)]];return {kind:'facts',facts,text:facts.map(x=>x[0]+': '+x[1]).join('\n'),mode};}
   const limit=Number.isInteger(opt.limit)?Math.max(1,Math.min(3000,opt.limit)):c.topic==='priority'?10:c.topic==='person'?rows.length:30,items=rows.slice(0,limit);
   const fields=mode==='fields'?(opt.fields||[]):mode==='details'?['owner','status','progress','finish','reason','action']:mode==='brief'?[]:c.topic==='delays'&&opt.mode!=='titles'?['owner','delay']:[];
   return makeList(items,fields,{title:label,extra,total:rows.length,limit});
  }
  if(c.topic==='delivery'&&withCountdown){
   let target=s.finish,deadline=p.target;
   const facts=timeFields.filter(k=>k.startsWith('to')).map(k=>{
    let prefix=k.startsWith('toDeadline')?'toDeadline':k.startsWith('toStart')?'toStart':'toFinish',date=prefix==='toDeadline'?deadline:prefix==='toStart'?p.start:target;
    const unit=k.endsWith('Working')?'working':k.endsWith('Calendar')?'calendar':'both';
    return [names[k],s.seq.length?countdownText(countdown(p,date,s.main,s.seq.every(t=>t.pc===100)),unit):'موردی یافت نشد.'];
   });
   return {kind:'facts',facts,asOf:'تاریخ گزارش: '+fmt(p,p.report),text:facts.map(x=>x[0]+': '+x[1]).join('\n'),mode};
  }
  // Default summary for status questions; detailed deterministic report remains available on request.
  if(c.topic==='project'&&mode!=='details'){
   const m=management(p,s),x=m.m;
   const facts=[['وضعیت',m.level],['پیشرفت',nf(x.progress)+'٪'],['فعالیت‌ها',nf(x.done)+' تکمیل‌شده از '+nf(x.count)],['تحویل پیش‌بینی‌شده',fmt(p,x.finish)],['انحراف تحویل',Number.isFinite(m.slip)?sign(m.slip)+' روز کاری':'—'],['تأخیردار',nf(x.late)],['گذشته از موعد و ناتمام',nf(x.overdue)],['فعالیت دارای تعارض وابستگی',nf(x.executionConflicts)]];
   return {kind:'facts',facts,text:facts.map(x=>x[0]+': '+x[1]).join('\n'),detail:answer(p,c),mode};
  }
  if(c.topic==='task'&&mode!=='details'){
   if(!Array.isArray(c.task_ids)||!c.task_ids.length||c.task_ids.length>20)throw Error('فعالیت مورد نظر را مشخص کنید.');
   let items=[...new Set(c.task_ids)].map(id=>{task(p,id);return compact(s.by.get(id))});
   if(opt.mode==='titles')return makeList(items,[]);
   if(opt.mode==='fields'&&timeFields.length){let f=[...timeFields];if(items.some(t=>t.executionFacts.length)&&!f.includes('delay')&&!f.includes('executionWarning'))f.push('executionWarning');return makeList(items,f);}
   let facts=items.flatMap(t=>[['فعالیت',t.title],['وضعیت',t.status],['پیشرفت',t.progress],['مسئول',t.owner],['پایان برنامه',t.controlFinish==='—'?t.finish:t.controlFinish],...(t.finish!==t.controlFinish?[['پایان پیش‌بینی‌شده',t.finish]]:[]),['انحراف پایان نسبت به مبنا',t.baselineDelta],...t.executionFacts]);
   return {kind:'facts',facts,items,asOf:'تاریخ گزارش: '+fmt(p,p.report),text:facts.map(x=>x[0]+': '+x[1]).join('\n'),detail:answer(p,c),mode};
  }
  return {kind:'text',text:answer(p,c),mode};
 }
 const keys=['name','owner','position_id','description','resource','duration','progress','remaining','parent','kind','start_date','deadline','actual_start','actual_finish','budget','spent','deps'];
 function preview(p,c){
  if(!c||!['create','edit','delay'].includes(c.intent))throw Error('دستور تغییر معتبر نیست.');
  let before=schedule(p),next=copy(p),t,prior=null,old=null,changed=[],reason;
  if(c.intent==='create'){if(next.tasks.length>=3000)throw Error('ظرفیت برنامه پر شده است.');let id=Math.max(next.nextId||1,...next.tasks.map(t=>t.id+1));t={id,name:'',kind:'task',parent:0,owner:'',duration:null,progress:0,deps:[],constraint:'auto',color:next.tasks.filter(t=>!t.parent).length%7};next.nextId=id+1;next.tasks.push(t)}
  else{old=task(p,c.task_id);t=task(next,c.task_id);prior=before.by.get(t.id)}
  if(c.intent==='delay'){
   if(t.kind==='group'){if(c.delay_mode==='extend')return resizePhase(p,t.id,prior.length/before.main.h+number(c.delay_days,'افزایش مدت فاز',.05,3650),before);throw Error('فاز تاریخ مستقل ندارد؛ مدت هدف فاز را مشخص کنید یا تعویق شروع را برای زیرکار مشخص درخواست کنید.');}if(prior.pc===100)throw Error('یک فعالیت ناتمام اجرایی یا نقطه عطف انتخاب کنید.');
   if(['fixed','end'].includes(t.constraint))throw Error('تاریخ فعالیت قفل است. قید زمان را در فرم بررسی کنید.');
   let d=number(c.delay_days,'تأخیر به روز کاری',.05,3650),mode=c.delay_mode||'auto';if(!['auto','start','extend'].includes(mode))throw Error('نوع تأخیر معتبر نیست.');
   if(mode==='auto')mode=t.actual!=null||prior.pc>0?'extend':'start';if(t.kind==='mile')mode='start';
   if(mode==='start'){if(t.actual!=null||prior.pc>0)throw Error('شروع یا پیشرفت ثبت شده است. افزایش مدت باقی‌مانده را مشخص کنید.');let cal=prior.calObj,at=cal.add(prior.s,d*cal.h);t.constraint='early';t.at=t.kind==='mile'?at:cal.next(at);reason='تعویق شروع '+nf(d)+' روز کاری'}
   else if(t.actual!=null){t.remaining=Number(t.remaining??prior.left/prior.calObj.h)+d;reason='افزایش مانده '+nf(d)+' روز کاری'}
   else{t.duration+=d;if(t.remaining!=null)t.remaining+=d;if(t.pessimistic!=null&&t.duration>t.pessimistic){t.pessimistic=t.duration;changed.push('حد بدبینانه مدت برای سازگاری افزایش می‌یابد.')}reason='افزایش مدت برنامه‌ای '+nf(d)+' روز کاری'}
   changed.unshift(reason);if(c.inferred===true)changed.unshift('برآورد خودکار: با توجه به شروع‌نشدن ثبت‌شده، اولین روز کاری پس از تاریخ گزارش را شروع جدید فرض می‌کنیم. تاریخ واقعی و فرض را پیش از تأیید بررسی کنید.')
  }else{
   let q=c.patch;if(!q||typeof q!=='object'||Array.isArray(q)||Object.keys(q).some(k=>!keys.includes(k)))throw Error('فیلدهای تغییر معتبر نیست.');
   if(old&&t.kind==='group'&&has(q,'duration')){if(Object.keys(q).length!==1)throw Error('تغییر مدت فاز را جدا از ویرایش سایر فیلدها انجام دهید.');return resizePhase(p,t.id,q.duration,before)}
   if(has(q,'kind')){if(!['group','task','mile'].includes(q.kind)||old&&q.kind!==t.kind)throw Error('نوع ردیف معتبر نیست.');t.kind=q.kind}
   if(t.kind==='group'&&['duration','progress','remaining','start_date','deadline','actual_start','actual_finish','deps','budget','spent'].some(k=>has(q,k)))throw Error('این فیلد فاز از زیرکارها به دست می‌آید. برای افزایش یا کاهش بازه فاز، مدت هدف را به روز کاری مشخص کنید. پیشرفت با ثبت پیشرفت زیرکارها اصلاح می‌شود.');
   if(old&&['fixed','end'].includes(t.constraint)&&['duration','remaining','start_date','actual_start','actual_finish','deps'].some(k=>has(q,k)))throw Error('زمان این فعالیت قفل است.');
   if(old&&prior.pc===100&&['duration','remaining','start_date','deps'].some(k=>has(q,k)))throw Error('فعالیت تکمیل شده است. تاریخ واقعی را در فرم بررسی کنید.');
   for(let [k,l,max] of [['name','نام',160],['owner','مسئول',100],['description','شرح',2000],['resource','منبع',100]])if(has(q,k)){t[k]=string(q[k],l,max,k!=='name');changed.push(l+' '+(t[k]||'—'))}
   if(has(q,'position_id')){let pos=R.rows(next).find(r=>r.id===q.position_id);if(!pos)throw Error('شناسه جایگاه بانک افراد معتبر نیست.');if(has(q,'owner')&&R.norm(q.owner)!==R.norm(pos.name))throw Error('نام مسئول و جایگاه انتخابی با هم تطابق ندارند.');R.linkTask(t,pos);changed.push('جایگاه '+pos.name+' · '+pos.role)}
   else if(has(q,'owner'))R.assign(next,t,t.positionId||'',t.owner);
   if(!t.name)throw Error('نام فعالیت جدید را مشخص کنید.');
   if(has(q,'parent')){if(q.parent!==0&&task(p,q.parent).kind!=='group')throw Error('فاز بالادست معتبر نیست.');t.parent=q.parent;changed.push('فاز '+(t.parent?task(p,t.parent).name:'سطح اصلی'))}
   if(t.kind!=='task')t.duration=0;else if(has(q,'duration')){t.duration=number(q.duration,'مدت',.05,3650);if(t.optimistic!=null&&t.duration<t.optimistic||t.pessimistic!=null&&t.duration>t.pessimistic)throw Error('مدت خارج از بازه ریسک ثبت‌شده است؛ تب موانع را بررسی کنید.');changed.push('مدت '+nf(t.duration)+' روز کاری')}
   if(t.kind==='task'&&!(t.duration>0))throw Error('مدت فعالیت جدید را مشخص کنید.');
   if(has(q,'progress')){if(['qty','steps'].includes(t.method))throw Error('پیشرفت این فعالیت بر اساس مقدار یا گام‌هاست. از فرم استفاده کنید.');t.progress=number(q.progress,'پیشرفت',0,100);if(t.kind==='mile'&&![0,100].includes(t.progress))throw Error('پیشرفت نقطه عطف صفر یا صد است.');if(t.finished!=null&&t.progress!==100)throw Error('پایان واقعی ثبت شده است.');if(t.progress===100)t.remaining=0;else if(t.remaining===0)t.remaining=null;changed.push('پیشرفت '+nf(t.progress)+'٪')}
   if(has(q,'remaining')){if(t.kind!=='task')throw Error('مدت مانده فقط برای فعالیت اجرایی است.');t.remaining=number(q.remaining,'مانده',0,3650);changed.push('مانده '+nf(t.remaining)+' روز کاری')}
   if(has(q,'start_date')){if(t.actual!=null)throw Error('شروع واقعی ثبت شده است.');t.constraint='early';t.at=date(p,q.start_date,'شروع',p.open);changed.push('زودترین شروع مجاز '+fmt(p,t.at))}
   for(let [k,d,l,h] of [['deadline','deadline','موعد',p.close],['actual_start','actual','شروع واقعی',p.open],['actual_finish','finished','پایان واقعی',p.close]])if(has(q,k)){t[d]=date(p,q[k],l,h);changed.push(l+' '+fmt(p,t[d]))}
   for(let [k,l] of [['budget','بودجه'],['spent','هزینه واقعی']])if(has(q,k)){t[k]=number(q[k],l,0,1e15);changed.push(l+' '+nf(t[k])+' تومان')}
   if(has(q,'deps')){if(!Array.isArray(q.deps)||q.deps.length>100)throw Error('وابستگی‌ها معتبر نیستند.');t.deps=q.deps.map(r=>{let pre=task(p,r.id);if(pre.kind==='group'||pre.id===t.id||!['FS','SS','FF','SF'].includes(r.type))throw Error('وابستگی نامعتبر است.');return {id:pre.id,type:r.type,lag:number(r.lag??0,'فاصله رابطه',-3650,3650)}});changed.push('پیش‌نیاز '+(t.deps.map(r=>task(p,r.id).name+' '+r.type).join('، ')||'ندارد'))}
   reason=c.intent==='create'?'ایجاد فعالیت':'اصلاح فعالیت';
  }
  if(old&&JSON.stringify(old)===JSON.stringify(t))throw Error('تغییری نسبت به برنامه فعلی وجود ندارد.');
  return comparePlans(p,next,changed,reason,t.name,t.id,[t.id]);
 }
 // Canonical snapshot: collect every task and roster position, never just visible rows.
 function ragSnapshot(p,s=schedule(p),scenario=false){
  const m=metrics(p,s),ranked=priorities(p,s),rank=new Map(ranked.map((r,i)=>[r.id,i+1])),rawBy=new Map(p.tasks.map(t=>[t.id,t]));
  const meta={project:p.name,scenario,calendar:p.g?'Gregorian':'Jalali',report_date:fmt(p,p.report),start:fmt(p,p.start),target:fmt(p,p.target),total_rows:s.all.length,activity_count:m.count,people_count:R.rows(p).length,working_hours:{open:p.open,close:p.close,off:p.off,holidays:p.holidays},summary:{completed:m.done,in_progress:m.doing,not_started:m.notStarted,progress:m.progress,planned_progress:m.planned,finish:fmt(p,m.finish),baseline_finish:fmt(p,m.base),late:m.late,overdue_incomplete:m.overdue,execution_conflict_activities:m.executionConflicts,execution_conflict_relations:s.edges.filter(e=>e.executionConflict).length,critical:m.critical,warnings:m.warnings},top_priorities:ranked.slice(0,10).map(x=>({id:x.id,name:x.name,owner:x.owner,reason:x.reasons.join('، '),start:fmt(p,x.start),finish:fmt(p,x.finish),progress:x.pc,blocked:x.blocked,pending:x.pending.slice(0,3)}))};
  const records=s.all.map(t=>{
   const tillFinish=countdown(p,t.f,t.calObj,t.pc===100),tillStart=countdown(p,t.s,t.calObj,false),tillDeadline=countdown(p,t.deadline,t.calObj,t.pc===100);
   let raw=rawBy.get(t.id),details={...raw}; // Source fields are retained locally.
   const cleanDates=['at','deadline','actual','finished','pause','resume','need'];
   for(let k of cleanDates)if(details[k]!=null)details[k]=fmt(p,details[k]);
   let b=p.base?.[t.id],data={...details,measure_unit:raw?.unit,priority_reasons:ranked[rank.get(t.id)-1]?.reasons,id:t.id,name:t.name,kind:t.kind,duration:t.kind==='group'?t.length/s.main.h:t.duration,phase_span_days:t.kind==='group'?t.length/s.main.h:null,child_ids:t.kind==='group'?t.children.map(x=>x.id):[],child_count:t.kind==='group'?t.children.length:null,owner:t.owner||'',position_id:t.positionId||'',role:t.rosterRole||'',unit:t.rosterUnit||t.discipline||'',section:t.rosterSection||'',parent_name:s.by.get(t.parent)?.name||'',start:fmt(p,t.s),finish:fmt(p,t.f),progress:t.pc,planned_progress:t.plan??null,remaining_days:t.kind==='group'?null:t.left/t.calObj.h,days_to_finish:tillFinish.calendar,working_days_to_finish:tillFinish.working,finish_countdown_state:tillFinish.state,days_to_start:tillStart.calendar,working_days_to_start:tillStart.working,days_to_deadline:tillDeadline.calendar,working_days_to_deadline:tillDeadline.working,deadline_countdown_state:tillDeadline.state,baseline_start:fmt(p,b?.s),baseline_finish:fmt(p,b?.f),baseline_history:(p.versions||[]).map((ver,i)=>{const a=ver.data?.[t.id];return a?{name:ver.name,start:fmt(p,a.s),finish:fmt(p,a.f),progress:a.pc,active:i===(p.baseIdx??0)}:null}).filter(Boolean),actual_start:fmt(p,t.actual),actual_finish:fmt(p,t.finished),critical:!!t.critical,driving:!!t.driving,delay_days:t.delta,baseline_finish_variance_days:t.delta,control_finish:fmt(p,t.controlFinish),overdue_work_days:t.overdue?.work??0,overdue_calendar_days:t.overdue?.calendar??0,overdue_active:!!t.overdue?.active,baseline_overdue_work_days:t.baselineOverdue?.work??0,baseline_overdue_calendar_days:t.baselineOverdue?.calendar??0,baseline_overdue_active:!!t.baselineOverdue?.active,deadline_overdue_work_days:t.deadlineOverdue?.work??0,deadline_overdue_active:!!t.deadlineOverdue?.active,progress_gap_points:t.progressGap,execution_conflict:!!t.executionConflict,execution_alerts:t.executionAlerts,pending_dependencies:t.pendingDependencies,earliest_remaining_finish:fmt(p,t.earliestRemainingFinish),estimated_overrun_work_days:t.estimatedOverrun,late:!!t.late,total_float:t.tf??null,free_float:t.ff??null,warnings:t.warnings,status:t.pc===100?'تکمیل‌شده':t.pause&&!t.resume?'متوقف':t.pc>0||t.actual!=null?'در حال اجرا':'شروع‌نشده',priority_rank:rank.get(t.id)||null,predecessors:t.deps.map(r=>({id:r.id,name:s.by.get(r.id)?.name,type:r.type,lag:r.lag||0})),successors:t.succ.map(r=>({id:r.to.id,name:r.to.name,type:r.type,lag:r.lag||0}))};
   return {key:'task:'+t.id,type:t.kind==='group'?'group':'task',title:t.name,data};
  });
  for(let r of R.rows(p))records.push({key:'person:'+r.id,type:'person',title:r.name+' · '+r.role,data:{position_id:r.id,person_id:r.personId,name:r.name,role:r.role,unit:r.unit,section:r.section,subtasks:r.subtasks,deliverable:r.deliverable,task_ids:s.seq.filter(t=>t.positionId===r.id).map(t=>t.id)}});
  meta.project_id=p.projectId||null;
  meta.people_count=new Set(R.rows(p).map(x=>x.personId||x.name)).size;
  meta.position_count=R.rows(p).length;
  meta.costs={currency:'تومان'};
  for(let k of ['budget','spent','committed','etc']){
   let values=s.seq.filter(t=>t.kind==='task'&&Number.isFinite(t[k])).map(t=>t[k]);
   meta.costs[k]={sum:values.length?values.reduce((a,b)=>a+b,0):null,reported:values.length}
  }
  const add=(type,id,title,fields)=>records.push({key:type+':'+id,type,title,data:{name:title,...fields}});
  add('project','main',p.name,{goals:p.goals,scope_text:p.scope,description:p.description,calendar:meta.calendar,report:meta.report_date,working_hours:meta.working_hours,summary:meta.summary,costs:meta.costs});
  if(scenario)add('scenario','active','سناریوی آزمایشی '+p.name,{text:'برنامه آزمایشی جاری، هنوز در برنامه اصلی اعمال نشده است',summary:meta.summary,baseline:meta.summary.baseline_finish});
  for(let row of records.slice()){
   if(row.type!=='task')continue;
   let t=row.data,id=t.id,base={task_id:id,owner:t.owner,unit:t.unit,section:t.section,role:t.role};
   if(t.kind==='mile'||t.deliverable&&!t.rosterTemplate)add('deliverable',id,'تحویل · '+t.name,{...base,finish:t.finish,deliverable:t.deliverable,evidence:t.evidence,review:t.review,approver:t.approver,progress:t.progress});
   if(t.risk||t.block||t.optimistic!=null||t.pessimistic!=null)add('risk',id,'ریسک و مانع · '+t.name,{...base,risk:t.risk,block:t.block,blockOwner:t.blockOwner,need:t.need,optimistic:t.optimistic,pessimistic:t.pessimistic});
   if(t.late||t.delay_days>0||t.block||t.execution_conflict)add('delay',id,'انحراف یا مانع · '+t.name,{...base,late:t.late,delay_days:t.delay_days,baseline_finish:t.baseline_finish,finish:t.finish,control_finish:t.control_finish,overdue_work_days:t.overdue_work_days,overdue_calendar_days:t.overdue_calendar_days,baseline_overdue_work_days:t.baseline_overdue_work_days,deadline_overdue_work_days:t.deadline_overdue_work_days,progress_gap_points:t.progress_gap_points,execution_conflict:t.execution_conflict,execution_alerts:t.execution_alerts,earliest_remaining_finish:t.earliest_remaining_finish,block:t.block,reportNote:t.reportNote,successors:t.successors});
   if(t.reviewer||t.approver||t.requireApproval||t.review&&t.review!=='نیاز به بررسی ندارد')add('decision','review-'+id,'بررسی و تأیید · '+t.name,{...base,review:t.review,reviewer:t.reviewer,approver:t.approver,requireApproval:t.requireApproval,evidence:t.evidence});
  }
  for(let [i,v] of (p.versions||[]).entries())add('baseline',i,v.name||'برنامه مبنا',{date:fmt(p,v.date),rows:Object.keys(v.data||{}).length,text:'نسخه ثبت‌شده برنامه مبنا'});
  for(let [i,v] of (p.log||[]).entries()){
   let type=/تأیید دستیار|تایید دستیار/.test(v.title)?'decision':/سناریو/.test(v.title)?'scenario':'change';
   add(type,'log-'+(v.time||'old')+'-'+(p.log.length-i),String(v.title||'تغییر ثبت‌شده'),{date:v.time,changes:v.changes,task_id:v.task_id,recorded:true});
  }
  for(const [id,title,text] of [
   ['phase','فاز و ساختار شکست کار','شروع فاز از نزدیک‌ترین شروع فرزندان و پایان آن از آخرین پایان فرزندان به‌دست می‌آید. مدت فعالیت‌های موازی جمع نمی‌شود.'],
   ['dependency','روابط پیش‌نیازی','FS پایان به شروع، SS شروع به شروع، FF پایان به پایان و SF شروع به پایان است. فاصله زمانی مثبت وقفه و منفی همپوشانی است.'],
   ['critical','مسیر بحرانی و شناوری','شناوری کل ظرفیت جابه‌جایی زمان فعالیت در شبکه است. بحرانی بودن به‌تنهایی مجوز شروع نیست. پیش‌نیازها و منابع باید بررسی شوند.'],
   ['deadline','موعد و کار باقیمانده','فاصله تا شروع، پایان و مهلت تحویل از تاریخ گزارش در روز تقویمی یا کاری محاسبه می‌شود. مدت کار باقی‌مانده مقدار کار است.'],
   ['milestone','نقطه عطف و تحویل','نقطه عطف مدت صفر دارد. تأیید تحویل باید از شواهد و وضعیت ثبت‌شده بررسی شود.'],
   ['baseline','مقایسه با مبنا','مبنای مصوب برای سنجش انحراف است. تغییر پیش‌بینی به تنهایی مبنا را تغییر نمی‌دهد.'],
   ['approval','پیشنهاد دستیار و تأیید','تغییرات دستیار تا تأیید صریح کاربر در گفتگو اجرا نمی‌شوند.']
  ])add('knowledge',id,title,{text});
  return {meta,records};
 }
 function context(p,q){ // Small fallback for older direct clients; normal requests use the full RAG snapshot.
  const snapshot=ragSnapshot(p),ids=new Set(matches(p,q).map(t=>t.id)),n=norm(q),tasks=snapshot.records.filter(r=>r.type==='task').sort((a,b)=>Number(ids.has(b.data.id))-Number(ids.has(a.data.id))).slice(0,24).map(r=>r.data);
  return {...snapshot.meta,tasks,roster_positions:snapshot.records.filter(r=>r.type==='person'&&norm(r.data.name)&&n.includes(norm(r.data.name))).slice(0,20).map(r=>r.data)};
 }

 return {hint,answer,preview,context,fmt,nf,sign,norm,topics,management,recover,delayDiagnosis,priorities,ragSnapshot,presentation,resolveRequest,responseForQuery,personMatch,taskMatch,countdown,metricFields,executionFacts,deviationText,lateText,resizePhase,durationRequest,confirmationText};
});
