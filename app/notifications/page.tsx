'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Bell, CheckCheck, ExternalLink } from 'lucide-react';
import { useJointwork } from '@/components/JointworkProvider';
import { EmptyState, ErrorBanner, PageHeader } from '@/components/ui/JointworkPrimitives';
import { formatJalaliDateTime, toPersianDigits } from '@/lib/jalali';

export default function NotificationsPage() {
  const { state, getProject, apiFetch, refreshNotifications, showToast } = useJointwork();
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void refreshNotifications();
      }
    }, 15000);
    return () => window.clearInterval(timer);
  }, [refreshNotifications]);

  const items = useMemo(() => {
    if (!state) return [];
    return state.notifications.filter((n) => (filter === 'unread' ? !n.read : true));
  }, [state, filter]);

  if (!state) return null;

  const unreadCount = state.notifications.filter((n) => !n.read).length;

  const markRead = async (id?: string, markAll = false) => {
    setBusyId(markAll ? 'all' : id || 'one');
    setError(null);
    try {
      const res = await apiFetch('/api/notifications', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(markAll ? { markAllRead: true } : { id }),
      });
      if (!res.ok) {
        const errJson = (await res.json().catch(() => ({}))) as { error?: string };
        const msg = errJson.error || 'خطا در به‌روزرسانی وضعیت اعلان';
        setError(msg);
        showToast(msg, 'error');
        return;
      }
      await refreshNotifications();
      if (markAll) showToast('همه اعلان‌ها به‌عنوان خوانده‌شده علامت‌گذاری شدند.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'خطای ارتباط با سرور در به‌روزرسانی اعلان';
      setError(msg);
      showToast(msg, 'error');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <PageHeader
        title="اعلان‌ها"
        subtitle={`تخصیص کارهای جدید، موعدهای نزدیک و عقب‌افتاده، تغییرات زمان‌بندی، درخواست‌های اصلاح و نتایج تأیید (${toPersianDigits(unreadCount)} خوانده‌نشده)`}
        actions={
          unreadCount > 0 ? (
            <button
              type="button"
              disabled={busyId !== null}
              onClick={() => void markRead(undefined, true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-200 bg-white text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <CheckCheck className="w-4 h-4 text-[#0E7C7B]" />
              <span>علامت‌گذاری همه به‌عنوان خوانده‌شده</span>
            </button>
          ) : null
        }
      />

      {error && <ErrorBanner message={error} />}

      <div className="inline-flex p-1 bg-slate-200/70 rounded-lg gap-1">
        <button
          type="button"
          onClick={() => setFilter('all')}
          className={`px-3.5 py-1.5 rounded-md text-xs font-semibold ${
            filter === 'all' ? 'bg-white text-[#0F2537] shadow-xs' : 'text-slate-600'
          }`}
        >
          همه اعلان‌ها ({toPersianDigits(state.notifications.length)})
        </button>
        <button
          type="button"
          onClick={() => setFilter('unread')}
          className={`px-3.5 py-1.5 rounded-md text-xs font-semibold ${
            filter === 'unread' ? 'bg-white text-[#0F2537] shadow-xs' : 'text-slate-600'
          }`}
        >
          خوانده‌نشده ({toPersianDigits(unreadCount)})
        </button>
      </div>

      {items.length === 0 ? (
        <EmptyState
          title="اعلانی وجود ندارد"
          description="تمامی اعلان‌های شما بررسی شده‌اند."
        />
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100 overflow-hidden">
          {items.map((n) => {
            const proj = getProject(n.projectId);
            return (
              <div
                key={n.id}
                className={`p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                  n.read ? 'bg-white' : 'bg-[#F0FAF8]/70'
                }`}
              >
                <div className="flex items-start gap-3 min-w-0">
                  <div
                    className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
                      n.category === 'schedule'
                        ? 'bg-rose-50 text-rose-600'
                        : n.category === 'procurement' || n.category === 'approval'
                          ? 'bg-amber-50 text-amber-700'
                          : 'bg-[#E6F6F3] text-[#0D7A72]'
                    }`}
                  >
                    <Bell className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-sm font-bold text-[#0F2537]">{n.title}</h3>
                      {!n.read && (
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#0E7C7B] text-white">
                          جدید
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-600 mt-1 leading-relaxed">{n.body}</p>
                    <div className="text-[11px] text-slate-400 mt-1.5 flex items-center gap-2">
                      {proj && <span>{proj.title}</span>}
                      <span>·</span>
                      <span className="tabular-nums">{formatJalaliDateTime(n.createdAt)}</span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {!n.read && (
                    <button
                      type="button"
                      disabled={busyId !== null}
                      onClick={() => void markRead(n.id)}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-600 hover:bg-slate-50 disabled:opacity-50"
                    >
                      خواندم
                    </button>
                  )}
                  <Link
                    href={n.linkHref}
                    onClick={() => {
                      if (!n.read) void markRead(n.id);
                    }}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#0E7C7B] text-white text-xs font-semibold hover:bg-[#0A6261] whitespace-nowrap"
                  >
                    <span>مشاهده</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
