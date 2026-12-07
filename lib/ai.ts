import { GoogleGenAI, Type } from '@google/genai';
import { generateJsonWithOllama, getDefaultAiSettings, probeLocalOllama } from './ollama';
import type {
  AiProviderSettings,
  MeetingAnalysis,
  ScheduleChangeSpec,
  Task,
  TranscriptSegment,
} from './types';

export class AIProviderError extends Error {
  status: number;
  code: string;
  constructor(message: string, status = 503, code = 'AI_UNAVAILABLE') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY' || apiKey.trim().length < 10) {
    throw new AIProviderError(
      'سرویس هوش مصنوعی لوکال Ollama شناسایی نشد و کلید ابری (GEMINI_API_KEY) نیز تنظیم نشده است. از بخش «تنظیمات» وضعیت Ollama و مدل لوکال را بررسی کنید.',
      503,
      'AI_NOT_CONFIGURED'
    );
  }
  return new GoogleGenAI({ apiKey });
}

async function tryLocalOllamaJson<T>(
  aiSettings: AiProviderSettings | undefined,
  systemPrompt: string,
  userPrompt: string
): Promise<T | null> {
  const cfg = aiSettings || getDefaultAiSettings();
  if (cfg.provider !== 'ollama_local') return null;

  let model = cfg.selectedModel?.trim() || '';
  if (!model) {
    const probe = await probeLocalOllama(cfg.ollamaBaseUrl);
    if (probe.available && probe.models[0]?.name) {
      model = probe.models[0].name;
    }
  }

  if (!model) {
    if (!cfg.allowCloudFallback) {
      throw new AIProviderError(
        'سرویس لوکال Ollama در دسترس نیست یا مدلی انتخاب نشده است. لطفاً از بخش «تنظیمات» سرویس Ollama را بررسی و یک مدل لوکال انتخاب کنید.',
        503,
        'OLLAMA_NOT_READY'
      );
    }
    return null;
  }

  try {
    return await generateJsonWithOllama<T>({
      baseUrl: cfg.ollamaBaseUrl,
      model,
      systemPrompt,
      userPrompt,
    });
  } catch {
    if (!cfg.allowCloudFallback) {
      throw new AIProviderError(
        `ارتباط با مدل لوکال Ollama (${model}) برقرار نشد. از بخش «تنظیمات» وضعیت سرویس لوکال را بررسی کنید.`,
        502,
        'OLLAMA_CALL_FAILED'
      );
    }
    return null;
  }
}

