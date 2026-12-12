'use client';
import { reviewQueue, projectDestination } from '@/lib/workflow';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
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
  Search,
  CornerDownLeft,
  Compass,
  UserCheck,
  LogOut,
} from 'lucide-react';
import { useJointwork, useJointworkToast } from './JointworkProvider';
import { AuthScreen } from './AuthScreen';
import { ProjectSetupTour } from './ProjectSetupTour';
import { toPersianDigits } from '@/lib/jalali';

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  matchPrefix?: string;
  badgeCount?: number;
}

interface NavGroup {
  id: string;
  title: string;
  items: NavItem[];
}

/**
 * Isolated toast renderer so toast state changes never trigger re-renders of AppShell or page content.
 */
function GlobalToastBanner() {
  const toast = useJointworkToast();
  if (!toast) return null;
  return (
    <div
      role="status"
      className={`fixed bottom-5 right-5 lg:right-[268px] z-50 px-4 py-3 rounded-xl shadow-lg border text-sm font-medium max-w-md ${
        toast.tone === 'error'
          ? 'bg-rose-50 border-rose-200 text-rose-800'
          : toast.tone === 'info'
            ? 'bg-sky-50 border-sky-200 text-sky-900'
            : 'bg-[#E6F6F3] border-[#99DDD6] text-[#0B5D56]'
      }`}
    >
      {toast.message}
    </div>
  );
}

