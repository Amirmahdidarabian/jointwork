'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { ArrowRight, Save, Sparkles } from 'lucide-react';
import { useJointwork } from './JointworkProvider';
import { PageHeader, ErrorBanner } from './ui/JointworkPrimitives';
import type { Project, ProjectStatus } from '@/lib/types';

export function ProjectFormView({ existing }: { existing?: Project }) {
  const router = useRouter();
  const { state, apiFetch, refresh, showToast } = useJointwork();
  const [title, setTitle] = useState(existing?.title || '');
  const [projectType, setProjectType] = useState(existing?.projectType || 'مسکونی');
  const [startDate, setStartDate] = useState(existing?.startDate || '2026-12-06');
  const [targetDurationDays, setTargetDurationDays] = useState(existing?.targetDurationDays || 120);
  const [managerId, setManagerId] = useState(
    existing?.managerId || state?.currentUser.id || 'usr_amiri'
  );
  const [status, setStatus] = useState<ProjectStatus>(existing?.status || 'active');
  const [description, setDescription] = useState(existing?.description || '');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [aiSuggestions, setAiSuggestions] = useState<string[]>([]);
  const [loadingAi, setLoadingAi] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErr(null);
    try {
      const res = await apiFetch('/api/projects', {
        method: existing ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: existing?.id,
          title,
          projectType,
          startDate,
          targetDurationDays: Number(targetDurationDays),
          managerId,
          status,
          description,
        }),
      });
      const data = (await res.json()) as { project?: Project; error?: string };
      if (!res.ok || !data.project) {
        throw new Error(data.error || 'خطا در ذخیره اطلاعات پروژه');
      }
      await refresh();
      showToast(existing ? 'اطلاعات پروژه به‌روزرسانی شد.' : 'پروژه جدید با موفقیت ایجاد شد.');
      router.push(`/projects/${data.project.id}`);
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'خطای ذخیره پروژه');
    } finally {
      setSaving(false);
    }
  };

  const handleAutocomplete = async () => {
    if (!title.trim()) return;
    setLoadingAi(true);
    setErr(null);
    try {
      const res = await apiFetch('/api/ai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'autocomplete', kind: 'project', query: title }),
      });
      const data = (await res.json()) as { suggestions?: string[]; error?: string };
      if (!res.ok) throw new Error(data.error || 'سرویس هوش مصنوعی در دسترس نیست.');
      setAiSuggestions(data.suggestions ?? []);
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'خطا در پیشنهاد عنوان');
    } finally {
      setLoadingAi(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto">
      <PageHeader
        title={existing ? 'ویرایش پروژه' : 'ایجاد پروژه جدید'}
        subtitle="تعریف مشخصات اصلی، تاریخ شروع، مدت هدف و مدیر مسئول پروژه ساختمانی"
        actions={
          <Link
            href={existing ? `/projects/${existing.id}` : '/projects'}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <ArrowRight className="w-4 h-4" />
            <span>بازگشت</span>
          </Link>
        }
      />

      {err && <div className="mb-4"><ErrorBanner message={err} /></div>}

      <form onSubmit={handleSubmit} className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="space-y-1.5">
          <label className="block text-xs font-semibold text-slate-700">عنوان پروژه</label>
          <div className="flex gap-2">
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="مثلاً: برج مسکونی نگین"
              className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#0E7C7B] focus:outline-none"
            />
            <button
              type="button"
              disabled={loadingAi || !title.trim()}
              onClick={() => void handleAutocomplete()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
            >
              <Sparkles className="w-4 h-4 text-[#0E7C7B]" />
              <span>پیشنهاد عنوان</span>
            </button>
          </div>
          {aiSuggestions.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {aiSuggestions.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => {
                    setTitle(s);
                    setAiSuggestions([]);
                  }}
                  className="text-xs px-2.5 py-1 rounded-lg bg-[#E6F6F3] text-[#0D7A72] hover:bg-[#d1efe9]"
                >
                  {s}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-700">نوع پروژه</label>
            <select
              value={projectType}
              onChange={(e) => setProjectType(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white focus:border-[#0E7C7B] focus:outline-none"
            >
              <option value="مسکونی">مسکونی</option>
              <option value="اداری و تجاری">اداری و تجاری</option>
              <option value="ویلایی">ویلایی</option>
              <option value="صنعتی و کارگاهی">صنعتی و کارگاهی</option>
              <option value="درمانی و آموزشی">درمانی و آموزشی</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-700">مدیر پروژه</label>
            <select
              value={managerId}
              onChange={(e) => setManagerId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white focus:border-[#0E7C7B] focus:outline-none"
            >
              {(state?.users ?? []).map((u) => (
                <option key={u.id} value={u.id}>
                  {u.fullName} ({u.jobTitle})
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-700">تاریخ شروع</label>
            <input
              type="date"
              required
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#0E7C7B] focus:outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-700">مدت هدف (روز کاری)</label>
            <input
              type="number"
              min={10}
              max={2000}
              required
              value={targetDurationDays}
              onChange={(e) => setTargetDurationDays(Number(e.target.value))}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#0E7C7B] focus:outline-none"
            />
          </div>

          {existing && (
            <div className="space-y-1.5 sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700">وضعیت پروژه</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as ProjectStatus)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white focus:border-[#0E7C7B] focus:outline-none"
              >
                <option value="active">فعال</option>
                <option value="delayed">دارای تأخیر</option>
                <option value="paused">متوقف</option>
                <option value="completed">تکمیل‌شده</option>
              </select>
            </div>
          )}
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-semibold text-slate-700">توضیحات و محدوده پروژه</label>
          <textarea
            rows={4}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="شرح خلاصه موقعیت، زیربنا و اهداف کلیدی پروژه..."
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#0E7C7B] focus:outline-none"
          />
        </div>

        <div className="flex items-center justify-end gap-3 pt-2">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#0E7C7B] text-white text-sm font-semibold hover:bg-[#0A6261] disabled:opacity-60"
          >
            <Save className="w-4 h-4" />
            <span>{saving ? 'در حال ذخیره...' : existing ? 'ذخیره تغییرات' : 'ایجاد پروژه'}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
