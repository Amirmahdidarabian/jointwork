'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ChevronDown, X } from 'lucide-react';
import type { JointworkState } from './JointworkProvider';
import { toPersianDigits } from '@/lib/jalali';

export type WorkspaceTab = {
  href: string;
  label: string;
  context?: string;
  description?: string;
};

const HOME_TAB: WorkspaceTab = { href: '/', label: 'خانه' };

export function workspaceTabForRoute({ pathname, query, label, projectTitle, state }: {
  pathname: string;
  query: string;
  label: string;
  projectTitle?: string;
  state?: JointworkState | null;
}): WorkspaceTab {
  const params = new URLSearchParams(query);
  params.sort();
  const search = params.toString();
  const tab: WorkspaceTab = { href: pathname + (search ? '?' + search : ''), label, context: projectTitle };
  const [, area, id, subsection, entityId, detail] = pathname.split('/');

  if (area === 'projects' && id && id !== 'new') {
    if (!subsection && projectTitle) {
      tab.label = projectTitle;
      tab.context = undefined;
    } else if (subsection === 'decisions' && entityId && entityId !== 'new') {
      const decision = state?.decisions.find(item => item.id === entityId);
      if (decision) {
        tab.label = decision.code ? `${decision.kind === 'change_request' ? 'درخواست' : 'تصمیم'} ${decision.code}` : decision.title;
        tab.description = decision.title;
      }
    } else if (subsection === 'tasks' && entityId && entityId !== 'new') {
      const task = state?.tasks.find(item => item.id === entityId);
      if (task) tab.label = detail === 'delay' ? `تأخیر · ${task.title}` : task.title;
    } else if (subsection === 'meetings' && entityId && entityId !== 'record') {
      const meeting = state?.meetings.find(item => item.id === entityId);
      if (meeting) tab.label = meeting.title;
    }
  } else if (area === 'reports' && id && id !== 'new') {
    const report = state?.reports.find(item => item.id === id);
    if (report) tab.label = report.title;
  } else if (area === 'teams' && id === 'users' && params.has('userId')) {
    const user = state?.users.find(item => item.id === params.get('userId'));
    if (user) tab.label = user.fullName;
  }

  if (tab.context === tab.label) tab.context = undefined;
  return tab;
}

function includeTab(tabs: WorkspaceTab[], tab: WorkspaceTab) {
  const index = tabs.findIndex(item => item.href === tab.href);
  if (index === -1) return [...tabs, tab];
  const existing = tabs[index];
  if (existing.label === tab.label && existing.context === tab.context && existing.description === tab.description) return tabs;
  return tabs.map((item, i) => i === index ? tab : item);
}

function readTabs(key: string): WorkspaceTab[] {
  try {
    const value: unknown = JSON.parse(sessionStorage.getItem(key) || '[]');
    if (!Array.isArray(value)) return [];
    const tabs = new Map<string, WorkspaceTab>();
    for (const item of value) {
      if (!item || typeof item.href !== 'string' || typeof item.label !== 'string' ||
        !item.href.startsWith('/') || item.href.startsWith('//') || item.href.includes('\\')) continue;
      tabs.set(item.href, {
        href: item.href,
        label: item.label,
        context: typeof item.context === 'string' ? item.context : undefined,
        description: typeof item.description === 'string' ? item.description : undefined,
      });
    }
    return [...tabs.values()];
  } catch {
    return [];
  }
}

function tabTitle(tab: WorkspaceTab) {
  return [tab.label, tab.context, tab.description !== tab.label ? tab.description : undefined].filter(Boolean).join(' · ');
}

function fitTabs(tabs: WorkspaceTab[], widths: number[], activeHref: string, availableWidth: number, overflowWidth: number, minimumTabWidth: number) {
  // Tabs can shrink to their readable minimum before moving into the overflow menu.
  const minimumWidths = widths.map(width => Math.min(width, minimumTabWidth));
  if (tabs.length <= 1 || minimumWidths.reduce((sum, width) => sum + width, 0) <= availableWidth) return tabs.map(tab => tab.href);

  const activeIndex = tabs.findIndex(tab => tab.href === activeHref);
  const capacity = Math.max(0, availableWidth - overflowWidth);
  const shown = new Set<string>();
  let remaining = capacity;
  if (activeIndex !== -1) {
    shown.add(tabs[activeIndex].href);
    remaining = Math.max(0, remaining - minimumWidths[activeIndex]);
  }

  for (const [index, tab] of tabs.entries()) {
    if (shown.has(tab.href)) continue;
    if (minimumWidths[index] > remaining) break;
    shown.add(tab.href);
    remaining -= minimumWidths[index];
  }
  return tabs.filter(tab => shown.has(tab.href)).map(tab => tab.href);
}

function TabText({ tab }: { tab: WorkspaceTab }) {
  return <span className="truncate">{tab.label}{tab.context && <span className="font-normal text-slate-500"> · {tab.context}</span>}</span>;
}

