'use client';
import { KnowledgeAssistant } from './KnowledgeAssistant';
import { projectDestination } from '@/lib/workflow';
import { navigation, WorkspaceNav, NavigationDialog, type Picker } from './WorkspaceNavigation';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  FolderKanban, Bell, Menu, X, ChevronDown, RefreshCw, Boxes,
  Settings, Compass, LogOut, Plus, PanelRightClose, PanelRightOpen,
} from 'lucide-react';
import { useJointwork, useJointworkToast } from './JointworkProvider';
import { AuthScreen } from './AuthScreen';
import { ProjectSetupTour } from './ProjectSetupTour';
import { HeaderDateTime } from './HeaderDateTime';
import { WorkspaceTabs, workspaceTabForRoute } from './WorkspaceTabs';
import { toPersianDigits } from '@/lib/jalali';

const DEFAULT_SIDEBAR_WIDTH = 288;
const MIN_SIDEBAR_WIDTH = 264;
const MAX_SIDEBAR_WIDTH = 420;
const SIDEBAR_WIDTH_KEY = 'jw-sidebar-width';

function clampSidebarWidth(width: number, max = MAX_SIDEBAR_WIDTH) {
  return Math.round(Math.max(MIN_SIDEBAR_WIDTH, Math.min(width, max)));
}

function saveSidebarWidth(width: number) {
  try { localStorage.setItem(SIDEBAR_WIDTH_KEY, String(width)); } catch { /* Session-only when storage is unavailable. */ }
}

/**
 * Isolated toast renderer so toast state changes never trigger re-renders of AppShell or page content.
 */
