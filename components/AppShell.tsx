'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  LayoutDashboard,
  FolderKanban,
  Users,
  Briefcase,
  ClipboardCheck,
  GanttChartSquare,
  MessageSquare,
  Mic,
  FileText,
  GitBranch,
  Bell,
  History,
  Menu,
  X,
  ChevronDown,
  ShieldCheck,
  RefreshCw,
  Boxes,
  ShoppingCart,
  Cuboid,
  ClockAlert,
  Activity,
  Settings,
} from 'lucide-react';
import { useJointwork } from './JointworkProvider';
import { toPersianDigits } from '@/lib/jalali';
import { PROJECT_ROLE_LABELS } from '@/lib/rbac';

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  matchPrefix?: string;
  badgeCount?: number;
}

function getBreadcrumbs(
  pathname: string,
  projects: Array<{ id: string; title: string }>
): Array<{ label: string; href?: string }> {
  const crumbs: Array<{ label: string; href?: string }> = [];
  if (pathname === '/') return [{ label: 'داشبورد مدیر پروژه' }];

  const parts = pathname.split('/').filter(Boolean);
  if (parts[0] === 'projects') {
    crumbs.push({ label: 'پروژه‌ها', href: '/projects' });
    if (parts[1] === 'new') {
      crumbs.push({ label: 'ایجاد پروژه جدید' });
    } else if (parts[1]) {
      const proj = projects.find((p) => p.id === parts[1]);
      crumbs.push({
        label: proj?.title || 'پروژه',
        href: `/projects/${parts[1]}`,
      });
      const sub = parts[2];
      if (sub === 'edit') crumbs.push({ label: 'ویرایش پروژه' });
      else if (sub === 'procurement') crumbs.push({ label: 'کنترل خرید و مصالح' });
      else if (sub === 'bim') crumbs.push({ label: 'نمایشگر BIM' });
      else if (sub === 'tasks') {
        crumbs.push({ label: 'فهرست کارهای پروژه', href: `/projects/${parts[1]}/tasks` });
        if (parts[3] === 'new') crumbs.push({ label: 'ثبت کار جدید' });
        else if (parts[3]) {
          crumbs.push({ label: 'جزئیات کار', href: `/projects/${parts[1]}/tasks/${parts[3]}` });
          if (parts[4] === 'delay') crumbs.push({ label: 'بررسی علت تأخیر' });
        }
      } else if (sub === 'gantt') crumbs.push({ label: 'نمودار گانت پروژه' });
      else if (sub === 'meetings') {
        crumbs.push({ label: 'فهرست جلسات و مکالمات', href: `/projects/${parts[1]}/meetings` });
        if (parts[3] === 'record') crumbs.push({ label: 'ضبط جلسه و بارگذاری فایل صوتی' });
        else if (parts[3]) crumbs.push({ label: 'متن و تحلیل صورت‌جلسه' });
      } else if (sub === 'reports') crumbs.push({ label: 'فهرست گزارش‌ها' });
      else if (sub === 'decisions') crumbs.push({ label: 'تصمیم‌ها و درخواست‌های تغییر' });
      else if (sub === 'files') crumbs.push({ label: 'فایل‌ها و مستندات پروژه' });
      else if (sub === 'audit') crumbs.push({ label: 'تاریخچهٔ تغییرات' });
    }
    return crumbs;
  }

  const map: Record<string, string> = {
    teams: 'مدیریت تیم‌ها و اعضا',
    workspace: 'کارتابل شخصی',
    approvals: 'کارتابل بررسی و تأیید',
    gantt: 'نمودار گانت پروژه',
    chat: 'چت داخلی',
    meetings: 'فهرست جلسات و مکالمات',
    reports: 'فهرست گزارش‌ها',
    decisions: 'تصمیم‌ها و درخواست‌های تغییر',
    notifications: 'اعلان‌ها',
    audit: 'تاریخچهٔ تغییرات',
    delay: 'بررسی علت تأخیر',
    activity: 'سوابق فعالیت کاربر',
    settings: 'تنظیمات حساب، ظاهر و هوش مصنوعی',
  };

  crumbs.push({ label: map[parts[0]] || parts[0], href: `/${parts[0]}` });
  if (parts[0] === 'teams' && parts[1] === 'users') crumbs.push({ label: 'افزودن و ویرایش کاربر' });
  if (parts[0] === 'teams' && parts[1] === 'skills') crumbs.push({ label: 'ارزیابی مهارت و سابقه امتیازها' });
  if (parts[0] === 'teams' && parts[1] === 'roles') crumbs.push({ label: 'نقش‌ها و دسترسی‌ها' });
  if (parts[0] === 'workspace' && parts[1] === 'gantt') crumbs.push({ label: 'نمودار گانت شخصی' });
  if (parts[0] === 'reports' && parts[1] === 'new') crumbs.push({ label: 'ثبت گزارش جدید' });
  else if (parts[0] === 'reports' && parts[1]) crumbs.push({ label: 'جزئیات گزارش' });

  return crumbs;
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() || '/';
  const { state, accounts, loading, error, refresh, switchAccount, toast } = useJointwork();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);

  const unreadCount = useMemo(
    () => state?.notifications.filter((n) => !n.read).length ?? 0,
    [state]
  );

  const pendingApprovalsCount = useMemo(() => {
    if (!state) return 0;
    const decs = state.decisions.filter((d) => d.status === 'pending_review').length;
    const reps = state.reports.filter((r) => r.status === 'pending_review').length;
    return decs + reps;
  }, [state]);

  const openDiscrepanciesCount = useMemo(
    () => state?.procurementDiscrepancies.filter((d) => d.status === 'open').length ?? 0,
    [state]
  );

  const activeProjectId = useMemo(() => {
    const m = pathname.match(/^\/projects\/([^/]+)/);
    if (m && m[1] !== 'new' && state?.projects.some((p) => p.id === m[1])) {
      return m[1];
    }
    return state?.projects[0]?.id || 'prj_aftab';
  }, [pathname, state?.projects]);

  const navItems: NavItem[] = [
    { href: '/', label: 'داشبورد', icon: LayoutDashboard },
    { href: '/projects', label: 'پروژه‌ها', icon: FolderKanban, matchPrefix: '/projects' },
    {
      href: `/projects/${activeProjectId}/procurement`,
      label: 'کنترل خرید و مصالح',
      icon: ShoppingCart,
      badgeCount: openDiscrepanciesCount,
    },
    {
      href: `/projects/${activeProjectId}/bim`,
      label: 'نمایشگر BIM',
      icon: Cuboid,
    },
    { href: '/teams', label: 'تیم‌ها و اعضا', icon: Users, matchPrefix: '/teams' },
    { href: '/workspace', label: 'کارتابل شخصی', icon: Briefcase, matchPrefix: '/workspace' },
    {
      href: '/approvals',
      label: 'بررسی و تأیید',
      icon: ClipboardCheck,
      matchPrefix: '/approvals',
      badgeCount: pendingApprovalsCount,
    },
    {
      href: `/projects/${activeProjectId}/gantt`,
      label: 'نمودار گانت',
      icon: GanttChartSquare,
      matchPrefix: '/gantt',
    },
    { href: '/delay', label: 'بررسی علت تأخیر', icon: ClockAlert, matchPrefix: '/delay' },
    { href: '/chat', label: 'چت داخلی', icon: MessageSquare, matchPrefix: '/chat' },
    {
      href: `/projects/${activeProjectId}/meetings`,
      label: 'جلسات و مکالمات',
      icon: Mic,
      matchPrefix: '/meetings',
    },
    { href: '/reports', label: 'گزارش‌ها', icon: FileText, matchPrefix: '/reports' },
    { href: '/decisions', label: 'تصمیم‌ها و تغییرات', icon: GitBranch, matchPrefix: '/decisions' },
    { href: '/audit', label: 'تاریخچهٔ تغییرات', icon: History, matchPrefix: '/audit' },
  ];

  const breadcrumbs = useMemo(
    () => getBreadcrumbs(pathname, state?.projects ?? []),
    [pathname, state?.projects]
  );

  const isNavActive = (item: NavItem) => {
    if (item.href === '/') return pathname === '/';
    if (item.href.includes('/procurement')) return pathname.includes('/procurement');
    if (item.href.includes('/bim')) return pathname.includes('/bim');
    if (item.href === '/delay') return pathname === '/delay' || pathname.endsWith('/delay');
    if (item.href.includes('/gantt')) return pathname.includes('/gantt');
    if (item.href.includes('/meetings')) return pathname.includes('/meetings');
    if (item.href === '/reports') return pathname.startsWith('/reports') || pathname.includes('/reports');
    if (item.href === '/decisions') return pathname.startsWith('/decisions') || pathname.includes('/decisions');
    if (item.href === '/audit') return pathname.startsWith('/audit') || pathname.includes('/audit');
    if (item.href === '/teams') return pathname === '/teams' || pathname === '/teams/users' || pathname === '/teams/skills';
    if (item.href === '/projects') {
      return (
        pathname === '/projects' ||
        (pathname.startsWith('/projects/') &&
          !pathname.includes('/procurement') &&
          !pathname.includes('/bim') &&
          !pathname.includes('/gantt') &&
          !pathname.includes('/meetings') &&
          !pathname.includes('/reports') &&
          !pathname.includes('/decisions') &&
          !pathname.includes('/audit') &&
          !pathname.endsWith('/delay'))
      );
    }
    return item.matchPrefix ? pathname.startsWith(item.matchPrefix) : pathname === item.href;
  };

  return (
    <div className="jw-shell-root min-h-screen flex bg-[#F2F6F8] text-[#0F2537]">
      {/* Desktop Right-Side Dark Navy Sidebar */}
      <aside
        aria-label="منوی اصلی"
        className="hidden lg:flex lg:flex-col w-[240px] shrink-0 bg-[#0F2537] text-slate-100 sticky top-0 h-screen select-none border-l border-[#19354B]"
      >
        <div className="h-16 px-5 flex items-center gap-2.5 border-b border-white/10">
          <div className="w-8 h-8 rounded-lg bg-[#0E7C7B]/20 border border-[#14B8A6]/40 flex items-center justify-center text-[#2DD4BF]">
            <Boxes className="w-5 h-5" />
          </div>
          <span className="text-lg font-bold tracking-tight text-white whitespace-nowrap" dir="ltr">
            Jointwork
          </span>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-0.5">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = isNavActive(item);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-[13px] font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#0E7C7B] text-white shadow-sm'
                    : 'text-slate-300 hover:bg-white/8 hover:text-white'
                }`}
              >
                <span className="flex items-center gap-2.5 truncate">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.badgeCount && item.badgeCount > 0 ? (
                  <span
                    className={`text-[11px] font-semibold tabular-nums px-1.5 py-0.5 rounded ${
                      active ? 'bg-white/20 text-white' : 'bg-[#0E7C7B]/30 text-[#5EEAD4]'
                    }`}
                  >
                    {toPersianDigits(item.badgeCount)}
                  </span>
                ) : null}
              </Link>
            );
          })}
        </nav>

        <div className="p-3 border-t border-white/10 space-y-1">
          <Link
            href="/activity"
            className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors ${
              pathname === '/activity'
                ? 'bg-[#0E7C7B] text-white'
                : 'text-slate-300 hover:bg-white/8 hover:text-white'
            }`}
          >
            <Activity className="w-4 h-4 shrink-0" />
            <span>سوابق فعالیت کاربر</span>
          </Link>
          <Link
            href="/teams/roles"
            className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors ${
              pathname === '/teams/roles'
                ? 'bg-[#0E7C7B] text-white'
                : 'text-slate-300 hover:bg-white/8 hover:text-white'
            }`}
          >
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span>نقش‌ها و دسترسی‌ها</span>
          </Link>
          <Link
            href="/notifications"
            className={`flex items-center justify-between gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors ${
              pathname === '/notifications'
                ? 'bg-[#0E7C7B] text-white'
                : 'text-slate-300 hover:bg-white/8 hover:text-white'
            }`}
          >
            <span className="flex items-center gap-2.5">
              <Bell className="w-4 h-4 shrink-0" />
              <span>اعلان‌ها</span>
            </span>
            {unreadCount > 0 && (
              <span className="text-[11px] font-semibold tabular-nums bg-rose-500/90 text-white px-1.5 py-0.5 rounded">
                {toPersianDigits(unreadCount)}
              </span>
            )}
          </Link>
          <Link
            href="/settings"
            className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors ${
              pathname === '/settings'
                ? 'bg-[#0E7C7B] text-white'
                : 'text-slate-300 hover:bg-white/8 hover:text-white'
            }`}
          >
            <Settings className="w-4 h-4 shrink-0" />
            <span>تنظیمات و ظاهر</span>
          </Link>
        </div>
      </aside>

      {/* Mobile Drawer Sidebar */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="jw-mobile-sidebar w-[260px] bg-[#0F2537] text-slate-100 h-full flex flex-col shadow-xl">
            <div className="h-14 px-4 flex items-center justify-between border-b border-white/10">
              <div className="flex items-center gap-2">
                <Boxes className="w-5 h-5 text-[#2DD4BF]" />
                <span className="text-base font-bold text-white" dir="ltr">
                  Jointwork
                </span>
              </div>
              <button
                type="button"
                aria-label="بستن منو"
                onClick={() => setMobileMenuOpen(false)}
                className="p-2 rounded-lg text-slate-300 hover:bg-white/10"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto p-3 space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = isNavActive(item);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileMenuOpen(false)}
                    className={`flex items-center justify-between px-3 py-2 rounded-lg text-sm font-medium ${
                      active ? 'bg-[#0E7C7B] text-white' : 'text-slate-300 hover:bg-white/10'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className="w-4 h-4" />
                      <span>{item.label}</span>
                    </span>
                    {item.badgeCount ? (
                      <span className="text-xs tabular-nums">{toPersianDigits(item.badgeCount)}</span>
                    ) : null}
                  </Link>
                );
              })}
              <Link
                href="/activity"
                onClick={() => setMobileMenuOpen(false)}
                className="flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium text-slate-300 hover:bg-white/10"
              >
                <Activity className="w-4 h-4" />
                <span>سوابق فعالیت کاربر</span>
              </Link>
              <Link
                href="/teams/roles"
                onClick={() => setMobileMenuOpen(false)}
                className="flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium text-slate-300 hover:bg-white/10"
              >
                <ShieldCheck className="w-4 h-4" />
                <span>نقش‌ها و دسترسی‌ها</span>
              </Link>
              <Link
                href="/notifications"
                onClick={() => setMobileMenuOpen(false)}
                className="flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium text-slate-300 hover:bg-white/10"
              >
                <Bell className="w-4 h-4" />
                <span>اعلان‌ها ({toPersianDigits(unreadCount)})</span>
              </Link>
              <Link
                href="/settings"
                onClick={() => setMobileMenuOpen(false)}
                className="flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium text-slate-300 hover:bg-white/10"
              >
                <Settings className="w-4 h-4" />
                <span>تنظیمات و ظاهر</span>
              </Link>
            </nav>
          </div>
          <button
            type="button"
            aria-label="بستن پس‌زمینه منو"
            onClick={() => setMobileMenuOpen(false)}
            className="flex-1 bg-slate-900/50"
          />
        </div>
      )}

      {/* Main Workspace Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar */}
        <header className="h-14 lg:h-16 bg-white border-b border-slate-200/90 px-4 lg:px-7 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="باز کردن منو"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-lg text-slate-600 hover:bg-slate-100"
            >
              <Menu className="w-5 h-5" />
            </button>

            <nav aria-label="مسیر صفحه" className="flex items-center gap-1.5 text-xs sm:text-sm text-slate-500 truncate">
              {breadcrumbs.map((crumb, idx) => (
                <React.Fragment key={`${crumb.label}-${idx}`}>
                  {idx > 0 && <span className="text-slate-300">/</span>}
                  {crumb.href && idx < breadcrumbs.length - 1 ? (
                    <Link
                      href={crumb.href}
                      className="hover:text-[#0E7C7B] transition-colors whitespace-nowrap"
                    >
                      {crumb.label}
                    </Link>
                  ) : (
                    <span className="font-semibold text-[#0F2537] truncate">
                      {crumb.label}
                    </span>
                  )}
                </React.Fragment>
              ))}
            </nav>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <Link
              href="/settings"
              aria-label="تنظیمات حساب، سبک ظاهر و هوش مصنوعی لوکال"
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors ${
                pathname === '/settings'
                  ? 'bg-[#0E7C7B] text-white border-[#0E7C7B]'
                  : 'border-slate-200 text-slate-700 hover:bg-slate-100 hover:text-[#0F2537]'
              }`}
            >
              <Settings className="w-4 h-4" />
              <span>تنظیمات</span>
            </Link>

            <Link
              href="/notifications"
              aria-label={`اعلان‌ها (${toPersianDigits(unreadCount)} خوانده‌نشده)`}
              className="relative p-2 rounded-lg text-slate-600 hover:bg-slate-100 hover:text-[#0F2537] transition-colors"
            >
              <Bell className="w-5 h-5" />
              {unreadCount > 0 && (
                <span className="absolute -top-0.5 -left-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                  {toPersianDigits(unreadCount)}
                </span>
              )}
            </Link>

            {state?.currentUser && (
              <div className="relative">
                <button
                  type="button"
                  aria-label="تغییر حساب کاربری"
                  aria-expanded={accountMenuOpen}
                  onClick={() => setAccountMenuOpen((v) => !v)}
                  className="flex items-center gap-2.5 py-1.5 px-2.5 rounded-lg border border-slate-200 hover:bg-slate-50 transition-colors"
                >
                  <div
                    className="w-8 h-8 rounded-full text-white text-xs font-bold flex items-center justify-center shrink-0"
                    style={{ backgroundColor: state.currentUser.avatarColor }}
                  >
                    {state.currentUser.avatarInitials}
                  </div>
                  <div className="hidden sm:block text-right leading-tight">
                    <div className="text-xs font-semibold text-[#0F2537] whitespace-nowrap">
                      {state.currentUser.fullName}
                    </div>
                    <div className="text-[11px] text-slate-500 whitespace-nowrap">
                      {state.currentUser.jobTitle}
                    </div>
                  </div>
                  <ChevronDown className="w-4 h-4 text-slate-400" />
                </button>

                {accountMenuOpen && (
                  <div className="absolute left-0 mt-2 w-72 bg-white rounded-xl border border-slate-200 shadow-lg p-2 z-50">
                    <div className="px-2.5 py-2 border-b border-slate-100">
                      <div className="text-xs font-semibold text-[#0F2537]">تغییر حساب کاربری (آزمون نقش‌ها)</div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        دسترسی پروژه‌ها و عملیات سمت سرور بر اساس نقش هر کاربر اعمال می‌شود.
                      </div>
                    </div>
                    <div className="py-1 space-y-0.5">
                      {accounts.map((acc) => {
                        const isCurrent = acc.id === state.currentUser.id;
                        const aftabRole = state.memberships.find(
                          (m) => m.projectId === 'prj_aftab' && m.userId === acc.id
                        )?.projectRole;
                        return (
                          <button
                            key={acc.id}
                            type="button"
                            onClick={() => {
                              setAccountMenuOpen(false);
                              if (!isCurrent) void switchAccount(acc.id);
                            }}
                            className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-right transition-colors ${
                              isCurrent
                                ? 'bg-[#E6F6F3] text-[#0D7A72]'
                                : 'hover:bg-slate-50 text-slate-700'
                            }`}
                          >
                            <span
                              className="w-7 h-7 rounded-full text-white text-[11px] font-bold flex items-center justify-center shrink-0"
                              style={{ backgroundColor: acc.avatarColor }}
                            >
                              {acc.avatarInitials}
                            </span>
                            <span className="flex-1 min-w-0">
                              <span className="block text-xs font-semibold truncate">{acc.fullName}</span>
                              <span className="block text-[11px] text-slate-500 truncate">
                                {acc.jobTitle}
                                {aftabRole ? ` · ${PROJECT_ROLE_LABELS[aftabRole]}` : ''}
                              </span>
                            </span>
                            {isCurrent && (
                              <span className="text-[11px] font-semibold">فعال</span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                    <div className="pt-1 mt-1 border-t border-slate-100">
                      <Link
                        href="/settings"
                        onClick={() => setAccountMenuOpen(false)}
                        className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs font-semibold text-[#0E7C7B] hover:bg-[#E6F6F3] transition-colors"
                      >
                        <Settings className="w-4 h-4" />
                        <span>تنظیمات حساب، سبک UI و اندازه فونت</span>
                      </Link>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </header>

        {/* Global Toast */}
        {toast && (
          <div
            role="status"
            className={`fixed bottom-5 left-5 z-50 px-4 py-3 rounded-xl shadow-lg border text-sm font-medium max-w-md ${
              toast.tone === 'error'
                ? 'bg-rose-50 border-rose-200 text-rose-800'
                : toast.tone === 'info'
                  ? 'bg-sky-50 border-sky-200 text-sky-900'
                  : 'bg-[#E6F6F3] border-[#99DDD6] text-[#0B5D56]'
            }`}
          >
            {toast.message}
          </div>
        )}

        {/* Main Viewport */}
        <main className="flex-1 p-4 sm:p-6 lg:p-7 max-w-[1440px] w-full mx-auto">
          {loading && !state ? (
            <div className="space-y-4 animate-pulse">
              <div className="h-8 w-56 bg-slate-200 rounded-lg" />
              <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                {[1, 2, 3, 4].map((i) => (
                  <div key={i} className="h-24 bg-white border border-slate-200 rounded-xl" />
                ))}
              </div>
              <div className="h-72 bg-white border border-slate-200 rounded-xl" />
            </div>
          ) : error && !state ? (
            <div className="bg-white border border-rose-200 rounded-xl p-6 text-center space-y-3 max-w-lg mx-auto mt-10">
              <p className="text-sm font-semibold text-rose-700">{error}</p>
              <button
                type="button"
                onClick={() => void refresh()}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0E7C7B] text-white text-sm font-medium hover:bg-[#0A6261]"
              >
                <RefreshCw className="w-4 h-4" />
                <span>تلاش مجدد</span>
              </button>
            </div>
          ) : (
            children
          )}
        </main>
      </div>
    </div>
  );
}
