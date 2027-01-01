'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Activity, Award, Bell, BookOpen, Briefcase, Building2, ChartNoAxesGantt, CheckSquare,
  ChevronLeft, ClipboardCheck, ClockAlert, Cuboid, FileCheck2, FileText,
  FlaskConical, FolderKanban, FolderOpen, GitBranch, House, LayoutDashboard,
  MessageSquare, Mic, Network, Search, Settings, ShieldCheck, ShoppingCart,
  Star, UserPlus, Users, X, type LucideIcon,
} from 'lucide-react';
import { toPersianDigits } from '@/lib/jalali';
import { useJointwork, type JointworkState } from './JointworkProvider';
import { reviewQueue } from '@/lib/workflow';

type Can = ReturnType<typeof useJointwork>['can'];
type Project = JointworkState['projects'][number];
export type Destination = {
  label: string;
  icon: LucideIcon;
  href: string;
  choices?: Project[];
  count?: number;
  words?: string;
};
type Section = { title: string; icon: LucideIcon; items: Destination[]; words?: string };

export function navigation(state: JointworkState, id: string, can: Can) {
  const projects = state.projects;
  const scope = id ? '?projectId=' + id : '';
  const scoped = id ? projects.filter(p => p.id === id) : projects;
  const tool = (label: string, icon: LucideIcon, path: string, options: {
    allowed?: (pid: string) => boolean; global?: string; count?: number; words?: string;
  } = {}): Destination[] => {
    const choices = scoped.filter(p => !options.allowed || options.allowed(p.id));
    if (!choices.length) return [];
    const url = (pid: string) => path.replace('{id}', pid);
    const global = !id && options.global;
    return [{
      label, icon, count: options.count, words: options.words,
      href: global || (choices.length === 1 ? url(choices[0].id) : path),
      choices: !global && choices.length > 1 ? choices : undefined,
    }];
  };
  const buying = (pid: string) => can(pid, 'manage_procurement') || can(pid, 'verify_invoices');
  const meetings = (pid: string) => can(pid, 'access_meetings');
  const admin = (pid: string) => can(pid, 'manage_roles');
  const approvals = (pid: string) => can(pid, 'approve_changes');
  const discrepancies = state.procurementDiscrepancies.filter(d =>
    d.status !== 'resolved' && (!id || d.projectId === id) && buying(d.projectId)).length;
  const portal = state.portalProjects ?? [];
  const onlyPortal = !projects.length && portal.length > 0;
  const primary: Destination[] = onlyPortal
    ? [
        { label: 'خانه', icon: House, href: '/' + scope, words: 'امروز داشبورد' },
        { label: 'کارتابل من', icon: Briefcase, href: '/workspace', words: 'کارهای من شخصی وظایف' },
      ]
    : [
        { label: 'پروژه‌ها', icon: FolderKanban, href: '/projects', words: 'تعریف ایجاد پروژه جدید ساخت' },
        ...tool('نمای کلی پروژه', LayoutDashboard, '/projects/{id}', { words: 'داشبورد وضعیت شناسنامه' }),
        ...tool('اعضای پروژه', Users, '/projects/{id}/team', { words: 'تیم چیدمان نیروها اعضا' }),
        ...tool('کارها و فازها', CheckSquare, '/projects/{id}/tasks', { words: 'فعالیت وظیفه تسک WBS' }),
        ...tool('نمودار گانت', ChartNoAxesGantt, '/projects/{id}/gantt', { words: 'زمان بندی برنامه مسیر بحرانی' }),
        ...tool('مدل BIM و متره', Cuboid, '/projects/{id}/bim', { words: 'نمایشگر IFC طراحی برآورد' }),
        ...tool('خرید و انبار', ShoppingCart, '/projects/{id}/procurement', {
          allowed: buying, count: discrepancies, words: 'فاکتور مصالح تدارکات هزینه',
        }),
        ...(projects.length ? [{
          label: 'بررسی و تأیید', icon: ClipboardCheck, href: '/approvals' + scope,
          count: reviewQueue(state, id).count, words: 'تایید کنترل تغییرات گزارش',
        }] : []),
      ];
  const primaryTitle = onlyPortal ? undefined : 'روند ساخت پروژه';
  const sections: Section[] = [
    ...(!onlyPortal ? [{ title: 'میز کار و پیگیری', icon: Briefcase, words: 'خانه داشبورد کارتابل من امروز تاخیر مدیریت پروژه', items: [
      { label: 'خانه', icon: House, href: '/' + scope, words: 'امروز داشبورد' },
      { label: 'کارتابل من', icon: Briefcase, href: '/workspace', words: 'کارهای من شخصی وظایف' },
      ...tool('بررسی تأخیر', ClockAlert, '/delay?projectId={id}', { global: '/delay', allowed: pid => can(pid, 'view_activity_logs') }),
    ]}] : []),
    { title: 'گزارش و اسناد', icon: FileText, words: 'گزارش‌ها و اسناد', items: [
      ...tool('گزارش‌ها', FileText, '/projects/{id}/reports', { global: '/reports' }),
      ...tool('جلسات و صوت', Mic, '/projects/{id}/meetings', { allowed: meetings, words: 'مکالمات ضبط' }),
      ...tool('تصمیم‌ها و تغییرات', GitBranch, '/projects/{id}/decisions', { global: '/decisions', words: 'درخواست پرونده' }),
      ...tool('فایل‌ها و اسناد', FolderOpen, '/projects/{id}/files'),
      ...tool('شواهد اسناد', FileCheck2, '/projects/{id}/files/evidence', { allowed: pid => can(pid, 'manage_files') }),
    ]},
    { title: 'تیم و ارتباطات', icon: Users, words: 'تیم و دسترسی‌ها سازمان', items: [
      ...(projects.length ? [{ label: 'گفت‌وگو', icon: MessageSquare, href: '/chat', words: 'چت پیام' }] : []),
      ...tool('چارت سازمانی', Network, '/projects/{id}/organization'),
      ...tool('جدول مسئولیت‌ها', ClipboardCheck, '/projects/{id}/team/responsibilities', { allowed: approvals }),
      { label: 'بانک افراد', icon: Building2, href: '/teams' + scope },
      { label: 'نقش‌ها و دسترسی‌ها', icon: ShieldCheck, href: '/teams/roles' + scope },
      { label: 'ارزیابی مهارت', icon: Award, href: '/teams/skills' + scope },
    ]},
    { title: 'دانش و ابزارها', icon: BookOpen, words: 'ابزارها و سوابق', items: [
      { label: 'پرسش مهندسی', icon: Search, href: '/ask' + scope, words: 'جستجو پرسش پاسخ مقررات ملی مباحث ساختمان' },
      { label: 'بانک دانش', icon: BookOpen, href: '/knowledge' + scope, words: 'مقررات ملی ساختمان راهنما RAG فرم الگو' },
      { label: 'کتابخانهٔ فهرست‌بها', icon: BookOpen, href: '/rate-library' + scope, words: 'نرخ قیمت' },
      ...tool('ارزیابی پژوهش', FlaskConical, '/research/evaluation?projectId={id}'),
      ...tool('تاریخچهٔ تغییرات', Activity, '/projects/{id}/audit', {
        allowed: pid => can(pid, 'view_activity_logs') || approvals(pid) || admin(pid), global: '/audit',
      }),
      { label: 'سوابق فعالیت من', icon: Activity, href: '/activity' },
    ]},
  ];
  const actions: Destination[] = [
    ...tool('ثبت کار', CheckSquare, '/projects/{id}/tasks/new', { allowed: pid => can(pid, 'assign_tasks') }),
    ...tool('ثبت گزارش', FileText, '/reports/new?projectId={id}'),
    ...tool('ضبط یا بارگذاری جلسه', Mic, '/projects/{id}/meetings/record', { allowed: meetings }),
    ...tool('درخواست تغییر', GitBranch, '/projects/{id}/decisions/new'),
    ...tool('افزودن همکار', UserPlus, '/teams/users?projectId={id}', { allowed: pid => can(pid,'manage_members') }),
    { label: 'ایجاد پروژه', icon: FolderKanban, href: '/projects/new' },
  ];
  if (portal.length) {
    const links = portal.map(p => ({ label: p.title, icon: Building2, href: '/projects/' + p.id + '/client' }));
    if (onlyPortal) primary.push(...links);
    else sections.unshift({ title: 'پروژه‌های مشترک', icon: Building2, items: links });
  }
  const visible = sections.filter(group => group.items.length && (!onlyPortal || group.title === 'دانش و ابزارها'));
  const all = [...primary, ...visible.flatMap(g => g.items), ...actions,
    { label: 'گانت شخصی', icon: ChartNoAxesGantt, href: '/workspace/gantt' },
    { label: 'تنظیمات', icon: Settings, href: '/settings' },
    { label: 'اعلان‌ها', icon: Bell, href: '/notifications' },
  ];
  return { primary, primaryTitle, sections: visible, actions, all };
}

