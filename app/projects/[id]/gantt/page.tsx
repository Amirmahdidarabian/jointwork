'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { ClipboardCheck, FolderKanban } from 'lucide-react';
import { useJointwork } from '@/components/JointworkProvider';
import { PermissionDenied, ProjectSubNav } from '@/components/ui/JointworkPrimitives';
import { toPersianDigits } from '@/lib/jalali';
import { reviewQueue } from '@/lib/workflow';

type ModalBackdropMode = 'none' | 'blur' | 'soft';

export default function ProjectGanttPage() {
  const id = String(useParams()?.id || '');
  const { state, refresh, apiFetch, commitGantt } = useJointwork();
  const project = state?.projects.find((p) => p.id === id);

  const frame = useRef<HTMLIFrameElement>(null);
  const observerRef = useRef<MutationObserver | null>(null);

  const [expanded, setExpanded] = useState(false);
  const [modalBackdrop, setModalBackdrop] = useState<ModalBackdropMode>('none');

  const attach = useCallback(
    (element: HTMLIFrameElement | null) => {
      frame.current = element;
      if (element) {
        Object.assign(element, {
          ganttRequest: (action: string, options: RequestInit) =>
            apiFetch(
              '/api/gantt-v14?projectId=' +
                encodeURIComponent(id) +
                (action === 'status' ? '&action=status' : ''),
              options
            ),
          ganttSave: (payload: string) => commitGantt(id, payload),
        });
      }
    },
    [id, apiFetch, commitGantt]
  );

  // Sync open <dialog> state inside the same-origin Gantt iframe so the parent shell blurs too
  const bindDialogObserver = useCallback(() => {
    observerRef.current?.disconnect();
    observerRef.current = null;
    try {
      const doc = frame.current?.contentDocument;
      if (!doc?.body) return;

      const syncBackdrop = () => {
        const openDialog = doc.querySelector('dialog[open]');
        if (!openDialog) {
          setModalBackdrop('none');
          return;
        }
        setModalBackdrop(
          openDialog.classList.contains('task-detail-dialog') ? 'soft' : 'blur'
        );
      };

      const observer = new MutationObserver(syncBackdrop);
      observer.observe(doc.body, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ['open', 'class'],
      });
      observerRef.current = observer;
      syncBackdrop();
    } catch {
      setModalBackdrop('none');
    }
  }, []);

  const closeActiveIframeDialog = useCallback(() => {
    try {
      const doc = frame.current?.contentDocument;
      const openDialogs = doc?.querySelectorAll('dialog[open]');
      if (!openDialogs?.length) {
        setModalBackdrop('none');
        return;
      }
      const topDialog = openDialogs[openDialogs.length - 1] as HTMLDialogElement;
      const cancelEvent = new Event('cancel', { cancelable: true });
      if (topDialog.dispatchEvent(cancelEvent) && typeof topDialog.close === 'function') {
        topDialog.close();
      }
    } catch {
      setModalBackdrop('none');
    }
  }, []);

  useEffect(() => {
    return () => {
      observerRef.current?.disconnect();
      observerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (
        e.origin !== location.origin ||
        e.source !== frame.current?.contentWindow ||
        e.data?.projectId !== id
      ) {
        return;
      }
      if (e.data.type === 'jointwork-gantt-saved') void refresh();
      if (e.data.type === 'jointwork-gantt-expand') setExpanded(e.data.expanded === true);
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [id, refresh]);

  // Fit iframe cleanly to 100% of remaining viewport height (zero dead bottom gap)
  useEffect(() => {
    const element = frame.current;
    if (!element || expanded) return;
    const fit = () => {
      const top = Math.max(0, element.getBoundingClientRect().top + window.scrollY);
      element.style.height = Math.max(380, Math.floor(window.innerHeight - top)) + 'px';
    };
    const observer = new ResizeObserver(fit);
    observer.observe(document.body);
    if (element.previousElementSibling) observer.observe(element.previousElementSibling);
    fit();
    const raf = requestAnimationFrame(fit);
    window.addEventListener('resize', fit);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', fit);
      observer.disconnect();
      element.style.removeProperty('height');
    };
  }, [expanded, project?.id]);

  // Re-bind observer if the iframe was already ready before effect ran
  useEffect(() => {
    bindDialogObserver();
  }, [bindDialogObserver, id]);

  if (!state) return null;
  if (!project) return <PermissionDenied />;

  const pendingCount = reviewQueue(state, id).count;
  const showParentBackdrop = !expanded && modalBackdrop !== 'none';

  return (
    <div className="flex flex-col flex-1 min-h-0 w-full bg-white">
      {/* Crisp Full-Width ERP Gantt Header */}
      <div className="shrink-0 bg-white border-b border-slate-200 px-3 sm:px-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <h1 className="sr-only">نمودار گانت {project.title}</h1>
          <Link
            href={'/projects/' + encodeURIComponent(id)}
            className="hidden md:inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-[#0E7C7B] transition-colors pl-3 border-l border-slate-200 shrink-0"
            title="نمای کلی پروژه"
          >
            <FolderKanban className="w-3.5 h-3.5" />
            <span className="max-w-[160px] truncate">{project.title}</span>
          </Link>
          <div className="min-w-0 [&>nav]:mb-0 [&>nav]:border-0 [&>nav]:gap-x-4 sm:[&>nav]:gap-x-5 [&_a]:py-2.5 [&_a]:text-xs sm:[&_a]:text-[13px] [&_a]:whitespace-nowrap">
            <ProjectSubNav projectId={id} />
          </div>
        </div>

        <Link
          href={'/approvals?projectId=' + encodeURIComponent(id)}
          className={`shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
            pendingCount > 0
              ? 'bg-amber-50 border-amber-200 text-amber-800 hover:bg-amber-100'
              : 'bg-slate-50 border-slate-200 text-slate-600 hover:border-[#0E7C7B] hover:text-[#0E7C7B]'
          }`}
        >
          <ClipboardCheck className="w-3.5 h-3.5 shrink-0" />
          <span className="hidden sm:inline">تغییرات در انتظار</span>
          {pendingCount > 0 && (
            <span className="px-1.5 py-0.5 rounded-full bg-amber-200/80 text-amber-900 text-[10px] font-bold leading-none tabular-nums">
              {toPersianDigits(pendingCount)}
            </span>
          )}
        </Link>
      </div>

      {/* Full-viewport backdrop synced with iframe <dialog open> so TopBar/Sidebar/Header blur too */}
      {showParentBackdrop && (
        <div
          aria-hidden="true"
          onClick={closeActiveIframeDialog}
          className={`fixed inset-0 z-[90] transition-opacity ${
            modalBackdrop === 'soft'
              ? 'bg-[#122637]/20'
              : 'bg-[#142436]/30 backdrop-blur-[2px]'
          }`}
        />
      )}

      {/* Flush Full-Body Gantt Iframe (internals untouched) */}
      <iframe
        ref={attach}
        onLoad={bindDialogObserver}
        key={id}
        title={'گانت ' + project.title}
        src={'/gantt-v14/index.html?v=fast3&projectId=' + encodeURIComponent(id)}
        className={
          expanded
            ? 'fixed inset-0 z-[100] h-dvh w-full bg-white border-0'
            : showParentBackdrop
              ? 'relative z-[100] block w-full border-0 bg-white'
              : 'block w-full border-0 bg-white'
        }
      />
    </div>
  );
}
