'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { ArrowUpLeft, FileText, LoaderCircle, Search } from 'lucide-react';
import { useJointwork } from '@/components/JointworkProvider';
import { EmptyState, ErrorBanner, PageHeader } from '@/components/ui/JointworkPrimitives';
import { toPersianDigits } from '@/lib/jalali';
import type { RatePublication, RateSearchResult } from '@/lib/rateRag';

const rial = new Intl.NumberFormat('fa-IR');

export default function RateLibraryPage() {
  const { apiFetch } = useJointwork();
  const [sources, setSources] = useState<RatePublication[] | null>(null);
  const [sourceId, setSourceId] = useState('');
  const [question, setQuestion] = useState('');
  const [explain, setExplain] = useState(false);
  const [result, setResult] = useState<RateSearchResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const request = new AbortController();
    void apiFetch('/api/rate-library', { signal: request.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error();
        const data = await res.json() as { sources: RatePublication[] };
        if (!request.signal.aborted) setSources(data.sources);
      })
      .catch(() => {
        if (!request.signal.aborted) setError('بارگیری منابع فهرست‌بها انجام نشد.');
      });
    return () => request.abort();
  }, [apiFetch]);

  async function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loading || question.trim().length < 2) return;
    setLoading(true);
    setResult(null);
    setError('');
    try {
      const res = await apiFetch('/api/rate-library', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question, sourceId: sourceId || undefined, explain }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'جست‌وجو انجام نشد.');
      setResult(data);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'جست‌وجو انجام نشد.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <PageHeader
        title="فهرست‌بهای سازمان برنامه و بودجه"
        subtitle="جست‌وجوی ردیف، بهای واحد و دستورالعمل‌های فهرست‌بهای واحد پایه"
      />

      {error && <ErrorBanner message={error} />}

      {!sources && !error && (
        <p role="status" className="flex items-center gap-2 text-sm text-slate-600">
          <LoaderCircle aria-hidden="true" className="size-4 animate-spin" />
          در حال بارگیری منابع
        </p>
      )}

      {sources?.length === 0 && (
        <EmptyState
          title="نمایه فهرست‌بها آماده نیست"
          description="برای بارگذاری منابع، نمایه را در سرور با اسکریپت فهرست‌بها بسازید."
        />
      )}

      {!!sources?.length && (
        <form onSubmit={search} className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_13rem]">
            <label className="space-y-1.5 text-sm font-medium text-slate-700">
              <span className="block">پرسش یا کد ردیف</span>
              <input
                type="search"
                required
                maxLength={400}
                value={question}
                onChange={(event) => setQuestion(event.target.value)}
                placeholder="مثلاً ۰۱۰۷۱۵ یا ضریب بالاسری ابنیه"
                className="w-full rounded-lg border border-slate-300 px-3 py-2.5 font-normal outline-none focus:border-[#0E7C7B] focus:ring-2 focus:ring-[#0E7C7B]/20"
              />
            </label>
            <label className="space-y-1.5 text-sm font-medium text-slate-700">
              <span className="block">رشته و سال</span>
              <select
                value={sourceId}
                onChange={(event) => setSourceId(event.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 font-normal outline-none focus:border-[#0E7C7B] focus:ring-2 focus:ring-[#0E7C7B]/20"
              >
                <option value="">همه اسناد</option>
                {sources.map((source) => (
                  <option key={source.id} value={source.id}>
                    {source.discipline} {toPersianDigits(source.year)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={explain}
                onChange={(event) => setExplain(event.target.checked)}
                className="size-4 accent-[#0E7C7B]"
              />
              توضیح بندها با هوش مصنوعی
            </label>
            <button
              type="submit"
              disabled={loading || question.trim().length < 2}
              className="inline-flex items-center gap-2 rounded-lg bg-[#0E7C7B] px-4 py-2 text-sm font-medium text-white hover:bg-[#0A6261] disabled:opacity-50"
            >
              {loading ? <LoaderCircle aria-hidden="true" className="size-4 animate-spin" /> : <Search aria-hidden="true" className="size-4" />}
              {loading ? 'در حال جست‌وجو' : 'جست‌وجو'}
            </button>
          </div>
        </form>
      )}

      <div aria-live="polite" aria-busy={loading} className="space-y-4">
        {!!result?.missingYears.length && (
          <p className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            سندی برای سال {result.missingYears.map(toPersianDigits).join('، ')} در منابع انتخابی پیدا نشد.
          </p>
        )}
        {!!result?.missingCodes.length && !result.missingYears.length && (
          <p className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            ردیف {result.missingCodes.map(toPersianDigits).join('، ')} در منابع انتخابی پیدا نشد.
          </p>
        )}
        {result && !result.evidence.length && !result.missingCodes.length && !result.missingYears.length && (
          <EmptyState title="نتیجه‌ای پیدا نشد" description="کد شش‌رقمی یا چند واژه از شرح عملیات را وارد کنید." />
        )}
        {result?.answer && (
          <div className="rounded-xl border border-[#99DDD6] bg-[#E6F6F3] p-4 sm:p-5">
            <h2 className="font-bold text-[#0B5D56]">پاسخ بر اساس بندهای زیر</h2>
            <p className="mt-2 whitespace-pre-wrap text-sm leading-7 text-slate-800">{toPersianDigits(result.answer)}</p>
          </div>
        )}
        {!!result?.evidence.length && (
          <section aria-label="نتایج جست‌وجو" className="space-y-3">
            <h2 className="text-sm font-bold text-slate-700">نتایج جست‌وجو</h2>
            {result.evidence.map((item, index) => (
              <article
                key={`${item.source.id}-${item.page}-${index}`}
                className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <h3 className="font-bold text-[#0F2537]">
                    {result.answer && `[${rial.format(index + 1)}] `}
                    {item.kind === 'rate' ? `ردیف ${toPersianDigits(item.code)}` : item.section || 'متن سند'}
                  </h3>
                  {item.kind === 'rate' && (
                    <p className="font-bold text-[#0B5D56]">
                      {item.rateRial === null ? 'بهای واحد درج نشده' : `${rial.format(item.rateRial)} ریال`}
                      {item.unit && <span className="font-normal text-slate-600"> / {item.unit}</span>}
                    </p>
                  )}
                </div>
                <p className="mt-2 text-sm leading-7 text-slate-700">{toPersianDigits(item.text)}</p>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs">
                  <span className="flex items-center gap-1.5 text-slate-600">
                    <FileText aria-hidden="true" className="size-3.5 shrink-0" />
                    {item.source.discipline} {toPersianDigits(item.source.year)}
                    {item.kind === 'rate' && item.section && ` · ${toPersianDigits(item.section)}`}
                  </span>
                  <a
                    href={`${item.source.url}#page=${item.page}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-bold text-[#0E7C7B] hover:underline"
                  >
                    مشاهده صفحه {toPersianDigits(item.page)} PDF
                    <ArrowUpLeft aria-hidden="true" className="size-3.5" />
                  </a>
                </div>
              </article>
            ))}
          </section>
        )}
      </div>
    </div>
  );
}
