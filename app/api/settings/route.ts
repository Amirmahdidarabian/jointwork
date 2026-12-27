import { readDatabaseAsync } from '@/lib/db';
import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth';
import { mutateDatabase } from '@/lib/db';
import { isSystemAdminUser } from '@/lib/rbac';
import {
  DEFAULT_APPEARANCE,
  getDefaultAiSettings,
  probeLocalOllama,
  sanitizeAppearancePreferences,
  testOllamaModel,
  validateLocalOllamaUrl,
} from '@/lib/ollama';
import type { AiProviderSettings, DatabaseState, UserAppearancePreferences } from '@/lib/types';

function canManageGlobalAiSettings(db: DatabaseState, userId: string): boolean {
  return isSystemAdminUser(db, userId);
}

export async function GET(req: NextRequest) {
  const auth = requireAuth(req, await readDatabaseAsync());
  if ('errorStatus' in auth) {
    return NextResponse.json({ error: auth.errorMessage }, { status: auth.errorStatus });
  }

  const appearance = sanitizeAppearancePreferences(
    auth.db.userPreferences?.[auth.user.id],
    DEFAULT_APPEARANCE
  );
  const aiSettings = auth.db.aiSettings || getDefaultAiSettings();
  const canManageAi = canManageGlobalAiSettings(auth.db, auth.user.id);
  const shouldProbe = req.nextUrl.searchParams.get('probe') !== '0';
  const ollamaProbe = shouldProbe ? await probeLocalOllama(aiSettings.ollamaBaseUrl) : null;

  return NextResponse.json({
    appearance,
    aiSettings,
    canManageAi,
    ollamaProbe,
    geminiConfigured: Boolean(
      process.env.GEMINI_API_KEY &&
        process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY' &&
        process.env.GEMINI_API_KEY.trim().length >= 10
    ),
  });
}

export async function PATCH(req: NextRequest) {
  const auth = requireAuth(req, await readDatabaseAsync());
  if ('errorStatus' in auth) {
    return NextResponse.json({ error: auth.errorMessage }, { status: auth.errorStatus });
  }

  const rawBody: unknown = await req.json().catch(() => null);
  if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
    return NextResponse.json({ error: 'بدنه درخواست JSON معتبر نیست.' }, { status: 400 });
  }
  const body = rawBody as {
    appearance?: Partial<UserAppearancePreferences>;
    aiSettings?: Partial<AiProviderSettings>;
  };

  if (
    body.appearance !== undefined &&
    (typeof body.appearance !== 'object' || body.appearance === null || Array.isArray(body.appearance))
  ) {
    return NextResponse.json({ error: 'ساختار تنظیمات ظاهر نامعتبر است.' }, { status: 400 });
  }

  if (body.aiSettings !== undefined) {
    if (typeof body.aiSettings !== 'object' || body.aiSettings === null || Array.isArray(body.aiSettings)) {
      return NextResponse.json({ error: 'ساختار تنظیمات هوش مصنوعی نامعتبر است.' }, { status: 400 });
    }
    if (!canManageGlobalAiSettings(auth.db, auth.user.id)) {
      return NextResponse.json(
        { error: 'تنها مدیر کل سامانه می‌تواند تنظیمات سراسری هوش مصنوعی را تغییر دهد.' },
        { status: 403 }
      );
    }
    if (
      body.aiSettings.provider !== undefined &&
      body.aiSettings.provider !== 'gemini_cloud' &&
      body.aiSettings.provider !== 'ollama_local'
    ) {
      return NextResponse.json({ error: 'ارائه‌دهنده هوش مصنوعی معتبر نیست.' }, { status: 400 });
    }
    if (
      body.aiSettings.allowCloudFallback !== undefined &&
      typeof body.aiSettings.allowCloudFallback !== 'boolean'
    ) {
      return NextResponse.json({ error: 'مقدار سیاست ارسال ابری باید بولی باشد.' }, { status: 400 });
    }
    if (
      body.aiSettings.selectedModel !== undefined &&
      typeof body.aiSettings.selectedModel !== 'string'
    ) {
      return NextResponse.json({ error: 'نام مدل انتخابی معتبر نیست.' }, { status: 400 });
    }
  }

  if (body.aiSettings?.ollamaBaseUrl !== undefined) {
    if (typeof body.aiSettings.ollamaBaseUrl !== 'string') {
      return NextResponse.json({ error: 'نشانی سرویس Ollama باید متنی باشد.' }, { status: 400 });
    }
    const check = validateLocalOllamaUrl(body.aiSettings.ollamaBaseUrl);
    if (!check.ok) {
      return NextResponse.json({ error: check.error }, { status: 400 });
    }
    body.aiSettings.ollamaBaseUrl = check.normalizedUrl;
  }

  const updated = await mutateDatabase((db) => {
    if (!db.userPreferences) db.userPreferences = {};
    const currentApp = sanitizeAppearancePreferences(
      db.userPreferences[auth.user.id],
      DEFAULT_APPEARANCE
    );

    if (body.appearance) {
      db.userPreferences[auth.user.id] = sanitizeAppearancePreferences(
        body.appearance,
        currentApp
      );
    }

    if (body.aiSettings) {
      const currAi = db.aiSettings || getDefaultAiSettings();
      const nextProvider =
        body.aiSettings.provider === 'gemini_cloud' || body.aiSettings.provider === 'ollama_local'
          ? body.aiSettings.provider
          : currAi.provider;

      db.aiSettings = {
        ...currAi,
        provider: nextProvider,
        ollamaBaseUrl: body.aiSettings.ollamaBaseUrl || currAi.ollamaBaseUrl,
        selectedModel:
          typeof body.aiSettings.selectedModel === 'string'
            ? body.aiSettings.selectedModel.trim().slice(0, 120)
            : currAi.selectedModel,
        allowCloudFallback:
          typeof body.aiSettings.allowCloudFallback === 'boolean'
            ? body.aiSettings.allowCloudFallback
            : currAi.allowCloudFallback,
      };
    }

    return {
      appearance: db.userPreferences[auth.user.id] || currentApp,
      aiSettings: db.aiSettings || getDefaultAiSettings(),
    };
  });

  return NextResponse.json(updated);
}

