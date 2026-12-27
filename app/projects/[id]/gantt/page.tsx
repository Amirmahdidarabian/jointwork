'use client';
import { useCallback, useEffect, useRef } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { useJointwork } from '@/components/JointworkProvider';
import { PageHeader, PermissionDenied, ProjectSubNav } from '@/components/ui/JointworkPrimitives';

export default function ProjectGanttPage(){
 const id=String(useParams()?.id||'');
 const {state,refresh,apiFetch,commitGantt}=useJointwork();
 const project=state?.projects.find(p=>p.id===id);
 const frame=useRef<HTMLIFrameElement>(null);
 const attach=useCallback((element:HTMLIFrameElement|null)=>{
  frame.current=element;
  if(element) Object.assign(element,{
   ganttRequest:(action:string,options:RequestInit)=>apiFetch('/api/gantt-v14?projectId='+encodeURIComponent(id)+(action==='status'?'&action=status':''),options),
   ganttSave:(payload:string)=>commitGantt(id,payload),
  });
 },[id,apiFetch,commitGantt]);
 useEffect(()=>{
  const onMessage=(e:MessageEvent)=>{
   if(e.origin===location.origin && e.source===frame.current?.contentWindow && e.data?.type==='jointwork-gantt-saved' && e.data.projectId===id)void refresh();
  };
  window.addEventListener('message',onMessage);
  return ()=>window.removeEventListener('message',onMessage);
 },[id,refresh]);
 if(!state)return null;
 if(!project)return <PermissionDenied/>;
 return <div className="space-y-3">
  <PageHeader title={'نمودار گانت · '+project.title} actions={<Link className="text-teal-800 text-sm font-bold" href={'/approvals?projectId='+encodeURIComponent(id)}>بررسی تغییرات در انتظار</Link>}/>
  <ProjectSubNav projectId={id}/>
  <iframe ref={attach} key={id} title="Jointwork Gantt V14.1" src={'/gantt-v14/index.html?projectId='+encodeURIComponent(id)}
    className="w-full border border-slate-200 rounded-xl bg-white min-h-[720px]"
    style={{height:'max(720px, calc(100dvh - 180px))'}}/>
 </div>;
}
