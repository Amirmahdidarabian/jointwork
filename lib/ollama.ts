import type {
  AiProviderSettings,
  FontPairingId,
  LocalOllamaModelInfo,
  UiStyleId,
  UserAppearancePreferences,
} from './types';

export const DEFAULT_LOCAL_AI_MODEL = 'gpt-oss:20b';

export const LOCAL_MODEL_PRESETS = [
  'gpt-oss:20b',
  'qwen2.5:14b',
  'qwen2.5:7b',
  'llama3.1:8b',
  'gemma3:12b',
] as const;

export const DEFAULT_APPEARANCE: UserAppearancePreferences = {
  uiStyle: 'classic_navy',
  fontSizePx: 17,
  fontPairing: 'sultan_nazanin',
  compactDensity: false,
};

export function getDefaultAiSettings(): AiProviderSettings {
  const envUrl = process.env.OLLAMA_BASE_URL?.trim() || 'http://127.0.0.1:11434';
  const envModel = process.env.OLLAMA_DEFAULT_MODEL?.trim() || DEFAULT_LOCAL_AI_MODEL;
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
 * Strictly validates that a local AI endpoint points only to a local/configured host.
 * Supports Ollama (:11434), LM Studio (:1234), vLLM (:8000), llama.cpp (:8080) on loopback
 * or local container aliases, or the exact host configured in server-side OLLAMA_BASE_URL.
 * Blocks cloud metadata IPs (169.254.169.254), external domains, non-http(s), and credentials.
 */
export function validateLocalOllamaUrl(
  rawUrl: string
): { ok: true; normalizedUrl: string } | { ok: false; error: string } {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) {
    return { ok: false, error: 'نشانی سرویس هوش مصنوعی لوکال نمی‌تواند خالی باشد.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      ok: false,
      error: 'فرمت نشانی سرویس لوکال معتبر نیست (نمونه: http://127.0.0.1:11434 یا http://127.0.0.1:1234).',
    };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, error: 'تنها پروتکل‌های http و https برای ارتباط با سرویس لوکال مجاز هستند.' };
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

/**
 * Robustly extracts JSON from local reasoning / open-weights models such as gpt-oss:20b,
 * DeepSeek-R1, QwQ, or Qwen2.5. Strips <think>...</think> reasoning blocks, markdown
 * code fences, and leading/trailing explanatory prose before parsing.
 */
export function extractJsonFromLocalModelOutput<T>(rawText: string): T {
  const withoutThink = (rawText || '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/<analysis>[\s\S]*?<\/analysis>/gi, '')
    .trim();

  if (!withoutThink) {
    throw new Error('پاسخ JSON خالی از مدل لوکال دریافت شد.');
  }

  // First try direct or fenced code block extraction
  const fencedMatch = withoutThink.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = (fencedMatch ? fencedMatch[1] : withoutThink).trim();

  try {
    return JSON.parse(candidate) as T;
  } catch {
    // Fall through to balanced outer brace/bracket scanner
  }

  const firstObj = candidate.indexOf('{');
  const firstArr = candidate.indexOf('[');
  let start = -1;
  let openChar = '{';
  let closeChar = '}';
  if (firstObj !== -1 && (firstArr === -1 || firstObj < firstArr)) {
    start = firstObj;
    openChar = '{';
    closeChar = '}';
  } else if (firstArr !== -1) {
    start = firstArr;
    openChar = '[';
    closeChar = ']';
  }

  if (start === -1) {
    throw new Error('ساختار JSON معتبر در پاسخ مدل لوکال یافت نشد.');
  }

  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < candidate.length; i++) {
    const ch = candidate[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === openChar) depth++;
    else if (ch === closeChar) {
      depth--;
      if (depth === 0) {
        const slice = candidate.slice(start, i + 1);
        return JSON.parse(slice) as T;
      }
    }
  }

  throw new Error('پاسخ JSON مدل لوکال ناتمام یا نامعتبر بود.');
}

function isReasoningOssModel(modelName: string): boolean {
  const lower = (modelName || '').toLowerCase();
  return lower.includes('gpt-oss') || lower.includes('oss-20b') || lower.includes('oss:20b');
}

export interface OllamaProbeResult {
  available: boolean;
  baseUrl: string;
  protocol?: 'ollama' | 'openai_compat';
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
  const timer = setTimeout(() => controller.abort(), 3000);

  try {
    // 1) Try native Ollama API (/api/tags)
    const [tagsRes, verRes] = await Promise.all([
      fetch(`${baseUrl}/api/tags`, {
        method: 'GET',
        signal: controller.signal,
        cache: 'no-store',
      }).catch(() => null),
      fetch(`${baseUrl}/api/version`, {
        method: 'GET',
        signal: controller.signal,
        cache: 'no-store',
      }).catch(() => null),
    ]);

    if (tagsRes && tagsRes.ok) {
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
        protocol: 'ollama',
        version,
        models,
        checkedAt,
      };
    }

    // 2) Fallback: Try OpenAI-compatible local server (/v1/models — LM Studio, vLLM, llama.cpp)
    const openaiRes = await fetch(`${baseUrl}/v1/models`, {
      method: 'GET',
      signal: controller.signal,
      cache: 'no-store',
    }).catch(() => null);

    if (openaiRes && openaiRes.ok) {
      const openaiJson = (await openaiRes.json().catch(() => ({}))) as {
        data?: Array<{ id?: string; owned_by?: string }>;
      };
      const models: LocalOllamaModelInfo[] = (openaiJson.data ?? [])
        .filter((m) => Boolean(m?.id))
        .map((m) => ({
          name: String(m.id),
          family: m.owned_by || 'openai-compat',
        }));

      return {
        available: true,
        baseUrl,
        protocol: 'openai_compat',
        version: 'OpenAI-Compatible Local',
        models,
        checkedAt,
      };
    }

    return {
      available: false,
      baseUrl,
      models: [],
      checkedAt,
      error:
        'سرویس هوش مصنوعی لوکال (Ollama / LM Studio / vLLM) روی این نشانی پاسخ نداد. مطمئن شوید سرویس اجرا شده و مدلی مانند gpt-oss:20b نصب است.',
    };
  } catch {
    return {
      available: false,
      baseUrl,
      models: [],
      checkedAt,
      error:
        'سرویس هوش مصنوعی لوکال روی این سرور پاسخ نداد. روی سیستم محلی ollama serve (یا سرور لوکال OpenAI-Compatible) را اجرا کنید و مدل gpt-oss:20b را انتخاب نمایید.',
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
  numCtx?: number;
}): Promise<T> {
  const validated = validateLocalOllamaUrl(params.baseUrl);
  if (!validated.ok) {
    throw new Error(validated.error);
  }
  const model = params.model.trim();
  if (!model) {
    throw new Error('مدل هوش مصنوعی لوکال انتخاب نشده است.');
  }

  const controller = new AbortController();
  // 20B local models (like gpt-oss:20b) need generous timeout for RAG JSON generation
  const timer = setTimeout(() => controller.abort(), params.timeoutMs ?? 95000);
  const numCtx = params.numCtx ?? 12288;

  try {
    // 1) Try native Ollama /api/chat first
    const ollamaBody: Record<string, unknown> = {
      model,
      stream: false,
      format: 'json',
      options: {
        temperature: 0.25,
        num_ctx: numCtx,
      },
      messages: [
        { role: 'system', content: params.systemPrompt },
        { role: 'user', content: params.userPrompt },
      ],
    };

    // For gpt-oss:20b on Ollama, low reasoning effort keeps JSON structured & responsive
    if (isReasoningOssModel(model)) {
      ollamaBody.think = 'low';
    }

    const res = await fetch(`${validated.normalizedUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify(ollamaBody),
    }).catch(() => null);

    if (res && res.ok) {
      const json = (await res.json()) as {
        message?: { content?: string; thinking?: string };
        response?: string;
      };
      const raw = (json.message?.content || json.response || '').trim();
      if (!raw) throw new Error('پاسخ خالی از مدل لوکال Ollama');
      return extractJsonFromLocalModelOutput<T>(raw);
    }

    // 2) Fallback: OpenAI-compatible /v1/chat/completions (LM Studio, vLLM, llama.cpp)
    const openaiRes = await fetch(`${validated.normalizedUrl}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        model,
        temperature: 0.25,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: params.systemPrompt },
          { role: 'user', content: params.userPrompt },
        ],
      }),
    });

    if (!openaiRes.ok) {
      throw new Error(`خطای سرویس هوش مصنوعی لوکال (${res?.status || openaiRes.status})`);
    }
    const openaiJson = (await openaiRes.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const raw = (openaiJson.choices?.[0]?.message?.content || '').trim();
    if (!raw) throw new Error('پاسخ خالی از سرور لوکال OpenAI-Compatible');
    return extractJsonFromLocalModelOutput<T>(raw);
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
  const model = params.model.trim();
  if (!model) {
    return { ok: false, latencyMs: 0, error: 'لطفاً ابتدا یک مدل لوکال انتخاب کنید.' };
  }

  const controller = new AbortController();
  // Loading a 20B model like gpt-oss:20b into VRAM can take 15-30 seconds on cold start
  const timer = setTimeout(() => controller.abort(), 35000);
  try {
    const body: Record<string, unknown> = {
      model,
      stream: false,
      messages: [
        {
          role: 'user',
          content: 'در یک جمله کوتاه فارسی بگو آماده کمک به مدیریت پروژه ساختمانی هستی.',
        },
      ],
    };
    if (isReasoningOssModel(model)) {
      body.think = 'low';
    }

    const res = await fetch(`${validated.normalizedUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify(body),
    }).catch(() => null);

    if (res && res.ok) {
      const data = (await res.json()) as { message?: { content?: string } };
      const cleanReply = (data.message?.content || 'اتصال برقرار شد.')
        .replace(/<think>[\s\S]*?<\/think>/gi, '')
        .trim()
        .slice(0, 220);
      return {
        ok: true,
        reply: cleanReply || 'اتصال برقرار شد.',
        latencyMs: Date.now() - start,
      };
    }

    // Try OpenAI-compatible /v1/chat/completions
    const openaiRes = await fetch(`${validated.normalizedUrl}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        model,
        messages: [
          {
            role: 'user',
            content: 'در یک جمله کوتاه فارسی بگو آماده کمک به مدیریت پروژه ساختمانی هستی.',
          },
        ],
      }),
    });
    if (!openaiRes.ok) {
      return {
        ok: false,
        latencyMs: Date.now() - start,
        error: `مدل «${model}» با خطای ${res?.status || openaiRes.status} پاسخ داد.`,
      };
    }
    const oData = (await openaiRes.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const cleanReply = (oData.choices?.[0]?.message?.content || 'اتصال برقرار شد.')
      .replace(/<think>[\s\S]*?<\/think>/gi, '')
      .trim()
      .slice(0, 220);
    return {
      ok: true,
      reply: cleanReply || 'اتصال برقرار شد.',
      latencyMs: Date.now() - start,
    };
  } catch {
    return {
      ok: false,
      latencyMs: Date.now() - start,
      error:
        'پاسخی از مدل لوکال دریافت نشد. زمان انتظار به پایان رسید یا سرویس لوکال در دسترس نیست.',
    };
  } finally {
    clearTimeout(timer);
  }
}
