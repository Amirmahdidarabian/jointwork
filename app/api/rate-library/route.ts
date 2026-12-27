import { readDatabaseAsync } from '@/lib/db';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { explainRateGuidance } from '@/lib/ai';
import { requireAuth } from '@/lib/auth';
import { getRateIndex } from '@/lib/rateRag';

const requestSchema = z.object({
  question: z.string().trim().min(2).max(400),
  sourceId: z.string().trim().min(1).max(64).optional(),
  explain: z.boolean().optional(),
});

export async function GET(req: NextRequest) {
  const auth = requireAuth(req, await readDatabaseAsync());
  if ('errorStatus' in auth) {
    return NextResponse.json({ error: auth.errorMessage }, { status: auth.errorStatus });
  }
  const index = await getRateIndex();
  return NextResponse.json({ sources: index.sources });
}

export async function POST(req: NextRequest) {
  const auth = requireAuth(req, await readDatabaseAsync());
  if ('errorStatus' in auth) {
    return NextResponse.json({ error: auth.errorMessage }, { status: auth.errorStatus });
  }
  const request = requestSchema.safeParse(await req.json().catch(() => null));
  if (!request.success) {
    return NextResponse.json({ error: 'پرسش باید بین ۲ تا ۴۰۰ نویسه باشد.' }, { status: 400 });
  }
  const { question, sourceId, explain } = request.data;
  const index = await getRateIndex();
  if (sourceId && !index.sources.some((source) => source.id === sourceId)) {
    return NextResponse.json({ error: 'سند انتخاب‌شده در نمایه موجود نیست.' }, { status: 404 });
  }
  const result = index.search(question, sourceId);
  if (explain && !result.missingYears.length) {
    const excerpts = result.evidence.filter(({ kind }) => kind === 'guidance');
    if (excerpts.length) {
      const answer = await explainRateGuidance(question, excerpts, auth.db.aiSettings);
      if (answer) {
        const rates = result.evidence.filter(({ kind }) => kind === 'rate');
        return NextResponse.json({ ...result, evidence: [...excerpts, ...rates], answer });
      }
    }
  }
  return NextResponse.json(result);
}