function GlobalToastBanner({ desktopMenuOpen = true }: { desktopMenuOpen?: boolean }) {
  const toast = useJointworkToast();
  if (!toast) return null;
  return (
    <div
      role="status"
      className={`fixed bottom-5 right-5 z-50 px-4 py-3 rounded-xl shadow-lg border text-sm font-medium max-w-md ${desktopMenuOpen ? 'lg:right-[calc(var(--jw-sidebar-width,288px)+4px)]' : 'lg:bottom-14'} ${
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
  if (pathname === '/') return [{ label: 'خانه' }];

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
      else if (sub === 'team') {
        crumbs.push({ label: 'اعضای پروژه', href: '/projects/' + parts[1] + '/team' });
        if (parts[3]) crumbs.push({ label: 'جدول مسئولیت‌ها' });
      } else if (sub === 'organization') crumbs.push({ label: 'چارت سازمانی' });
      else if (sub === 'client') crumbs.push({ label: 'پنل پروژه' });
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
      else if (sub === 'decisions') {
        crumbs.push({ label: 'تصمیم‌ها و تغییرات', href: '/projects/' + parts[1] + '/decisions' });
        if (parts[3]) crumbs.push({ label: parts[3] === 'new' ? 'ثبت درخواست' : 'جزئیات پرونده' });
      }
      else if (sub === 'files') {
        crumbs.push({ label: 'فایل‌ها و اسناد', href: '/projects/' + parts[1] + '/files' });
        if (parts[3]) crumbs.push({ label: 'شواهد اسناد' });
      }
      else if (sub === 'audit') crumbs.push({ label: 'تاریخچهٔ تغییرات' });
    }
    return crumbs;
  }

  const map: Record<string, string> = {
    ask: 'پرسش مهندسی', knowledge: 'بانک دانش', teams: 'بانک افراد', research: 'ارزیابی پژوهش', 'rate-library': 'کتابخانهٔ فهرست‌بها',
    workspace: 'کارتابل شخصی',
    approvals: 'کارتابل بررسی و تأیید',
    gantt: 'نمودار گانت پروژه',
    chat: 'گفت‌وگو',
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
  const [desktopMenuOpen, setDesktopMenuOpen] = useState(true);
  const [sidebarWidth, setSidebarWidth] = useState(DEFAULT_SIDEBAR_WIDTH);
  const [sidebarMaxWidth, setSidebarMaxWidth] = useState(MAX_SIDEBAR_WIDTH);
  const [sidebarResizing, setSidebarResizing] = useState(false);
  const sidebarDrag = useRef<{ pointerId: number; startX: number; startWidth: number; width: number } | null>(null);
  const visibleSidebarWidth = Math.min(sidebarWidth, sidebarMaxWidth);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [picker, setPicker] = useState<Picker | null>(null);
  const [tourOpen, setTourOpen] = useState(false);
  const handleOpenTour = useCallback(() => setTourOpen(true), []);
  const handleCloseTour = useCallback(() => setTourOpen(false), []);

  useEffect(() => {
    function updateMaxWidth() {
      // Leave room for the workspace and its header on smaller desktop screens.
      setSidebarMaxWidth(Math.max(DEFAULT_SIDEBAR_WIDTH, Math.min(MAX_SIDEBAR_WIDTH, document.documentElement.clientWidth - 700)));
    }
    updateMaxWidth();
    window.addEventListener('resize', updateMaxWidth);
    try {
      const saved = localStorage.getItem(SIDEBAR_WIDTH_KEY);
      if (saved !== null && Number.isFinite(Number(saved))) setSidebarWidth(clampSidebarWidth(Number(saved)));
    } catch { /* Use the default width when storage is unavailable. */ }
    return () => window.removeEventListener('resize', updateMaxWidth);
  }, []);

  function startSidebarResize(event: React.PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || !event.isPrimary) return;
    event.preventDefault();
    event.currentTarget.focus();
    event.currentTarget.setPointerCapture(event.pointerId);
    sidebarDrag.current = { pointerId: event.pointerId, startX: event.clientX, startWidth: visibleSidebarWidth, width: visibleSidebarWidth };
    setSidebarResizing(true);
  }

  function moveSidebarResize(event: React.PointerEvent<HTMLDivElement>) {
    const drag = sidebarDrag.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const width = clampSidebarWidth(drag.startWidth + drag.startX - event.clientX, sidebarMaxWidth);
    if (width === drag.width) return;
    drag.width = width;
    setSidebarWidth(width);
  }

  function finishSidebarResize(event: React.PointerEvent<HTMLDivElement>) {
    const drag = sidebarDrag.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    sidebarDrag.current = null;
    setSidebarResizing(false);
    if (drag.width !== drag.startWidth) saveSidebarWidth(drag.width);
  }

  function resizeSidebarWithKeyboard(event: React.KeyboardEvent<HTMLDivElement>) {
    let width: number;
    switch (event.key) {
      case 'ArrowLeft': width = visibleSidebarWidth + 16; break;
      case 'ArrowRight': width = visibleSidebarWidth - 16; break;
      case 'Home': width = MIN_SIDEBAR_WIDTH; break;
      case 'End': width = sidebarMaxWidth; break;
      default: return;
    }
    event.preventDefault();
    width = clampSidebarWidth(width, sidebarMaxWidth);
    setSidebarWidth(width);
    saveSidebarWidth(width);
  }

  const accountRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!accountMenuOpen) return;
    function closeOutside(event: Event) {
      if (!accountRef.current?.contains(event.target as Node)) setAccountMenuOpen(false);
    }
    document.addEventListener('pointerdown', closeOutside);
    document.addEventListener('focusin', closeOutside);
    return () => {
      document.removeEventListener('pointerdown', closeOutside);
      document.removeEventListener('focusin', closeOutside);
    };
  }, [accountMenuOpen]);
  const mobileMenuTriggerRef = useRef<HTMLButtonElement | null>(null);
  const mobileDrawerRef = useRef<HTMLDivElement | null>(null);
  const mobileCloseBtnRef = useRef<HTMLButtonElement | null>(null);
  const wasMobileMenuOpenRef = useRef(false);
  const desktopMenuButtonRef = useRef<HTMLButtonElement | null>(null);
  const restoreDesktopMenuFocus = useRef(false);

  function toggleDesktopMenu() {
    restoreDesktopMenuFocus.current = true;
    setDesktopMenuOpen(open => !open);
  }

  useEffect(() => {
    if (restoreDesktopMenuFocus.current) {
      desktopMenuButtonRef.current?.focus();
      restoreDesktopMenuFocus.current = false;
    }
  }, [desktopMenuOpen]);

  const closeMobileMenu = useCallback(() => {
    setMobileMenuOpen(false);
  }, []);

  // Ctrl+K / Cmd+K global ERP command jump + Escape handling for overlays
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setMobileMenuOpen(false);
        setAccountMenuOpen(false);
        setPicker(value => value ? null : 'search');
      } else if (e.key === 'Escape') {
        setPicker(null);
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


  const reportId = pathname.startsWith('/reports/') ? pathname.split('/')[2] : '';
  const routeId = pathname.match(/^\/projects\/([^/]+)/)?.[1] ||
    state?.reports.find(report => report.id === reportId)?.projectId || params.get('projectId');
  const needsProject = pathname.startsWith('/teams') || pathname === '/research/evaluation';
  const activeProjectId = state?.projects.find(p => p.id === routeId)?.id ||
    (needsProject ? state?.projects[0]?.id : '') || '';
  const portalProject = state?.portalProjects?.find(p => p.id === routeId);
  const menu = useMemo(() => state ? navigation(state, activeProjectId, can) : null, [state, activeProjectId, can]);
  const breadcrumbs = getBreadcrumbs(pathname, [...(state?.projects ?? []), ...(state?.portalProjects ?? [])]);
  if (portalProject) breadcrumbs.splice(0, 2, {label: portalProject.title, href: '/workspace'});
  if (pathname === '/' && activeProjectId) breadcrumbs.push({label: state?.projects.find(p => p.id === activeProjectId)?.title || 'پروژه'});

  function handleProjectSwitch(id: string) {
    closeMobileMenu();
    if (state?.portalProjects?.some(p => p.id === id)) {
      router.push('/projects/' + id + '/client');
      return;
    }
    if (!id) {
      router.push(['/', '/approvals', '/delay', '/rate-library', '/knowledge', '/ask'].includes(pathname) ? pathname : '/projects');
      return;
    }
    if (pathname === '/teams/users') {
      const next = new URLSearchParams(params.toString());
      next.set('projectId', id);
      router.push('/teams/users?' + next.toString(), {scroll: false});
      return;
    }
    if (pathname === '/delay' && !can(id, 'view_activity_logs')) {
      router.push('/projects/' + id);
      return;
    }
    if (needsProject || pathname === '/delay' || pathname === '/rate-library' || pathname === '/knowledge' || pathname === '/ask') {
      router.push(pathname + '?projectId=' + id);
      return;
    }
    const target = projectDestination(pathname, id);
    if ((target.endsWith('/procurement') && !can(id,'manage_procurement') && !can(id,'verify_invoices')) ||
        (target.endsWith('/meetings') && !can(id,'access_meetings')) ||
        (target.endsWith('/audit') && !can(id,'view_activity_logs') && !can(id,'approve_changes') && !can(id,'manage_roles'))) {
      router.push('/projects/' + id);
    } else router.push(target);
  }

  const sidebar = (mobile: boolean) => {
    return <>
      <div className="flex items-center px-3 h-12 border-b border-white/10 gap-2 shrink-0">
        <Link href="/" onClick={closeMobileMenu} className="inline-flex items-center gap-2">
          <Boxes className="size-6 text-teal-300" />
          <span dir="ltr" className="font-sans text-lg font-bold tracking-tight text-white">Jointwork</span>
        </Link>
        {mobile && <button type="button" ref={mobileCloseBtnRef} aria-label="بستن منو" onClick={closeMobileMenu} className="ms-auto flex size-9 items-center justify-center rounded-lg hover:bg-white/10"><X className="size-4" /></button>}
        {!mobile && desktopMenuOpen && <button type="button" ref={desktopMenuButtonRef}
          aria-label="بستن منو" title="بستن منو" aria-controls="desktop-sidebar" aria-expanded={true}
          onClick={toggleDesktopMenu}
          className="ms-auto inline-flex size-8 shrink-0 items-center justify-center rounded-lg border border-white/15 bg-white/5 text-slate-200 transition-colors hover:bg-white/10 hover:text-white">
          <PanelRightClose className="size-4" aria-hidden="true" />
        </button>}
      </div>
      {state && menu && <WorkspaceNav key={state.currentUser.id + pathname + activeProjectId} menu={menu} pathname={pathname}
        userId={state.currentUser.id} onNavigate={closeMobileMenu}
        choose={item => { closeMobileMenu(); setPicker(item); }} />}
    </>;
  };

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

  const showAssistant = pathname !== '/knowledge' && pathname !== '/ask';
  const projectList = [...(state?.projects ?? []), ...(state?.portalProjects ?? [])];
  const selectedProjectId = portalProject?.id || activeProjectId;
  const currentTab = workspaceTabForRoute({
    pathname,
    query: params.toString(),
    label: menu?.all.find(item => item.href.split('?')[0] === pathname)?.label || breadcrumbs.at(-1)?.label || 'صفحه',
    projectTitle: projectList.find(project => project.id === selectedProjectId)?.title,
    state,
  });

  return (
    <div className={`jw-shell-root min-h-screen flex bg-[#F2F6F8] text-[#0F2537] ${sidebarResizing ? 'select-none cursor-col-resize' : ''}`}
      style={{ '--jw-sidebar-width': `${visibleSidebarWidth}px` } as React.CSSProperties}>

      <aside id="desktop-sidebar" aria-label="منوی اصلی" data-testid="erp-sidebar"
        className={`hidden ${desktopMenuOpen ? 'lg:flex' : ''} flex-col w-[var(--jw-sidebar-width)] shrink-0 bg-[#0F2537] text-slate-100 sticky top-0 h-dvh pb-12`}>
        {sidebar(false)}
        <div role="separator" tabIndex={0} aria-label="تغییر عرض منو" aria-orientation="vertical" aria-controls="desktop-sidebar"
          aria-valuemin={MIN_SIDEBAR_WIDTH} aria-valuemax={sidebarMaxWidth} aria-valuenow={visibleSidebarWidth}
          aria-valuetext={`${toPersianDigits(visibleSidebarWidth)} پیکسل`} title="برای تغییر عرض منو بکشید"
          onPointerDown={startSidebarResize} onPointerMove={moveSidebarResize}
          onPointerUp={event => { moveSidebarResize(event); finishSidebarResize(event); }}
          onPointerCancel={finishSidebarResize} onLostPointerCapture={finishSidebarResize}
          onKeyDown={resizeSidebarWithKeyboard}
          className="group absolute inset-y-0 -left-1 z-20 w-2 cursor-col-resize touch-none select-none focus-visible:outline-none">
          <span aria-hidden="true" className={`pointer-events-none absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 transition-colors ${sidebarResizing ? 'bg-teal-300' : 'bg-transparent group-hover:bg-teal-300/70 group-focus-visible:bg-teal-300/70'}`} />
          <span aria-hidden="true" className="pointer-events-none absolute top-1/2 left-1/2 h-7 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full bg-slate-400/70 group-hover:bg-teal-300 group-focus-visible:bg-teal-300" />
        </div>
      </aside>
      {mobileMenuOpen && (
        <div role="dialog" aria-modal="true" aria-label="منوی اصلی" className="fixed inset-0 z-50 lg:hidden flex">
          <div ref={mobileDrawerRef} className="jw-mobile-sidebar flex flex-col w-[min(88vw,310px)] h-dvh bg-[#0F2537] text-slate-100 shadow-xl">
            {sidebar(true)}
          </div>
          <button type="button" tabIndex={-1} aria-label="بستن پس‌زمینه منو" className="flex-1 bg-slate-950/45" onClick={closeMobileMenu} />
        </div>
      )}
      {picker && state && menu && <NavigationDialog
        key={typeof picker === 'string' ? picker : picker.href} mode={picker} menu={menu} state={state}
        choose={setPicker} close={() => setPicker(null)} />}

      {/* Main Workspace Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        <div className="sticky top-0 z-30 shrink-0">
        {/* Top Bar */}
        <header className="h-12 shrink-0 bg-white px-2 sm:px-3 lg:px-4 flex items-center justify-between gap-1 sm:gap-3">
          <div className="flex flex-1 items-center gap-1 sm:gap-2.5 min-w-0">
            {!desktopMenuOpen && <button type="button" ref={desktopMenuButtonRef}
              aria-label="باز کردن منو"
              title="باز کردن منو"
              aria-controls="desktop-sidebar"
              aria-expanded={false}
              onClick={toggleDesktopMenu}
              className="hidden lg:inline-flex size-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-600 transition-colors hover:bg-slate-100 hover:text-[#0E7C7B]"
            >
              <PanelRightOpen className="size-4" aria-hidden="true" />
            </button>}
            <button
              ref={mobileMenuTriggerRef}
              type="button"
              aria-label="باز کردن منو"
              aria-expanded={mobileMenuOpen}
              onClick={() => setMobileMenuOpen(true)}
              className="flex size-9 shrink-0 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 lg:hidden"
            >
              <Menu className="size-4" aria-hidden="true" />
            </button>

            {!!projectList.length && <div className="relative flex shrink-0 items-center rounded-lg border border-slate-200 bg-slate-50">
              <FolderKanban className="pointer-events-none absolute right-1/2 size-3.5 translate-x-1/2 text-[#0E7C7B] sm:right-2 sm:translate-x-0" aria-hidden="true" />
              <select aria-label="انتخاب پروژه" title={projectList.find(p => p.id === selectedProjectId)?.title || 'همهٔ پروژه‌ها'}
                className="h-8 min-h-0 w-8 cursor-pointer appearance-none truncate rounded-lg bg-transparent py-0 text-xs font-semibold text-transparent sm:w-32 sm:ps-7 sm:pe-5 sm:text-slate-700"
                value={selectedProjectId} onChange={e => handleProjectSwitch(e.target.value)}>
                <option value="" className="bg-white text-slate-800">همهٔ پروژه‌ها</option>
                {projectList.map(p => <option key={p.id} value={p.id} className="bg-white text-slate-800">{p.title}</option>)}
              </select>
              <ChevronDown className="pointer-events-none absolute left-1.5 hidden size-3 text-slate-400 sm:block" aria-hidden="true" />
            </div>}

            <nav aria-label="مسیر صفحه" className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden whitespace-nowrap text-xs text-slate-500">
              {breadcrumbs.map((crumb, idx) => (
                <React.Fragment key={`${crumb.label}-${idx}`}>
                  {idx > 0 && <span className="hidden shrink-0 md:inline text-slate-300">/</span>}
                  {crumb.href && idx < breadcrumbs.length - 1 ? (
                    <Link
                      href={crumb.href}
                      title={crumb.label}
                      className="hidden min-w-0 md:block max-w-32 truncate hover:text-[#0E7C7B] transition-colors"
                    >
                      {crumb.label}
                    </Link>
                  ) : (
                    <span title={crumb.label} className={idx === breadcrumbs.length - 1 ? "min-w-0 font-semibold text-[#0F2537] truncate" : "hidden md:inline min-w-0 max-w-32 truncate"}>
                      {crumb.label}
                    </span>
                  )}
                </React.Fragment>
              ))}
            </nav>
          </div>

          <HeaderDateTime />

          <div className="flex items-center gap-0.5 sm:gap-1.5 shrink-0">

            {state && (state.projects.length > 0 || !state.portalProjects?.length) && <button
              type="button" onClick={() => setPicker('create')} aria-label="ثبت جدید" title="ثبت جدید"
              className="me-0.5 sm:me-1.5 inline-flex h-9 lg:h-8 items-center justify-center gap-1 rounded-lg bg-[#0E7C7B] text-white px-2.5 sm:px-3 text-xs font-bold hover:bg-[#0A6261]">
              <Plus className="size-4" aria-hidden="true" /><span className="hidden sm:inline">ثبت جدید</span>
            </button>}
            <button
              type="button"
              aria-label="راهنمای شروع"
              title="راهنمای شروع"
              onClick={handleOpenTour}
              data-testid="open-tour-btn"
              className="inline-flex size-9 lg:size-8 shrink-0 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-50 hover:text-[#0E7C7B]"
            >
              <Compass className="size-4" aria-hidden="true" />
            </button>

            <Link
              href="/notifications"
              aria-label={`اعلان‌ها (${toPersianDigits(unreadCount)} خوانده‌نشده)`}
              title="اعلان‌ها"
              className="relative inline-flex size-9 lg:size-8 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-50 hover:text-[#0F2537] transition-colors"
            >
              <Bell className="size-4" aria-hidden="true" />
              {unreadCount > 0 && (
                <span className="absolute top-0 left-0 min-w-[15px] h-[15px] px-0.5 rounded-full bg-rose-600 text-white text-[9px] font-bold flex items-center justify-center tabular-nums">
                  {toPersianDigits(unreadCount)}
                </span>
              )}
            </Link>

            {state?.currentUser && (
              <div ref={accountRef} className="relative ms-0.5 border-s border-slate-200 ps-1 sm:ms-1 sm:ps-2">
                <button
                  type="button"
                  aria-label="منوی حساب کاربری"
                  title="منوی حساب کاربری"
                  data-testid="account-menu-btn"
                  aria-expanded={accountMenuOpen}
                  onClick={() => setAccountMenuOpen((v) => !v)}
                  className="flex h-9 lg:h-8 items-center gap-1 sm:gap-1.5 px-1 rounded-lg hover:bg-slate-50 transition-colors"
                >
                  <div
                    className="size-7 rounded-full text-white text-[11px] font-bold flex items-center justify-center shrink-0"
                    style={{ backgroundColor: state.currentUser.avatarColor }}
                  >
                    {state.currentUser.avatarInitials}
                  </div>
                  <div className="hidden md:block max-w-32 min-w-0 text-right leading-tight">
                    <div className="text-xs font-semibold text-[#0F2537] truncate" title={state.currentUser.fullName}>
                      {state.currentUser.fullName}
                    </div>
                    <div className="text-[10px] text-slate-500 truncate">
                      {state.currentUser.username ? (
                        <span dir="ltr" className="inline-block">
                          @{state.currentUser.username}
                        </span>
                      ) : (
                        state.currentUser.jobTitle
                      )}
                    </div>
                  </div>
                  <ChevronDown className={`size-3.5 shrink-0 text-slate-400 transition-transform ${accountMenuOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
                </button>

                {accountMenuOpen && (
                  <div className="absolute left-0 mt-1.5 w-64 bg-white rounded-xl border border-slate-200 shadow-lg p-2 z-50">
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
        <WorkspaceTabs key={state?.currentUser.id ?? 'loading'} current={currentTab} userId={state?.currentUser.id} />
        </div>

        {/* Isolated Global Toast */}
        <GlobalToastBanner desktopMenuOpen={desktopMenuOpen} />

        {/* Step-by-Step Project Setup Tour (with Skip) — only for authenticated users */}
        {state && (
          <ProjectSetupTour
            projects={state.projects}
            activeProjectId={activeProjectId}
            open={tourOpen}
            onOpen={handleOpenTour}
            onClose={handleCloseTour}
          />
        )}

        {/* Main Viewport */}
        <main className={`flex-1 min-w-0 p-3.5 sm:p-6 lg:p-7 max-w-[1440px] w-full mx-auto max-lg:pb-16 ${desktopMenuOpen ? '' : 'lg:pb-16'}`}>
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
            <React.Fragment key={pathname === '/teams/users' ? params.get('userId') : needsProject || pathname === '/approvals' ? activeProjectId : undefined}>{children}</React.Fragment>
          )}
        </main>
      </div>
      <div className="fixed bottom-0 right-3 sm:right-4 z-40 flex items-end gap-2">
        {showAssistant && <KnowledgeAssistant key={pathname + activeProjectId} pathname={pathname} id={activeProjectId}/>}
        <Link href="/settings" aria-label="تنظیمات" title="تنظیمات"
          aria-current={pathname === '/settings' ? 'page' : undefined}
          className="jw-bottom-action">
          <Settings size={23} aria-hidden="true" />
        </Link>
      </div>
    </div>
  );
}
