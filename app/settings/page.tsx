'use client';

import React, { useEffect, useState } from 'react';
import {
  Cpu,
  Palette,
  Type as TypeIcon,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Sparkles,
  Server,
  Save,
  Play,
  Lock,
  LogOut,
} from 'lucide-react';
import { useJointwork } from '@/components/JointworkProvider';
import { PageHeader, ErrorBanner } from '@/components/ui/JointworkPrimitives';
import { toPersianDigits } from '@/lib/jalali';
import type {
  AiProviderSettings,
  FontPairingId,
  LocalOllamaModelInfo,
  UiStyleId,
} from '@/lib/types';

interface OllamaProbeState {
  available: boolean;
  baseUrl: string;
  version?: string;
  models: LocalOllamaModelInfo[];
  checkedAt: string;
  error?: string;
}

const UI_STYLE_OPTIONS: Array<{
  id: UiStyleId;
  title: string;
  subtitle: string;
  previewBg: string;
  previewSidebar: string;
  previewCard: string;
  previewAccent: string;
}> = [
  {
    id: 'classic_navy',
    title: 'کلاسیک سرمه‌ای و فیروزه‌ای',
    subtitle: 'سبک اصلی Jointwork با کنتراست مهندسی روشن و نوار کناری سرمه‌ای',
    previewBg: '#F2F6F8',
    previewSidebar: '#0F2537',
    previewCard: '#FFFFFF',
    previewAccent: '#0E7C7B',
  },
  {
    id: 'architectural_sand',
    title: 'معماری گرم و سنگی (تراورتن)',
    subtitle: 'الهام‌گرفته از مصالح معماری با پس‌زمینه گرم شنی، نوار چوب تیره و رنگ تأکید مسی',
    previewBg: '#F6F1E9',
    previewSidebar: '#261E19',
    previewCard: '#FFFDF9',
    previewAccent: '#9A5226',
  },
  {
    id: 'midnight_blueprint',
    title: 'بلپرینت شب (تاریک مهندسی)',
    subtitle: 'تم تیره کم‌فشار برای کار طولانی با مدل‌های سه‌بعدی BIM و نمودار گانت',
    previewBg: '#0B1220',
    previewSidebar: '#070C16',
    previewCard: '#131F33',
    previewAccent: '#2DD4BF',
  },
];

const FONT_SIZE_PRESETS = [
  { label: 'فشرده', size: 15 },
  { label: 'استاندارد', size: 17 },
  { label: 'بزرگ', size: 19 },
  { label: 'بسیار بزرگ', size: 21 },
];

function formatBytesGB(bytes?: number): string {
  if (!bytes || !Number.isFinite(bytes)) return '';
  const gb = bytes / (1024 * 1024 * 1024);
  if (gb >= 1) return `${gb.toFixed(1)} GB`;
  return `${Math.round(bytes / (1024 * 1024))} MB`;
}

