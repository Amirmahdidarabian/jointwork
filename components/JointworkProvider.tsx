'use client';

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AiProviderSettings,
  AuditEvent,
  BimModelVersion,
  BimQuantityMapping,
  ChangeCostEstimate,
  ChatChannel,
  ChatMessage,
  DecisionItem,
  DelayInvestigation,
  DisciplineRubric,
  MaterialUsageRecord,
  MeetingRecord,
  NotificationItem,
  PermissionKey,
  ProcurementDiscrepancy,
  Project,
  ProjectFile,
  ProjectFolder,
  ProjectMembership,
  ProjectPhase,
  ProjectRole,
  ProjectRolePermissions,
  ProjectTeam,
  PurchaseInvoice,
  PurchaseRecord,
  Report,
  ScheduleConflict,
  ScheduleOfRatesCatalog,
  ScoreRevisionRecord,
  SkillAssessment,
  Task,
  User,
  UserActivityEvent,
  UserAppearancePreferences,
} from '@/lib/types';
import type { EmployeePerformanceSummary } from '@/lib/recommendations';

export interface AccountSummary {
  id: string;
  fullName: string;
  jobTitle: string;
  email: string;
  avatarInitials: string;
  avatarColor: string;
}

export interface EligibleRecipient {
  userId: string;
  fullName: string;
  roleLabel: string;
  jobTitle: string;
}

export interface JointworkState {
  currentUser: User;
  myRoles: Record<string, ProjectRole>;
  myPreferences: UserAppearancePreferences;
  aiSettings: AiProviderSettings;
  users: User[];
  projects: Project[];
  teams: ProjectTeam[];
  memberships: ProjectMembership[];
  rolePermissions: ProjectRolePermissions[];
  rubrics: DisciplineRubric[];
  skillAssessments: SkillAssessment[];
  scoreRevisions: ScoreRevisionRecord[];
  phases: ProjectPhase[];
  tasks: Task[];
  meetings: MeetingRecord[];
  chatChannels: ChatChannel[];
  chatMessages: ChatMessage[];
  reports: Report[];
  decisions: DecisionItem[];
  folders: ProjectFolder[];
  files: ProjectFile[];
  notifications: NotificationItem[];
  auditEvents: AuditEvent[];
  // New module collections
  purchases: PurchaseRecord[];
  purchaseInvoices: PurchaseInvoice[];
  materialUsages: MaterialUsageRecord[];
  procurementDiscrepancies: ProcurementDiscrepancy[];
  bimVersions: BimModelVersion[];
  bimLibraries: Record<string, import('@/lib/bimLibrary').ProjectBimLibrary>;
  bimCoordinateSystems: Record<string, import('@/lib/bimCoordinates').ProjectCoordinateSystem>;
  rateCatalogs: ScheduleOfRatesCatalog[];
  bimMappings: BimQuantityMapping[];
  costEstimates: ChangeCostEstimate[];
  delayInvestigations: DelayInvestigation[];
  activityEvents: UserActivityEvent[];
  scheduleConflictsByProject: Record<string, ScheduleConflict[]>;
  employeePerformanceByUser: Record<string, EmployeePerformanceSummary>;
  eligibleRecipientsByProject: Record<string, EligibleRecipient[]>;
  integrations: {
    geminiConfigured: boolean;
    ifcWorkerConfigured: boolean;
    taxProviderConfigured: boolean;
    ollamaBaseUrl?: string;
  };
}

export type JointworkToast = { message: string; tone: 'success' | 'error' | 'info' } | null;

interface JointworkContextValue {
  state: JointworkState | null;
  accounts: AccountSummary[];
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  switchAccount: (userId: string) => Promise<void>;
  updateAppearance: (patch: Partial<UserAppearancePreferences>) => Promise<void>;
  apiFetch: (input: string, init?: RequestInit) => Promise<Response>;
  getUser: (userId: string | null | undefined) => User | undefined;
  getProject: (projectId: string | null | undefined) => Project | undefined;
  can: (projectId: string, permission: PermissionKey) => boolean;
  showToast: (message: string, tone?: 'success' | 'error' | 'info') => void;
}