function getBreadcrumbs(
  pathname: string,
  projects: Array<{ id: string; title: string }>
): Array<{ label: string; href?: string }> {
  const crumbs: Array<{ label: string; href?: string }> = [];
  if (pathname === '/') return [{ label: 'امروز' }];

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
      else if (sub === 'team') crumbs.push({ label: 'تیم و اعضای پروژه' });
      else if (sub === 'procurement') crumbs.push({ label: 'کنترل خرید و مصالح' });
      else if (sub === 'bim') crumbs.push({ label: 'نمایشگر BIM' });
      else if (sub === 'tasks') {
        crumbs.push({ label: 'فهرست کارها و فازها', href: `/projects/${parts[1]}/tasks` });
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
  const params = useSearchParams();
  const router = useRouter();
  const { state, can, authStatus, loading, error, refresh, logout } = useJointwork();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [quickJumpOpen, setQuickJumpOpen] = useState(false);
  const [quickQuery, setQuickQuery] = useState('');
  const [tourOpen, setTourOpen] = useState(false);
  const handleOpenTour = useCallback(() => setTourOpen(true), []);
  const handleCloseTour = useCallback(() => setTourOpen(false), []);

  const mobileMenuTriggerRef = useRef<HTMLButtonElement | null>(null);
  const mobileDrawerRef = useRef<HTMLDivElement | null>(null);
  const mobileCloseBtnRef = useRef<HTMLButtonElement | null>(null);
  const wasMobileMenuOpenRef = useRef(false);

  const closeMobileMenu = useCallback(() => {
    setMobileMenuOpen(false);
  }, []);

  // Ctrl+K / Cmd+K global ERP command jump + Escape handling for overlays
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setQuickJumpOpen((v) => !v);
      } else if (e.key === 'Escape') {
        setQuickJumpOpen(false);
        setAccountMenuOpen(false);
        if (mobileMenuOpen) {
          setMobileMenuOpen(false);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileMenuOpen]);

  // Focus trap inside mobile navigation drawer + restore focus to trigger on close
  useEffect(() => {
    if (!mobileMenuOpen) {
      if (wasMobileMenuOpenRef.current) {
        wasMobileMenuOpenRef.current = false;
        mobileMenuTriggerRef.current?.focus();
      }
      return;
    }
    wasMobileMenuOpenRef.current = true;
    mobileCloseBtnRef.current?.focus();
    const drawer = mobileDrawerRef.current;
    if (!drawer) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return;
      const focusables = Array.from(
        drawer.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      );
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    drawer.addEventListener('keydown', onKeyDown);
    return () => drawer.removeEventListener('keydown', onKeyDown);
  }, [mobileMenuOpen]);

  const unreadCount = useMemo(
    () => state?.notifications.filter((n) => !n.read).length ?? 0,
    [state]
  );

  const urlId = pathname.match(/^\/projects\/([^/]+)/)?.[1] || params.get('projectId') ||
    state?.reports.find(r => r.id === pathname.split('/')[2] && pathname.startsWith('/reports/'))?.projectId;
  const activeProjectId = state?.projects.find(p => p.id === urlId)?.id || '';
  const isInsideProject = !!activeProjectId;
  const pendingApprovalsCount = state ? reviewQueue(state, activeProjectId).count : 0;

  const openDiscrepanciesCount = useMemo(
    () =>
      state?.procurementDiscrepancies.filter(
        (d) => d.status === 'open' && d.projectId === activeProjectId
      ).length ?? 0,
    [state, activeProjectId]
  );

  const projectHref = useCallback(
    (subPath: string, fallback = '/projects') =>
      activeProjectId ? `/projects/${activeProjectId}${subPath}` : fallback,
    [activeProjectId]
  );

  const navGroups: NavGroup[] = useMemo(
    () => [
      {
        id: 'executive',
        title: 'میزکار اجرایی',
        items: [
          { href: activeProjectId ? '/?projectId='+activeProjectId : '/', label: 'امروز', icon: LayoutDashboard },
          { href: '/workspace', label: 'کارتابل شخصی', icon: Briefcase, matchPrefix: '/workspace' },
          { href: '/research/evaluation', label: 'ارزیابی پژوهش', icon: ClipboardCheck, matchPrefix: '/research/evaluation' },
          {
            href: isInsideProject && activeProjectId ? `/approvals?projectId=${activeProjectId}` : '/approvals',
            label: 'بررسی و تأیید',
            icon: ClipboardCheck,
            matchPrefix: '/approvals',
            badgeCount: pendingApprovalsCount,
          },
        ],
      },
      {
        id: 'engineering',
        title: 'مهندسی و زمان‌بندی',
        items: [
          { href: '/projects', label: 'پروژه‌ها', icon: FolderKanban, matchPrefix: '/projects' },
          {
            href: projectHref('/gantt'),
            label: 'نمودار گانت',
            icon: GanttChartSquare,
            matchPrefix: '/gantt',
          },
          {
            href: projectHref('/bim'),
            label: 'نمایشگر BIM',
            icon: Cuboid,
          },
          { href: '/delay', label: 'بررسی علت تأخیر', icon: ClockAlert, matchPrefix: '/delay' },
        ],
      },
      {
        id: 'procurement',
        title: 'تدارکات و کنترل هزینه',
        items: [
          {
            href: projectHref('/procurement'),
            label: 'خرید، انبار و فاکتور',
            icon: ShoppingCart,
            badgeCount: openDiscrepanciesCount,
          },
          {
            href: isInsideProject && activeProjectId ? `/projects/${activeProjectId}/decisions` : '/decisions',
            label: 'تصمیم‌ها و تغییرات',
            icon: GitBranch,
            matchPrefix: '/decisions',
          },
        ],
      },
      {
        id: 'governance',
        title: 'هماهنگی و حاکمیت',
        items: [
          {
            href: projectHref('/team', '/teams'),
            label: 'تیم و اعضای پروژه',
            icon: UserCheck,
          },
          { href: '/teams', label: 'بانک افراد سازمان', icon: Users, matchPrefix: '/teams' },
          {
            href: projectHref('/meetings', '/projects'),
            label: 'جلسات و مکالمات',
            icon: Mic,
            matchPrefix: '/meetings',
          },
          { href: '/chat', label: 'چت داخلی', icon: MessageSquare, matchPrefix: '/chat' },
          {
            href: isInsideProject && activeProjectId ? `/projects/${activeProjectId}/reports` : '/reports',
            label: 'گزارش‌ها',
            icon: FileText,
            matchPrefix: '/reports',
          },
          {
            href: isInsideProject && activeProjectId ? `/projects/${activeProjectId}/audit` : '/audit',
            label: 'تاریخچهٔ تغییرات',
            icon: History,
            matchPrefix: '/audit',
          },
        ],
      },
    ].map(group => ({...group, items: group.items.filter(item => {
      if (!state?.projects.length) return ['/', '/workspace'].includes(item.href);
      if (item.label === 'خرید، انبار و فاکتور') return state.projects.some(p => (!activeProjectId || activeProjectId === p.id) && (can(p.id, 'manage_procurement') || can(p.id,'verify_invoices')));
      if (item.label === 'جلسات و مکالمات' && activeProjectId) return can(activeProjectId, 'access_meetings');
      if (item.label === 'تاریخچهٔ تغییرات' && activeProjectId) return can(activeProjectId,'view_activity_logs') || can(activeProjectId,'approve_changes') || can(activeProjectId,'manage_roles');
      return true;
    })})).filter(group => group.items.length),
    [activeProjectId, isInsideProject, pendingApprovalsCount, openDiscrepanciesCount, projectHref, state, can]
  );

  const flatNavItems = useMemo(() => navGroups.flatMap((g) => g.items), [navGroups]);

  const quickResults = useMemo(() => {
    const q = quickQuery.trim().toLowerCase();
    const entries: Array<{ label: string; category: string; href: string }> = [
      ...flatNavItems.map((i) => ({ label: i.label, category: 'ماژول ERP', href: i.href })),
      ...(state?.projects ?? []).map((p) => ({
        label: p.title,
        category: 'پروژه',
        href: `/projects/${p.id}`,
      })),
      ...(state?.tasks ?? []).slice(0, 12).map((t) => ({
        label: t.title,
        category: 'فعالیت پروژه',
        href: `/projects/${t.projectId}/tasks/${t.id}`,
      })),
    ];
    if (!q) return entries.slice(0, 10);
    return entries.filter((e) => e.label.toLowerCase().includes(q)).slice(0, 10);
  }, [quickQuery, flatNavItems, state?.projects, state?.tasks]);

  const breadcrumbs = useMemo(
    () => getBreadcrumbs(pathname, state?.projects ?? []),
    [pathname, state?.projects]
  );

  const isNavActive = (item: NavItem) => {
    const baseHref = item.href.split('?')[0];
    if (baseHref === '/') return pathname === '/';
    if (baseHref.includes('/procurement')) return pathname.includes('/procurement');
    if (baseHref.includes('/bim')) return pathname.includes('/bim');
    if (baseHref === '/delay') return pathname === '/delay' || pathname.endsWith('/delay');
    if (baseHref.includes('/gantt')) return pathname.includes('/gantt');
    if (baseHref.includes('/meetings')) return pathname.includes('/meetings');
    if (baseHref.endsWith('/team')) return pathname.endsWith('/team');
    if (baseHref === '/reports' || baseHref.endsWith('/reports'))
      return pathname.startsWith('/reports') || pathname.includes('/reports');
    if (baseHref === '/decisions' || baseHref.endsWith('/decisions'))
      return pathname.startsWith('/decisions') || pathname.includes('/decisions');
    if (baseHref === '/audit' || baseHref.endsWith('/audit'))
      return pathname.startsWith('/audit') || pathname.includes('/audit');
    if (baseHref === '/teams')
      return pathname === '/teams' || pathname === '/teams/users' || pathname === '/teams/skills';
    if (baseHref === '/projects') {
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
          !pathname.endsWith('/team') &&
          !pathname.endsWith('/delay'))
      );
    }
    return item.matchPrefix ? pathname.startsWith(item.matchPrefix) : pathname === baseHref;
  };

  const handleProjectSwitch = (nextProjectId: string) => {
    const target = projectDestination(pathname, nextProjectId);
    if ((target.endsWith('/procurement') && !can(nextProjectId,'manage_procurement') && !can(nextProjectId,'verify_invoices')) ||
        (target.endsWith('/meetings') && !can(nextProjectId,'access_meetings')) ||
        (target.endsWith('/audit') && !can(nextProjectId,'view_activity_logs') && !can(nextProjectId,'approve_changes') && !can(nextProjectId,'manage_roles'))) {
      router.push('/projects/' + nextProjectId);
    } else router.push(target);
  };

  const renderGroupedNav = (onNavigate?: () => void) => (
    <div className="space-y-2.5">
      {navGroups.map((group) => (
        <div key={group.id}>
          <div className="px-3 mb-1 text-[10px] font-bold tracking-wide text-slate-400">
            {group.title}
          </div>
          <div className="space-y-0.5">
            {group.items.map((item) => {
              const Icon = item.icon;
              const active = isNavActive(item);
              return (
                <Link
                  key={`${group.id}-${item.label}`}
                  href={item.href}
                  onClick={onNavigate}
                  className={`flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg text-[12.5px] font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[#0E7C7B] text-white'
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
          </div>
        </div>
      ))}
    </div>
  );

  if (authStatus === 'loading') {
    return (
      <div className="min-h-screen bg-[#F2F6F8] flex items-center justify-center p-6">
        <div className="flex flex-col items-center gap-3 text-center">
          <div className="w-12 h-12 rounded-2xl bg-[#0F2537] text-[#2DD4BF] flex items-center justify-center shadow-lg">
            <Boxes className="w-6 h-6" />
          </div>
          <div className="text-sm font-bold text-[#0F2537]">در حال بررسی نشست کاربری...</div>
        </div>
        <GlobalToastBanner />
      </div>
    );
  }

  if (pathname === '/activate') return <>{children}</>;

  if (authStatus === 'unauthenticated') {
    return (
      <>
        <AuthScreen />
        <GlobalToastBanner />
      </>
    );
  }

  return (
    <div className="jw-shell-root min-h-screen flex bg-[#F2F6F8] text-[#0F2537]">
      {/* Desktop Right-Side Dark Navy Sidebar */}
      <aside
        aria-label="منوی اصلی"
        data-testid="erp-sidebar"
        className="hidden lg:flex lg:flex-col w-[248px] shrink-0 bg-[#0F2537] text-slate-100 sticky top-0 h-screen select-none border-l border-[#19354B]"
      >
        <div className="h-14 px-4 flex items-center gap-2.5 border-b border-white/10 shrink-0">
          <div className="w-8 h-8 rounded-lg bg-[#0E7C7B]/20 border border-[#14B8A6]/40 flex items-center justify-center text-[#2DD4BF]">
            <Boxes className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <span className="block text-base font-bold tracking-tight text-white leading-none" dir="ltr">
              Jointwork
            </span>
            <span className="block text-[10px] text-slate-400 mt-0.5">سامانه ERP و کنترل پروژه</span>
          </div>
        </div>

        {/* Active Project Selector (Procore / Linear Workspace Context) */}
        {state && state.projects.length > 0 && (
          <div className="px-3 py-2 border-b border-white/10 shrink-0">
            <label htmlFor="sidebar-project-select" className="block text-[10px] text-slate-400 mb-1 px-1">
              پروژه فعال
            </label>
            <select
              id="sidebar-project-select"
              value={activeProjectId}
              onChange={(e) => handleProjectSwitch(e.target.value)}
              className="w-full rounded-lg bg-white/8 border border-white/12 px-2.5 py-1.5 text-xs font-semibold text-white focus:outline-none focus:border-[#2DD4BF]"
            >
              {(!activeProjectId || pathname === '/approvals' || pathname === '/') && <option value="" className="text-slate-800">همهٔ پروژه‌ها</option>}
              {state.projects.map((p) => (
                <option key={p.id} value={p.id} className="text-[#0F2537] bg-white">
                  {p.title}
                </option>
              ))}
            </select>
          </div>
        )}

        <nav className="flex-1 overflow-y-auto px-3 py-2.5">{renderGroupedNav()}</nav>

        <div className="p-2.5 border-t border-white/10 grid grid-cols-2 gap-1 shrink-0">
          <Link
            href="/activity"
            className={`flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-[11px] font-medium transition-colors truncate ${
              pathname === '/activity'
                ? 'bg-[#0E7C7B] text-white'
                : 'text-slate-300 hover:bg-white/8 hover:text-white'
            }`}
          >
            <Activity className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">سوابق فعالیت</span>
          </Link>
          <Link
            href="/teams/roles"
            className={`flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-[11px] font-medium transition-colors truncate ${
              pathname === '/teams/roles'
                ? 'bg-[#0E7C7B] text-white'
                : 'text-slate-300 hover:bg-white/8 hover:text-white'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">نقش‌ها</span>
          </Link>
          <Link
            href="/notifications"
            className={`flex items-center justify-between gap-1 px-2 py-1.5 rounded-lg text-[11px] font-medium transition-colors ${
              pathname === '/notifications'
                ? 'bg-[#0E7C7B] text-white'
                : 'text-slate-300 hover:bg-white/8 hover:text-white'
            }`}
          >
            <span className="flex items-center gap-1.5 truncate">
              <Bell className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">اعلان‌ها</span>
            </span>
            {unreadCount > 0 && (
              <span className="text-[10px] font-semibold tabular-nums bg-rose-500/90 text-white px-1 py-0.2 rounded">
                {toPersianDigits(unreadCount)}
              </span>
            )}
          </Link>
          <Link
            href="/settings"
            className={`flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-[11px] font-medium transition-colors truncate ${
              pathname === '/settings'
                ? 'bg-[#0E7C7B] text-white'
                : 'text-slate-300 hover:bg-white/8 hover:text-white'
            }`}
          >
            <Settings className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">تنظیمات</span>
          </Link>
        </div>
      </aside>

      {/* Mobile Drawer Sidebar */}
      {mobileMenuOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="منوی اصلی"
          className="fixed inset-0 z-50 lg:hidden flex"
        >
          <div
            ref={mobileDrawerRef}
            className="jw-mobile-sidebar w-[264px] bg-[#0F2537] text-slate-100 h-full flex flex-col shadow-xl"
          >
            <div className="h-14 px-4 flex items-center justify-between border-b border-white/10">
              <div className="flex items-center gap-2">
                <Boxes className="w-5 h-5 text-[#2DD4BF]" />
                <span className="text-base font-bold text-white" dir="ltr">
                  Jointwork
                </span>
              </div>
              <button
                ref={mobileCloseBtnRef}
                type="button"
                aria-label="بستن منو"
                onClick={closeMobileMenu}
                className="p-2 rounded-lg text-slate-300 hover:bg-white/10"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto p-3">
              {renderGroupedNav(closeMobileMenu)}
              <div className="mt-4 pt-3 border-t border-white/10 space-y-1">
                <Link
                  href="/activity"
                  onClick={closeMobileMenu}
                  className="flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium text-slate-300 hover:bg-white/10"
                >
                  <Activity className="w-4 h-4" />
                  <span>سوابق فعالیت کاربر</span>
                </Link>
                <Link
                  href="/teams/roles"
                  onClick={closeMobileMenu}
                  className="flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium text-slate-300 hover:bg-white/10"
                >
                  <ShieldCheck className="w-4 h-4" />
                  <span>نقش‌ها و دسترسی‌ها</span>
                </Link>
                <Link
                  href="/notifications"
                  onClick={closeMobileMenu}
                  className="flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium text-slate-300 hover:bg-white/10"
                >
                  <Bell className="w-4 h-4" />
                  <span>اعلان‌ها ({toPersianDigits(unreadCount)})</span>
                </Link>
                <Link
                  href="/settings"
                  onClick={closeMobileMenu}
                  className="flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium text-slate-300 hover:bg-white/10"
                >
                  <Settings className="w-4 h-4" />
                  <span>تنظیمات و ظاهر</span>
                </Link>
              </div>
            </nav>
          </div>
          <button
            type="button"
            aria-label="بستن پس‌زمینه منو"
            onClick={closeMobileMenu}
            className="flex-1 bg-slate-900/50"
          />
        </div>
      )}

      {/* Quick Jump Command Palette (Ctrl+K) */}
      {quickJumpOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 flex items-start justify-center pt-20 px-4"
          onClick={() => setQuickJumpOpen(false)}
        >
          <div
            data-testid="erp-quick-jump-modal"
            className="w-full max-w-lg bg-white border border-slate-200 rounded-xl shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-slate-200 flex items-center gap-2.5">
              <Search className="w-4 h-4 text-slate-400 shrink-0" />
              <input
                autoFocus
                type="text"
                value={quickQuery}
                onChange={(e) => setQuickQuery(e.target.value)}
                placeholder="جستجوی سریع پروژه، ماژول ERP یا فعالیت..."
                className="flex-1 text-sm text-[#0F2537] placeholder:text-slate-400 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setQuickJumpOpen(false)}
                className="text-[11px] text-slate-500 border border-slate-200 rounded px-1.5 py-0.5 hover:bg-slate-100"
              >
                Esc
              </button>
            </div>
            <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
              {quickResults.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500">نتیجه‌ای یافت نشد</div>
              ) : (
                quickResults.map((item) => (
                  <button
                    key={`${item.category}-${item.label}-${item.href}`}
                    type="button"
                    onClick={() => {
                      setQuickJumpOpen(false);
                      setQuickQuery('');
                      router.push(item.href);
                    }}
                    className="w-full px-4 py-2.5 flex items-center justify-between gap-3 text-right hover:bg-[#E6F6F3]/60 transition-colors"
                  >
                    <span className="text-xs font-semibold text-[#0F2537] truncate">{item.label}</span>
                    <span className="flex items-center gap-2 text-[11px] text-slate-500 shrink-0">
                      <span>{item.category}</span>
                      <CornerDownLeft className="w-3.5 h-3.5 text-slate-400" />
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Main Workspace Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar */}
        <header className="h-14 lg:h-16 bg-white border-b border-slate-200/90 px-4 lg:px-7 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              ref={mobileMenuTriggerRef}
              type="button"
              aria-label="باز کردن منو"
              aria-expanded={mobileMenuOpen}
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

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleOpenTour}
              data-testid="open-tour-btn"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:border-[#0E7C7B]/50 hover:text-[#0E7C7B] text-xs font-semibold text-slate-700 transition-colors whitespace-nowrap shrink-0"
            >
              <Compass className="w-3.5 h-3.5 text-[#0E7C7B]" />
              <span className="hidden sm:inline">راهنمای شروع</span>
            </button>

            <button
              type="button"
              onClick={() => setQuickJumpOpen(true)}
              data-testid="erp-quick-jump-trigger"
              className="hidden sm:inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs text-slate-600 transition-colors whitespace-nowrap shrink-0"
            >
              <Search className="w-3.5 h-3.5 text-slate-400" />
              <span>جستجوی سریع</span>
              <kbd className="text-[10px] font-mono bg-white border border-slate-200 rounded px-1 py-0.5 text-slate-500" dir="ltr">
                Ctrl+K
              </kbd>
            </button>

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
                  aria-label="منوی حساب کاربری"
                  data-testid="account-menu-btn"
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
                      {state.currentUser.username ? (
                        <span dir="ltr" className="inline-block">
                          @{state.currentUser.username}
                        </span>
                      ) : (
                        state.currentUser.jobTitle
                      )}
                    </div>
                  </div>
                  <ChevronDown className="w-4 h-4 text-slate-400" />
                </button>

                {accountMenuOpen && (
                  <div className="absolute left-0 mt-2 w-64 bg-white rounded-xl border border-slate-200 shadow-lg p-2 z-50">
                    <div className="px-2.5 py-2 border-b border-slate-100">
                      <div className="text-xs font-bold text-[#0F2537]">
                        {state.currentUser.fullName}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5 flex items-center gap-1 flex-wrap">
                        <span>{state.currentUser.jobTitle}</span>
                        {state.currentUser.username && (
                          <>
                            <span>·</span>
                            <span dir="ltr">@{state.currentUser.username}</span>
                          </>
                        )}
                      </div>
                    </div>
                    <div className="py-1 space-y-0.5">
                      <Link
                        href="/settings"
                        onClick={() => setAccountMenuOpen(false)}
                        className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs font-semibold text-slate-700 hover:bg-slate-50 hover:text-[#0E7C7B] transition-colors"
                      >
                        <Settings className="w-4 h-4" />
                        <span>تنظیمات حساب، رمز عبور و ظاهر</span>
                      </Link>
                      <button
                        type="button"
                        data-testid="logout-btn"
                        onClick={async () => {
                          setAccountMenuOpen(false);
                          await logout();
                          if (pathname !== '/') {
                            router.push('/');
                          }
                        }}
                        className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs font-semibold text-rose-700 hover:bg-rose-50 transition-colors"
                      >
                        <LogOut className="w-4 h-4" />
                        <span>خروج از حساب کاربری</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </header>

        {/* Isolated Global Toast */}
        <GlobalToastBanner />

        {/* Step-by-Step Project Setup Tour (with Skip) — only for authenticated users */}
        {state && (
          <ProjectSetupTour
            activeProjectId={activeProjectId}
            open={tourOpen}
            onOpen={handleOpenTour}
            onClose={handleCloseTour}
          />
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
