'use client';
import { KnowledgeAssistant } from './KnowledgeAssistant';
import { projectDestination } from '@/lib/workflow';
import { navigation, WorkspaceNav, NavigationDialog, type Picker } from './WorkspaceNavigation';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  FolderKanban, Bell, Menu, X, ChevronDown, RefreshCw, Boxes,
  Settings, Search, Compass, LogOut, Plus,
} from 'lucide-react';
import { useJointwork, useJointworkToast } from './JointworkProvider';
import { AuthScreen } from './AuthScreen';
import { ProjectSetupTour } from './ProjectSetupTour';
import { toPersianDigits } from '@/lib/jalali';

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
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [picker, setPicker] = useState<Picker | null>(null);
  const [tourOpen, setTourOpen] = useState(false);
  const handleOpenTour = useCallback(() => setTourOpen(true), []);
  const handleCloseTour = useCallback(() => setTourOpen(false), []);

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
    if (!state || !menu) return null;
    const projectList = [...state.projects, ...(state.portalProjects ?? [])];
    return <>
      <div className="flex items-center px-5 h-16 border-b border-white/10 gap-3 shrink-0">
        <Link href="/" onClick={closeMobileMenu} className="inline-flex items-center gap-2.5">
          <Boxes className="size-7 text-teal-300" />
          <span dir="ltr" className="font-sans text-xl font-bold tracking-tight text-white">Jointwork</span>
        </Link>
        {mobile && <button type="button" ref={mobileCloseBtnRef} aria-label="بستن منو" onClick={closeMobileMenu} className="ms-auto p-2 rounded-lg hover:bg-white/10"><X className="size-5" /></button>}
      </div>
      {projectList.length > 0 && <div className="px-3 pt-4 pb-1 shrink-0">
        <div className="relative flex items-center rounded-xl border border-white/15 bg-white/5">
          <FolderKanban className="absolute right-3 size-4 text-teal-300 pointer-events-none" />
          <select aria-label="انتخاب پروژه" id={mobile ? 'mobile-project-select' : 'sidebar-project-select'}
            className="w-full cursor-pointer appearance-none truncate rounded-xl bg-transparent py-2.5 pe-8 ps-10 text-sm font-bold text-white focus:outline-teal-400"
            value={portalProject?.id || activeProjectId} onChange={e => handleProjectSwitch(e.target.value)}>
            <option value="" className="bg-white text-slate-800">همهٔ پروژه‌ها</option>
            {projectList.map(p => <option key={p.id} value={p.id} className="bg-white text-slate-800">{p.title}</option>)}
          </select>
          <ChevronDown className="absolute left-2.5 size-4 text-slate-300 pointer-events-none" />
        </div>
      </div>}
      <WorkspaceNav key={state.currentUser.id + pathname + activeProjectId} menu={menu} pathname={pathname}
        userId={state.currentUser.id} onNavigate={closeMobileMenu}
        choose={item => { closeMobileMenu(); setPicker(item); }} />
      <div className="p-3 border-t border-white/10 shrink-0">
        <Link href="/settings" aria-current={pathname === '/settings' ? 'page' : undefined}
          className="flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm text-slate-200 hover:bg-white/10 aria-[current=page]:bg-[#0E7C7B]" onClick={closeMobileMenu}>
          <Settings className="size-[18px]" />تنظیمات
        </Link>
      </div>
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

  return (
    <div className="jw-shell-root min-h-screen flex bg-[#F2F6F8] text-[#0F2537]">

      <aside aria-label="منوی اصلی" data-testid="erp-sidebar"
        className="hidden lg:flex flex-col w-[264px] shrink-0 bg-[#0F2537] text-slate-100 sticky top-0 h-dvh">
        {sidebar(false)}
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
        {/* Top Bar */}
        <header className="h-14 lg:h-16 bg-white border-b border-slate-200/90 px-2 sm:px-4 lg:px-7 flex items-center justify-between gap-1 sm:gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-1 sm:gap-3 min-w-0">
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
                  {idx > 0 && <span className="hidden md:inline text-slate-300">/</span>}
                  {crumb.href && idx < breadcrumbs.length - 1 ? (
                    <Link
                      href={crumb.href}
                      className="hidden md:block max-w-48 truncate hover:text-[#0E7C7B] transition-colors"
                    >
                      {crumb.label}
                    </Link>
                  ) : (
                    <span className={idx === breadcrumbs.length - 1 ? "font-semibold text-[#0F2537] truncate" : "hidden md:inline truncate"}>
                      {crumb.label}
                    </span>
                  )}
                </React.Fragment>
              ))}
            </nav>
          </div>

          <div className="flex items-center gap-0.5 sm:gap-2 shrink-0">

            {state && (state.projects.length > 0 || !state.portalProjects?.length) && <button
              type="button" onClick={() => setPicker('create')} aria-label="ثبت جدید"
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0E7C7B] text-white px-2.5 sm:px-4 py-2 text-sm font-bold hover:bg-[#0A6261]">
              <Plus className="size-4" /><span className="hidden sm:inline">ثبت جدید</span>
            </button>}
            {pathname!=='/knowledge' && pathname!=='/ask' && <KnowledgeAssistant key={pathname+activeProjectId} pathname={pathname} id={activeProjectId}/>}
            <button
              type="button"
              aria-label="راهنمای شروع"
              onClick={handleOpenTour}
              data-testid="open-tour-btn"
              className="inline-flex items-center gap-1.5 px-2 py-2 rounded-lg hover:border-[#0E7C7B]/50 hover:text-[#0E7C7B] text-xs font-semibold text-slate-700 transition-colors whitespace-nowrap shrink-0"
            >
              <Compass className="w-3.5 h-3.5 text-[#0E7C7B]" />
              <span className="hidden xl:inline">راهنمای شروع</span>
            </button>

            <button
              type="button"
              aria-label="جست‌وجو"
              onClick={() => setPicker('search')}
              data-testid="erp-quick-jump-trigger"
              className="inline-flex items-center gap-2 p-2 sm:px-3 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs text-slate-600 transition-colors whitespace-nowrap shrink-0"
            >
              <Search className="w-3.5 h-3.5 text-slate-400" />
              <span className="hidden lg:inline">جست‌وجو</span>
              <kbd className="hidden xl:inline text-[10px] font-mono bg-white border border-slate-200 rounded px-1 py-0.5 text-slate-500" dir="ltr">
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
              <div ref={accountRef} className="relative">
                <button
                  type="button"
                  aria-label="منوی حساب کاربری"
                  data-testid="account-menu-btn"
                  aria-expanded={accountMenuOpen}
                  onClick={() => setAccountMenuOpen((v) => !v)}
                  className="flex items-center gap-1 sm:gap-2.5 p-1 sm:px-2 rounded-lg hover:bg-slate-50 transition-colors"
                >
                  <div
                    className="w-8 h-8 rounded-full text-white text-xs font-bold flex items-center justify-center shrink-0"
                    style={{ backgroundColor: state.currentUser.avatarColor }}
                  >
                    {state.currentUser.avatarInitials}
                  </div>
                  <div className="hidden md:block max-w-36 truncate text-right leading-tight">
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
            projects={state.projects}
            activeProjectId={activeProjectId}
            open={tourOpen}
            onOpen={handleOpenTour}
            onClose={handleCloseTour}
          />
        )}

        {/* Main Viewport */}
        <main className="flex-1 min-w-0 p-3.5 sm:p-6 lg:p-7 max-w-[1440px] w-full mx-auto">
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
    </div>
  );
}
