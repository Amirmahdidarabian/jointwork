'use client';

import { useEffect, useRef, useState } from 'react';
import type { DisciplineKey } from '@/lib/types';

interface Editor {
  importPackage: (data: unknown) => Promise<void>;
  home(): void;
  name(): string | null;
  toIFC(): string;
  download(): Promise<void>;
}

interface Props {
  projectId: string;
  projectTitle: string;
  userId: string;
  canPublish: boolean;
  dirty: boolean;
  busy: boolean;
  publish: (model: {file: File; modelName: string; discipline: DisciplineKey; versionNote: string}) => Promise<boolean>;
  onOpenFullIfcImport: () => void;
  loadPackage: (id:string) => Promise<unknown>;
  versions: {id:string;modelName:string;versionNumber:number;fileName:string;discipline:string}[];
  requestedId: string;
  onLoaded: () => void;
  sheetFile: (id:string, revision:number) => Promise<Blob>;
}

export default function BuildingDesign({ projectId, projectTitle, userId, canPublish, dirty, busy, publish, onOpenFullIfcImport, loadPackage, versions, requestedId, onLoaded, sheetFile }: Props) {

  const frame = useRef<HTMLIFrameElement>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [full, setFull] = useState(false);

  const [error, setError] = useState('');
  const importing = useRef(false);
  const [working, setWorking] = useState(false);
  const scope = encodeURIComponent(JSON.stringify([userId, projectId]));
  const editor = () => (frame.current?.contentWindow as (Window & {buildingDesign?: Editor}) | null)?.buildingDesign;

  useEffect(() => {
    const receive = (event: MessageEvent) => {
      if (event.origin !== location.origin || event.source !== frame.current?.contentWindow) return;
      if (event.data === 'building-design:home') setFull(false);
      if (event.data === 'building-design:model') setFull(true);
      if (event.data === 'building-design:ready') setStatus('ready');
      if (event.data === 'building-design:error') setStatus('error');
    };

    window.addEventListener('message', receive);

    return () => {
      window.removeEventListener('message', receive);

    };
  }, []);

  useEffect(() => {
    if (!full) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    frame.current?.contentWindow?.focus();
    return () => { document.body.style.overflow = previous; };
  }, [full]);

  async function snapshot(discipline: DisciplineKey) {
    const api = editor();
    const name = api?.name();
    if (!api || !name) return setError('ابتدا یک پلان، خانهٔ نمونه یا فایل BDP را باز کنید.');
    setError('');
    if (!canPublish || busy || working) return;
    if (dirty) return setError('ابتدا ویرایش‌های ذخیره‌نشدهٔ تب «مدل و ترسیم» را ذخیره کنید.');
    if (!window.confirm('مدل «' + name + '» به‌صورت نسخهٔ جدید IFC در پروژهٔ «' + projectTitle + '» ثبت شود؟ فایل قابل ویرایش BDP را جداگانه نگه دارید.')) return;
    setWorking(true);
    try {

      const ifc = api.toIFC();
      if (!ifc.includes('=IFCPRODUCTDEFINITIONSHAPE(')) {
        setError('مدل خالی است. پیش از ثبت، یک عنصر ساختمانی رسم کنید.');
        return;
      }
      const file = new File([ifc], 'building-design.ifc', { type: 'application/x-step' });
      const ok = await publish({ file, modelName: name, discipline, versionNote: 'خروجی IFC4 از طراحی ساختمان' });
      if (!ok) setError('ثبت نسخه انجام نشد. پیام خطای بارگذاری را بررسی کنید.');
      else api.home();
    } catch {
      setError('گرفتن خروجی انجام نشد. مدل را بررسی و دوباره امتحان کنید.');
    } finally {
      setWorking(false);
    }
  }

  useEffect(() => {
    const child = frame.current?.contentWindow;
    if (!child || status !== 'ready') return;
    const api = editor();
    if (!api) return;
    async function openVersion(id:string) {
      if (importing.current || !api) return;
      importing.current = true;
      setWorking(true);
      setError('');
      try {
        const payload = await loadPackage(id);
        if (frame.current?.contentWindow === child) await api.importPackage(payload);
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : 'خطا در خواندن مدل');
      } finally {
        importing.current = false;
        setWorking(false);
        onLoaded();
      }
    }
    Object.assign(child, {jointworkPublish:canPublish, jointworkBim:{
      projectId, upload:onOpenFullIfcImport, openVersion, sheetFile,
      versions:versions.filter(v=>v.fileName.toLowerCase().endsWith('.ifc')).map(v=>({id:v.id,title:v.modelName+' · '+v.discipline+' · V'+v.versionNumber})),
    }});
    if (requestedId && versions.some(v=>v.id===requestedId)) void openVersion(requestedId);
    const receive = (event: MessageEvent) => {
      if (event.origin !== location.origin || event.source !== child || event.data?.type !== 'building-design:publish') return;
      const discipline = event.data.discipline;
      if (['architecture','civil','mep','electrical'].includes(discipline)) void snapshot(discipline);
    };
    window.addEventListener('message',receive);
    return () => window.removeEventListener('message',receive);
  });

  return (
    <section dir="rtl" aria-label="طراحی ساختمان" className={full ? 'fixed inset-0 z-[45] flex flex-col bg-white' : 'flex h-[max(500px,calc(100dvh-265px))] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white'}>
      {working && <p role="status" className="bg-teal-50 p-2 text-sm text-teal-900">در حال پردازش مدل…</p>}
      {status === 'loading' && <p role="status" className="p-2 text-sm">در حال آماده‌سازی محیط طراحی…</p>}
      {status === 'error' && <p role="alert" className="p-2 text-sm text-red-700">ویرایشگر در دسترس نیست. پشتیبانی WebGL2 و شتاب گرافیکی مرورگر را بررسی کنید.</p>}
      {error && <button type="button" className="bg-amber-50 p-2 text-sm text-amber-900" onClick={() => setError('')}>{error} ×</button>}
      <iframe ref={frame} title="Building Design" src={'/building-design/index.html#' + scope}
        className="min-h-0 w-full flex-1 border-0" onLoad={() => {
          if (editor()) setStatus('ready');
          else if (!frame.current?.contentDocument?.querySelector('#app')) setStatus('error');
        }}/>
    </section>
  );
}
