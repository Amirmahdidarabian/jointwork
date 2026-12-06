'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Activity,
  WifiOff,
  Server,
  Globe,
  UserCheck,
  ClockAlert,
  ShieldCheck,
} from 'lucide-react';
import { useJointwork } from '@/components/JointworkProvider';
import {
  EmptyState,
  ErrorBanner,
  PageHeader,
} from '@/components/ui/JointworkPrimitives';
import { formatJalaliShort, toPersianDigits } from '@/lib/jalali';
import type { ActivitySource } from '@/lib/types';

const SOURCE_META: Record<
  ActivitySource,
  { label: string; className: string; icon: React.ComponentType<{ className?: string }> }
> = {
  server_observed: {
    label: 'مشاهده‌شده توسط سرور',
    className: 'bg-[#E6F6F3] text-[#0D7A72]',
    icon: Server,
  },
  browser_observed: {
    label: 'مشاهده‌شده در مرورگر',
    className: 'bg-sky-50 text-sky-800',
    icon: Globe,
  },
  user_reported: {
    label: 'گزارش‌شده توسط کاربر',
    className: 'bg-amber-100 text-amber-900',
    icon: UserCheck,
  },
};

export default function UserActivityHistoryPage() {
  const { state, getUser, getProject, can, apiFetch, refresh, showToast } = useJointwork();
  const [userFilter, setUserFilter] = useState('all');
  const [projectFilter, setProjectFilter] = useState('all');
  const [sourceFilter, setSourceFilter] = useState('all');

  // Report unverified outage form
  const [outageProjectId, setOutageProjectId] = useState('prj_aftab');
  const [outageLabel, setOutageLabel] = useState('گزارش قطعی اینترنت کارگاه / منزل');
  const [outageDetail, setOutageDetail] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const filteredEvents = useMemo(() => {
    if (!state) return [];
    return state.activityEvents.filter((ev) => {
      if (userFilter !== 'all' && ev.userId !== userFilter) return false;
      if (projectFilter !== 'all' && ev.projectId !== projectFilter) return false;
      if (sourceFilter !== 'all' && ev.source !== sourceFilter) return false;
      return true;
    });
  }, [state, userFilter, projectFilter, sourceFilter]);

  if (!state) return null;

  const canViewAll = state.projects.some((p) => can(p.id, 'view_activity_logs'));

  const handleReportOutage = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const res = await apiFetch('/api/activity', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: outageProjectId,
          category: 'outage_report',
          source: 'user_reported',
          actionLabel: outageLabel,
          detail:
            outageDetail.trim() ||
            'گزارش قطعی شبکه ثبت‌شده توسط کاربر (وضعیت تأیید سیستمی: نامشخص).',
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'خطا در ثبت گزارش اختلال');
      setOutageDetail('');
      await refresh();
      showToast('گزارش اختلال با برچسب «گزارش‌شده توسط کاربر» و وضعیت تأیید «نامشخص» ثبت شد.');
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'خطای ثبت رویداد');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="سوابق فعالیت کاربر"
        subtitle="ثبت شفاف رویدادهای احراز هویت، ارسال‌ها، بارگذاری‌ها، خطاها و تغییر وضعیت اتصال با تفکیک دقیق منبع مشاهده"
        actions={
          <Link
            href="/delay"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0E7C7B] text-white text-xs font-semibold hover:bg-[#0A6261]"
          >
            <ClockAlert className="w-4 h-4" />
            <span>بررسی علت تأخیر</span>
          </Link>
        }
      />

      {!canViewAll && (
        <div className="mb-4 rounded-xl bg-sky-50 border border-sky-200 px-4 py-3 text-xs text-sky-900 flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 shrink-0" />
          <span>
            بر اساس سطح دسترسی نقش شما، صرفاً سوابق فعالیت شخصی خودتان نمایش داده می‌شود. مشاهده سوابق سایر اعضای پروژه مخصوص بررسی‌کنندگان مجاز است.
          </span>
        </div>
      )}

      {err && (
        <div className="mb-4">
          <ErrorBanner message={err} />
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Right: Filters & Activity Feed */}
        <div className="lg:col-span-8 space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap gap-3">
            <select
              value={projectFilter}
              onChange={(e) => setProjectFilter(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
            >
              <option value="all">همه پروژه‌های قابل دسترسی</option>
              {state.projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
            </select>

            {canViewAll && (
              <select
                value={userFilter}
                onChange={(e) => setUserFilter(e.target.value)}
                className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
              >
                <option value="all">همه کاربران</option>
                {state.users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.fullName}
                  </option>
                ))}
              </select>
            )}

            <select
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
            >
              <option value="all">همه منابع ثبت</option>
              <option value="server_observed">مشاهده‌شده توسط سرور</option>
              <option value="browser_observed">مشاهده‌شده در مرورگر</option>
              <option value="user_reported">گزارش‌شده توسط کاربر</option>
            </select>

            <span className="mr-auto text-xs text-slate-500 self-center tabular-nums">
              {toPersianDigits(filteredEvents.length)} رویداد ثبت‌شده
            </span>
          </div>

          {filteredEvents.length === 0 ? (
            <EmptyState title="رویدادی با فیلتر انتخابی یافت نشد" />
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
              {filteredEvents.map((ev) => {
                const sMeta = SOURCE_META[ev.source];
                const Icon = sMeta.icon;
                const user = getUser(ev.userId);
                const proj = getProject(ev.projectId);
                return (
                  <div key={ev.id} className="p-4 hover:bg-slate-50/70 transition-colors space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Activity className="w-4 h-4 text-[#0E7C7B] shrink-0" />
                        <span className="text-sm font-bold text-[#0F2537]">{ev.actionLabel}</span>
                      </div>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold ${sMeta.className}`}
                        >
                          <Icon className="w-3 h-3" />
                          {sMeta.label}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                            ev.outcome === 'success'
                              ? 'bg-emerald-50 text-emerald-800'
                              : ev.outcome === 'failed'
                                ? 'bg-rose-50 text-rose-700'
                                : 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          {ev.outcome === 'success'
                            ? 'موفق'
                            : ev.outcome === 'failed'
                              ? 'ناموفق'
                              : 'نامشخص'}
                        </span>
                      </div>
                    </div>

                    <p className="text-xs text-slate-600">{ev.detail}</p>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 pt-0.5">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-slate-700">{user?.fullName || 'کاربر'}</span>
                        {proj && <span>· {proj.title}</span>}
                        {ev.verificationStatus === 'unknown' && (
                          <span className="text-amber-800 font-semibold">· تأیید قطعی: نامشخص</span>
                        )}
                      </div>
                      <span className="tabular-nums">{formatJalaliShort(ev.createdAt)}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Left: User-Reported Outage Form & Privacy Notice */}
        <div className="lg:col-span-4 space-y-4">
          <form
            onSubmit={handleReportOutage}
            className="bg-white border border-slate-200 rounded-xl p-5 space-y-3.5"
          >
            <h2 className="text-sm font-bold text-[#0F2537] flex items-center gap-2">
              <WifiOff className="w-4 h-4 text-amber-600" />
              <span>ثبت گزارش اختلال اتصال توسط کاربر</span>
            </h2>
            <p className="text-xs text-slate-500 leading-relaxed">
              اگر هنگام کار با سامانه دچار قطعی اینترنت خارج از مشاهده سرور شدید، گزارش آن را ثبت کنید. این رکورد با برچسب «گزارش‌شده توسط کاربر» و وضعیت تأیید «نامشخص» در پرونده بررسی تأخیر ذخیره می‌شود.
            </p>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">پروژه مرتبط</label>
              <select
                value={outageProjectId}
                onChange={(e) => setOutageProjectId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
              >
                {state.projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">عنوان گزارش</label>
              <input
                required
                value={outageLabel}
                onChange={(e) => setOutageLabel(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">توضیح زمان و شرایط اختلال</label>
              <textarea
                rows={3}
                value={outageDetail}
                onChange={(e) => setOutageDetail(e.target.value)}
                placeholder="مثلاً: قطعی اینترنت کارگاه از ساعت ۰۸:۳۰ تا ۰۹:۱۵ هنگام ارسال فایل نقشه‌برداری..."
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="w-full py-2.5 rounded-lg bg-[#0E7C7B] text-white text-xs font-bold hover:bg-[#0A6261]"
            >
              ثبت گزارش اختلال (وضعیت: نامشخص)
            </button>
          </form>

          <div className="bg-white border border-slate-200 rounded-xl p-4 text-xs text-slate-600 space-y-1.5">
            <div className="font-bold text-[#0F2537]">اصول حریم خصوصی و دقت شواهد</div>
            <p>• گذرواژه، توکن احراز هویت و محتوای محرمانه هرگز در این گزارش‌ها ذخیره نمی‌شوند.</p>
            <p>• رویدادهای مشاهده‌شده توسط سرور و مرورگر از اظهارات کاربر تفکیک شده‌اند.</p>
          </div>
        </div>
      </div>
    </div>
  );
}
