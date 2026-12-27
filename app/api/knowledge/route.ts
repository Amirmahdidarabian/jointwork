import { readDatabaseAsync } from '@/lib/db';
import { NextRequest,NextResponse } from 'next/server';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { Readable } from 'node:stream';
import path from 'node:path';
import { z } from 'zod';
import { requireAuth } from '@/lib/auth';
import { resolveSafeUploadPath } from '@/lib/db';
import { isSystemAdminUser,canReadVersion,hasProjectPermission } from '@/lib/rbac';
import { disabledSources,setSource,attachment,local,readIndex,projectSearch,exactAnswer } from '@/lib/knowledge';
import { publicSearch,selectEvidence } from '@/lib/knowledgeAi';
import { areas,type Area } from '@/lib/knowledgeRoutes';
export const runtime='nodejs';
const fail=(error:string,status=400)=>NextResponse.json({error},{status});
const headers={'Cache-Control':'private, no-store'};
const ref=z.string().trim().min(1).max(150);
const schema=z.discriminatedUnion('action',[
  z.object({action:z.literal('toggle'),source:ref,enabled:z.boolean()}),
  z.object({action:z.literal('extract'),projectId:ref,fileId:ref,version:z.number().int().positive(),page:z.number().int().min(1).max(50000),force:z.boolean().optional()}),
  z.object({action:z.literal('search'),q:z.string().trim().min(2).max(260),group:z.number().int().min(0).max(15).default(0),
    kind:z.enum(['','help','form','wbs','guide','document','pending','project']).default(''),projectId:ref.optional(),date:z.string().date().optional(),summarize:z.boolean().optional(),area:z.custom<Area>(v=>typeof v==='string' && Object.hasOwn(areas,v)).optional()})
]);
export async function GET(req:NextRequest){
  const auth=requireAuth(req, await readDatabaseAsync());
  if('errorStatus' in auth)return fail(auth.errorMessage,auth.errorStatus);
  const key=req.nextUrl.searchParams.get('file');
  try{
    if(key){
      const file=await attachment(key);
      if(!file)return fail('فایل در فهرست عمومی نیست.',404);
      const pdf=file.endsWith('.pdf');
      return new Response(Readable.toWeb(createReadStream(file)) as ReadableStream,{headers:{
        ...headers,'Content-Type':pdf?'application/pdf':'application/octet-stream',
        'Content-Disposition':(pdf?'inline':'attachment')+"; filename*=UTF-8''"+encodeURIComponent(path.basename(file)),
        'Content-Length':String((await stat(file)).size),'X-Content-Type-Options':'nosniff'
      }});
    }
    const [groups,files,sources,labels,disabled]=await Promise.all([readIndex('groups'),readIndex('files'),readIndex('sources'),readIndex('labels'),disabledSources()]);
    return NextResponse.json({groups,files,sources,labels,disabled,admin:isSystemAdminUser(auth.db,auth.user.id),localAI:auth.db.aiSettings?.provider==='ollama_local' && !!auth.db.aiSettings.selectedModel},{headers});
  }catch{return fail('بستهٔ دانش محلی در دسترس نیست.',503);}
}
export async function POST(req:NextRequest){
  const auth=requireAuth(req, await readDatabaseAsync());
  if('errorStatus' in auth)return fail(auth.errorMessage,auth.errorStatus);
  const res=schema.safeParse(await req.json().catch(()=>null));
  if(!res.success)return fail('پرسش، شماره صفحه یا تاریخ را بررسی کنید.');
  const a=res.data;const {db,user}=auth;
  try{
    if(a.action==='toggle'){
      if(!isSystemAdminUser(db,user.id))return fail('فقط مدیر سامانه می‌تواند نمایه را تغییر دهد.',403);
      if(!await setSource(a.source,a.enabled,user.id))return fail('سند پیدا نشد.',404);
      return NextResponse.json({disabled:await disabledSources()},{headers});
    }
    if(a.action==='extract'){
      const id=a.projectId;
      if(!hasProjectPermission(db,user.id,id,'manage_files') || !hasProjectPermission(db,user.id,id,'approve_changes') ||
        !canReadVersion(db,user.id,id,a.fileId,a.version))return fail('دسترسی به این نسخه ندارید.',403);
      const file=db.files.find(f=>f.projectId===id && f.id===a.fileId)?.versions.find(v=>v.version===a.version);
      if(!file || !/\.(pdf|jpeg|jpg|png|txt)$/i.test(file.fileName))return fail('فایل PDF، عکس یا متن انتخاب کنید.');
      const result=await local<{text?:string;error?:string}>('readpage',{file:resolveSafeUploadPath(file.storageKey),page:a.page,force:a.force});
      if(result.error)return fail(result.error);
      return NextResponse.json(result,{headers});
    }
    if(a.kind==='project'){
      if(!a.projectId)return fail('ابتدا پروژه را انتخاب کنید.');
      const date=a.date?new Date(a.date+'T23:59:59.999Z').toISOString():new Date().toISOString();
      const result=projectSearch(db,user.id,a.projectId,a.q,date);
      if(!result)return fail('پروژه در دسترس نیست.',403);
      if(a.summarize)await selectEvidence(result,a.q,db.aiSettings);
      return NextResponse.json(result,{headers});
    }
    const result=await publicSearch(a.q,a.area,a.group,a.kind);
    if (result.items.some(x=>x.method==='ocr')) result.message='برای نقل مقدار یا شماره بند، تصویر اصلی صفحه را ببینید.';
    const editions=new Set(result.items.filter(x=>x.group===7 && x.doc).map(x=>x.doc?.match(/14[0-9]{2}/)?.[0]).filter(Boolean));
    if(editions.size>1)result.message='نتایج چند سال را پوشش می‌دهند. سال مبنای قرارداد را در پرسش مشخص کنید.';
    if(a.summarize)await selectEvidence(result,a.q,db.aiSettings);
    else result.answer=exactAnswer(a.q,result.items);
    return NextResponse.json(result,{headers});
  }catch{return fail('موتور محلی آماده نیست یا در حال پردازش است. دوباره تلاش کنید.',503);}
}