const tabLinkClass = 'flex h-full min-w-0 flex-1 items-center truncate px-1';
const tabCloseClass = 'inline-flex size-5 shrink-0 items-center justify-center rounded-full text-slate-500 transition-colors hover:bg-slate-200 hover:text-slate-700';
const overflowWrapperClass = 'relative flex shrink-0 items-center pe-2.5 sm:pe-3';

export function WorkspaceTabs({ current, userId }: { current: WorkspaceTab; userId?: string }) {
  const router = useRouter();
  const [tabs, setTabs] = useState<WorkspaceTab[]>([current]);
  const [restored, setRestored] = useState(false);
  const [pendingHref, setPendingHref] = useState<string | null>(null);
  const closingHref = useRef<string | null>(null);
  const nav = useRef<HTMLElement>(null);
  const visibleRow = useRef<HTMLDivElement>(null);
  const measurementRow = useRef<HTMLDivElement>(null);
  const overflowMeasurement = useRef<HTMLDivElement>(null);
  const activeTab = useRef<HTMLDivElement>(null);
  const overflowWrapper = useRef<HTMLDivElement>(null);
  const overflowTrigger = useRef<HTMLButtonElement>(null);
  const focusAfterClose = useRef(false);
  const [shownHrefs, setShownHrefs] = useState<string[]>([current.href]);
  const [overflowOpen, setOverflowOpen] = useState(false);
  const storageKey = userId ? `jw-page-tabs-${userId}` : null;
  const { href: currentHref, label: currentLabel, context: currentContext, description: currentDescription } = current;
  const activeHref = pendingHref ?? currentHref;
  const allTabs = pendingHref ? tabs : includeTab(tabs, current);
  const shown = new Set([...shownHrefs, activeHref]);
  const visibleTabs = allTabs.filter(tab => shown.has(tab.href));
  const hiddenTabs = allTabs.filter(tab => !shown.has(tab.href));

  useEffect(() => {
    if (storageKey) {
      const saved = readTabs(storageKey);
      setTabs(previous => previous.reduce(includeTab, saved));
    }
    setRestored(true);
  }, [storageKey]);

  useEffect(() => {
    if (closingHref.current === currentHref) return;
    closingHref.current = null;
    setPendingHref(null);
    setTabs(previous => includeTab(previous, {
      href: currentHref, label: currentLabel, context: currentContext, description: currentDescription,
    }));
  }, [currentHref, currentLabel, currentContext, currentDescription]);

  useEffect(() => {
    if (!restored || !storageKey) return;
    try { sessionStorage.setItem(storageKey, JSON.stringify(tabs)); } catch { /* Keep tabs in memory when storage is unavailable. */ }
  }, [restored, storageKey, tabs]);

  useLayoutEffect(() => {
    const container = nav.current;
    const row = visibleRow.current;
    const measurement = measurementRow.current;
    const overflow = overflowMeasurement.current;
    if (!container || !row || !measurement || !overflow) return;

    function measure() {
      if (!container || !row || !measurement || !overflow || !container.clientWidth) return;
      const style = window.getComputedStyle(row);
      const availableWidth = Math.floor(container.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight));
      const widths = Array.from(measurement.children, element => Math.ceil(element.getBoundingClientRect().width));
      if (!widths.length || widths.length !== allTabs.length || widths.some(width => width === 0)) return;
      const measuredMinimum = parseFloat(window.getComputedStyle(measurement.children[0]).minWidth);
      const minimumTabWidth = Number.isFinite(measuredMinimum) ? Math.ceil(measuredMinimum) : Math.min(...widths);
      const next = fitTabs(allTabs, widths, activeHref, availableWidth, Math.ceil(overflow.getBoundingClientRect().width), minimumTabWidth);
      setShownHrefs(previous => previous.length === next.length && previous.every((href, index) => href === next[index]) ? previous : next);
    }

    measure();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure);
      return () => window.removeEventListener('resize', measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(container);
    observer.observe(measurement);
    observer.observe(overflow);
    for (const element of measurement.children) observer.observe(element);
    return () => observer.disconnect();
  }, [allTabs, activeHref]);

  useEffect(() => {
    if (focusAfterClose.current) activeTab.current?.querySelector('a')?.focus();
    focusAfterClose.current = false;
  }, [activeHref, tabs, shownHrefs]);

  useEffect(() => {
    if (!hiddenTabs.length && overflowOpen) {
      setOverflowOpen(false);
      activeTab.current?.querySelector('a')?.focus();
    }
  }, [hiddenTabs.length, overflowOpen]);

  useEffect(() => {
    if (!overflowOpen) return;
    function closeOutside(event: Event) {
      if (!overflowWrapper.current?.contains(event.target as Node)) setOverflowOpen(false);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setOverflowOpen(false);
        overflowTrigger.current?.focus();
      }
    }
    document.addEventListener('pointerdown', closeOutside);
    document.addEventListener('focusin', closeOutside);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', closeOutside);
      document.removeEventListener('focusin', closeOutside);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [overflowOpen]);

  function closeTab(href: string, fromOverflow = false) {
    const index = allTabs.findIndex(tab => tab.href === href);
    if (index === -1 || (allTabs.length === 1 && href === '/')) return;
    const remaining = allTabs.filter(tab => tab.href !== href);
    if (fromOverflow) overflowTrigger.current?.focus();
    else focusAfterClose.current = true;

    if (href !== activeHref) {
      setTabs(remaining);
      return;
    }

    const target = remaining[Math.min(index, remaining.length - 1)] ?? HOME_TAB;
    closingHref.current = currentHref;
    setPendingHref(target.href);
    setTabs(remaining.length ? remaining : [HOME_TAB]);
    router.replace(target.href);
  }

  function renderTab(tab: WorkspaceTab, measuring = false) {
    const active = tab.href === activeHref;
    const closable = allTabs.length > 1 || tab.href !== '/';
    const flexible = !measuring && visibleTabs.length === 1;
    return <div key={tab.href} ref={active && !measuring ? activeTab : undefined} data-active={active}
      className={`jw-workspace-tab group flex h-full max-w-[13rem] items-center gap-0.5 px-2 text-xs ${flexible ? 'min-w-0' : 'min-w-[6.5rem]'} ${measuring ? 'shrink-0' : 'shrink'} ${active ? 'font-semibold text-[#0F2537]' : 'font-medium text-slate-600'}`}>
      {measuring ? <span className={tabLinkClass}><TabText tab={tab} /></span> :
        <Link href={tab.href} aria-current={active ? 'page' : undefined} title={tabTitle(tab)} className={tabLinkClass}>
          <TabText tab={tab} />
        </Link>}
      {closable && (measuring ? <span className={tabCloseClass}><X className="size-3" /></span> :
        <button type="button" aria-label={`بستن تب ${tab.label}`} title={`بستن ${tab.label}`} onClick={() => closeTab(tab.href)} className={tabCloseClass}>
          <X className="size-3" aria-hidden="true" />
        </button>)}
    </div>;
  }

  return (
    <nav ref={nav} aria-label="صفحات باز" data-testid="workspace-tabs"
      className="jw-workspace-tabs relative flex h-8 min-w-0 items-stretch">
      <div ref={visibleRow} className="flex min-w-0 flex-initial items-stretch overflow-hidden px-2.5 sm:px-3">
        {visibleTabs.map(tab => renderTab(tab))}
      </div>
      {hiddenTabs.length > 0 && <div ref={overflowWrapper} className={overflowWrapperClass}>
        <button ref={overflowTrigger} type="button" aria-label={`${toPersianDigits(hiddenTabs.length)} صفحه دیگر`} title="صفحات دیگر"
          aria-expanded={overflowOpen} aria-controls="workspace-overflow-tabs" onClick={() => setOverflowOpen(open => !open)}
          className={`flex h-full w-12 items-center justify-center gap-1 rounded-md text-xs font-semibold tabular-nums text-slate-700 hover:bg-[var(--jw-tab-hover)] ${overflowOpen ? 'bg-[var(--jw-tab-hover)]' : ''}`}>
          {toPersianDigits(hiddenTabs.length)} <ChevronDown className={`size-3.5 shrink-0 transition-transform ${overflowOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
        </button>
        {overflowOpen && <div id="workspace-overflow-tabs" role="region" aria-label="صفحات دیگر" className="fixed left-1/2 top-[calc(5rem+0.25rem)] z-50 w-[min(20rem,calc(100vw-1rem))] -translate-x-1/2 rounded-xl border border-slate-200 bg-white shadow-lg sm:absolute sm:left-2 sm:top-full sm:mt-1 sm:translate-x-0">
          <div className="border-b border-slate-200 px-3 py-2 text-xs font-semibold text-[#0F2537]">صفحات دیگر ({toPersianDigits(hiddenTabs.length)})</div>
          <div className="max-h-[min(22rem,55vh)] overflow-y-auto p-1.5">
            {hiddenTabs.map(tab => <div key={tab.href} className="flex min-w-0 items-center gap-1 rounded-lg hover:bg-slate-50">
              <Link href={tab.href} title={tabTitle(tab)} onClick={() => setOverflowOpen(false)}
                className="min-w-0 flex-1 truncate px-2.5 py-2 text-xs text-[#0F2537]">
                <TabText tab={tab} />
              </Link>
              <button type="button" aria-label={`بستن تب ${tab.label}`} title={`بستن ${tab.label}`} onClick={() => closeTab(tab.href, true)}
                className="me-1 flex size-7 shrink-0 items-center justify-center rounded-md text-slate-500 hover:bg-slate-200 hover:text-slate-700"><X className="size-3.5" aria-hidden="true" /></button>
            </div>)}
          </div>
        </div>}
      </div>}

      {/* Measure every tab at its natural width without adding hidden tabs to the visible row. */}
      <div aria-hidden="true" className="pointer-events-none invisible absolute inset-0 overflow-hidden">
        <div className="flex h-full w-max items-stretch">
          <div ref={measurementRow} className="flex h-full w-max shrink-0 items-stretch">
            {allTabs.map(tab => renderTab(tab, true))}
          </div>
          <div ref={overflowMeasurement} className={overflowWrapperClass}><span className="w-12 shrink-0" /></div>
        </div>
      </div>
    </nav>
  );
}