const JointworkContext = createContext<JointworkContextValue | null>(null);
const JointworkToastContext = createContext<JointworkToast>(null);

export function JointworkProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<JointworkState | null>(null);
  const [accounts, setAccounts] = useState<AccountSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ message: string; tone: 'success' | 'error' | 'info' } | null>(
    null
  );

  // Hold server-verified Bearer token strictly in React memory (never localStorage)
  const tokenRef = useRef<string | null>(null);

  const showToast = useCallback(
    (message: string, tone: 'success' | 'error' | 'info' = 'success') => {
      setToast({ message, tone });
      window.setTimeout(() => {
        setToast((prev) => (prev?.message === message ? null : prev));
      }, 4200);
    },
    []
  );

  const apiFetch = useCallback(async (input: string, init?: RequestInit) => {
    const headers = new Headers(init?.headers || {});
    headers.set('X-Requested-With', 'Jointwork');
    if (tokenRef.current) {
      headers.set('Authorization', `Bearer ${tokenRef.current}`);
    }
    return fetch(input, {
      ...init,
      headers,
      credentials: 'include',
    });
  }, []);

  const fetchJointworkState = useCallback(async () => {
    const ensureSession = async () => {
      const sessionRes = await fetch('/api/auth/session', { credentials: 'include' });
      if (!sessionRes.ok) {
        throw new Error('خطا در برقراری نشست کاربری');
      }
      const sessionJson = (await sessionRes.json()) as {
        token: string;
        accounts: AccountSummary[];
      };
      tokenRef.current = sessionJson.token;
      setAccounts(sessionJson.accounts ?? []);
    };

    if (!tokenRef.current) {
      await ensureSession();
    }

    let res = await apiFetch('/api/state');
    if (res.status === 401) {
      tokenRef.current = null;
      await ensureSession();
      res = await apiFetch('/api/state');
    }
    if (!res.ok) {
      const errBody = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(errBody.error || 'خطا در بارگذاری اطلاعات پروژه');
    }
    return (await res.json()) as JointworkState;
  }, [apiFetch]);

  const loadState = useCallback(async () => {
    try {
      setError(null);
      const data = await fetchJointworkState();
      setState(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطای ارتباط با سرور');
    } finally {
      setLoading(false);
    }
  }, [fetchJointworkState]);

  useEffect(() => {
    let active = true;
    fetchJointworkState()
      .then((data) => {
        if (!active) return;
        setError(null);
        setState(data);
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'خطای ارتباط با سرور');
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchJointworkState]);

  // Apply account-scoped UI style, font pairing, and base font size immediately on <html>
  const activeUiStyle = state?.myPreferences?.uiStyle || 'classic_navy';
  const activeFontSize = state?.myPreferences?.fontSizePx || 17;
  const activeFontPairing = state?.myPreferences?.fontPairing || 'sultan_nazanin';
  const activeCompact = Boolean(state?.myPreferences?.compactDensity);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.uiStyle = activeUiStyle;
    root.dataset.fontPairing = activeFontPairing;
    root.dataset.density = activeCompact ? 'compact' : 'comfortable';
    root.style.fontSize = `${Math.min(22, Math.max(14, activeFontSize))}px`;
  }, [activeUiStyle, activeFontSize, activeFontPairing, activeCompact]);

  // Observe browser online/offline transitions as browser_observed activity events
  useEffect(() => {
    const reportConnectionChange = (online: boolean) => {
      if (!tokenRef.current) return;
      void apiFetch('/api/activity', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category: 'connection',
          source: 'browser_observed',
          outcome: online ? 'success' : 'failed',
          actionLabel: online ? 'برقراری مجدد اتصال شبکه در مرورگر' : 'قطع اتصال شبکه در مرورگر',
          detail: online
            ? 'رویداد online مرورگر ثبت شد.'
            : 'رویداد offline مرورگر هنگام کار کاربر ثبت شد.',
        }),
      }).catch(() => undefined);
    };

    const handleOffline = () => reportConnectionChange(false);
    const handleOnline = () => reportConnectionChange(true);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
    };
  }, [apiFetch]);

  const switchAccount = useCallback(
    async (userId: string) => {
      setLoading(true);
      try {
        const res = await fetch('/api/auth/session', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'Jointwork',
          },
          credentials: 'include',
          body: JSON.stringify({ userId }),
        });
        if (!res.ok) {
          const errBody = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(errBody.error || 'خطا در تغییر حساب کاربری');
        }
        const json = (await res.json()) as { user: User; token: string };
        tokenRef.current = json.token;
        await loadState();
        showToast(`حساب کاربری به «${json.user.fullName}» تغییر یافت.`, 'info');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'خطا در تغییر حساب', 'error');
        setLoading(false);
      }
    },
    [loadState, showToast]
  );

  const usersById = useMemo(
    () => new Map((state?.users ?? []).map((u) => [u.id, u])),
    [state?.users]
  );

  const projectsById = useMemo(
    () => new Map((state?.projects ?? []).map((p) => [p.id, p])),
    [state?.projects]
  );

  const getUser = useCallback(
    (userId: string | null | undefined) => {
      if (!userId) return undefined;
      return usersById.get(userId);
    },
    [usersById]
  );

  const getProject = useCallback(
    (projectId: string | null | undefined) => {
      if (!projectId) return undefined;
      return projectsById.get(projectId);
    },
    [projectsById]
  );

  const can = useCallback(
    (projectId: string, permission: PermissionKey) => {
      if (!state) return false;
      const role = state.myRoles[projectId];
      if (!role) return false;
      if (permission === 'verify_invoices' && state.currentUser.isFinanceReviewer) {
        return true;
      }
      const matrix = state.rolePermissions.find((rp) => rp.projectId === projectId);
      if (!matrix) return role === 'project_manager';
      return Boolean(matrix.roles[role]?.[permission]);
    },
    [state]
  );

  const updateAppearance = useCallback(
    async (patch: Partial<UserAppearancePreferences>) => {
      // Optimistically apply immediately
      setState((prev) =>
        prev
          ? {
              ...prev,
              myPreferences: {
                ...prev.myPreferences,
                ...patch,
              },
            }
          : prev
      );
      try {
        const res = await apiFetch('/api/settings', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ appearance: patch }),
        });
        if (!res.ok) {
          const err = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(err.error || 'خطا در ذخیره تنظیمات ظاهری');
        }
        const data = (await res.json()) as { appearance?: UserAppearancePreferences };
        if (data.appearance) {
          setState((prev) => (prev ? { ...prev, myPreferences: data.appearance! } : prev));
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'خطا در ذخیره تنظیمات', 'error');
      }
    },
    [apiFetch, showToast]
  );

  const contextValue = useMemo<JointworkContextValue>(
    () => ({
      state,
      accounts,
      loading,
      error,
      refresh: loadState,
      switchAccount,
      updateAppearance,
      apiFetch,
      getUser,
      getProject,
      can,
      showToast,
    }),
    [state, accounts, loading, error, loadState, switchAccount, updateAppearance, apiFetch, getUser, getProject, can, showToast]
  );

  return (
    <JointworkContext.Provider value={contextValue}>
      <JointworkToastContext.Provider value={toast}>
        {children}
      </JointworkToastContext.Provider>
    </JointworkContext.Provider>
  );
}

export function useJointwork(): JointworkContextValue {
  const ctx = useContext(JointworkContext);
  if (!ctx) {
    throw new Error('useJointwork must be used within JointworkProvider');
  }
  return ctx;
}

export function useJointworkToast(): JointworkToast {
  return useContext(JointworkToastContext);
}
