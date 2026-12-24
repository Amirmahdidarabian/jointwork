'use strict';
const DAY=1440, day=t=>Math.floor(t/DAY), stamp=t=>new Date(t*60000), D=t=>stamp(t).toISOString().slice(0,10), iso=s=>Date.parse(s+'T00:00:00Z')/60000
const num=s=>String(s).replace(/[۰-۹]/g,x=>'۰۱۲۳۴۵۶۷۸۹'.indexOf(x)).replace(/[٠-٩]/g,x=>'٠١٢٣٤٥٦٧٨٩'.indexOf(x))
const fa=s=>String(s).replace(/\d/g,c=>'۰۱۲۳۴۵۶۷۸۹'[c]), two=x=>String(x).padStart(2,'0'), clock=t=>two(Math.floor(t%1440/60))+':'+two(t%60), tm=s=>+s.split(':')[0]*60 + +s.split(':')[1]
const nowDay=()=>iso(new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Tehran'}).format(new Date()))
const enJ=new Intl.DateTimeFormat('en-US-u-ca-persian',{year:'numeric',month:'numeric',day:'numeric',timeZone:'UTC'})
const months='فروردین اردیبهشت خرداد تیر مرداد شهریور مهر آبان آذر دی بهمن اسفند'.split(' '), greg='ژانویه فوریه مارس آوریل مه ژوئن ژوئیه اوت سپتامبر اکتبر نوامبر دسامبر'.split(' ')
const pMemo=new Map()
function parts(t,g=false){
 let k=day(t)*2+Number(g)
 if(!pMemo.has(k)){let dt=stamp(t),[m,d,y]=g?[dt.getUTCMonth()+1,dt.getUTCDate(),dt.getUTCFullYear()]:enJ.format(dt).match(/\d+/g).map(Number);pMemo.set(k,{y,m,d,name:(g?greg:months)[m-1]})}
 return pMemo.get(k)
}
function dateStr(t,g=false){if(t==null)return '';let p=parts(t,g);return fa(p.y+'/'+two(p.m)+'/'+two(p.d))}
function parseDate(s,g=false){
 if(!s.trim())return null
 let [y,m,d]=num(s).trim().split(/[\/.-]/).map(Number)
 if(!d||!m||!y||m>12||d>31||d<1||m<1||y<(g?1900:1279)||y>(g?2200:1578))throw Error('تاریخ را با قالب سال/ماه/روز وارد کنید.')
 let v=Date.UTC(y+(g?0:621),g?m-1:2,g?d:21)/60000
 if(!g){
 v+=((m-1)*30+Math.min(m-1,6)+d-1)*DAY
 for(let i=-2;i<=2;i++){let t=v+i*DAY,p=parts(t);if(p.y===y&&p.m===m&&p.d===d)return t}
 }else if(parts(v,true).m===m)return v
 throw Error('این روز در تقویم وجود ندارد.')
}
function calendar(p,task={}){
 let full=task.cal==='all',off=full?[]:task.cal==='office'?[4,5]:p.off, holidays=new Set(full?[]:p.holidays),open=tm(p.open),close=tm(p.close),h=close-open
 if(!Number.isFinite(h)||open<0||close>1440||h<=0||off.length>=7)throw Error('ساعت و روزهای کاری را بررسی کنید.')
 const work=d=>!off.includes(((d+4)%7+7)%7)&&!holidays.has(d)
 function next(t){for(let i=0;i<4000;i++){let d=day(t);if(work(d)&&t<d*DAY+close)return Math.max(t,d*DAY+open);t=(d+1)*DAY}throw Error('روز کاری پیدا نشد.')}
 function prev(t){for(let i=0;i<4000;i++){let d=day(t);if(work(d)&&t>d*DAY+open)return Math.min(t,d*DAY+close);t=d*DAY-1}throw Error('روز کاری پیدا نشد.')}
 function add(t,n){
 n=Math.round(n);if(!Number.isFinite(n)||Math.abs(n)>h*10000)throw Error('مدت خارج از محدوده است.')
 while(n>0){t=next(t);let k=Math.min(n,day(t)*DAY+close-t);n-=k;t+=k}
 while(n<0){t=prev(t);let k=Math.min(-n,t-(day(t)*DAY+open));n+=k;t-=k}
 return t
 }
 function diff(a,b){if(!Number.isFinite(a)||!Number.isFinite(b)||Math.abs(a-b)>DAY*150000||Math.abs(a)>DAY*200000)throw Error('بازهٔ تاریخ معتبر نیست.');if(a>b)return -diff(b,a);let n=0;for(let d=day(a);d<=day(b);d++)if(work(d))n+=Math.max(0,Math.min(b,d*DAY+close)-Math.max(a,d*DAY+open));return n}
 return {work,next,prev,add,diff,open,close,h}
}
const pct=t=>t.kind==='mile'?t.progress===100?100:0:Math.min(100,Math.max(0,t.method==='qty'&&t.qty>0?100*(+t.done||0)/t.qty:t.method==='steps'&&t.steps?.length?100*t.steps.filter(x=>x.ok).reduce((a,b)=>a+b.weight,0)/(t.steps.reduce((a,b)=>a+b.weight,0)||1):+t.progress||0))
// Control dates use the report-day close, not the computer clock or the baseline variance.
const round2=n=>Math.round(n*100)/100;
function elapsedLate(cal,deadline,cut){
 if(!Number.isFinite(deadline)||cut<=deadline)return {active:false,work:0,calendar:0};
 return {active:true,work:cal.diff(deadline,cut)/cal.h,calendar:Math.max(0,day(cut)-day(deadline))};
}
function elapsedLabel(x){return fa(round2(x.work))+' روز کاری / '+fa(x.calendar)+' روز تقویمی'}
function executionAlert(a,kind,message,extra={}){
 let e={kind,message,severity:'error',...extra};a.executionAlerts.push(e);a.warnings.push(message);return e;
}
function schedule(p){
 let by=new Map(),all=[],seq=[],main=calendar(p),root={id:0,children:[],depth:-1},edges=[]
 for(let t of p.tasks){
 if(by.has(t.id)||!Number.isSafeInteger(t.id)||t.id<=0||!['task','group','mile'].includes(t.kind)||!t.name.trim())throw Error('شناسه یا نوع فعالیت معتبر نیست.')
 let a={...t,calObj:calendar(p,t),children:[],succ:[],warnings:[],executionAlerts:[],pendingDependencies:[],pc:pct(t),deps:t.deps||[]}
 by.set(a.id,a)
 }
 for(let a of by.values()){
 let parent=a.parent?by.get(a.parent):root
 if(!parent||(a.parent&&parent.kind!=='group'))throw Error('گروه بالادست نامعتبر است.')
 parent.children.push(a)
 let deps=new Set()
 for(let rel of a.deps){
 let pre=by.get(rel.id)
 if(!pre||a.kind==='group'||pre.kind==='group'||!['SS','FS','SF','FF'].includes(rel.type))throw Error('رابطه باید بین دو فعالیت یا نقطه عطف باشد.')
 if(pre===a||deps.has(rel.id+rel.type))throw Error('رابطه با خود یا رابطهٔ تکراری مجاز نیست.')
 deps.add(rel.id+rel.type);let e={pre,to:a,...rel};pre.succ.push(e);edges.push(e)
 }
 }
 function tree(a){a.children.forEach((b,i)=>{b.depth=a.depth+1;b.wbs=(a.wbs?a.wbs+'.':'')+(i+1);b.color=b.color||a.color||0;all.push(b);tree(b)})}
 tree(root);if(all.length!==by.size)throw Error('گروه نمی‌تواند زیرمجموعهٔ خودش باشد.')
 function visit(a){
 if(a.status===2)return
 if(a.status===1)throw Error('وابستگی حلقوی در «'+a.name+'» ایجاد می‌شود.')
 a.status=1;a.deps.forEach(d=>visit(by.get(d.id)));a.status=2;seq.push(a)
 }
 all.filter(a=>a.kind!=='group').forEach(visit)
 let finish=-Infinity,first=Infinity
 const move=(t,r,dir=1)=>{let cal=r.calendar==='source'?by.get(r.id).calObj:main;return cal.add(t,dir*Math.round((r.lag||0)*cal.h))}
 for(let a of seq){
 let c=a.calObj,ms=a.kind==='mile',dur=ms?0:Math.round(a.duration*c.h)
 if(!ms&&!(dur>0))throw Error('مدت فعالیت را مشخص کنید.')
 let req=p.start,reqF=-Infinity
 for(let r of a.deps){
 let b=by.get(r.id),v=move(r.type[0]==='F'?b.f:b.s,r)
 if(r.type[1]==='F')reqF=Math.max(reqF,v);else req=Math.max(req,v)
 if(b.requireApproval&&b.review!=='تأیید شده')a.warnings.push('در انتظار تأیید «'+b.name+'»')
 }
 let left=ms?0:Math.max(0,Math.round((a.remaining!=null?a.remaining:a.duration*(100-a.pc)/100)*c.h))
 if(a.actual!=null&&a.pc<100&&left===0&&!ms)throw Error('برای کار ناتمام، مدت باقی‌مانده وارد کنید.')
 if(a.actual!=null&&a.actual>p.report+main.close||a.finished!=null&&a.finished>p.report+main.close)throw Error('تاریخ واقعی بعد از تاریخ گزارش است.')
 if(a.finished!=null&&(a.actual==null||a.finished<a.actual||a.pc<100))throw Error('پایان واقعی به شروع واقعی و پیشرفت کامل نیاز دارد.')
 if(a.constraint==='early'&&a.at!=null)req=Math.max(req,a.at)
 if(reqF!==-Infinity)req=Math.max(req,c.add(reqF,-dur))
 let possible=ms?req:c.next(req)
 if(reqF>c.add(possible,dur))possible=c.next(possible+1)
 a.s=possible;a.f=c.add(a.s,dur);a.possible=possible
 if(a.constraint==='fixed'&&a.at!=null){a.s=a.at;a.f=c.add(a.s,dur)}
 if(a.constraint==='end'&&a.at!=null){a.f=a.at;a.s=c.add(a.f,-dur)}
 a.controlStart=a.s;a.controlFinish=a.f;
 if(a.actual!=null){
 a.s=a.actual
 if(a.finished!=null||a.pc===100)a.f=a.finished??(ms?a.s:Math.max(a.s,p.report+c.close))
 else{
 a.resumeAt=c.next(Math.max(a.actual,p.report+main.close,a.resume??0,a.pause!=null&&!a.resume?p.report+DAY:0))
 a.f=c.add(a.resumeAt,left)
 if(a.pause!=null&&!a.resume)a.warnings.push('توقف باز است. پایان برآوردی با فرض شروع مجدد در فرصت بعدی است.')
 }
 }
 if(ms)a.f=a.s
 if(a.s<possible&&a.actual==null)a.warnings.push('شروع ممکن '+dateStr(possible,p.g)+' ساعت '+fa(clock(possible))+'، تعارض '+fa(possible-a.s)+' دقیقه')
 if(a.constraint==='fixed'&&a.s!==a.at||a.constraint==='end'&&a.f!==a.at)a.warnings.push('ناسازگاری اجرای واقعی با قفل زمان')
 if(!ms&&a.actual==null&&(c.next(a.s)!==a.s||c.prev(a.f)!==a.f))a.warnings.push('قید خارج از ساعت کاری است.')
 if(a.deadline!=null&&a.f>a.deadline)a.warnings.push('عبور از موعد تحویل')
 if(a.block)a.warnings.push(a.block)
 if(a.qty>0&&a.done>a.qty)a.warnings.push('مقدار اجرا از دامنهٔ مصوب بیشتر است.')
 a.length=c.diff(a.s,a.f);a.left=a.pc===100?0:left
 first=Math.min(first,a.s);finish=Math.max(finish,a.f)
 }
 for(let e of edges){
 let u=e.type[0]==='F'?e.pre.f:e.pre.s,v=e.type[1]==='F'?e.to.f:e.to.s,limit=move(u,e)
 e.gap=move(v,e,-1)-u;e.scheduleViolation=Math.max(0,limit-v)
 if(v<limit)e.to.warnings.push('نقض رابطهٔ '+e.type+' با «'+e.pre.name+'» به میزان '+fa(limit-v)+' دقیقه')
 const pre=e.pre,to=e.to,sourceFinish=e.type[0]==='F',targetFinish=e.type[1]==='F';
 const preMet=sourceFinish?pre.pc===100:pre.actual!=null||pre.pc>0;
 const toReached=targetFinish?to.pc===100:to.actual!=null||to.pc>0;
 const preActual=sourceFinish?pre.finished:pre.actual,toActual=targetFinish?to.finished:to.actual;
 const actualLimit=preActual!=null?move(preActual,e):null;
 const dateViolation=actualLimit!=null&&toActual!=null&&toActual<actualLimit;
 const statusViolation=(e.lag||0)>=0&&toReached&&!preMet;
 const lagPending=(e.lag||0)>0&&actualLimit!=null&&actualLimit>p.report+main.close;
 const statusPending=(e.lag||0)>=0&&!toReached&&(!preMet||lagPending);
 if(statusViolation||dateViolation){
  e.executionConflict=true;
  const why=statusViolation?(sourceFinish?'پیش‌نیاز هنوز '+fa(round2(pre.pc))+'٪ است و تکمیل نشده':'شروع پیش‌نیاز ثبت نشده'):'حد مجاز رابطه از تاریخ واقعی پیش‌نیاز رعایت نشده';
  const timing=dateViolation?('؛ فاصله نقض زمان واقعی: '+elapsedLabel(elapsedLate(to.calObj,toActual,actualLimit))):'';
  const msg='تعارض اجرا '+e.type+' — «'+pre.name+'» ← «'+to.name+'»: '+why+'، '+(targetFinish?'تکمیل':'شروع')+' جانشین ثبت شده'+timing;
  executionAlert(to,'dependencyConflict',msg,{relatedId:pre.id,relation:e.type,actualViolationWorkDays:dateViolation?to.calObj.diff(toActual,actualLimit)/to.calObj.h:null});
  executionAlert(pre,'dependencyConflict',msg,{relatedId:to.id,relation:e.type,actualViolationWorkDays:dateViolation?to.calObj.diff(toActual,actualLimit)/to.calObj.h:null});
 }else if(statusPending){
  e.executionPending=true;
  to.pendingDependencies.push({id:pre.id,name:pre.name,relation:e.type,progress:pre.pc,lag:e.lag||0});
  const due=targetFinish?Math.min(to.controlFinish,p.base?.[to.id]?.f??Infinity):Math.min(to.controlStart,p.base?.[to.id]?.s??Infinity);
  if(due<=p.report+main.close){e.executionBlocked=true;executionAlert(to,'dependencyBlocked','در انتظار '+(sourceFinish?'تکمیل':'شروع')+' یا فاصله مجاز پیش‌نیاز «'+pre.name+'» ('+e.type+'، پیشرفت '+fa(round2(pre.pc))+'٪)',{relatedId:pre.id,relation:e.type,severity:'warning'});}
 }
 e.drives=v===limit||e.type[1]==='S'&&e.to.calObj.next(limit)===v
 }
 for(let a of [...seq].reverse()){
 let c=a.calObj,lf=Math.min(p.target??finish,a.deadline??Infinity),free=Infinity
 for(let r of a.succ){
 let v=r.type[1]==='F'?r.to.lf:r.to.ls,actual=r.type[1]==='F'?r.to.f:r.to.s
 let latest=move(v,r,-1),gap=c.diff(r.type[0]==='F'?a.f:a.s,move(actual,r,-1))
 lf=Math.min(lf,r.type[0]==='F'?latest:c.add(latest,a.length));free=Math.min(free,gap)
 }
 if(a.constraint==='fixed'||a.constraint==='end')lf=Math.min(lf,a.f)
 a.lf=a.length?c.prev(lf):lf;a.ls=c.add(a.lf,-a.length);a.tf=c.diff(a.s,a.ls)/c.h
 a.ff=(free===Infinity?c.diff(a.f,finish):free)/c.h
 a.critical=a.tf<=0;a.driving=a.f===finish||a.succ.some(e=>e.drives&&e.to.driving)
 if(a.tf<0)a.warnings.push('شناوری منفی')
 }
 // Resource loads share capacity only during overlapping working hours.
 let resources=new Map()
 for(let t of seq)if(t.kind!=='mile')for(let key of new Set([t.owner,t.resource].filter(Boolean))){
 if(!resources.has(key))resources.set(key,[])
 resources.get(key).push(t)
 }
 for(let [key,items] of resources){
 if(items.length<2)continue
 let events=items.flatMap(t=>[[t.s,1,t],[t.f,-1,t]]).sort((a,b)=>a[0]-b[0]||a[1]-b[1])
 let active=new Set(),warned=new Set()
 for(let i=0;i<events.length-1;i++){
 let [time,kind,t]=events[i],until=events[i+1][0]
 if(kind===1)active.add(t);else active.delete(t)
 if(until<=time||active.size<2)continue
 for(let d=day(time);d<=day(until);d++){
 if(Math.max(time,d*DAY+main.open)>=Math.min(until,d*DAY+main.close))continue
 let overlap=[...active].filter(a=>a.calObj.work(d)),load=overlap.reduce((s,a)=>s+(+a.load||100),0)
 if(load<=100||overlap.length<2)continue
 for(let a of overlap)if(!warned.has(a)){
 let other=overlap.find(b=>b!==a)
 a.warnings.push('تداخل '+key+' با «'+other.name+'»'+(overlap.length>2?' و '+fa(overlap.length-2)+' فعالیت دیگر':'')+'، مجموع بار '+fa(load)+'٪')
 warned.add(a)
 }
 if(overlap.length===active.size)break
 }
 }
 }
 const cost=a=>Number(a.budget)||0
 for(let a of [...all].reverse()){
 if(a.kind==='group'){
 let ch=a.children.filter(b=>!b.empty)
 a.empty=!ch.length;a.s=ch.length?Math.min(...ch.map(x=>x.s)):p.start;a.f=ch.length?Math.max(...ch.map(x=>x.f)):a.s
 a.length=main.diff(a.s,a.f);a.weight=ch.reduce((s,b)=>s+b.weight,0)
 a.pc=ch.reduce((s,b)=>s+b.pc*b.weight,0)/(a.weight||1)
 for(let key of ['budget','spent','etc','ev','pv','committed'])a[key]=ch.reduce((s,b)=>s+(+b[key]||0),0)
 }else{
 a.weight=+a.weight||1;a.ev=cost(a)*a.pc/100
 let base=p.base?.[a.id];a.plan=a.planned!=null?a.planned:!base?null:base.s===base.f?+(base.f<=p.report+main.close)*100:Math.max(0,Math.min(100,100*a.calObj.diff(base.s,p.report+main.close)/(a.calObj.diff(base.s,base.f)||1)))
 a.pv=a.plan==null?null:cost(a)*a.plan/100
 }
 let base=p.base?.[a.id];a.delta=base?main.diff(base.f,a.f)/main.h:null
 const cut=p.report+main.close,incomplete=a.pc<100&&!a.empty;
 if(a.kind!=='group'){
  a.overdue= incomplete?elapsedLate(a.calObj,a.controlFinish,cut):elapsedLate(a.calObj,null,cut);
  a.baselineOverdue=incomplete?elapsedLate(a.calObj,base?.f,cut):elapsedLate(a.calObj,null,cut);
  a.deadlineOverdue=incomplete?elapsedLate(a.calObj,a.deadline,cut):elapsedLate(a.calObj,null,cut);
  a.progressGap=a.plan==null?null:Math.max(0,a.plan-a.pc);
  if(a.overdue.active)executionAlert(a,'overdue','پایان برنامه گذشته و فعالیت ناتمام است: '+elapsedLabel(a.overdue)+' از '+dateStr(a.controlFinish,p.g)+' تا تاریخ گزارش',{workDays:a.overdue.work,calendarDays:a.overdue.calendar,reference:a.controlFinish});
  if(a.baselineOverdue.active&&(!a.overdue.active||base.f!==a.controlFinish))executionAlert(a,'baselineOverdue','پایان مبنا گذشته و فعالیت ناتمام است: '+elapsedLabel(a.baselineOverdue),{workDays:a.baselineOverdue.work,calendarDays:a.baselineOverdue.calendar,reference:base.f});
  if(a.deadlineOverdue.active)executionAlert(a,'deadlineOverdue','مهلت تعهد گذشته و فعالیت ناتمام است: '+elapsedLabel(a.deadlineOverdue),{workDays:a.deadlineOverdue.work,calendarDays:a.deadlineOverdue.calendar,reference:a.deadline});
  if(incomplete&&a.progressGap>.01)executionAlert(a,'progressGap','عقب‌ماندگی پیشرفت: '+fa(round2(a.progressGap))+' واحد درصد (برنامه‌ای '+fa(round2(a.plan))+'٪، ثبت‌شده '+fa(round2(a.pc))+'٪)',{severity:'warning',percentagePoints:a.progressGap});
  // A lower-bound estimate from report time is informational. It does not silently re-baseline or move actual dates.
  a.earliestRemainingFinish=incomplete&&(a.overdue.active||a.baselineOverdue.active||a.deadlineOverdue.active)&&a.kind==='task'&&a.left>0?a.calObj.add(a.calObj.next(Math.max(cut,a.resume??cut)),a.left):null;
  a.estimatedOverrun=a.earliestRemainingFinish==null?null:Math.max(0,a.calObj.diff(a.controlFinish,a.earliestRemainingFinish)/a.calObj.h);
  if(incomplete&&a.kind==='task'&&a.left===0)executionAlert(a,'missingRemaining','فعالیت ناتمام است ولی مدت باقی‌مانده صفر است؛ برآورد پایان معتبر نیست.',{severity:'warning'});
 }else{
  a.overdue=elapsedLate(main,null,cut);a.baselineOverdue=elapsedLate(main,null,cut);a.deadlineOverdue=elapsedLate(main,null,cut);
  a.childExecutionIssues=a.children.reduce((sum,b)=>sum+(b.kind==='group'?(b.childExecutionIssues||0):Number(b.executionAlerts.length>0)),0);
  if(a.childExecutionIssues)executionAlert(a,'childIssues',fa(a.childExecutionIssues)+' فعالیت زیرمجموعه هشدار کنترل اجرا دارد.',{severity:'warning'});
 }
 a.executionConflict=a.executionAlerts.some(x=>x.kind==='dependencyConflict');
 a.late=incomplete&&(a.overdue.active||a.baselineOverdue.active||a.deadlineOverdue.active||a.delta>0||a.kind==='group'&&a.children.some(x=>x.late))
 }
 return {all,seq,by,edges,main,finish:seq.length?finish:p.start,first:seq.length?first:p.start}
}
function snapshot(p){return Object.fromEntries(schedule(p).all.filter(a=>!a.empty).map(a=>[a.id,{s:a.s,f:a.f,pc:a.pc}]))}
if(typeof module!=='undefined')module.exports={calendar,schedule,iso,tm,DAY,parseDate,dateStr,day,parts,fa,snapshot,elapsedLate,elapsedLabel}