export async function interpretTaskWithGemini(params: {
  projectTitle: string;
  projectType: string;
  phaseTitle: string;
  title: string;
  description: string;
  aiSettings?: AiProviderSettings;
}): Promise<{
  clearerDescription: string;
  estimatedDurationDays: number;
  estimatedHours: number;
  subtasks: string[];
}> {
  const promptText = `شما دستیار فنی مدیریت پروژه ساختمانی هستید. برای فعالیت زیر در پروژه «${params.projectTitle}» (${params.projectType} - ${params.phaseTitle}) یک «تفسیر کار» دقیق، اجرایی و فارسی ارائه بده:
عنوان کار: ${params.title}
توضیح فعلی: ${params.description || 'ثبت نشده'}

خروجی را فقط به صورت JSON با کلیدهای clearerDescription (رشته)، estimatedDurationDays (عدد صحیح ۱ تا ۳۰)، estimatedHours (عدد صحیح ۴ تا ۲۴۰) و subtasks (آرایه‌ای از ۳ تا ۵ زیرکار اجرایی فارسی) تولید کن.`;

  const localRes = await tryLocalOllamaJson<{
    clearerDescription?: string;
    estimatedDurationDays?: number;
    estimatedHours?: number;
    subtasks?: string[];
  }>(
    params.aiSettings,
    'تو دستیار فنی مدیریت پروژه‌های ساختمانی هستی و خروجی را صرفاً به‌صورت JSON معتبر فارسی برمی‌گردانی.',
    promptText
  );
  if (localRes) {
    return {
      clearerDescription: String(localRes.clearerDescription || params.description),
      estimatedDurationDays: Math.min(30, Math.max(1, Math.round(Number(localRes.estimatedDurationDays) || 3))),
      estimatedHours: Math.min(240, Math.max(4, Math.round(Number(localRes.estimatedHours) || 24))),
      subtasks: Array.isArray(localRes.subtasks) ? localRes.subtasks.slice(0, 6).map(String) : [],
    };
  }

  const ai = getAiClient();
  try {
    const response = await ai.models.generateContent({
      model: 'gemini-3-flash-preview',
      contents: `شما دستیار فنی مدیریت پروژه ساختمانی هستید. برای فعالیت زیر در پروژه «${params.projectTitle}» (${params.projectType} - ${params.phaseTitle}) یک «تفسیر کار» دقیق، اجرایی و فارسی ارائه بده:
عنوان کار: ${params.title}
توضیح فعلی: ${params.description || 'ثبت نشده'}

خروجی ساختاریافته JSON شامل شرح دقیق‌تر و استاندارد، برآورد مدت به روز کاری (۱ تا ۳۰)، برآورد نفرساعت (۴ تا ۲۴۰)، و ۳ تا ۵ زیرکار اجرایی مشخص تولید کن.`,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            clearerDescription: { type: Type.STRING },
            estimatedDurationDays: { type: Type.INTEGER },
            estimatedHours: { type: Type.INTEGER },
            subtasks: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
          },
          required: ['clearerDescription', 'estimatedDurationDays', 'estimatedHours', 'subtasks'],
        },
      },
    });
    const text = response.text;
    if (!text) throw new Error('پاسخ خالی از مدل');
    const parsed = JSON.parse(text) as {
      clearerDescription: string;
      estimatedDurationDays: number;
      estimatedHours: number;
      subtasks: string[];
    };
    return {
      clearerDescription: String(parsed.clearerDescription || params.description),
      estimatedDurationDays: Math.min(30, Math.max(1, Math.round(Number(parsed.estimatedDurationDays) || 3))),
      estimatedHours: Math.min(240, Math.max(4, Math.round(Number(parsed.estimatedHours) || 24))),
      subtasks: Array.isArray(parsed.subtasks) ? parsed.subtasks.slice(0, 6).map(String) : [],
    };
  } catch (err) {
    if (err instanceof AIProviderError) throw err;
    throw new AIProviderError(
      'خطا در ارتباط با سرویس هوش مصنوعی برای تفسیر کار. می‌توانید جزئیات کار را به‌صورت دستی تکمیل کرده یا دوباره تلاش کنید.',
      502,
      'AI_PROVIDER_ERROR'
    );
  }
}

export async function autocompleteTitleWithGemini(params: {
  kind: 'task' | 'project';
  projectTitle?: string;
  query: string;
  aiSettings?: AiProviderSettings;
}): Promise<string[]> {
  const localRes = await tryLocalOllamaJson<{ suggestions?: string[] }>(
    params.aiSettings,
    'خروجی را فقط به‌صورت JSON شامل کلید suggestions (آرایه ۳ رشته‌ای فارسی) برگردان.',
    `برای یک پروژه ساختمانی در ایران (${params.projectTitle || 'ساختمانی'})، ۳ پیشنهاد کوتاه و فارسی برای تکمیل عنوان ${params.kind === 'task' ? 'فعالیت اجرایی' : 'پروژه'} بر اساس عبارت «${params.query}» بده.`
  );
  if (localRes && Array.isArray(localRes.suggestions)) {
    return localRes.suggestions.slice(0, 4).map(String);
  }

  const ai = getAiClient();
  try {
    const response = await ai.models.generateContent({
      model: 'gemini-3-flash-preview',
      contents: `برای یک پروژه ساختمانی در ایران (${params.projectTitle || 'ساختمانی'})، ۳ پیشنهاد کوتاه، حرفه‌ای و فارسی برای تکمیل عنوان ${params.kind === 'task' ? 'فعالیت اجرایی' : 'پروژه'} بر اساس عبارت «${params.query}» بده.`,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            suggestions: { type: Type.ARRAY, items: { type: Type.STRING } },
          },
          required: ['suggestions'],
        },
      },
    });
    const parsed = JSON.parse(response.text || '{}') as { suggestions?: string[] };
    return Array.isArray(parsed.suggestions) ? parsed.suggestions.slice(0, 4) : [];
  } catch (err) {
    if (err instanceof AIProviderError) throw err;
    throw new AIProviderError('خطا در دریافت پیشنهاد تکمیل عنوان از سرویس هوش مصنوعی.', 502);
  }
}

