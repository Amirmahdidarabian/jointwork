import type {
  AiProviderSettings,
  FontPairingId,
  LocalOllamaModelInfo,
  UiStyleId,
  UserAppearancePreferences,
} from './types';

export const DEFAULT_APPEARANCE: UserAppearancePreferences = {
  uiStyle: 'classic_navy',
  fontSizePx: 17,
  fontPairing: 'sultan_nazanin',
  compactDensity: false,
};

export function getDefaultAiSettings(): AiProviderSettings {
  const envUrl = process.env.OLLAMA_BASE_URL?.trim() || 'http://127.0.0.1:11434';
  const envModel = process.env.OLLAMA_DEFAULT_MODEL?.trim() || '';
  return {
    provider: 'ollama_local',
    ollamaBaseUrl: envUrl.replace(/\/$/, ''),
    selectedModel: envModel,
    allowCloudFallback: true,
    lastDetectedModels: [],
  };
}

export function sanitizeAppearancePreferences(
  input: Partial<UserAppearancePreferences> | undefined,
  fallback: UserAppearancePreferences = DEFAULT_APPEARANCE
): UserAppearancePreferences {
  const validStyles: UiStyleId[] = ['classic_navy', 'architectural_sand', 'midnight_blueprint'];
  const validPairings: FontPairingId[] = ['sultan_nazanin', 'nazanin_only', 'vazirmatn_modern'];

  const uiStyle =
    input?.uiStyle && validStyles.includes(input.uiStyle) ? input.uiStyle : fallback.uiStyle;
  const fontPairing =
    input?.fontPairing && validPairings.includes(input.fontPairing)
      ? input.fontPairing
      : fallback.fontPairing;
  const rawSize = Number(input?.fontSizePx);
  const fontSizePx = Number.isFinite(rawSize)
    ? Math.min(22, Math.max(14, Math.round(rawSize)))
    : fallback.fontSizePx;

  return {
    uiStyle,
    fontSizePx,
    fontPairing,
    compactDensity:
      typeof input?.compactDensity === 'boolean'
        ? input.compactDensity
        : fallback.compactDensity,
  };
}

/**
 * Strictly validates that an Ollama endpoint points only to a local/configured host.
 * Allows loopback/local container aliases (localhost, 127.0.0.1, ::1, host.docker.internal, ollama)
 * or the exact host configured in server-side process.env.OLLAMA_BASE_URL.
 * Blocks cloud metadata IPs (169.254.169.254), external domains, non-http(s), and embedded credentials.
 */
