(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory(require('./engine.js'),require('./roster-data.js'));else root.JointworkRoster=factory({schedule,snapshot,DAY,day,calendar},root.JointworkRosterData)})(globalThis,function(E,data){
 'use strict';
 const copy=x=>JSON.parse(JSON.stringify(x)),norm=x=>String(x??'').replace(/[يى]/g,'ی').replace(/ك/g,'ک').replace(/\u200c/g,' ').replace(/\s+/g,' ').trim().toLowerCase();
 function source(){return copy(data)}
 function rows(p){return Array.isArray(p?.people)?p.people:data}
 function summary(p){let a=rows(p);return {people:new Set(a.map(r=>r.personId)).size,positions:a.length,units:new Set(a.map(r=>r.unit)).size,sections:new Set(a.map(r=>r.section)).size,duties:a.reduce((n,r)=>n+r.subtasks.length,0)}}
 function validateRow(r,list,ignore=''){
  if(!r||!['name','role','section','unit'].every(k=>typeof r[k]==='string'&&r[k].trim()&&r[k].length<=160))throw Error('نام، نقش، بخش و واحد را کامل کنید.');
  if(!Array.isArray(r.subtasks)||!r.subtasks.length||r.subtasks.length>30||r.subtasks.some(s=>typeof s!=='string'||!s.trim()||s.length>2000))throw Error('حداقل یک شرح وظیفه معتبر وارد کنید.');
  if(typeof r.deliverable!=='string'||r.deliverable.length>2000)throw Error('خروجی مورد انتظار معتبر نیست.');
  if(list.some(x=>x.id===r.id&&x.id!==ignore))throw Error('شناسه جایگاه تکراری است.');
 }
 function linked(p,id){return p.tasks.filter(t=>t.positionId===id&&t.kind!=='group')}
 function linkTask(t,pos){t.owner=pos.name;t.positionId=pos.id;t.personId=pos.personId;t.rosterSection=pos.section;t.rosterUnit=pos.unit;t.rosterRole=pos.role;if(!t.discipline)t.discipline=pos.unit;return t}
 function assign(p,t,selected,name){
  let a=rows(p),r=selected?a.find(x=>x.id===selected):null;
  if(r&&norm(name)===norm(r.name))return linkTask(t,r);
  let matches=a.filter(x=>norm(x.name)===norm(name));if(matches.length===1)return linkTask(t,matches[0]);
  for(let k of ['positionId','personId','rosterSection','rosterUnit','rosterRole'])delete t[k];
  t.owner=name;if(matches.length&&new Set(matches.map(x=>x.personId)).size===1)t.personId=matches[0].personId;return t;
 }
 function savePosition(p,id,fields){
  const next=copy(p);next.people=copy(rows(p));let old=next.people.find(r=>r.id===id);
  if(id&&!old)throw Error('جایگاه پیدا نشد.');
  let r={...fields,id:old?.id||'custom-role-'+Date.now()+'-'+Math.random().toString(36).slice(2,7),personId:old?.personId||'custom-person-'+Date.now()+'-'+Math.random().toString(36).slice(2,7)};
  r.name=r.name.trim();r.role=r.role.trim();r.unit=r.unit.trim();r.section=r.section.trim();r.subtasks=r.subtasks.map(x=>x.trim()).filter(Boolean);r.duty=r.subtasks.join('\n');
  validateRow(r,next.people,id);
  if(old){if((old.unit!==r.unit||old.section!==r.section)&&next.tasks.some(t=>t.positionId===id))throw Error('جایگاه دارای فعالیت متصل است؛ برای انتقال واحد ابتدا ساختار گانت را بازبینی کنید.');let others=next.people.filter(x=>x.personId===old.personId);for(let x of others)x.name=r.name;Object.assign(old,r);
   for(let t of next.tasks){let pos=next.people.find(x=>x.id===t.positionId);if(pos?.personId===r.personId){if(t.kind==='group'&&t.rosterGroup==='position')t.name=pos.name+' · '+pos.role;linkTask(t,pos)}}}
  else next.people.push(r);
  E.schedule(next);return next;
 }
 function removePosition(p,id){
  if(p.tasks.some(t=>t.positionId===id))throw Error('این جایگاه به گانت متصل است. ابتدا تخصیص فعالیت‌ها را تغییر دهید.');
  let next=copy(p);next.people=copy(rows(p)).filter(r=>r.id!==id);return next;
 }
 function addPositions(p,ids,options={}){
  const next=copy(p),all=rows(p);next.people=copy(all);
  const selected=all.filter(r=>ids.includes(r.id)),by=new Map(next.tasks.filter(t=>t.rosterKey).map(t=>[t.rosterKey,t])),lastByPerson=new Map(),unitIndex=new Map([...new Set(all.map(r=>r.section+'|'+r.unit))].map((x,i)=>[x,i])),sectionIndex=new Map([...new Set(all.map(r=>r.section))].map((x,i)=>[x,i]));
  next.nextId=Math.max(next.nextId||1,...next.tasks.map(t=>t.id+1),1);
  function put(t){t.id=next.nextId++;next.tasks.push(t);if(t.rosterKey)by.set(t.rosterKey,t);return t}
  function group(key,name,parent,color,meta){return by.get(key)||put({name,parent,kind:'group',duration:0,progress:0,deps:[],color,rosterKey:key,...meta})}
  let old=E.schedule(p);
  for(let t of old.seq){if(t.personId&&(!lastByPerson.has(t.personId)||old.by.get(lastByPerson.get(t.personId))?.f<t.f))lastByPerson.set(t.personId,t.id)}
  const added=[];
  for(let r of selected){
   if(next.tasks.some(t=>t.positionId===r.id&&t.kind!=='group'))continue;
   let section=sectionIndex.get(r.section)||0,unit=unitIndex.get(r.section+'|'+r.unit)||0,color=section%7;
   let a=group('section:'+r.section,r.section,0,color,{rosterGroup:'section',rosterSection:r.section}),b=group('unit:'+r.section+'|'+r.unit,r.unit,a.id,color,{rosterGroup:'unit',rosterSection:r.section,rosterUnit:r.unit});
   let g=group('position:'+r.id,r.name+' · '+r.role,b.id,color,{rosterGroup:'position',positionId:r.id,personId:r.personId,rosterSection:r.section,rosterUnit:r.unit,rosterRole:r.role,owner:r.name});
   let last=lastByPerson.get(r.personId),base=options.sample?next.start+(section*4+unit%5)*E.DAY:Math.max(next.start,(next.report??next.start)+E.DAY),dur=options.duration??2;
   for(let [i,line] of r.subtasks.entries()){
    let t={name:line.length>155?line.slice(0,152)+'…':line,parent:g.id,kind:'task',duration:dur,progress:0,weight:1,color,deps:last?[{id:last,type:'FS',lag:0}]:[],constraint:'early',at:base,description:line,deliverable:r.deliverable,rosterKey:'duty:'+r.id+':'+i,rosterTemplate:true,reason:'مدت و زمان شروع نمونه؛ نیازمند برآورد و تأیید مدیر پروژه.'};
    linkTask(t,r);last=put(t).id;added.push(last);
   }
   if(r.deliverable){let t={name:('خروجی: '+r.deliverable).slice(0,160),parent:g.id,kind:'mile',duration:0,progress:0,color,deps:last?[{id:last,type:'FS',lag:0}]:[],constraint:'early',at:base,description:r.deliverable,deliverable:r.deliverable,rosterKey:'output:'+r.id,rosterTemplate:true};linkTask(t,r);last=put(t).id;added.push(last)}
   lastByPerson.set(r.personId,last);
  }
  E.schedule(next);return {next,added};
 }
 function sample(blank){
  const p=copy(blank);p.name='پروژه جامع Jointwork · نمونه';p.sampleType='roster';p.people=source();p.start=p.report+E.DAY+480;p.target=null;p.tasks=[];p.nextId=1;p.base={};p.log=[];p.versions=[];
  const {next}=addPositions(p,p.people.map(r=>r.id),{sample:true,duration:2});next.base=E.snapshot(next);next.versions.push({date:next.report,name:'مبنای نمونه فرضی',data:next.base});return next;
 }
 return {source,rows,summary,linked,assign,linkTask,savePosition,removePosition,addPositions,sample,norm};
});