export async function extractScheduleSpecWithGemini(params: {
  projectTitle: string;
  changeText: string;
  tasks: Pick<Task, 'id' | 'title' | 'durationDays'>[];
  aiSettings?: AiProviderSettings;
}): Promise<ScheduleChangeSpec> {
  const taskListPreview = params.tasks.map((t) => `${t.id}: ${t.title} (${t.durationDays} روز)`).join('\n');
  const localRes = await tryLocalOllamaJson<ScheduleChangeSpec>(
    params.aiSettings,
    'خروجی را فقط به‌صورت JSON شامل کلیدهای kind, targetTaskId, durationDeltaDays, newTaskTitle, newTaskDurationDays برگردان.',
    `متن درخواست تغییر در پروژه «${params.projectTitle}»:\n${params.changeText}\n\nفهرست فعالیت‌های گانت:\n${taskListPreview}`
  );
  if (localRes) {
    return {
      kind: localRes.kind === 'add_task' || localRes.kind === 'shift_task' ? localRes.kind : 'extend_task',
      targetTaskId: localRes.targetTaskId,
      durationDeltaDays: localRes.durationDeltaDays,
      newTaskTitle: localRes.newTaskTitle,
      newTaskDurationDays: localRes.newTaskDurationDays,
    };
  }

  const ai = getAiClient();
  try {
    const taskList = params.tasks.map((t) => `${t.id}: ${t.title} (${t.durationDays} روز)`).join('\n');
    const response = await ai.models.generateContent({
      model: 'gemini-3-flash-preview',
      contents: `متن درخواست تغییر در پروژه «${params.projectTitle}»:
${params.changeText}

فهرست فعالیت‌های فعلی گانت:
${taskList}

نوع تغییر (extend_task | add_task | shift_task)، شناسه فعالیت متأثر و تغییر مدت به روز کاری را استخراج کن.`,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            kind: { type: Type.STRING },
            targetTaskId: { type: Type.STRING },
            durationDeltaDays: { type: Type.INTEGER },
            newTaskTitle: { type: Type.STRING },
            newTaskDurationDays: { type: Type.INTEGER },
          },
          required: ['kind'],
        },
      },
    });
    const parsed = JSON.parse(response.text || '{}') as ScheduleChangeSpec;
    return {
      kind: parsed.kind === 'add_task' || parsed.kind === 'shift_task' ? parsed.kind : 'extend_task',
      targetTaskId: parsed.targetTaskId,
      durationDeltaDays: parsed.durationDeltaDays,
      newTaskTitle: parsed.newTaskTitle,
      newTaskDurationDays: parsed.newTaskDurationDays,
    };
  } catch (err) {
    if (err instanceof AIProviderError) throw err;
    throw new AIProviderError('خطا در استخراج ورودی ساختاریافته گانت توسط هوش مصنوعی.', 502);
  }
}