export default function SettingsPage() {
  const { state, apiFetch, updateAppearance, refresh, logout, syncAuthToken, showToast } = useJointwork();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [savingPw, setSavingPw] = useState(false);
  const [pwError, setPwError] = useState<string | null>(null);

  const [probe, setProbe] = useState<OllamaProbeState | null>(null);
  const [probing, setProbing] = useState(false);
  const [testingModel, setTestingModel] = useState(false);
  const [testReply, setTestReply] = useState<{ ok: boolean; text: string; latencyMs?: number } | null>(
    null
  );

  const [provider, setProvider] = useState<'ollama_local' | 'gemini_cloud'>('ollama_local');
  const [ollamaUrl, setOllamaUrl] = useState('http://127.0.0.1:11434');
  const [selectedModel, setSelectedModel] = useState('gpt-oss:20b');
  const [allowFallback, setAllowFallback] = useState(true);
  const currentUserId = state?.currentUser?.id ?? '';
  const [aiPermState, setAiPermState] = useState<{ userId: string; canManageAi: boolean } | null>(
    null
  );
  const loadingAiPerm = !currentUserId || aiPermState?.userId !== currentUserId;
  const canManageAi = !loadingAiPerm && Boolean(aiPermState?.canManageAi);
  const [savingAi, setSavingAi] = useState(false);
  const [pageError, setPageError] = useState<string | null>(null);

  useEffect(() => {
    if (!currentUserId) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await apiFetch('/api/settings?probe=1');
        if (!res.ok) throw new Error('خطا در خواندن تنظیمات سیستم');
        const data = (await res.json()) as {
          aiSettings: AiProviderSettings;
          canManageAi?: boolean;
          ollamaProbe: OllamaProbeState | null;
        };
        if (cancelled) return;
        setAiPermState({ userId: currentUserId, canManageAi: Boolean(data.canManageAi) });
        if (data.aiSettings) {
          setProvider(data.aiSettings.provider);
          setOllamaUrl(data.aiSettings.ollamaBaseUrl || 'http://127.0.0.1:11434');
          setSelectedModel(
            data.aiSettings.selectedModel || data.ollamaProbe?.models?.[0]?.name || ''
          );
          setAllowFallback(data.aiSettings.allowCloudFallback);
        }
        if (data.ollamaProbe) setProbe(data.ollamaProbe);
      } catch (err) {
        if (!cancelled) {
          setAiPermState({ userId: currentUserId, canManageAi: false });
          setPageError(err instanceof Error ? err.message : 'خطا در بررسی تنظیمات');
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [apiFetch, currentUserId]);

  const handleProbeNow = async () => {
    setProbing(true);
    setPageError(null);
    setTestReply(null);
    try {
      const res = await apiFetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'probe_ollama', baseUrl: ollamaUrl }),
      });
      const data = (await res.json()) as { ollamaProbe?: OllamaProbeState; error?: string };
      if (!res.ok) throw new Error(data.error || 'خطا در بررسی سرویس Ollama');
      if (data.ollamaProbe) {
        setProbe(data.ollamaProbe);
        if (data.ollamaProbe.available && data.ollamaProbe.models.length > 0 && !selectedModel) {
          setSelectedModel(data.ollamaProbe.models[0].name);
        }
        showToast(
          data.ollamaProbe.available
            ? `سرویس Ollama شناسایی شد (${toPersianDigits(data.ollamaProbe.models.length)} مدل لوکال یافت شد).`
            : 'سرویس لوکال Ollama در نشانی واردشده پاسخ نداد.',
          data.ollamaProbe.available ? 'success' : 'info'
        );
      }
    } catch (err) {
      setPageError(err instanceof Error ? err.message : 'خطای بررسی Ollama');
    } finally {
      setProbing(false);
    }
  };

  const handleSaveAiSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loadingAiPerm || !canManageAi) return;
    setSavingAi(true);
    setPageError(null);
    try {
      const res = await apiFetch('/api/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          aiSettings: {
            provider,
            ollamaBaseUrl: ollamaUrl,
            selectedModel,
            allowCloudFallback: allowFallback,
          },
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'خطا در ذخیره تنظیمات هوش مصنوعی');
      await refresh();
      showToast('تنظیمات هوش مصنوعی لوکال (Ollama) با موفقیت ذخیره شد.');
    } catch (err) {
      setPageError(err instanceof Error ? err.message : 'خطا در ذخیره تنظیمات');
    } finally {
      setSavingAi(false);
    }
  };

  const handleTestModel = async () => {
    setTestingModel(true);
    setTestReply(null);
    try {
      const res = await apiFetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'test_ollama_model',
          baseUrl: ollamaUrl,
          model: selectedModel,
        }),
      });
      const data = (await res.json()) as {
        testResult?: { ok: boolean; reply?: string; latencyMs: number; error?: string };
      };
      if (data.testResult) {
        setTestReply({
          ok: data.testResult.ok,
          text: data.testResult.ok
            ? data.testResult.reply || 'پاسخ موفق دریافت شد.'
            : data.testResult.error || 'خطا در تست مدل',
          latencyMs: data.testResult.latencyMs,
        });
      }
    } finally {
      setTestingModel(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwError(null);
    if (!currentPassword || newPassword.length < 8) {
      setPwError('رمز عبور جدید باید حداقل ۸ کاراکتر باشد.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setPwError('رمز عبور جدید و تکرار آن یکسان نیستند.');
      return;
    }
    setSavingPw(true);
    try {
      const res = await apiFetch('/api/auth/password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string; token?: string };
      if (!res.ok) throw new Error(json.error || 'خطا در تغییر رمز عبور');
      if (json.token) {
        syncAuthToken(json.token);
      }
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      showToast('رمز عبور حساب شما با موفقیت تغییر یافت و نشست‌های قبلی باطل شدند.');
    } catch (err) {
      setPwError(err instanceof Error ? err.message : 'خطا در تغییر رمز عبور');
    } finally {
      setSavingPw(false);
    }
  };

  if (!state) return null;

  const prefs = state.myPreferences || {
    uiStyle: 'classic_navy' as UiStyleId,
    fontSizePx: 17,
    fontPairing: 'sultan_nazanin' as FontPairingId,
    compactDensity: false,
  };
  const aiEditable = !loadingAiPerm && canManageAi;

  return (
    <div className="space-y-6">
      <PageHeader
        title="تنظیمات حساب، ظاهر سامانه و هوش مصنوعی لوکال"
        subtitle={`شخصی‌سازی سبک رابط کاربری و اندازه فونت برای حساب «${state.currentUser.fullName}» و مدیریت موتور هوش مصنوعی لوکال (Ollama)`}
      />

      {pageError && <ErrorBanner message={pageError} />}

      {/* SECTION 0: ACCOUNT & PASSWORD SECURITY */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-[#E6F6F3] text-[#0E7C7B] flex items-center justify-center">
              <Lock className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-[#0F2537]">حساب کاربری و امنیت رمز عبور</h2>
              <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-1 flex-wrap">
                <span>کاربر فعال:</span>
                <strong className="text-[#0F2537]">{state.currentUser.fullName}</strong>
                {state.currentUser.username && (
                  <span dir="ltr" className="inline-block">
                    (@{state.currentUser.username})
                  </span>
                )}
                <span>·</span>
                <span>{state.currentUser.jobTitle}</span>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void logout()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 text-xs font-semibold hover:bg-rose-100 transition-colors"
          >
            <LogOut className="w-4 h-4" />
            <span>خروج از حساب کاربری</span>
          </button>
        </div>

        <form onSubmit={handleChangePassword} className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
          <div className="space-y-1">
            <label htmlFor="pw-current" className="block text-xs font-bold text-slate-700">
              رمز عبور فعلی
            </label>
            <input
              id="pw-current"
              type="password"
              dir="ltr"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#0E7C7B] text-left"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="pw-new" className="block text-xs font-bold text-slate-700">
              رمز عبور جدید (حداقل ۸ کاراکتر)
            </label>
            <input
              id="pw-new"
              type="password"
              dir="ltr"
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#0E7C7B] text-left"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="pw-confirm" className="block text-xs font-bold text-slate-700">
              تکرار رمز عبور جدید
            </label>
            <input
              id="pw-confirm"
              type="password"
              dir="ltr"
              minLength={8}
              value={confirmNewPassword}
              onChange={(e) => setConfirmNewPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#0E7C7B] text-left"
            />
          </div>
          <button
            type="submit"
            disabled={savingPw}
            className="px-4 py-2 rounded-lg bg-[#0E7C7B] text-white text-xs sm:text-sm font-semibold hover:bg-[#0A6261] disabled:opacity-60 h-[38px]"
          >
            {savingPw ? 'در حال ذخیره...' : 'تغییر رمز عبور'}
          </button>
        </form>
        {pwError && <p className="text-xs font-semibold text-rose-700">{pwError}</p>}
      </section>

      {/* SECTION 1: LOCAL OLLAMA DISCOVERY & MODEL SELECTION */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-[#E6F6F3] text-[#0E7C7B] flex items-center justify-center">
              <Cpu className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-[#0F2537]">
                هوش مصنوعی لوکال سرور (شناسایی Ollama و انتخاب مدل)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                سامانه ابتدا سرویس لوکال Ollama روی همین سرور را شناسایی و فهرست مدل‌های نصب‌شده را دریافت می‌کند.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={probing}
            onClick={() => void handleProbeNow()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0E7C7B] text-white text-xs font-semibold hover:bg-[#0A6261] disabled:opacity-60"
          >
            <RefreshCw className={`w-4 h-4 ${probing ? 'animate-spin' : ''}`} />
            <span>{probing ? 'در حال شناسایی Ollama...' : 'شناسایی مجدد Ollama و مدل‌ها'}</span>
          </button>
        </div>

        {/* Live Detection Status Card */}
        <div
          className={`rounded-xl border p-4 flex flex-wrap items-center justify-between gap-3 text-xs ${
            probe?.available
              ? 'bg-emerald-50/70 border-emerald-200 text-emerald-950'
              : 'bg-amber-50/70 border-amber-200 text-amber-950'
          }`}
        >
          <div className="flex items-start gap-2.5">
            {probe?.available ? (
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
            ) : (
              <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            )}
            <div className="space-y-1">
              <div className="font-bold">
                {probe?.available
                  ? `سرویس لوکال Ollama فعال و شناسایی شد${probe.version ? ` (نسخه ${probe.version})` : ''}`
                  : 'سرویس لوکال Ollama در حال حاضر روی این نشانی پاسخ نداد'}
              </div>
                <p className="text-[11px] opacity-90">
                  {probe?.available
                    ? `${toPersianDigits(probe.models.length)} مدل لوکال روی سیستم یافت شد. مدل دلخواه (مثلاً gpt-oss:20b) را انتخاب و ذخیره کنید.`
                    : probe?.error ||
                      'روی سرور محلی Ollama (پورت 11434) یا سرور OpenAI-Compatible مانند LM Studio (پورت 1234) / vLLM را اجرا کرده و مدل دلخواه مانند gpt-oss:20b را تنظیم نمایید.'}
                </p>
            </div>
          </div>
          <span className="font-mono text-[11px] px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-slate-700" dir="ltr">
            {ollamaUrl}
          </span>
        </div>

        <form onSubmit={handleSaveAiSettings} className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                موتور پردازش هوش مصنوعی
              </label>
              <select
                disabled={!aiEditable}
                value={provider}
                onChange={(e) => setProvider(e.target.value as 'ollama_local' | 'gemini_cloud')}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm disabled:bg-slate-50 disabled:text-slate-500"
              >
                <option value="ollama_local">هوش مصنوعی لوکال Ollama (اولویت اول)</option>
                <option value="gemini_cloud">سرویس ابری Gemini (در صورت تنظیم کلید سرور)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                نشانی سرور لوکال Ollama
              </label>
              <div className="relative">
                <Server className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  dir="ltr"
                  disabled={!aiEditable}
                  value={ollamaUrl}
                  onChange={(e) => setOllamaUrl(e.target.value)}
                  placeholder="http://127.0.0.1:11434"
                  className="w-full rounded-lg border border-slate-300 pl-9 pr-3 py-2 text-sm font-mono disabled:bg-slate-50 disabled:text-slate-500"
                />
              </div>
            </div>
          </div>

          {/* Detected Local Models List */}
          <div className="space-y-2">
            <label className="block text-xs font-semibold text-slate-700">
              انتخاب مدل لوکال نصب‌شده روی سیستم
            </label>
            {probe?.models && probe.models.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {probe.models.map((m) => {
                  const isSel = selectedModel === m.name;
                  return (
                    <button
                      key={m.name}
                      type="button"
                      disabled={!aiEditable}
                      onClick={() => setSelectedModel(m.name)}
                      className={`text-right rounded-xl border p-3 transition-colors flex flex-col gap-1 disabled:cursor-not-allowed disabled:opacity-70 ${
                        isSel
                          ? 'bg-[#E6F6F3] border-[#0E7C7B] text-[#0B5D56]'
                          : 'bg-slate-50 border-slate-200 hover:bg-white text-slate-700'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs font-bold truncate" dir="ltr">
                          {m.name}
                        </span>
                        {isSel && <CheckCircle2 className="w-4 h-4 text-[#0E7C7B] shrink-0" />}
                      </div>
                      <div className="text-[11px] text-slate-500 flex items-center gap-2" dir="ltr">
                        {m.parameterSize && <span>{m.parameterSize}</span>}
                        {m.quantization && <span>· {m.quantization}</span>}
                        {m.sizeBytes && <span>· {formatBytesGB(m.sizeBytes)}</span>}
                      </div>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  dir="ltr"
                  disabled={!aiEditable}
                  value={selectedModel}
                  onChange={(e) => setSelectedModel(e.target.value)}
                  placeholder="نام مدل لوکال (مثلاً gpt-oss:20b یا qwen2.5:14b)"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono disabled:bg-slate-50 disabled:text-slate-500"
                />
                <div className="flex items-center gap-1.5 flex-wrap text-[11px] text-slate-500">
                  <span>پیشنهادهای رایج:</span>
                  {['gpt-oss:20b', 'qwen2.5:14b', 'qwen2.5:7b', 'llama3.1:8b', 'gemma3:12b'].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      disabled={!aiEditable}
                      onClick={() => setSelectedModel(preset)}
                      className={`px-2 py-1 rounded border font-mono transition-colors disabled:opacity-60 disabled:cursor-not-allowed ${
                        selectedModel === preset
                          ? 'border-[#0E7C7B] bg-[#E6F6F3] text-[#0B5D56] font-bold'
                          : 'border-slate-200 bg-slate-50 hover:bg-slate-100'
                      }`}
                      dir="ltr"
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <label className={`flex items-center gap-2 text-xs text-slate-700 ${aiEditable ? 'cursor-pointer' : 'cursor-not-allowed opacity-75'}`}>
            <input
              type="checkbox"
              disabled={!aiEditable}
              checked={allowFallback}
              onChange={(e) => setAllowFallback(e.target.checked)}
              className="rounded accent-[#0E7C7B]"
            />
            <span>
              در صورت خاموش بودن موقت Ollama، در صورت وجود کلید ابری از سرویس پشتیبان استفاده شود
            </span>
          </label>

          {loadingAiPerm ? (
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-500">
              در حال بررسی سطح دسترسی تنظیمات سراسری هوش مصنوعی از سرور...
            </div>
          ) : !canManageAi ? (
            <div
              data-testid="ai-settings-readonly-notice"
              className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600"
            >
              تغییر تنظیمات سراسری موتور هوش مصنوعی سامانه فقط برای مدیر کل سامانه مجاز است؛ نمایش فعلی برای شما فقط‌خواندنی است.
            </div>
          ) : null}

          {loadingAiPerm ? (
            <div className="flex flex-wrap items-center gap-2.5 pt-2">
              <button
                type="submit"
                disabled
                data-testid="ai-settings-save-btn"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0E7C7B] text-white text-xs font-bold opacity-50 cursor-not-allowed"
              >
                <Save className="w-4 h-4" />
                <span>در حال بررسی مجوز...</span>
              </button>
            </div>
          ) : canManageAi ? (
            <div className="flex flex-wrap items-center gap-2.5 pt-2">
              <button
                type="submit"
                disabled={savingAi || !aiEditable}
                data-testid="ai-settings-save-btn"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0E7C7B] text-white text-xs font-bold hover:bg-[#0A6261] disabled:opacity-50"
              >
                <Save className="w-4 h-4" />
                <span>{savingAi ? 'در حال ذخیره...' : 'ذخیره تنظیمات هوش مصنوعی'}</span>
              </button>
              <button
                type="button"
                disabled={testingModel || !selectedModel.trim() || !aiEditable}
                onClick={() => void handleTestModel()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-300 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50 disabled:opacity-50"
              >
                <Play className="w-3.5 h-3.5" />
                <span>{testingModel ? 'در حال ارسال پیام تست...' : 'تست پاسخ‌دهی مدل لوکال'}</span>
              </button>
            </div>
          ) : null}

          {testReply && (
            <div
              className={`rounded-lg border px-3.5 py-2.5 text-xs ${
                testReply.ok
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-rose-50 border-rose-200 text-rose-800'
              }`}
            >
              <div className="font-bold flex items-center justify-between">
                <span>{testReply.ok ? 'نتیجه تست مدل لوکال:' : 'خطا در تست مدل:'}</span>
                {testReply.latencyMs !== undefined && (
                  <span className="font-mono text-[11px]" dir="ltr">
                    {testReply.latencyMs} ms
                  </span>
                )}
              </div>
              <p className="mt-1">{testReply.text}</p>
            </div>
          )}
        </form>
      </section>

      {/* SECTION 2: 3 UI DESIGN STYLES (PER-ACCOUNT) */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
        <div className="flex items-center gap-2.5 border-b border-slate-100 pb-4">
          <div className="w-10 h-10 rounded-xl bg-[#E6F6F3] text-[#0E7C7B] flex items-center justify-center">
            <Palette className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-[#0F2537]">
              سبک طراحی رابط کاربری (۳ سبک قابل انتخاب برای اکانت شما)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              با انتخاب هر سبک، ظاهر کلی سامانه فوراً تغییر کرده و برای حساب کاربری فعلی ذخیره می‌شود.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {UI_STYLE_OPTIONS.map((styleOpt) => {
            const active = prefs.uiStyle === styleOpt.id;
            return (
              <button
                key={styleOpt.id}
                type="button"
                onClick={() => {
                  void updateAppearance({ uiStyle: styleOpt.id });
                  showToast(`سبک ظاهری «${styleOpt.title}» فعال و ذخیره شد.`);
                }}
                className={`text-right rounded-xl border-2 p-4 transition-all space-y-3 ${
                  active
                    ? 'border-[#0E7C7B] shadow-md'
                    : 'border-slate-200 hover:border-slate-300'
                }`}
              >
                {/* Mini Visual UI Preview */}
                <div
                  className="h-24 rounded-lg border border-slate-200/80 overflow-hidden flex"
                  style={{ backgroundColor: styleOpt.previewBg }}
                >
                  <div
                    className="w-1/4 h-full p-2 flex flex-col gap-1.5"
                    style={{ backgroundColor: styleOpt.previewSidebar }}
                  >
                    <div className="h-2 w-3/4 rounded" style={{ backgroundColor: styleOpt.previewAccent }} />
                    <div className="h-1.5 w-full rounded bg-white/25" />
                    <div className="h-1.5 w-4/5 rounded bg-white/20" />
                    <div className="h-1.5 w-2/3 rounded bg-white/15" />
                  </div>
                  <div className="flex-1 p-2.5 flex flex-col gap-2">
                    <div
                      className="h-3 w-1/2 rounded"
                      style={{ backgroundColor: styleOpt.previewAccent, opacity: 0.85 }}
                    />
                    <div className="grid grid-cols-2 gap-1.5 flex-1">
                      <div
                        className="rounded border border-black/10"
                        style={{ backgroundColor: styleOpt.previewCard }}
                      />
                      <div
                        className="rounded border border-black/10"
                        style={{ backgroundColor: styleOpt.previewCard }}
                      />
                    </div>
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-[#0F2537]">{styleOpt.title}</span>
                    {active && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#E6F6F3] text-[#0D7A72] text-[11px] font-bold">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        فعال
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-500 mt-1 leading-relaxed">{styleOpt.subtitle}</p>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* SECTION 3: TYPOGRAPHY & CUSTOMIZABLE FONT SIZE */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
        <div className="flex items-center gap-2.5 border-b border-slate-100 pb-4">
          <div className="w-10 h-10 rounded-xl bg-[#E6F6F3] text-[#0E7C7B] flex items-center justify-center">
            <TypeIcon className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-[#0F2537]">
              شخصی‌سازی اندازه فونت و خوانایی متن
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              اندازه فونت پایه سامانه را بین ۱۴ تا ۲۲ پیکسل تنظیم کنید؛ تغییر بلافاصله در تمام صفحات اعمال و ذخیره می‌شود.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 space-y-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs font-bold text-[#0F2537]">
                <span>اندازه فونت پایه سامانه</span>
                <span className="px-2.5 py-1 rounded-lg bg-[#E6F6F3] text-[#0D7A72] tabular-nums">
                  {toPersianDigits(prefs.fontSizePx)} پیکسل
                </span>
              </div>
              <input
                type="range"
                aria-label="تنظیم اندازه فونت"
                min={14}
                max={22}
                step={1}
                value={prefs.fontSizePx}
                onChange={(e) => void updateAppearance({ fontSizePx: Number(e.target.value) })}
                className="w-full accent-[#0E7C7B] cursor-pointer"
              />
              <div className="flex items-center justify-between text-[11px] text-slate-500 tabular-nums">
                <span>۱۴ px (کوچک)</span>
                <span>۱۷ px (پیشنهادی)</span>
                <span>۲۲ px (درشت)</span>
              </div>
            </div>

            {/* Quick Font Size Presets */}
            <div className="flex flex-wrap items-center gap-2">
              {FONT_SIZE_PRESETS.map((p) => {
                const active = prefs.fontSizePx === p.size;
                return (
                  <button
                    key={p.size}
                    type="button"
                    onClick={() => void updateAppearance({ fontSizePx: p.size })}
                    className={`px-3.5 py-1.5 rounded-lg border text-xs font-semibold transition-colors ${
                      active
                        ? 'bg-[#0E7C7B] text-white border-[#0E7C7B]'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {p.label} ({toPersianDigits(p.size)}px)
                  </button>
                );
              })}
            </div>

            {/* Font Family Pairing */}
            <div className="space-y-2 pt-2 border-t border-slate-100">
              <label className="block text-xs font-bold text-[#0F2537]">ترکیب فونت فارسی</label>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {(
                  [
                    { id: 'sultan_nazanin', label: 'Sultan K + B Nazanin (اصلی)' },
                    { id: 'nazanin_only', label: 'B Nazanin یکدست' },
                    { id: 'vazirmatn_modern', label: 'وزیرمتن مدرن' },
                  ] as Array<{ id: FontPairingId; label: string }>
                ).map((fp) => (
                  <button
                    key={fp.id}
                    type="button"
                    onClick={() => void updateAppearance({ fontPairing: fp.id })}
                    className={`px-3 py-2 rounded-lg border text-xs font-semibold text-center transition-colors ${
                      prefs.fontPairing === fp.id
                        ? 'bg-[#E6F6F3] border-[#0E7C7B] text-[#0D7A72]'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {fp.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Live Typography Preview Card */}
          <div className="lg:col-span-5 rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2.5">
            <div className="flex items-center gap-1.5 text-xs font-bold text-[#0E7C7B]">
              <Sparkles className="w-4 h-4" />
              <span>پیش‌نمایش زنده فونت و رنگ</span>
            </div>
            <h3 className="text-lg font-bold text-[#0F2537]">
              گزارش پیشرفت اجرای اسکلت و نما — پروژه ساختمانی نمونه
            </h3>
            <p className="text-sm text-slate-600 leading-relaxed">
              تغییر اندازه فونت و سبک طراحی بلافاصله روی تیترها، جداول متره، نمودار گانت و فرم‌های کنترل خرید اعمال می‌شود و در مراجعات بعدی حساب شما حفظ خواهد شد.
            </p>
            <div className="flex items-center gap-2 pt-1 text-xs tabular-nums">
              <span className="px-2.5 py-1 rounded bg-[#0E7C7B] text-white font-semibold">
                پیشرفت: ۶۸٪
              </span>
              <span className="px-2.5 py-1 rounded bg-[#E6F6F3] text-[#0D7A72] font-semibold">
                اندازه فعلی: {toPersianDigits(prefs.fontSizePx)} پیکسل
              </span>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