type Menu = ReturnType<typeof navigation>;
export function activeLink(menu: Menu, pathname: string) {
  const visible = [...menu.primary, ...menu.sections.flatMap(group => group.items)];
  if (pathname.startsWith('/reports/')) {
    return visible.find(item => item.href.endsWith('/reports'))?.href;
  }
  if (pathname.endsWith('/delay')) return visible.find(item => item.href.startsWith('/delay'))?.href;
  const match = visible.filter(d => {
    const url = d.href.split('?')[0];
    return pathname === url || (url !== '/' && pathname.startsWith(url + '/'));
  });
  const primary = match.sort((a,b) => b.href.split('?')[0].length - a.href.split('?')[0].length)[0];
  return primary?.href;
}

export function WorkspaceNav({ menu, pathname, userId, onNavigate, choose, header }: {
  menu: Menu; pathname: string; userId: string; onNavigate: () => void;
  choose: (item: Destination) => void; header?: React.ReactNode;
}) {
  const active = activeLink(menu, pathname);
  const railOrder = ['گزارش و اسناد', 'تیم و ارتباطات', 'میز کار و پیگیری', 'دانش و ابزارها'];
  const orderedSections = [...menu.sections].sort((a, b) => {
    const ai = railOrder.indexOf(a.title);
    const bi = railOrder.indexOf(b.title);
    return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
  });
  const primaryDomain: Section = {
    title: menu.primaryTitle ?? 'خانه و پروژه‌ها',
    icon: FolderKanban,
    words: 'روند ساخت پروژه پروژه‌ها برنامه اجرا',
    items: menu.primary,
  };
  const domains: Section[] = [
    ...(menu.primary.length ? [primaryDomain] : []),
    ...orderedSections,
  ];
  const activeDomainTitle = menu.primary.some(i => i.href === active)
    ? primaryDomain.title
    : orderedSections.find(g => g.items.some(i => i.href === active))?.title ?? domains[0]?.title ?? '';
  const [selectedTitle, setSelectedTitle] = useState<string>(activeDomainTitle);
  const selectedDomain = domains.find(d => d.title === selectedTitle) ?? domains[0];
  const [query, setQuery] = useState('');
  const searchInput = useRef<HTMLInputElement>(null);
  const navRef = useRef<HTMLElement>(null);
  const term = normalize(query);
  const searching = term.length > 0;
  const matches = (item: Destination) => normalize(item.label + ' ' + (item.words ?? '')).includes(term);
  const searchResults = domains.map(group => ({
    ...group,
    items: normalize(group.title + ' ' + (group.words ?? '')).includes(term) ? group.items : group.items.filter(matches),
  })).filter(group => group.items.length > 0);
  function updateQuery(value: string) {
    setQuery(value);
    if (navRef.current) navRef.current.scrollTop = 0;
  }
  const key = 'jw-favorites-' + userId;
  const [favorites, setFavorites] = useState<string[]>(() => {
    try {
      const stored = JSON.parse(localStorage.getItem(key) || '[]');
      return Array.isArray(stored) ? stored : [];
    } catch { return []; }
  });
  useEffect(() => {
    const sync = (event: Event) => {
      const detail = (event as CustomEvent<{key: string; values: string[]}>).detail;
      if (detail.key === key) setFavorites(detail.values);
    };
    window.addEventListener('jointwork-favorites', sync);
    return () => window.removeEventListener('jointwork-favorites', sync);
  }, [key]);
  const pinned = orderedSections.flatMap(g => g.items).filter(i => favorites.includes(i.label));
  function toggle(label: string) {
    const next = favorites.includes(label) ? favorites.filter(x => x !== label) : [...favorites, label];
    window.dispatchEvent(new CustomEvent('jointwork-favorites', { detail: { key, values: next } }));
    try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* Session-only in private mode. */ }
  }
  function row(item: Destination, pinnable = false, shortcut = false) {
    const Icon = item.icon;
    const current = active === item.href && (searching || shortcut || !favorites.includes(item.label) || !pinnable);
    const starred = favorites.includes(item.label);
    const style = 'flex min-h-9 flex-1 items-center gap-2.5 text-start px-2.5 py-1.5 min-w-0 rounded-lg';
    const contents = <>
      <Icon className={`size-4 shrink-0 ${current ? 'text-white' : 'text-slate-400'}`} />
      <span className="truncate">{item.label}</span>
      {!!item.count && <span className="ms-auto px-1.5 rounded-md bg-white/15 text-[0.72rem]">{toPersianDigits(item.count)}</span>}
    </>;
    return <div key={item.href} className={`group flex items-center rounded-lg text-xs ${current ? 'bg-[#0E7C7B] font-semibold text-white' : 'font-normal text-slate-200 hover:bg-white/8'}`}>
      {item.choices ? <button className={style} onClick={() => choose(item)}>{contents}</button>
        : <Link className={style} href={item.href} aria-current={current ? 'page' : undefined} onClick={onNavigate}>{contents}</Link>}
      {pinnable && <button type="button" aria-pressed={starred} aria-label={(starred ? 'حذف از میان‌برها' : 'افزودن به میان‌برها') + '، ' + item.label}
        className={`shrink-0 p-2 rounded-lg hover:bg-white/10 ${starred ? 'text-amber-300' : 'text-slate-400 lg:opacity-0 lg:group-hover:opacity-100 lg:focus-visible:opacity-100'}`}
        onClick={() => toggle(item.label)}><Star className="size-4" fill={starred ? 'currentColor' : 'none'} /></button>}
    </div>;
  }
  const isPrimaryRail = (domain: Section) => menu.primary.length > 0 && domain.title === primaryDomain.title;
  return <div className="flex min-h-0 flex-1 flex-row">
    <nav aria-label="بخش‌های اصلی" data-testid="erp-icon-rail"
      className="flex w-14 shrink-0 flex-col items-center border-e border-white/10 bg-[#0B1C2A] py-3">
      <div className="flex flex-col items-center gap-1.5">
        {domains.map((domain, index) => {
          const Icon = domain.icon;
          const selected = !searching && selectedDomain?.title === domain.title;
          const containsActive = activeDomainTitle === domain.title;
          const showDivider = index === 0 && isPrimaryRail(domain) && domains.length > 1;
          return <div key={domain.title} className="flex flex-col items-center">
            <button type="button"
              aria-label={domain.title}
              aria-pressed={selected}
              title={domain.title}
              onClick={() => {
                setSelectedTitle(domain.title);
                if (searching) updateQuery('');
                if (navRef.current) navRef.current.scrollTop = 0;
              }}
              className={`group relative flex size-10 items-center justify-center rounded-xl transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-300 ${
                selected
                  ? 'bg-[#0E7C7B] text-white shadow-sm'
                  : containsActive
                    ? 'bg-white/10 text-teal-300 hover:bg-white/15'
                    : 'text-slate-400 hover:bg-white/10 hover:text-white'
              }`}>
              <Icon className="size-[19px]" aria-hidden="true" />
              {!selected && containsActive && (
                <span aria-hidden="true" className="absolute -start-1 top-1/2 h-4 w-1 -translate-y-1/2 rounded-full bg-teal-300" />
              )}
              <span role="tooltip" className="pointer-events-none invisible absolute start-full top-1/2 z-40 ms-2.5 -translate-y-1/2 whitespace-nowrap rounded-lg border border-white/10 bg-[#0B1C2A] px-2.5 py-1.5 text-[0.72rem] font-medium text-white opacity-0 shadow-lg transition-opacity group-hover:visible group-hover:opacity-100 group-focus-visible:visible group-focus-visible:opacity-100">
                {domain.title}
              </span>
            </button>
            {showDivider && <span aria-hidden="true" className="my-2 h-px w-7 bg-white/15" />}
          </div>;
        })}
      </div>
    </nav>
    <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-[#0F2537] pb-14">
      {header}
      <div className="px-3 pt-3 pb-1 shrink-0">
        <div role="search" aria-label="جست‌وجو در منو" className="flex items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-3 focus-within:border-teal-300">
          <Search className="size-4 shrink-0 text-teal-300" aria-hidden="true" />
          <input ref={searchInput} type="search" aria-label="جست‌وجو در منو" placeholder="جست‌وجو در منو…"
            value={query} onChange={e => updateQuery(e.target.value)}
            className="min-w-0 flex-1 bg-transparent py-2 text-xs text-white outline-none placeholder:text-slate-400 [&::-webkit-search-cancel-button]:hidden" />
          {query && <button type="button" aria-label="پاک کردن جست‌وجوی منو" className="rounded-md p-1 text-slate-300 hover:bg-white/10 hover:text-white"
            onClick={() => { updateQuery(''); searchInput.current?.focus(); }}><X className="size-4" aria-hidden="true" /></button>}
        </div>
      </div>
      <nav ref={navRef} aria-label="ناوبری" className="min-h-0 flex-1 overflow-y-auto px-3 py-2 space-y-2">
        {searching ? (
          searchResults.length ? (
            <div className="space-y-2.5">
              {searchResults.map(group => {
                const Icon = group.icon;
                return <div key={group.title} className="space-y-0.5">
                  <div className="flex items-center gap-2 px-2.5 py-1 text-[0.72rem] font-medium text-teal-300/90">
                    <Icon className="size-3.5 shrink-0" />{group.title}
                  </div>
                  {group.items.map(item => row(item, !isPrimaryRail(group)))}
                </div>;
              })}
            </div>
          ) : (
            <p role="status" className="px-3 py-4 text-center text-xs text-slate-300">نتیجه‌ای در منو پیدا نشد.</p>
          )
        ) : (
          <>
            {selectedDomain && (
              <div className="space-y-0.5">
                <div className="px-2.5 pb-1.5 text-[0.75rem] font-semibold text-teal-300">{selectedDomain.title}</div>
                {selectedDomain.items.map(item => row(item, !isPrimaryRail(selectedDomain)))}
              </div>
            )}
            {!!pinned.length && (
              <div className="space-y-0.5 border-t border-white/10 pt-2.5">
                <div className="px-2.5 pb-0.5 text-[0.72rem] text-slate-400">میان‌برهای من</div>
                {pinned.map(item => row(item, true, true))}
              </div>
            )}
          </>
        )}
      </nav>
    </div>
  </div>;
}

