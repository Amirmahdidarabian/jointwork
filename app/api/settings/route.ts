import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth';
import { mutateDatabase } from '@/lib/db';
import {
  DEFAULT_APPEARANCE,
  getDefaultAiSettings,
  probeLocalOllama,
  sanitizeAppearancePreferences,
  testOllamaModel,
  validateLocalOllamaUrl,
} from '@/lib/ollama';
import type { AiProviderSettings, UserAppearancePreferences } from '@/lib/types';

export async function GET(req: NextRequest) {
  const auth = requireAuth(req);
  if ('errorStatus' in auth) {
    return NextResponse.json({ error: auth.errorMessage }, { status: auth.errorStatus });
  }

  const appearance = sanitizeAppearancePreferences(
    auth.db.userPreferences?.[auth.user.id],
    DEFAULT_APPEARANCE
  );
  const aiSettings = auth.db.aiSettings || getDefaultAiSettings();
  const shouldProbe = req.nextUrl.searchParams.get('probe') !== '0';
  const ollamaProbe = shouldProbe ? await probeLocalOllama(aiSettings.ollamaBaseUrl) : null;

  return NextResponse.json({
    appearance,
    aiSettings,
    ollamaProbe,
    geminiConfigured: Boolean(
      process.env.GEMINI_API_KEY &&
        process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY' &&
        process.env.GEMINI_API_KEY.trim().length >= 10
    ),
  });
}

export async function PATCH(req: NextRequest) {
  const auth = requireAuth(req);
  if ('errorStatus' in auth) {
    return NextResponse.json({ error: auth.errorMessage }, { status: auth.errorStatus });
  }

  const body = (await req.json().catch(() => ({}))) as {
    appearance?: Partial<UserAppearancePreferences>;
    aiSettings?: Partial<AiProviderSettings>;
  };

  if (body.aiSettings?.ollamaBaseUrl !== undefined) {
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
  const auth = requireAuth(req);
  if ('errorStatus' in auth) {
    return NextResponse.json({ error: auth.errorMessage }, { status: auth.errorStatus });
  }

  const body = (await req.json().catch(() => ({}))) as {
    action?: 'probe_ollama' | 'test_ollama_model';
    baseUrl?: string;
    model?: string;
  };

  const currAi = auth.db.aiSettings || getDefaultAiSettings();
  const targetUrl = body.baseUrl?.trim() || currAi.ollamaBaseUrl;

  if (body.action === 'probe_ollama') {
    const probe = await probeLocalOllama(targetUrl);
    if (probe.available) {
      await mutateDatabase((db) => {
        const ai = db.aiSettings || getDefaultAiSettings();
        ai.ollamaBaseUrl = probe.baseUrl;
        ai.lastCheckedAt = probe.checkedAt;
        ai.lastDetectedModels = probe.models;
        if (!ai.selectedModel && probe.models[0]?.name) {
          ai.selectedModel = probe.models[0].name;
        }
        db.aiSettings = ai;
      });
    }
    return NextResponse.json({ ollamaProbe: probe });
  }

  if (body.action === 'test_ollama_model') {
    const model = body.model?.trim() || currAi.selectedModel;
    const result = await testOllamaModel({ baseUrl: targetUrl, model });
    return NextResponse.json({ testResult: result }, { status: result.ok ? 200 : 502 });
  }

  return NextResponse.json({ error: 'عملیات تنظیمات نامعتبر است.' }, { status: 400 });
}
