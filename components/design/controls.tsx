'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useJointwork } from '@/components/JointworkProvider';
import { DESIGN_ITEM_KINDS, DESIGN_CASE_STATUSES, type DesignCaseStatus } from '@/lib/designChangeTypes';

export const inputClass = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm';
export const primaryClass = 'inline-flex items-center justify-center rounded-lg bg-[#0E7C7B] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0A6261] disabled:opacity-50';
export const secondaryClass = 'inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50';
export const panelClass = 'space-y-3 rounded-xl border border-slate-200 bg-white p-4 sm:p-5';

export function KindOptions() {
  return <>{Object.entries(DESIGN_ITEM_KINDS).map(([key, value]) => <option key={key} value={key}>{value}</option>)}</>;
}

export function CaseStatus({ status }: { status: DesignCaseStatus }) {
  const color = status === 'approved' ? 'bg-teal-100 text-teal-900'
    : ['revision', 'rejected', 'needs_evidence'].includes(status) ? 'bg-amber-100 text-amber-900' : 'bg-slate-100 text-slate-800';
  return <span className={`inline-flex rounded-lg px-2 py-1 text-xs font-semibold ${color}`}>{DESIGN_CASE_STATUSES[status]}</span>;
}

export function useProjectEndpoint<T>(endpoint: string, projectId: string, query = '') {
  const { apiFetch } = useJointwork();
  const [loaded, setLoaded] = useState<{scope:string; data:T}>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const scope = endpoint + '/' + projectId + '/' + (new URLSearchParams(query).get('caseId') || '');
  const data = loaded?.scope === scope ? loaded.data : undefined;
  const sequence = useRef(0);
  const url = `${endpoint}?${new URLSearchParams({ projectId }).toString()}${query}`;
  const reload = useCallback(async (signal?: AbortSignal) => {
    if (!projectId) return;
    const id = ++sequence.current;
    try {
      const response = await apiFetch(url, { cache: 'no-store', signal });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'خطا در بارگذاری اطلاعات');
      if (!signal?.aborted && sequence.current === id) {
        setLoaded({scope, data:result});
        setError('');
      }
    } catch (cause) {
      if (!signal?.aborted && sequence.current === id) setError(cause instanceof Error ? cause.message : 'خطا در بارگذاری اطلاعات');
    }
  }, [apiFetch, projectId, url, scope]);
  useEffect(() => {
    const controller = new AbortController();
    queueMicrotask(() => {
      if (!controller.signal.aborted) void reload(controller.signal);
    });
    return () => controller.abort();
  }, [reload, scope]);
  const send = async (payload: Record<string, unknown>, reloadAfter = true) => {
    setBusy(true);
    setError('');
    try {
      const response = await apiFetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...payload, projectId: projectId || payload.projectId }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'خطا در ثبت عملیات');
      if (reloadAfter) await reload();
      return result;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'خطا در ثبت عملیات');
      return null;
    } finally {
      setBusy(false);
    }
  };
  return { data, error, busy, send, reload };
}

export function fieldsFrom(form: HTMLFormElement) {
  return Object.fromEntries(new FormData(form));
}