export function validateLocalOllamaUrl(
  rawUrl: string
): { ok: true; normalizedUrl: string } | { ok: false; error: string } {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) {
    return { ok: false, error: 'نشانی سرویس لوکال Ollama نمی‌تواند خالی باشد.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'فرمت نشانی سرویس Ollama معتبر نیست (نمونه: http://127.0.0.1:11434).' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, error: 'تنها پروتکل‌های http و https برای ارتباط با Ollama مجاز هستند.' };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, error: 'نشانی سرویس نباید شامل نام کاربری یا رمز عبور باشد.' };
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (host === '169.254.169.254' || host.startsWith('169.254.')) {
    return { ok: false, error: 'دسترسی به نشانی‌های متادیتای شبکه مسدود است.' };
  }

  const allowedHosts = new Set(['127.0.0.1', 'localhost', '::1', 'host.docker.internal', 'ollama']);
  if (process.env.OLLAMA_BASE_URL) {
    try {
      const envHost = new URL(process.env.OLLAMA_BASE_URL).hostname
        .toLowerCase()
        .replace(/^\[|\]$/g, '');
      if (envHost && !envHost.startsWith('169.254.')) {
        allowedHosts.add(envHost);
      }
    } catch {
      // Ignore invalid env URL
    }
  }

  if (!allowedHosts.has(host)) {
    return {
      ok: false,
      error:
        'برای امنیت سرور، تنها نشانی‌های لوکال (localhost، 127.0.0.1، host.docker.internal) یا نشانی تعریف‌شده در OLLAMA_BASE_URL مجاز هستند.',
    };
  }

  const normalizedUrl = `${parsed.protocol}//${parsed.host}`;
  return { ok: true, normalizedUrl };
}

export interface OllamaProbeResult {
  available: boolean;
  baseUrl: string;
  version?: string;
  models: LocalOllamaModelInfo[];
  checkedAt: string;
  error?: string;
}

export async function probeLocalOllama(rawBaseUrl: string): Promise<OllamaProbeResult> {
  const checkedAt = new Date().toISOString();
  const validated = validateLocalOllamaUrl(rawBaseUrl);
  if (!validated.ok) {
    return {
      available: false,
      baseUrl: rawBaseUrl,
      models: [],
      checkedAt,
      error: validated.error,
    };
  }

  const baseUrl = validated.normalizedUrl;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2500);

  try {
    const [tagsRes, verRes] = await Promise.all([
      fetch(`${baseUrl}/api/tags`, {
        method: 'GET',
        signal: controller.signal,
        cache: 'no-store',
      }),
      fetch(`${baseUrl}/api/version`, {
        method: 'GET',
        signal: controller.signal,
        cache: 'no-store',
      }).catch(() => null),
    ]);

    if (!tagsRes.ok) {
      return {
        available: false,
        baseUrl,
        models: [],
        checkedAt,
        error: `سرویس Ollama با کد وضعیت ${tagsRes.status} پاسخ داد.`,
      };
    }

    const tagsJson = (await tagsRes.json().catch(() => ({}))) as {
      models?: Array<{
        name?: string;
        size?: number;
        modified_at?: string;
        details?: {
          parameter_size?: string;
          quantization_level?: string;
          family?: string;
        };
      }>;
    };

    let version: string | undefined;
    if (verRes && verRes.ok) {
      const verJson = (await verRes.json().catch(() => ({}))) as { version?: string };
      version = verJson.version;
    }

    const models: LocalOllamaModelInfo[] = (tagsJson.models ?? [])
      .filter((m) => Boolean(m?.name))
      .map((m) => ({
        name: String(m.name),
        sizeBytes: typeof m.size === 'number' ? m.size : undefined,
        parameterSize: m.details?.parameter_size,
        quantization: m.details?.quantization_level,
        family: m.details?.family,
        modifiedAt: m.modified_at,
      }));

    return {
      available: true,
      baseUrl,
      version,
      models,
      checkedAt,
    };
  } catch {
    return {
      available: false,
      baseUrl,
      models: [],
      checkedAt,
      error:
        'سرویس لوکال Ollama روی این سرور پاسخ نداد. مطمئن شوید Ollama اجرا شده باشد (ollama serve) و حداقل یک مدل نصب کرده باشید.',
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function generateJsonWithOllama<T>(params: {
  baseUrl: string;
  model: string;
  systemPrompt: string;
  userPrompt: string;
  timeoutMs?: number;
}): Promise<T> {
  const validated = validateLocalOllamaUrl(params.baseUrl);
  if (!validated.ok) {
    throw new Error(validated.error);
  }
  if (!params.model.trim()) {
    throw new Error('مدل لوکال Ollama انتخاب نشده است.');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), params.timeoutMs ?? 28000);
  try {
    const res = await fetch(`${validated.normalizedUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        model: params.model.trim(),
        stream: false,
        format: 'json',
        messages: [
          { role: 'system', content: params.systemPrompt },
          { role: 'user', content: params.userPrompt },
        ],
      }),
    });

    if (!res.ok) {
      throw new Error(`خطای Ollama (${res.status})`);
    }
    const json = (await res.json()) as {
      message?: { content?: string };
      response?: string;
    };
    const raw = (json.message?.content || json.response || '').trim();
    if (!raw) throw new Error('پاسخ خالی از مدل لوکال Ollama');

    // Strip optional markdown code fences if a model wraps JSON
    const cleaned = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
    return JSON.parse(cleaned) as T;
  } finally {
    clearTimeout(timer);
  }
}

export async function testOllamaModel(params: {
  baseUrl: string;
  model: string;
}): Promise<{ ok: boolean; reply?: string; latencyMs: number; error?: string }> {
  const start = Date.now();
  const validated = validateLocalOllamaUrl(params.baseUrl);
  if (!validated.ok) {
    return { ok: false, latencyMs: 0, error: validated.error };
  }
  if (!params.model.trim()) {
    return { ok: false, latencyMs: 0, error: 'لطفاً ابتدا یک مدل لوکال انتخاب کنید.' };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch(`${validated.normalizedUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        model: params.model.trim(),
        stream: false,
        messages: [
          {
            role: 'user',
            content: 'در یک جمله کوتاه فارسی بگو آماده کمک به مدیریت پروژه ساختمانی هستی.',
          },
        ],
      }),
    });
    if (!res.ok) {
      return {
        ok: false,
        latencyMs: Date.now() - start,
        error: `مدل «${params.model}» با خطای ${res.status} پاسخ داد.`,
      };
    }
    const data = (await res.json()) as { message?: { content?: string } };
    return {
      ok: true,
      reply: (data.message?.content || 'اتصال برقرار شد.').trim().slice(0, 220),
      latencyMs: Date.now() - start,
    };
  } catch {
    return {
      ok: false,
      latencyMs: Date.now() - start,
      error: 'پاسخی از مدل لوکال دریافت نشد. زمان انتظار به پایان رسید یا Ollama در دسترس نیست.',
    };
  } finally {
    clearTimeout(timer);
  }
}