export async function transcribeAudioWithGemini(params: {
  audioBase64: string;
  mimeType: string;
  title: string;
}): Promise<TranscriptSegment[]> {
  const ai = getAiClient();
  try {
    const response = await ai.models.generateContent({
      model: 'gemini-3-flash-preview',
      contents: [
        {
          inlineData: {
            mimeType: params.mimeType || 'audio/wav',
            data: params.audioBase64,
          },
        },
        {
          text: `این فایل صوتی مربوط به جلسه ساختمانی «${params.title}» است. متن فارسی را با تفکیک گویندگان (SPK_1, SPK_2, ...) و زمان شروع و پایان هر بخش به ثانیه در قالب JSON برگردان.`,
        },
      ],
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            segments: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  speakerKey: { type: Type.STRING },
                  startSec: { type: Type.NUMBER },
                  endSec: { type: Type.NUMBER },
                  text: { type: Type.STRING },
                },
                required: ['speakerKey', 'startSec', 'endSec', 'text'],
              },
            },
          },
          required: ['segments'],
        },
      },
    });
    const parsed = JSON.parse(response.text || '{}') as {
      segments?: Array<{ speakerKey: string; startSec: number; endSec: number; text: string }>;
    };
    const segs = parsed.segments ?? [];
    return segs.map((s, idx) => ({
      id: `seg_${Date.now()}_${idx}`,
      speakerKey: s.speakerKey || 'SPK_1',
      speakerName: s.speakerKey === 'SPK_2' ? 'گوینده ۲' : s.speakerKey === 'SPK_3' ? 'گوینده ۳' : 'گوینده ۱',
      startSec: Number(s.startSec) || idx * 15,
      endSec: Number(s.endSec) || (idx + 1) * 15,
      text: String(s.text || ''),
    }));
  } catch (err) {
    if (err instanceof AIProviderError) throw err;
    throw new AIProviderError(
      'پیاده‌سازی صوت توسط سرویس هوش مصنوعی انجام نشد. فایل صوتی ذخیره شده و می‌توانید دوباره تلاش کنید یا متن را دستی اضافه نمایید.',
      502,
      'TRANSCRIPTION_FAILED'
    );
  }
}

export async function analyzeTranscriptWithGemini(params: {
  title: string;
  segments: TranscriptSegment[];
  aiSettings?: AiProviderSettings;
}): Promise<MeetingAnalysis> {
  const transcriptText = params.segments
    .map((s) => `[${s.startSec}s-${s.endSec}s] ${s.speakerName}: ${s.text}`)
    .join('\n');

  const localRes = await tryLocalOllamaJson<Omit<MeetingAnalysis, 'analyzedAt'>>(
    params.aiSettings,
    'خروجی را فقط به‌صورت JSON فارسی شامل کلیدهای topic, summary, decisions, actionItems, ambiguities برگردان.',
    `متن صورت‌جلسه «${params.title}»:\n${transcriptText}`
  );
  if (localRes) {
    return {
      topic: localRes.topic || params.title,
      summary: localRes.summary || '',
      decisions: (localRes.decisions ?? []).map((d) => ({
        title: d.title,
        reason: d.reason,
        impactType:
          d.impactType === 'design' || d.impactType === 'coordination' || d.impactType === 'cost'
            ? d.impactType
            : 'schedule',
        ambiguous: Boolean(d.ambiguous),
        needsReviewNote: d.needsReviewNote,
      })),
      actionItems: localRes.actionItems ?? [],
      ambiguities: localRes.ambiguities ?? [],
      analyzedAt: new Date().toISOString(),
    };
  }

  const ai = getAiClient();
  try {
    const transcript = params.segments
      .map((s) => `[${s.startSec}s-${s.endSec}s] ${s.speakerName}: ${s.text}`)
      .join('\n');
    const response = await ai.models.generateContent({
      model: 'gemini-3-flash-preview',
      contents: `متن صورت‌جلسه «${params.title}»:
${transcript}

تحلیل فنی فارسی شامل موضوع اصلی، خلاصه، تصمیم‌ها/تغییرات پیشنهادی (با ذکر موارد مبهم)، موارد اقدام و ابهامات نیازمند بازبینی را به‌صورت JSON برگردان.`,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            topic: { type: Type.STRING },
            summary: { type: Type.STRING },
            ambiguities: { type: Type.ARRAY, items: { type: Type.STRING } },
            decisions: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  reason: { type: Type.STRING },
                  impactType: { type: Type.STRING },
                  ambiguous: { type: Type.BOOLEAN },
                  needsReviewNote: { type: Type.STRING },
                },
                required: ['title', 'reason', 'impactType'],
              },
            },
            actionItems: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  assigneeHint: { type: Type.STRING },
                  dueHint: { type: Type.STRING },
                },
                required: ['title', 'assigneeHint', 'dueHint'],
              },
            },
          },
          required: ['topic', 'summary', 'decisions', 'actionItems', 'ambiguities'],
        },
      },
    });
    const parsed = JSON.parse(response.text || '{}') as Omit<MeetingAnalysis, 'analyzedAt'>;
    return {
      topic: parsed.topic || params.title,
      summary: parsed.summary || '',
      decisions: (parsed.decisions ?? []).map((d) => ({
        title: d.title,
        reason: d.reason,
        impactType:
          d.impactType === 'design' || d.impactType === 'coordination' || d.impactType === 'cost'
            ? d.impactType
            : 'schedule',
        ambiguous: Boolean(d.ambiguous),
        needsReviewNote: d.needsReviewNote,
      })),
      actionItems: parsed.actionItems ?? [],
      ambiguities: parsed.ambiguities ?? [],
      analyzedAt: new Date().toISOString(),
    };
  } catch (err) {
    if (err instanceof AIProviderError) throw err;
    throw new AIProviderError('تحلیل هوشمند صورت‌جلسه با خطا مواجه شد. لطفاً مجدداً تلاش کنید.', 502);
  }
}

