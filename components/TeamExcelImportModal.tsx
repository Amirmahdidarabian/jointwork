'use client';

import React, { useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Loader2,
  Upload,
  X,
} from 'lucide-react';
import { useJointwork } from './JointworkProvider';
import { toPersianDigits } from '@/lib/jalali';

interface ImportSummary {
  createdCount: number;
  updatedCount: number;
  addedToProjectCount: number;
  skippedCount: number;
  errors: string[];
}

interface TeamExcelImportModalProps {
  open: boolean;
  onClose: () => void;
  projectId?: string;
  projectTitle?: string;
}

export function TeamExcelImportModal({
  open,
  onClose,
  projectId,
  projectTitle,
}: TeamExcelImportModalProps) {
  const { apiFetch, refresh, showToast } = useJointwork();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [addToProject, setAddToProject] = useState(Boolean(projectId));
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<ImportSummary | null>(null);

  if (!open) return null;

  const handleClose = () => {
    if (uploading) return;
    setSelectedFile(null);
    setError(null);
    setSummary(null);
    onClose();
  };

  const handlePickFile = (file: File | undefined) => {
    setError(null);
    setSummary(null);
    if (!file) return;
    const lower = file.name.toLowerCase();
    if (!lower.endsWith('.xlsx') && !lower.endsWith('.csv')) {
      setError('فقط فایل‌های با فرمت .xlsx یا .csv پذیرفته می‌شوند.');
      return;
    }
    setSelectedFile(file);
  };

  const handleDownloadTemplate = async () => {
    try {
      const res = await apiFetch('/api/teams/import', { method: 'GET' });
      if (!res.ok) throw new Error('دانلود فایل نمونه انجام نشد.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'jointwork-team-template.xlsx';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در دانلود فایل نمونه');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) {
      setError('لطفاً ابتدا فایل اکسل افراد را انتخاب کنید.');
      return;
    }
    setUploading(true);
    setError(null);
    setSummary(null);
    try {
      const form = new FormData();
      form.append('file', selectedFile);
      if (projectId) form.append('projectId', projectId);
      form.append('addToProject', projectId && addToProject ? 'true' : 'false');

      const res = await apiFetch('/api/teams/import', {
        method: 'POST',
        body: form,
      });
      const json = (await res.json()) as ImportSummary & { error?: string };
      if (!res.ok) {
        throw new Error(json.error || 'خطا در پردازش فایل اکسل');
      }
      setSummary(json);
      await refresh();
      showToast(
        `${toPersianDigits(json.createdCount)} فرد جدید ثبت شد${
          json.addedToProjectCount > 0
            ? ` و ${toPersianDigits(json.addedToProjectCount)} نفر به پروژه اضافه شدند.`
            : '.'
        }`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در بارگذاری فایل اکسل');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[1px] flex items-center justify-center p-4"
      onClick={handleClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="ورود گروهی افراد از اکسل"
        className="w-full max-w-lg rounded-2xl bg-white border border-slate-200 shadow-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-[#E6F6F3] text-[#0E7C7B] flex items-center justify-center shrink-0">
              <FileSpreadsheet className="w-5 h-5" />
            </span>
            <div>
              <h2 className="text-sm font-bold text-[#0F2537]">ورود گروهی افراد با اکسل</h2>
              <p className="text-[11px] text-slate-500">
                فایل `.xlsx` یا `.csv` را بارگذاری کنید تا افراد در بانک ثبت شوند.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="بستن"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="text-[11px] text-slate-600 leading-relaxed">
              <div className="font-semibold text-slate-800 mb-0.5">ستون‌های فایل اکسل:</div>
              <span>
                اجباری: <strong>نام کامل</strong>، <strong>عنوان شغلی</strong> · اختیاری: رشته، ایمیل، تلفن، ظرفیت هفتگی، نقش در پروژه، تیم
              </span>
            </div>
            <button
              type="button"
              onClick={() => void handleDownloadTemplate()}
              className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#99DDD6] bg-white text-xs font-semibold text-[#0B5D56] hover:bg-[#E6F6F3]"
            >
              <Download className="w-3.5 h-3.5" />
              <span>دانلود نمونه اکسل</span>
            </button>
          </div>

          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              handlePickFile(e.dataTransfer.files?.[0]);
            }}
            onClick={() => fileInputRef.current?.click()}
            className="cursor-pointer rounded-xl border-2 border-dashed border-slate-200 bg-slate-50/50 hover:border-[#0E7C7B] hover:bg-[#E6F6F3]/30 transition-colors p-5 text-center space-y-2"
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.csv"
              className="hidden"
              onChange={(e) => handlePickFile(e.target.files?.[0])}
            />
            <Upload className="w-6 h-6 text-[#0E7C7B] mx-auto" />
            {selectedFile ? (
              <div className="text-xs font-semibold text-[#0F2537]" dir="ltr">
                {selectedFile.name}{' '}
                <span className="text-slate-400 font-normal">
                  ({Math.max(1, Math.round(selectedFile.size / 1024))} KB)
                </span>
              </div>
            ) : (
              <>
                <div className="text-xs font-semibold text-slate-700">
                  فایل اکسل را اینجا رها کنید یا کلیک کنید
                </div>
                <div className="text-[11px] text-slate-400">
                  فرمت‌های مجاز: `.xlsx` و `.csv` (حداکثر ۵ مگابایت · تا ۵۰۰ ردیف)
                </div>
              </>
            )}
          </div>

          {projectId && (
            <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={addToProject}
                onChange={(e) => setAddToProject(e.target.checked)}
                className="rounded border-slate-300 text-[#0E7C7B] focus:ring-[#0E7C7B]"
              />
              <span>
                افزودن خودکار افراد واردشده به پروژه{' '}
                {projectTitle ? <strong>«{projectTitle}»</strong> : 'فعال'}
              </span>
            </label>
          )}

          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700">
              {error}
            </div>
          )}

          {summary && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 space-y-2 text-xs">
              <div className="font-bold text-emerald-800 flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4" />
                <span>بارگذاری با موفقیت انجام شد</span>
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-slate-700 tabular-nums">
                <span>جدید: <strong>{toPersianDigits(summary.createdCount)}</strong></span>
                <span>به‌روزشده: <strong>{toPersianDigits(summary.updatedCount)}</strong></span>
                {projectId && (
                  <span>افزوده‌شده به پروژه: <strong>{toPersianDigits(summary.addedToProjectCount)}</strong></span>
                )}
                <span>ردشده: <strong>{toPersianDigits(summary.skippedCount)}</strong></span>
              </div>
              {summary.errors.length > 0 && (
                <ul className="text-[11px] text-amber-800 list-disc pr-4 space-y-0.5 pt-1">
                  {summary.errors.map((msg, i) => (
                    <li key={i}>{msg}</li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={handleClose}
              disabled={uploading}
              className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-50"
            >
              {summary ? 'بستن' : 'انصراف'}
            </button>
            <button
              type="submit"
              disabled={uploading || !selectedFile}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0E7C7B] text-white text-xs font-semibold hover:bg-[#0A6261] disabled:opacity-50"
            >
              {uploading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Upload className="w-3.5 h-3.5" />
              )}
              <span>{uploading ? 'در حال پردازش...' : 'بارگذاری و ثبت افراد'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
