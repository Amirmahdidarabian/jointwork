import path from 'node:path';
import { execFile } from 'node:child_process';
import { readFile, realpath, appendFile } from 'node:fs/promises';
import { canReadVersion, hasProjectPermission } from './rbac';
import { validDocumentPages, documentCitation } from './designChanges';
import { normalizePersianText, tokenizePersian } from './constructionRag';
import type { DatabaseState } from './types';

export type Hit = { id: string; group: number; kind: string; title: string; text: string; source: string;
  route?: string; doc?: string; page?: number; method?: string; confidence?: number; fileId?: string; version?: number };
export type SearchResult = { items: Hit[]; engine: string; message?: string; answer?: string; model?: string; selectedIds?: string[] };
export const root = path.resolve(process.env.JW_KNOWLEDGE_ROOT || path.join(process.cwd(),'..','Jointwork-RAG'));
export async function readIndex<T>(name: 'files'|'groups'|'sources'|'labels'): Promise<T> {
  return JSON.parse(await readFile(path.join(root,name+'.json'),'utf8'));
}
export async function attachment(id: string) {
  const files = await readIndex<Record<string,string>>('files');
  if (!Object.hasOwn(files,id)) return;
  const name = files[id];
  if (!/^(?:\d\d-[\w-]+\/|metadata\.xlsx$|pending\.csv$|README\.fa\.md$)/.test(name) ||
      !/\.(pdf|xlsx|csv|json|md|ifc)$/i.test(name)) return;
  const file = await realpath(path.resolve(root,name));
  if (!file.startsWith(await realpath(root)+path.sep)) return;
  return file;
}
let running=0;
export async function local<T>(script:'readpage'|'search'|'regulations',args:object):Promise<T> {
  if (running>=3) throw new Error('busy');
  running++;
  try {
    return await new Promise<T>((resolve,reject)=>{
      const child=execFile(process.platform==='win32'?'python.exe':'python3',
        ['-I','-B',path.join(root,'runtime',script+'.py')],
        {timeout:30000,maxBuffer:2_000_000,windowsHide:true,encoding:'utf8'},(error,out)=>{
          if(error)return reject(error);
          try{resolve(JSON.parse(out));}catch(e){reject(e);}
        });
      child.stdin?.on('error',reject);
      child.stdin?.end(JSON.stringify(args));
    });
  } finally { running--; }
}
export function projectSearch(db:DatabaseState,userId:string,id:string,q:string,date:string):SearchResult|null {
  if(!hasProjectPermission(db,userId,id,'view_project'))return null;
  const words=[...new Set(tokenizePersian(q))].slice(0,20);
  const hits=validDocumentPages(db,id,date).filter(p=>canReadVersion(db,userId,id,p.fileId,p.version))
    .map(p=>{
      const title=documentCitation(db,p);
      const all=new Set(tokenizePersian(title+' '+p.text));
      const score=words.filter(w=>all.has(w)).length;
      return {p,title,score};
    }).filter(e=>e.score>0).sort((a,b)=>b.score-a.score).slice(0,10);
  return {engine:'project',items:hits.map(({p,title})=>({id:p.id,kind:'project',group:14,title,text:p.text,source:'اعتبار از '+p.effectiveFrom.slice(0,10),fileId:p.fileId,version:p.version,page:p.page}))};
}
export function exactAnswer(q:string,items:Hit[]) {
  const terms = new Set(tokenizePersian(q));
  const top=items[0];
  if(!top || !['help','wbs','guide'].includes(top.kind)) return;
  const text=normalizePersianText(top.title+' '+top.text);
  const count=[...terms].filter(t=>text.includes(t)).length;
  return terms.size && count/terms.size>=.55?top.text:undefined;
}
type Status = {source:string;enabled:boolean;by:string;at:string};
const log=path.join(process.cwd(),'.jointwork-data','knowledge-events.jsonl');
export async function disabledSources() {
  const events=new Map<string,Status>();
  try {
    const lines=(await readFile(log,'utf8')).split('\n').filter(Boolean);
    for(const line of lines){
      const event:Status=JSON.parse(line);
      events.set(event.source,event);
    }
  } catch(e) { if ((e as NodeJS.ErrnoException).code!=='ENOENT')throw e; }
  return [...events.values()].filter(e=>!e.enabled).map(e=>e.source);
}
export async function setSource(source:string,enabled:boolean,by:string) {
  const known=await readIndex<{id:string}[]>('sources');
  if(!known.some(x=>x.id===source))return false;
  await appendFile(log,JSON.stringify({source,enabled,by,at:new Date().toISOString()})+'\n','utf8');
  return true;
}
