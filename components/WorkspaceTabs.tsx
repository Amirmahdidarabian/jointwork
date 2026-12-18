'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { X } from 'lucide-react';
import type { JointworkState } from './JointworkProvider';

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

export function WorkspaceTabs({ current, userId }: { current: WorkspaceTab; userId?: string }) {
  const router = useRouter();
  const [tabs, setTabs] = useState<WorkspaceTab[]>([current]);
  const [restored, setRestored] = useState(false);
  const [pendingHref, setPendingHref] = useState<string | null>(null);
  const closingHref = useRef<string | null>(null);
  const nav = useRef<HTMLElement>(null);
  const activeTab = useRef<HTMLDivElement>(null);
  const focusAfterClose = useRef(false);
  const storageKey = userId ? `jw-page-tabs-${userId}` : null;
  const { href: currentHref, label: currentLabel, context: currentContext, description: currentDescription } = current;
  const activeHref = pendingHref ?? currentHref;
  const visibleTabs = pendingHref ? tabs : includeTab(tabs, current);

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

  useEffect(() => {
    const element = activeTab.current;
    const container = nav.current;
    if (element && container) {
      const tabBounds = element.getBoundingClientRect();
      const navBounds = container.getBoundingClientRect();
      if (tabBounds.left < navBounds.left || tabBounds.right > navBounds.right) {
        element.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
      if (focusAfterClose.current) element.querySelector('a')?.focus();
    }
    focusAfterClose.current = false;
  }, [activeHref, tabs]);

  function closeTab(href: string) {
    const index = visibleTabs.findIndex(tab => tab.href === href);
    if (index === -1 || (visibleTabs.length === 1 && href === '/')) return;
    const remaining = visibleTabs.filter(tab => tab.href !== href);
    focusAfterClose.current = true;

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

  return (
    <nav ref={nav} aria-label="صفحات باز" data-testid="workspace-tabs"
      className="jw-workspace-tabs flex h-8 min-w-0 items-stretch overflow-x-auto overflow-y-hidden px-2.5 sm:px-3 [scrollbar-width:thin] [&::-webkit-scrollbar]:h-1">
      {visibleTabs.map(tab => {
        const active = tab.href === activeHref;
        const closable = visibleTabs.length > 1 || tab.href !== '/';
        return <div key={tab.href} ref={active ? activeTab : undefined} data-active={active}
          className={`jw-workspace-tab group flex h-full min-w-[6.5rem] max-w-[13rem] shrink-0 items-center gap-0.5 px-2 text-xs ${active ? 'font-semibold text-[#0F2537]' : 'font-medium text-slate-600'}`}>
          <Link href={tab.href} aria-current={active ? 'page' : undefined} title={tabTitle(tab)}
            className="flex h-full min-w-0 flex-1 items-center truncate px-1">
            <span className="truncate">{tab.label}{tab.context && <span className="font-normal text-slate-500"> · {tab.context}</span>}</span>
          </Link>
          {closable && <button type="button" aria-label={`بستن تب ${tab.label}`} title={`بستن ${tab.label}`}
            onClick={() => closeTab(tab.href)}
            className="inline-flex size-5 shrink-0 items-center justify-center rounded-full text-slate-500 transition-colors hover:bg-slate-200 hover:text-slate-700">
            <X className="size-3" aria-hidden="true" />
          </button>}
        </div>;
      })}
    </nav>
  );
}
