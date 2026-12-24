import crypto from 'node:crypto';
import engineModule from '../public/gantt-v14/engine.js';
import assistantModule from '../public/gantt-v14/assistant-core.js';
import { z } from 'zod';
import type { DatabaseState, Task, ProjectPhase, User } from './types';
import { hasProjectPermission } from './rbac';

export const engine = () => engineModule as any;
export const assistant = () => assistantModule as any;
const DAY = 1440;
const date = (v:string) => Date.parse(v.slice(0,10)+'T00:00:00Z')/60000;
const day = (v:number) => new Date(v*60000).toISOString().slice(0,10);
const minute = (v:string) => date(v)+Number(v.slice(11,13)||0)*60+Number(v.slice(14,16)||0);
const clock = (v:number) => new Date(v*60000).toISOString().slice(11,16);
const timestamp = (v:number) => day(v)+'T'+clock(v);
const now = () => new Date().toISOString();
const hash = (value:unknown) => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const limitDate = z.number().finite().min(0).max(130_000_000);
const positiveId = z.number().int().positive().max(1_000_000);
const node = z.object({
  id:positiveId, name:z.string().trim().min(1).max(240), parent:z.number().int().min(0),
  kind:z.enum(['task','group','mile']), duration:z.number().finite().min(0).max(3650),
  progress:z.number().finite().min(0).max(100).default(0), owner:z.string().max(200).default(''),
  deps:z.array(z.object({id:positiveId,type:z.enum(['FS','SS','FF','SF']),lag:z.number().finite().min(-3650).max(3650)}).passthrough()).max(100),
  actual:limitDate.nullish(), finished:limitDate.nullish(), at:limitDate.nullish(),
  remaining:z.number().finite().min(0).max(3650).nullish(), constraint:z.enum(['auto','early','fixed','end']).nullish(),
}).passthrough();
export const planSchema=z.object({
  projectId:z.string().min(12).max(48), name:z.string().trim().min(1).max(120), g:z.boolean(),
  off:z.array(z.number().int().min(0).max(6)).max(6), holidays:z.array(z.number().int().min(0).max(100000)).max(2000),
  open:z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/), close:z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),
  start:limitDate, report:limitDate, target:limitDate.nullish(), tasks:z.array(node).max(3000),
  nextId:positiveId, base:z.record(z.string(),z.object({s:limitDate,f:limitDate,pc:z.number().finite().min(0).max(100)})).default({}),
  versions:z.array(z.unknown()).max(200).default([]), log:z.array(z.unknown()).max(150).default([]),
  people:z.array(z.unknown()).max(1000).default([]),
}).passthrough();
export type V14Plan=z.infer<typeof planSchema>;
type Mapping={tasks:Record<string,string>;phases:Record<string,string>};
export type V14Record={plan:V14Plan;mapping:Mapping;fingerprint:string};
function records(db:DatabaseState) {
  return db.ganttV14 ?? {};
}
const keyFor=(id:string)=>'jw-'+hash(id).slice(0,32);
function projectData(db:DatabaseState,id:string){
 const project=db.projects.find(p=>p.id===id);
 if(!project)throw Error('پروژه پیدا نشد.');
 const tasks=db.tasks.filter(t=>t.projectId===id);
 const phases=db.phases.filter(p=>p.projectId===id).sort((a,b)=>a.order-b.order);
 const people=db.memberships.filter(m=>m.projectId===id).map(m=>{
  const u=db.users.find(u=>u.id===m.userId);
  return u?{id:m.id,personId:u.id,name:u.fullName,role:m.positionTitle||u.jobTitle||m.projectRole,section:db.teams.find(t=>t.id===m.teamId)?.party||'تیم پروژه',unit:db.teams.find(t=>t.id===m.teamId)?.name||u.primaryDiscipline,subtasks:[],deliverable:''}:null;
 }).filter(p=>p!==null);
 return {project,tasks,phases,people,fingerprint:hash({project,tasks,phases,people})};
}
export function readV14(db:DatabaseState,id:string){
 const data=projectData(db,id), saved=records(db)[id], project=data.project;
 if(saved?.fingerprint===data.fingerprint)return {plan:saved.plan,mapping:saved.mapping,revision:data.fingerprint,people:data.people};
 const mapping:Mapping={tasks:{...(saved?.mapping.tasks||{})},phases:{...(saved?.mapping.phases||{})}};
 const old=saved?.plan;
 let counter=Math.max(old?.nextId||1,...Object.keys({...mapping.tasks,...mapping.phases}).map(Number).map(n=>n+1),1);
 function allocate(map:Record<string,string>, id:string){
  const found=Object.entries(map).find(([,v])=>v===id);
  if(found)return Number(found[0]);
  const n=counter++;map[n]=id;return n;
 }
 const rootGroups=data.phases.map(ph=>{
  const id=allocate(mapping.phases,ph.id);
  return {...old?.tasks.find(t=>t.id===id),id,name:ph.title,parent:0,kind:'group' as const,duration:0,progress:0,owner:'',deps:[],color:0};
 });
 const oldMap=new Map(old?.tasks.map(t=>[t.id,t])||[]);
 const roots=new Set(rootGroups.map(t=>t.id));
 function rootOf(id:number){
  const seen=new Set<number>();
  while(id&&!roots.has(id)&&!seen.has(id)){seen.add(id);id=oldMap.get(id)?.parent||0;}
  return id;
 }
 const nested=(old?.tasks||[]).filter(t=>t.kind==='group'&&t.parent&&roots.has(rootOf(t.id)));
 const ids=new Map(data.tasks.map(t=>[t.id,allocate(mapping.tasks,t.id)]));
 // The existing application is authoritative after changes made in other screens.
 const tasks=data.tasks.map(t=>{
  const n=ids.get(t.id)!;
  const previous=old?.tasks.find(a=>a.id===n);
  const planned=minute(t.startDate+'T'+(t.scheduledStartTime||'08:00'));
  const lock=t.lockType&&t.lockType!=='none'&&t.lockedDateTime;
  const owner=data.people.find(p=>p.personId===t.assigneeId);
  const phaseRoot=rootGroups.find(g=>mapping.phases[g.id]===t.phaseId)?.id||0;
  const parent=previous&&rootOf(previous.parent)===phaseRoot?previous.parent:phaseRoot;
  const deps=t.dependencyIds.filter(d=>ids.has(d)).map(d=>{
   const match=previous?.deps.find(r=>r.id===ids.get(d));
   return match||{id:ids.get(d)!,type:'FS' as const,lag:0};
  });
  return {...previous,id:n,name:t.title,description:t.description,parent,
   kind:t.durationDays===0?'mile' as const:'task' as const,duration:t.durationDays,progress:t.progress,
   owner:owner?.name||'',positionId:owner?.id,personId:owner?.personId,discipline:t.discipline,deps,
   constraint:lock?(t.lockType==='finish'?'end' as const:'fixed' as const):'early' as const,
   at:lock?minute(t.lockedDateTime!):planned,actual:t.actualStartDate?minute(t.actualStartDate.length>10?t.actualStartDate:t.actualStartDate+'T08:00'):null,
   finished:t.actualEndDate&&t.actualStartDate&&t.progress===100?minute(t.actualEndDate.length>10?t.actualEndDate:t.actualEndDate+'T16:00'):null,
   remaining:undefined, method:'percent'};
 });
 const base=Object.fromEntries(data.tasks.map(t=>[ids.get(t.id),{s:date(t.baselineStartDate||t.startDate)+480,f:date(t.baselineEndDate||t.endDate)+960,pc:0}]));
 const all=[...rootGroups,...nested,...tasks];
 const oldOrder=new Map(old?.tasks.map((t,i)=>[t.id,i])||[]);
 all.sort((a,b)=>(oldOrder.get(a.id)??100000+a.id)-(oldOrder.get(b.id)??100000+b.id));
 const report=Math.max(date(new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Tehran'}).format(new Date())),...tasks.map(t=>Math.floor(Math.max(t.actual||0,t.finished||0)/DAY)*DAY));
 const plan=planSchema.parse({...old,projectId:keyFor(id),name:project.title,g:old?.g??false,off:old?.off??[5],holidays:old?.holidays??[],
  open:old?.open||'08:00',close:old?.close||'16:00',start:date(project.startDate)+480,target:date(project.endDate)+960,report,
  tasks:all,base,versions:old?.versions?.length?old.versions:[{name:'مبنای Jointwork',date:report,data:base}],log:old?.log||[],nextId:counter,people:data.people});
 return {plan,mapping,revision:data.fingerprint,people:data.people};
}

export function canEditV14(db:DatabaseState,userId:string,id:string){
 return hasProjectPermission(db,userId,id,'assign_tasks')&&hasProjectPermission(db,userId,id,'approve_changes');
}

export function validatePlan(raw:unknown,expectedProject:string){
 const plan=planSchema.parse(raw);
 if(plan.projectId!==keyFor(expectedProject))throw Error('این برنامه متعلق به پروژهٔ جاری نیست.');
 if(new Set(plan.off).size!==plan.off.length)throw Error('تقویم نامعتبر است.');
 if(plan.nextId<=Math.max(0,...plan.tasks.map(t=>t.id)))throw Error('شناسهٔ بعدی معتبر نیست.');
 const result=engine().schedule(plan);
 if(!Number.isFinite(result.finish)||result.finish-result.first>DAY*18250)throw Error('بازهٔ برنامه معتبر نیست.');
 if(result.seq.some((t:{s:number;f:number})=>!Number.isFinite(t.s)||!Number.isFinite(t.f)))throw Error('زمان فعالیت معتبر نیست.');
 return {plan,result};
}
export function commitV14(db:DatabaseState,id:string,user:User,revision:string,raw:unknown,title:string){
 if(!canEditV14(db,user.id,id))throw Error('تغییر برنامه به مجوز تخصیص و تأیید تغییرات نیاز دارد.');
 const current=readV14(db,id);
 if(current.revision!==revision)throw Error('برنامه در نشست دیگری تغییر کرده است. صفحه را بازخوانی کنید.');
 const {plan,result}=validatePlan(raw,id);
 const project=db.projects.find(p=>p.id===id)!;
 const existing=db.tasks.filter(t=>t.projectId===id), existingPhases=db.phases.filter(p=>p.projectId===id);
 const mapping:Mapping={tasks:{...current.mapping.tasks},phases:{...current.mapping.phases}};
 const by=new Map(plan.tasks.map(t=>[t.id,t]));
 const removedTasks=existing.filter(t=>!plan.tasks.some(a=>a.kind!=='group'&&mapping.tasks[a.id]===t.id));
 const removedPhases=existingPhases.filter(ph=>!plan.tasks.some(a=>a.kind==='group'&&!a.parent&&mapping.phases[a.id]===ph.id));
 function linked(value:unknown,needle:string):boolean{
  if(value===needle)return true;
  if(Array.isArray(value))return value.some(v=>linked(v,needle));
  return !!value&&typeof value==='object'&&Object.values(value).some(v=>linked(v,needle));
 }
 const references=[db.decisions,db.designCases,db.delayInvestigations,db.reports,db.meetings,db.costEstimates,db.activityEvents];
 for(const item of removedTasks){
  if(item.progress>0||item.actualStartDate||item.actualEndDate||references.some(r=>linked(r,item.id)))
   throw Error('فعالیت دارای سابقهٔ اجرا یا پروندهٔ وابسته است و حذف آن مجاز نیست: '+item.title);
 }
 for(const item of removedPhases){
  if(references.some(r=>linked(r,item.id)))throw Error('فاز دارای پروندهٔ وابسته است: '+item.title);
 }
 // Project people and their permissions are always supplied by Jointwork.
 plan.people=current.people;
 const updated=now(), roots=plan.tasks.filter(t=>t.kind==='group'&&!t.parent);
 const phases:ProjectPhase[]=roots.map((g,i)=>{
  const prior=existingPhases.find(p=>p.id===mapping.phases[g.id]);
  const phaseId=prior?.id||'ph_'+crypto.randomUUID();
  mapping.phases[g.id]=phaseId;
  return {...prior,id:phaseId,projectId:id,title:g.name,order:i};
 });
 if(plan.tasks.some(t=>t.kind!=='group'&&!t.parent))throw Error('فعالیت را در یکی از فازهای پروژه قرار دهید.');
 const leaves=plan.tasks.filter(t=>t.kind!=='group');
 for(const t of leaves)if(!existing.some(a=>a.id===mapping.tasks[t.id]))mapping.tasks[t.id]='tsk_'+crypto.randomUUID();
 const phaseFor=(t:V14Plan['tasks'][number])=>{
  let parent=t.parent;
  while(by.get(parent)?.parent)parent=by.get(parent)!.parent;
  const found=phases.find(ph=>ph.id===mapping.phases[parent]);
  if(!found)throw Error('فاز فعالیت معتبر نیست.');
  return found.id;
 };
 const next:Task[]=leaves.map(t=>{
  const prior=existing.find(a=>a.id===mapping.tasks[t.id]);
  const calc=result.by.get(t.id);
  const people=current.people.filter(p=>p.name===t.owner);
  const owner=people.find(p=>p.id===t.positionId)|| (people.length===1?people[0]:undefined);
  if(t.owner&&!owner)throw Error('مسئول را از اعضای واقعی پروژه انتخاب کنید.');
  if(prior?.status==='pending_review'&&calc.pc!==prior.progress)throw Error('ابتدا وضعیت تحویل در کارتابل بررسی تعیین تکلیف شود.');
  const progress=calc.pc as number;
  if(progress!== (prior?.progress||0)&&!hasProjectPermission(db,user.id,id,'update_progress'))throw Error('مجوز ثبت پیشرفت وجود ندارد.');
  const b=plan.base[t.id];
  const baselineStartDate=b?day(b.s):prior?.baselineStartDate||day(calc.s);
  const baselineEndDate=b?day(b.f):prior?.baselineEndDate||day(calc.f);
  const baselineDurationDays=b?Math.max(0,calc.calObj.diff(b.s,b.f)/calc.calObj.h):prior?.baselineDurationDays??t.duration;
  const lockType=t.constraint==='fixed'?'start':t.constraint==='end'?'finish':'none';
  const lockedDateTime=lockType!=='none'&&t.at!=null?timestamp(t.at):null;
  if(prior?.lockType&&prior.lockType!=='none'&&(prior.lockType!==lockType||prior.lockedDateTime?.slice(0,16)!==lockedDateTime))
   throw Error('اصلاح تاریخ قفل‌شده باید همراه دلیل از بخش ویرایش فعالیت انجام شود.');
  const discipline=prior?.discipline||(['architecture','civil','mep','electrical'].includes(String(t.discipline))?t.discipline as Task['discipline']:'architecture');
  return {...prior,id:mapping.tasks[t.id],projectId:id,phaseId:phaseFor(t),title:t.name,
   description:typeof t.description==='string'?t.description.slice(0,8000):prior?.description||'',discipline,
   assigneeId:owner?.personId||null,priority:prior?.priority||'medium',status:prior?.status==='pending_review'?'pending_review':progress===100?'completed':progress>0?'in_progress':'not_started',progress,
   startDate:day(calc.s),endDate:day(calc.f),durationDays:t.duration,baselineStartDate,baselineEndDate,baselineDurationDays,
   estimatedHours:prior?.estimatedHours??null,dependencyIds:[...new Set(t.deps.map(d=>mapping.tasks[d.id]))],subtasks:prior?.subtasks||[],
   scheduledStartTime:clock(calc.s),scheduledEndTime:clock(calc.f),actualStartDate:t.actual!=null?day(t.actual):null,actualEndDate:t.finished!=null?day(t.finished):(prior?.actualEndDate&&!prior?.actualStartDate&&progress===100?prior.actualEndDate:null),
   lockType,lockedDateTime,createdAt:prior?.createdAt||updated,updatedAt:updated};
 });
 // Commit the same calculated network the V14.1 browser previews, together with the original workflow records.
 db.tasks=db.tasks.filter(t=>t.projectId!==id).concat(next);
 db.phases=db.phases.filter(p=>p.projectId!==id).concat(phases);
 project.title=plan.name;project.startDate=day(plan.start);if(plan.target!=null)project.endDate=day(plan.target);
 project.scheduleVersion++;project.updatedAt=updated;
 db.auditEvents.unshift({id:'aud_'+crypto.randomUUID(),projectId:id,actorId:user.id,actorLabel:user.fullName,eventType:'schedule_change',
  title:'ثبت برنامهٔ گانت V14.1',referenceLabel:title.slice(0,200),beforeValue:String(project.scheduleVersion-1),afterValue:String(project.scheduleVersion),createdAt:updated});
 const fingerprint=projectData(db,id).fingerprint;
 const record={plan,mapping,fingerprint};
 (db.ganttV14??={})[id]=record;
 return {plan,revision:fingerprint};
}