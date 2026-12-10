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
  DisciplineKey,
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

export type AuthStatus = 'loading' | 'unauthenticated' | 'authenticated';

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
  // Module collections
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

interface LoginPayload {
  username: string;
  password: string;
}

interface RegisterPayload {
  fullName: string;
  username: string;
  password: string;
  email?: string;
  jobTitle?: string;
  primaryDiscipline?: DisciplineKey;
}

interface JointworkContextValue {
  state: JointworkState | null;
  authStatus: AuthStatus;
  hasAnyUsers: boolean;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  refreshChat: () => Promise<void>;
  refreshNotifications: () => Promise<void>;
  login: (payload: LoginPayload) => Promise<void>;
  register: (payload: RegisterPayload) => Promise<void>;
  logout: () => Promise<void>;
  syncAuthToken: (token: string | null) => void;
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
  const [authStatus, setAuthStatus] = useState<AuthStatus>('loading');
  const [hasAnyUsers, setHasAnyUsers] = useState<boolean>(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<JointworkToast>(null);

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

  const fetchWorkspaceState = useCallback(async (): Promise<{
    authenticated: boolean;
    hasAnyUsers?: boolean;
    state: JointworkState | null;
  }> => {
    let detectedHasAnyUsers: boolean | undefined;
    if (!tokenRef.current) {
      const sessionRes = await fetch('/api/auth/session', { credentials: 'include' });
      if (!sessionRes.ok) {
        throw new Error('خطا در بررسی نشست کاربری');
      }
      const sessionJson = (await sessionRes.json()) as {
        authenticated: boolean;
        token: string | null;
        hasAnyUsers?: boolean;
      };
      detectedHasAnyUsers = Boolean(sessionJson.hasAnyUsers);
      if (!sessionJson.authenticated || !sessionJson.token) {
        tokenRef.current = null;
        return { authenticated: false, hasAnyUsers: detectedHasAnyUsers, state: null };
      }
      tokenRef.current = sessionJson.token;
    }

    const res = await apiFetch('/api/state');
    if (res.status === 401) {
      tokenRef.current = null;
      return { authenticated: false, hasAnyUsers: detectedHasAnyUsers, state: null };
    }
    if (!res.ok) {
      const errBody = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(errBody.error || 'خطا در بارگذاری اطلاعات پنل');
    }
    const data = (await res.json()) as JointworkState;
    return { authenticated: true, hasAnyUsers: detectedHasAnyUsers, state: data };
  }, [apiFetch]);

  const loadState = useCallback(async () => {
    try {
      setError(null);
      const result = await fetchWorkspaceState();
      if (result.hasAnyUsers !== undefined) setHasAnyUsers(result.hasAnyUsers);
      setAuthStatus(result.authenticated ? 'authenticated' : 'unauthenticated');
      setState(result.state);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطای ارتباط با سرور');
    } finally {
      setLoading(false);
    }
  }, [fetchWorkspaceState]);

  const refreshChat = useCallback(async () => {
    if (!tokenRef.current) return;
    try {
      const res = await apiFetch('/api/chat');
      if (res.status === 401) {
        tokenRef.current = null;
        setAuthStatus('unauthenticated');
        setState(null);
        return;
      }
      if (!res.ok) return;
      const data = (await res.json()) as {
        chatChannels?: ChatChannel[];
        chatMessages?: ChatMessage[];
      };
      setState((prev) =>
        prev
          ? {
              ...prev,
              chatChannels: Array.isArray(data.chatChannels) ? data.chatChannels : prev.chatChannels,
              chatMessages: Array.isArray(data.chatMessages) ? data.chatMessages : prev.chatMessages,
            }
          : prev
      );
    } catch {
      // Transient polling errors are ignored silently
    }
  }, [apiFetch]);

  const refreshNotifications = useCallback(async () => {
    if (!tokenRef.current) return;
    try {
      const res = await apiFetch('/api/notifications');
      if (res.status === 401) {
        tokenRef.current = null;
        setAuthStatus('unauthenticated');
        setState(null);
        return;
      }
      if (!res.ok) return;
      const data = (await res.json()) as { notifications?: NotificationItem[] };
      setState((prev) =>
        prev
          ? {
              ...prev,
              notifications: Array.isArray(data.notifications)
                ? data.notifications
                : prev.notifications,
            }
          : prev
      );
    } catch {
      // Transient polling errors are ignored silently
    }
  }, [apiFetch]);

  useEffect(() => {
    let active = true;
    fetchWorkspaceState()
      .then((result) => {
        if (!active) return;
        setError(null);
        if (result.hasAnyUsers !== undefined) setHasAnyUsers(result.hasAnyUsers);
        setAuthStatus(result.authenticated ? 'authenticated' : 'unauthenticated');
        setState(result.state);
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
  }, [fetchWorkspaceState]);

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

  // Observe browser online/offline transitions when authenticated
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

  const login = useCallback(
    async (payload: LoginPayload) => {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'Jointwork',
        },
        credentials: 'include',
        body: JSON.stringify(payload),
      });
      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        token?: string;
        user?: User;
      };
      if (!res.ok || !json.token) {
        throw new Error(json.error || 'نام کاربری یا رمز عبور نادرست است.');
      }
      tokenRef.current = json.token;
      setHasAnyUsers(true);
      setLoading(true);
      await loadState();
      if (json.user?.fullName) {
        showToast(`خوش آمدید، ${json.user.fullName}!`, 'success');
      }
    },
    [loadState, showToast]
  );

  const register = useCallback(
    async (payload: RegisterPayload) => {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'Jointwork',
        },
        credentials: 'include',
        body: JSON.stringify(payload),
      });
      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        token?: string;
        user?: User;
      };
      if (!res.ok || !json.token) {
        throw new Error(json.error || 'خطا در ایجاد حساب کاربری.');
      }
      tokenRef.current = json.token;
      setHasAnyUsers(true);
      setLoading(true);
      await loadState();
      if (json.user?.fullName) {
        showToast(`حساب کاربری شما ساخته شد. خوش آمدید، ${json.user.fullName}!`, 'success');
      }
    },
    [loadState, showToast]
  );

  const logout = useCallback(async () => {
    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        headers: { 'X-Requested-With': 'Jointwork' },
        credentials: 'include',
      });
    } finally {
      tokenRef.current = null;
      setState(null);
      setAuthStatus('unauthenticated');
      setLoading(false);
      showToast('با موفقیت از حساب کاربری خارج شدید.', 'info');
    }
  }, [showToast]);

  const syncAuthToken = useCallback((token: string | null) => {
    tokenRef.current = token;
  }, []);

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
      if (!state || !projectId) return false;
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
      authStatus,
      hasAnyUsers,
      loading,
      error,
      refresh: loadState,
      refreshChat,
      refreshNotifications,
      login,
      register,
      logout,
      syncAuthToken,
      updateAppearance,
      apiFetch,
      getUser,
      getProject,
      can,
      showToast,
    }),
    [
      state,
      authStatus,
      hasAnyUsers,
      loading,
      error,
      loadState,
      refreshChat,
      refreshNotifications,
      login,
      register,
      logout,
      syncAuthToken,
      updateAppearance,
      apiFetch,
      getUser,
      getProject,
      can,
      showToast,
    ]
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
