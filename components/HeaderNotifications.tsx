'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Bell, ChevronLeft } from 'lucide-react';
import { useJointwork } from './JointworkProvider';
import { formatJalaliDateTime, toPersianDigits } from '@/lib/jalali';

const PREVIEW_COUNT = 5;

export function HeaderNotifications() {
  const { state, getProject, apiFetch, refreshNotifications, showToast } = useJointwork();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const wrapper = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const notifications = state?.notifications;
  const unreadCount = notifications?.filter(item => !item.read).length ?? 0;
  const recent = useMemo(() => [...(notifications ?? [])]
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .slice(0, PREVIEW_COUNT), [notifications]);

  useEffect(() => setOpen(false), [pathname]);

  useEffect(() => {
    if (!open) return;
    void refreshNotifications();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refreshNotifications();
    }, 15000);
    function closeOutside(event: Event) {
      if (!wrapper.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setOpen(false);
        trigger.current?.focus();
      }
    }
    document.addEventListener('pointerdown', closeOutside);
    document.addEventListener('focusin', closeOutside);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('pointerdown', closeOutside);
      document.removeEventListener('focusin', closeOutside);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, refreshNotifications]);

  async function markRead(id: string) {
    try {
      const response = await apiFetch('/api/notifications', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      });
      if (!response.ok) {
        const error = await response.json().catch(() => ({})) as { error?: string };
        throw new Error(error.error || 'خطا در به‌روزرسانی وضعیت اعلان');
      }
      await refreshNotifications();
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'خطا در به‌روزرسانی وضعیت اعلان', 'error');
    }
  }

  return (
    <div ref={wrapper} className="relative shrink-0">
      <button ref={trigger} type="button" title="اعلان‌ها" aria-label={`اعلان‌ها (${toPersianDigits(unreadCount)} خوانده‌نشده)`}
        aria-expanded={open} aria-controls="header-notifications" onClick={() => setOpen(value => !value)}
        className={`relative inline-flex size-9 lg:size-8 items-center justify-center rounded-lg transition-colors ${open ? 'bg-slate-100 text-[#0E7C7B]' : 'text-slate-500 hover:bg-slate-50 hover:text-[#0F2537]'}`}>
        <Bell className="size-4" aria-hidden="true" />
        {unreadCount > 0 && <span className="absolute top-0 left-0 min-w-[15px] h-[15px] px-0.5 rounded-full bg-rose-600 text-white text-[9px] font-bold flex items-center justify-center tabular-nums">
          {toPersianDigits(unreadCount > 99 ? '99+' : unreadCount)}
        </span>}
      </button>

      {open && <div id="header-notifications" role="region" aria-label="آخرین اعلان‌ها"
        className="fixed top-[calc(3rem+0.5rem)] left-1/2 z-50 w-[min(22rem,calc(100vw-1rem))] -translate-x-1/2 rounded-xl border border-slate-200 bg-white shadow-lg sm:absolute sm:top-full sm:left-0 sm:mt-1.5 sm:translate-x-0">
        <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-3 py-2.5">
          <h2 className="text-sm font-bold text-[#0F2537]">اعلان‌ها</h2>
          <span className="text-[0.75rem] text-slate-500">{toPersianDigits(unreadCount)} خوانده‌نشده</span>
        </div>

        <div className="max-h-[min(55dvh,22rem)] overflow-y-auto divide-y divide-slate-100">
          {recent.length === 0 ? <div className="flex flex-col items-center gap-2 px-4 py-8 text-slate-500">
            <Bell className="size-6 text-slate-400" aria-hidden="true" />
            <p className="text-xs">هنوز اعلانی ندارید.</p>
          </div> : recent.map(item => {
            const project = getProject(item.projectId)?.title || state?.portalProjects?.find(p => p.id === item.projectId)?.title;
            return <Link key={item.id} href={item.linkHref} onClick={() => {
              setOpen(false);
              if (!item.read) void markRead(item.id);
            }} className={`flex items-start gap-2 px-3 py-2.5 transition-colors hover:bg-slate-100 ${item.read ? '' : 'bg-slate-50'}`}>
              <span className="mt-1.5 size-2 shrink-0" aria-hidden="true">
                {!item.read && <span className="block size-2 rounded-full bg-[#0E7C7B]" />}
              </span>
              <div className="min-w-0 flex-1">
                {!item.read && <span className="sr-only">خوانده‌نشده. </span>}
                <p className={`truncate text-xs text-[#0F2537] ${item.read ? 'font-normal' : 'font-semibold'}`} title={item.title}>{item.title}</p>
                <p className="mt-0.5 line-clamp-2 text-[0.78rem] leading-relaxed text-slate-600">{item.body}</p>
                <p className="mt-1 truncate text-[0.7rem] text-slate-500 tabular-nums">{project && `${project} · `}{formatJalaliDateTime(item.createdAt)}</p>
              </div>
              <ChevronLeft className="mt-1 size-3.5 shrink-0 text-slate-400" aria-hidden="true" />
            </Link>;
          })}
        </div>

        <div className="border-t border-slate-200 p-2">
          <Link href="/notifications" onClick={() => setOpen(false)}
            className="flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold text-[#0E7C7B] hover:bg-slate-50">
            مشاهده همه اعلان‌ها <ChevronLeft className="size-3.5" aria-hidden="true" />
          </Link>
        </div>
      </div>}
    </div>
  );
}