export type Picker = 'search' | 'create' | Destination;
function normalize(s: string) {
  return s.normalize('NFKD').toLowerCase().replace(/ي/g,'ی').replace(/ك/g,'ک').replace(/[\s\u200c\u064b-\u065f\u0670]/g,'');
}

export function NavigationDialog({ mode, menu, state, choose, close }: {
  mode: Picker; menu: Menu; state: JointworkState; choose: (item: Destination) => void; close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(0);
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    el.querySelector('input')?.focus();
    return () => el.close();
  }, []);
  const title = mode === 'search' ? 'جست‌وجو' : mode === 'create' ? 'ثبت جدید' : 'انتخاب پروژه برای «' + mode.label + '»';
  const results: Array<Destination & { hint?: string }> = [];
  if (typeof mode === 'object') {
    for (const p of mode.choices ?? []) {
      results.push({ label: p.title, icon: Building2, href: mode.href.replace('{id}', p.id) });
    }
  } else if (mode === 'create') {
    results.push(...menu.actions);
  } else {
    results.push(...menu.all);
    const titles = new Map(state.projects.map(p => [p.id, p.title]));
    for (const p of state.projects) results.push({ label: p.title, icon: FolderKanban, href: '/projects/' + p.id, hint: 'پروژه' });
    for (const t of state.tasks) results.push({ label: t.title, icon: CheckSquare,
      href: '/projects/' + t.projectId + '/tasks/' + t.id, hint: titles.get(t.projectId) });
  }
  const matches = results.filter(r => normalize(r.label + ' ' + (r.words ?? '')).includes(normalize(query)));
  function select(item: Destination) {
    if (item.choices) choose(item);
    else { close(); router.push(item.href); }
  }
  return <dialog ref={dialog} onCancel={close} aria-label={title} data-testid="erp-quick-jump-modal"
    onClick={e => { if (e.target === e.currentTarget) close(); }}
    className="m-auto w-[min(94vw,30rem)] rounded-2xl bg-white text-[#0F2537] shadow-2xl backdrop:bg-slate-950/45">
    <div className="p-4">
      <div className="flex items-center justify-between gap-3 mb-2"><h2 className="font-bold text-lg">{title}</h2>
        <button type="button" aria-label="بستن" onClick={close} className="rounded-lg p-2 hover:bg-slate-100"><X className="size-5" /></button>
      </div>
      {mode !== 'create' && <label className="flex items-center rounded-lg border border-slate-300 px-3 gap-2 focus-within:border-[#0E7C7B]">
        <Search className="size-4 shrink-0 text-slate-500" />
        <input aria-label="جست‌وجو" className="min-w-0 flex-1 py-2 text-sm outline-none" placeholder={mode === 'search' ? 'نام پروژه، کار یا ابزار…' : 'نام پروژه…'}
          value={query} onChange={e => { setQuery(e.target.value); setCursor(0); }}
          onKeyDown={e => {
            if (!matches.length || e.nativeEvent.isComposing) return;
            if (e.key === 'Enter') select(matches[cursor] ?? matches[0]);
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              const next = (cursor + (e.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length;
              setCursor(next);
              dialog.current?.querySelectorAll('[data-result]')[next]?.scrollIntoView({block:'nearest'});
            }
          }}/>
      </label>}
      <div className="mt-2 max-h-[52dvh] overflow-y-auto">
        {matches.map((item, index) => {
          const Icon = item.icon;
          return <button key={item.href + item.label} type="button" data-result onClick={() => select(item)}
            className={`flex w-full items-center gap-3 p-3 text-start text-sm rounded-lg hover:bg-slate-100 ${mode !== 'create' && index === cursor ? 'bg-[#E6F6F3] text-[#0B5D56]' : ''}`}>
            <Icon className="size-4 shrink-0" /><span className="truncate">{item.label}</span>
            {item.hint && <span className="ms-auto text-xs text-slate-500 truncate">{item.hint}</span>}
            {item.choices && <ChevronLeft className="ms-auto size-4" />}
          </button>;
        })}
        {!matches.length && <p className="p-5 text-center text-sm text-slate-500">نتیجه‌ای پیدا نشد.</p>}
      </div>
    </div>
  </dialog>;
}