export async function POST(req: NextRequest) {
  const auth = requireAuth(req, await readDatabaseAsync());
  if ('errorStatus' in auth) {
    return NextResponse.json({ error: auth.errorMessage }, { status: auth.errorStatus });
  }

  const body = (await req.json().catch(() => ({}))) as {
    action?: 'probe_ollama' | 'test_ollama_model';
    baseUrl?: string;
    model?: string;
  };

  const currAi = auth.db.aiSettings || getDefaultAiSettings();
  const isAdmin = canManageGlobalAiSettings(auth.db, auth.user.id);
  const requestedUrl = body.baseUrl?.trim();

  if (requestedUrl && requestedUrl !== currAi.ollamaBaseUrl && !isAdmin) {
    return NextResponse.json(
      { error: 'فقط مدیر مجاز به بررسی نشانی دلخواه سرویس هوش مصنوعی است.' },
      { status: 403 }
    );
  }

  const targetUrl = requestedUrl || currAi.ollamaBaseUrl;

  if (body.action === 'probe_ollama') {
    // Read-only probe: never mutates persisted db.aiSettings during a probe
    const probe = await probeLocalOllama(targetUrl);
    return NextResponse.json({ ollamaProbe: probe });
  }

  if (body.action === 'test_ollama_model') {
    if (!isAdmin) {
      return NextResponse.json(
        { error: 'فقط مدیر مجاز به اجرای تست مستقیم مدل هوش مصنوعی است.' },
        { status: 403 }
      );
    }
    const model = body.model?.trim() || currAi.selectedModel;
    const result = await testOllamaModel({ baseUrl: targetUrl, model });
    return NextResponse.json({ testResult: result }, { status: result.ok ? 200 : 502 });
  }

  return NextResponse.json({ error: 'عملیات تنظیمات نامعتبر است.' }, { status: 400 });
}
