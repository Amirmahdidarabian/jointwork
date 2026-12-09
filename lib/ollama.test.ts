import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_LOCAL_AI_MODEL,
  extractJsonFromLocalModelOutput,
  getDefaultAiSettings,
  validateLocalOllamaUrl,
} from './ollama';

test('default local AI settings target Ollama local with gpt-oss:20b', () => {
  const prevModel = process.env.OLLAMA_DEFAULT_MODEL;
  delete process.env.OLLAMA_DEFAULT_MODEL;
  try {
    const cfg = getDefaultAiSettings();
    assert.equal(cfg.provider, 'ollama_local');
    assert.equal(cfg.selectedModel, DEFAULT_LOCAL_AI_MODEL);
    assert.equal(cfg.selectedModel, 'gpt-oss:20b');
  } finally {
    if (prevModel !== undefined) process.env.OLLAMA_DEFAULT_MODEL = prevModel;
  }
});

test('extractJsonFromLocalModelOutput strips <think> blocks and markdown fences from gpt-oss:20b', () => {
  const raw = `<think>
باید برای فاز ۰ پروژه مسکونی ۶ فعالیت مطابق ضابطه ۸۵۵ پیشنهاد دهم...
</think>
این خروجی JSON پیشنهادی شماست:
\`\`\`json
{
  "phaseSummary": "مطالعات پایه و ژئوتکنیک",
  "tasks": [{"title": "مطالعات ژئوتکنیک", "durationDays": 5}]
}
\`\`\`
امیدوارم مفید باشد.`;

  const parsed = extractJsonFromLocalModelOutput<{
    phaseSummary: string;
    tasks: Array<{ title: string; durationDays: number }>;
  }>(raw);

  assert.equal(parsed.phaseSummary, 'مطالعات پایه و ژئوتکنیک');
  assert.equal(parsed.tasks.length, 1);
  assert.equal(parsed.tasks[0].title, 'مطالعات ژئوتکنیک');
});

test('extractJsonFromLocalModelOutput handles prose around raw JSON without fences', () => {
  const raw = 'نتیجه نهایی:\n{"polishedText": "پروژه مسکونی ۶ طبقه با دو طبقه پارکینگ.", "improvements": ["اصلاح املا"]}\nپایان.';
  const parsed = extractJsonFromLocalModelOutput<{ polishedText: string; improvements: string[] }>(raw);
  assert.equal(parsed.polishedText, 'پروژه مسکونی ۶ طبقه با دو طبقه پارکینگ.');
  assert.equal(parsed.improvements[0], 'اصلاح املا');
});

test('validateLocalOllamaUrl allows local hosts and blocks cloud metadata or external hosts', () => {
  assert.equal(validateLocalOllamaUrl('http://127.0.0.1:11434').ok, true);
  assert.equal(validateLocalOllamaUrl('http://localhost:1234').ok, true);
  assert.equal(validateLocalOllamaUrl('http://host.docker.internal:11434').ok, true);
  assert.equal(validateLocalOllamaUrl('http://169.254.169.254/latest').ok, false);
  assert.equal(validateLocalOllamaUrl('https://evil.example.com').ok, false);
});