export async function summarizeDelayEvidenceWithGemini(params: {
  taskTitle: string;
  plannedEnd: string;
  actualOrForecastEnd: string;
  evidenceItems: Array<{ sourceType: string; sourceId: string; label: string; detail: string }>;
  aiSettings?: AiProviderSettings;
}): Promise<{
  summary: string;
  isUnknownCause: boolean;
  evidenceCitations: Array<{ sourceType: string; sourceId: string; label: string }>;
}> {
  if (params.evidenceItems.length === 0) {
    return {
      summary: 'علت نامشخص — شواهد مستند و کافی برای تعیین علت قطعی تأخیر ثبت نشده است.',
      isUnknownCause: true,
      evidenceCitations: [],
    };
  }
  const evidenceTextLocal = params.evidenceItems
    .map((e, i) => `[${i + 1}] (${e.sourceType}:${e.sourceId}) ${e.label}: ${e.detail}`)
    .join('\n');
  const localRes = await tryLocalOllamaJson<{
    summary?: string;
    isUnknownCause?: boolean;
    citedIds?: string[];
  }>(
    params.aiSettings,
    'خروجی را فقط به‌صورت JSON شامل کلیدهای summary, isUnknownCause, citedIds برگردان و فقط به شواهد داده‌شده استناد کن.',
    `شواهد بررسی علت تأخیر فعالیت «${params.taskTitle}»:\n${evidenceTextLocal}`
  );
  if (localRes) {
    const citedSet = new Set(localRes.citedIds ?? []);
    const citations = params.evidenceItems
      .filter((e) => citedSet.size === 0 || citedSet.has(e.sourceId))
      .map((e) => ({ sourceType: e.sourceType, sourceId: e.sourceId, label: e.label }));
    return {
      summary: localRes.summary || 'علت نامشخص',
      isUnknownCause: Boolean(localRes.isUnknownCause),
      evidenceCitations: citations,
    };
  }

  const ai = getAiClient();
  try {
    const evidenceText = params.evidenceItems
      .map((e, i) => `[${i + 1}] (${e.sourceType}:${e.sourceId}) ${e.label}: ${e.detail}`)
      .join('\n');
    const response = await ai.models.generateContent({
      model: 'gemini-3-flash-preview',
      contents: `شواهد زیر مربوط به بررسی علت تأخیر فعالیت «${params.taskTitle}» (موعد برنامه: ${params.plannedEnd}، پیش‌بینی/تحقق: ${params.actualOrForecastEnd}) است:
${evidenceText}

فقط بر اساس شواهد بالا خلاصه تحلیلی فارسی بنویس و به شناسه‌های منبع استناد کن. اگر شواهد برای تعیین علت قطعی کافی نیست، مقدار isUnknownCause را true و خلاصه را با «علت نامشخص» شروع کن. هرگز دلیل غیرمستند نساز.`,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            summary: { type: Type.STRING },
            isUnknownCause: { type: Type.BOOLEAN },
            citedIds: { type: Type.ARRAY, items: { type: Type.STRING } },
          },
          required: ['summary', 'isUnknownCause', 'citedIds'],
        },
      },
    });
    const parsed = JSON.parse(response.text || '{}') as {
      summary?: string;
      isUnknownCause?: boolean;
      citedIds?: string[];
    };
    const citedSet = new Set(parsed.citedIds ?? []);
    const citations = params.evidenceItems
      .filter((e) => citedSet.size === 0 || citedSet.has(e.sourceId))
      .map((e) => ({ sourceType: e.sourceType, sourceId: e.sourceId, label: e.label }));
    return {
      summary: parsed.summary || 'علت نامشخص',
      isUnknownCause: Boolean(parsed.isUnknownCause),
      evidenceCitations: citations,
    };
  } catch (err) {
    if (err instanceof AIProviderError) throw err;
    throw new AIProviderError(
      'خلاصه‌سازی هوشمند شواهد تأخیر انجام نشد. می‌توانید شواهد ثبت‌شده را به‌صورت دستی بررسی و علت را ثبت کنید.',
      502
    );
  }
}

