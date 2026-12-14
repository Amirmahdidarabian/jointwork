import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { normalizePersianText, tokenizePersian } from './constructionRag';

export interface RatePublication {
  id: string;
  discipline: string;
  year: number;
  url: string;
}

interface SourceExcerpt {
  page: number;
  section: string;
  text: string;
}

type RateExcerpt = SourceExcerpt & {
  kind: 'rate';
  code: string;
  unit: string;
  rateRial: number | null;
};

type GuidanceExcerpt = SourceExcerpt & { kind: 'guidance' };
type PublicationWithEntries = RatePublication & { entries: Array<RateExcerpt | GuidanceExcerpt> };
export type RateEvidence = (RateExcerpt | GuidanceExcerpt) & { source: RatePublication };

export interface RateSearchResult {
  evidence: RateEvidence[];
  missingCodes: string[];
  missingYears: number[];
  answer: string | null;
}

const QUESTION_WORDS = new Set([
  'ابنیه', 'تاسیسات', 'مکانیکی', 'برقی', 'فهرست', 'بها', 'نرخ', 'قیمت', 'سال',
  'ردیف', 'کد', 'پایه', 'درباره', 'چیست', 'چطور', 'چگونه', 'چقدر', 'چند',
  'لطفا', 'هست', 'میخواهم', 'بگو', 'توضیح', 'محاسبه', 'ریال', 'تومان',
]);

function searchText(value: string) {
  return normalizePersianText(value.replace(/[أإ]/g, 'ا'))
    .replace(/\bip\s+(?=\d)/g, 'ip')
    .replace(/میل گرد/g, 'میلگرد')
    .replace(/بتن\s*ریزی/g, 'اجرای بتن')
    .replace(/متر\s*(مکعب|مربع|طول)/g, 'متر $1')
    .replace(/خاکبرداری/g, 'خاک برداری')
    .replace(/(?:سیمکشی|سیم کشی)/g, 'سیم کشی')
    .replace(/جابه جایی/g, 'جابجایی');
}

const getTerms = (text: string) => [...new Set(tokenizePersian(searchText(text)))];
const bySource = (a: RateEvidence, b: RateEvidence) =>
  a.source.id.localeCompare(b.source.id) || a.page - b.page;

export function createRateIndex(publications: PublicationWithEntries[]) {
  const sources: RatePublication[] = [];
  const evidenceByCode = new Map<string, RateEvidence[]>();
  const sectionTerms = new Map<RateEvidence, Set<string>>();
  const index = new Map<string, RateEvidence[]>();

  for (const { entries, ...source } of publications) {
    sources.push(source);
    for (const entry of entries) {
      const evidence = { ...entry, source };
      if (evidence.kind === 'rate') {
        const sameCode = evidenceByCode.get(evidence.code) || [];
        sameCode.push(evidence);
        evidenceByCode.set(evidence.code, sameCode);
      }
      const terms = getTerms(`${entry.section} ${entry.text}`);
      sectionTerms.set(evidence, new Set(getTerms(entry.section)));
      for (const term of terms) {
        const posting = index.get(term) || [];
        posting.push(evidence);
        index.set(term, posting);
      }
    }
  }

  function search(query: string, sourceId?: string): RateSearchResult {
    const result: RateSearchResult = { evidence: [], missingCodes: [], missingYears: [], answer: null };
    const normalized = searchText(query);
    const codes = [...new Set(normalized.match(/\b\d{6}\b/g) || [])];
    const years = [...new Set((normalized.match(/\b1[34]\d{2}\b/g) || []).map(Number))];
    const disciplines = sources.filter(({ discipline }) =>
      new RegExp(`(?:^| )${searchText(discipline)}(?: |$)`).test(normalized)
    ).map(({ discipline }) => discipline);
    const selected = sources.filter((source) =>
      (!sourceId || source.id === sourceId) && (!disciplines.length || disciplines.includes(source.discipline))
    );
    result.missingYears = years.filter((year) => !selected.some((source) => source.year === year));
    const matchingIds = new Set(selected
      .filter((source) => !years.length || years.includes(source.year))
      .map((source) => source.id));

    if (codes.length) {
      for (const code of codes) {
        const hits = (evidenceByCode.get(code) || [])
          .filter(({ source }) => matchingIds.has(source.id))
          .sort(bySource);
        result.evidence.push(...hits);
        if (!hits.length) result.missingCodes.push(code);
      }
      return result;
    }

    const terms = getTerms(query).filter((term) => !QUESTION_WORDS.has(term) && !years.includes(Number(term)));
    if (!terms.length || !matchingIds.size) return result;

    const expectsRate = /(?:^| )(?:ردیف|قیمت|نرخ|کد|ریال)(?: |$)|بهای واحد/.test(normalized);
    const expectsGuidance = /(?:^| )(?:ضریب|ضرایب|پیوست|دستورالعمل|کلیات|الزامات|بخشنامه|بند|بالاسری)(?: |$)/.test(normalized);
    const scores = new Map<RateEvidence, { score: number; matched: number }>();
    for (const term of terms) {
      const posting = index.get(term) || [];
      const weight = Math.log1p(sectionTerms.size / (posting.length + 1));
      for (const hit of posting) {
        if (!matchingIds.has(hit.source.id)) continue;
        const current = scores.get(hit) || { score: 0, matched: 0 };
        current.score += weight * (sectionTerms.get(hit)?.has(term) ? 1.3 : 1);
        current.matched += 1;
        scores.set(hit, current);
      }
    }

    const minMatches = terms.length <= 3 ? terms.length : Math.ceil(terms.length * 0.65);
    result.evidence = [...scores]
      .filter(([, hit]) => hit.matched >= minMatches)
      .map(([hit, { score }]) => ({
        hit,
        score: score
          + (expectsGuidance && hit.kind === 'guidance' ? 3 : 0)
          + (hit.kind === 'rate' && !expectsGuidance ? expectsRate ? 3 : 0.6 : 0),
      }))
      .sort((a, b) => b.score - a.score || bySource(a.hit, b.hit))
      .slice(0, 8)
      .map(({ hit }) => hit);
    return result;
  }

  return { sources, search };
}

const indexPath = path.join(process.cwd(), '.jointwork-data', 'rate-library.json');
let cached: { stamp: string; index: ReturnType<typeof createRateIndex> } | undefined;

export async function getRateIndex() {
  const file = await stat(indexPath).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
  if (!file) return createRateIndex([]);
  const stamp = `${file.mtimeMs}:${file.size}`;
  if (cached?.stamp === stamp) return cached.index;

  const data = JSON.parse(await readFile(indexPath, 'utf8')) as { publications: PublicationWithEntries[] };
  const index = createRateIndex(data.publications);
  cached = { stamp, index };
  return index;
}
