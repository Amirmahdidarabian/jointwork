'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { useJointwork } from '@/components/JointworkProvider';
import { PermissionDenied, ProjectSubNav } from '@/components/ui/JointworkPrimitives';

export default function ProjectGanttPage(){
 const id=String(useParams()?.id||'');
 const {state,refresh,apiFetch,commitGantt}=useJointwork();
 const project=state?.projects.find(p=>p.id===id);
 const frame=useRef<HTMLIFrameElement>(null);
 const [expanded,setExpanded]=useState(false);
 const attach=useCallback((element:HTMLIFrameElement|null)=>{
  frame.current=element;
  if(element) Object.assign(element,{
   ganttRequest:(action:string,options:RequestInit)=>apiFetch('/api/gantt-v14?projectId='+encodeURIComponent(id)+(action==='status'?'&action=status':''),options),
   ganttSave:(payload:string)=>commitGantt(id,payload),
  });
 },[id,apiFetch,commitGantt]);
 useEffect(()=>{
  const onMessage=(e:MessageEvent)=>{
   if(e.origin!==location.origin || e.source!==frame.current?.contentWindow || e.data?.projectId!==id)return;
   if(e.data.type==='jointwork-gantt-saved')void refresh();
   if(e.data.type==='jointwork-gantt-expand')setExpanded(e.data.expanded===true);
  };
  window.addEventListener('message',onMessage);
  return ()=>window.removeEventListener('message',onMessage);
 },[id,refresh]);
 useEffect(()=>{
  const element=frame.current;
  if(!element || expanded)return;
  const fit=()=>{
   const top=element.getBoundingClientRect().top + window.scrollY;
   element.style.height=Math.max(390,window.innerHeight-top-56)+'px';
  };
  const observer=new ResizeObserver(fit);
  observer.observe(document.body);
  if(element.previousElementSibling)observer.observe(element.previousElementSibling);
  fit();
  window.addEventListener('resize',fit);
  return ()=>{
   window.removeEventListener('resize',fit);
   observer.disconnect();
   element.style.removeProperty('height');
  };
 },[expanded,project?.id]);
 if(!state)return null;
 if(!project)return <PermissionDenied/>;
 return <div>
  <div className="flex items-center justify-between gap-2 [&>nav]:mb-0 [&>nav]:border-0 [&>nav]:gap-x-3 [&_a]:text-xs sm:[&_a]:text-sm">
   <h1 className="sr-only">نمودار گانت {project.title}</h1>
   <ProjectSubNav projectId={id}/>
   <Link className="text-teal-800 font-medium shrink-0" href={'/approvals?projectId='+encodeURIComponent(id)}>تغییرات در انتظار</Link>
  </div>
  <iframe ref={attach} key={id} title={'گانت '+project.title} src={'/gantt-v14/index.html?v=compact1&projectId='+encodeURIComponent(id)}
    className={expanded?'fixed inset-0 z-[100] h-dvh w-full bg-white':'block w-full border border-slate-200 rounded-lg bg-white h-[65dvh]'}/>
 </div>;
}