export async function proposeSkillRevisionWithGemini(params: {
  employeeName: string;
  criterionLabel: string;
  currentScore: number;
  performanceSummary: string;
  aiSettings?: AiProviderSettings;
}): Promise<{
  proposedScore: number;
  reason: string;
}> {
  const localRes = await tryLocalOllamaJson<{ proposedScore?: number; reason?: string }>(
    params.aiSettings,
    'خروجی را فقط به‌صورت JSON شامل کلیدهای proposedScore (۰ تا ۱۰۰) و reason (رشته فارسی) برگردان.',
    `برای ارزیابی «${params.employeeName}» در معیار «${params.criterionLabel}» (امتیاز فعلی: ${params.currentScore}) بر اساس سوابق:\n${params.performanceSummary}`
  );
  if (localRes) {
    return {
      proposedScore: Math.min(100, Math.max(0, Math.round(Number(localRes.proposedScore) || params.currentScore))),
      reason: String(localRes.reason || 'پیشنهاد بر اساس سوابق تحویل پروژه'),
    };
  }

  const ai = getAiClient();
  try {
    const response = await ai.models.generateContent({
      model: 'gemini-3-flash-preview',
      contents: `برای ارزیابی عملکرد «${params.employeeName}» در معیار «${params.criterionLabel}» (امتیاز فعلی: ${params.currentScore} از ۱۰۰)، بر اساس سوابق زیر یک پیشنهاد اصلاح امتیاز (۰ تا ۱۰۰) و دلیل کوتاه فارسی با استناد به شواهد بده:
${params.performanceSummary}`,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            proposedScore: { type: Type.INTEGER },
            reason: { type: Type.STRING },
          },
          required: ['proposedScore', 'reason'],
        },
      },
    });
    const parsed = JSON.parse(response.text || '{}') as {
      proposedScore?: number;
      reason?: string;
    };
    return {
      proposedScore: Math.min(100, Math.max(0, Math.round(Number(parsed.proposedScore) || params.currentScore))),
      reason: String(parsed.reason || 'پیشنهاد بر اساس سوابق تحویل پروژه'),
    };
  } catch (err) {
    if (err instanceof AIProviderError) throw err;
    throw new AIProviderError(
      'پیشنهاد هوشمند اصلاح امتیاز در دسترس نیست. مدیر پروژه می‌تواند اصلاح امتیاز را به‌صورت دستی ثبت کند.',
      502
    );
  }
}
