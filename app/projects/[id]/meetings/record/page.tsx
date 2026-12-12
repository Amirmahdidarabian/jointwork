'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { Mic, Square, Upload, ArrowRight, FileAudio } from 'lucide-react';
import { useJointwork } from '@/components/JointworkProvider';
import {
  ErrorBanner,
  PageHeader,
  PermissionDenied,
  ProjectSubNav,
} from '@/components/ui/JointworkPrimitives';
import { formatSecondsPersian } from '@/lib/jalali';

async function detectAudioBlobDurationSec(blob: Blob): Promise<number | null> {
  if (typeof window === 'undefined') return null;
  const fromAudioEl = await new Promise<number | null>((resolve) => {
    const url = URL.createObjectURL(blob);
    const audio = new Audio();
    let settled = false;
    const finish = (val: number | null) => {
      if (settled) return;
      settled = true;
      URL.revokeObjectURL(url);
      resolve(val);
    };
    const timeoutId = window.setTimeout(() => finish(null), 2500);
    audio.preload = 'metadata';
    audio.onloadedmetadata = () => {
      window.clearTimeout(timeoutId);
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        finish(Math.max(1, Math.round(audio.duration)));
      } else {
        finish(null);
      }
    };
    audio.onerror = () => {
      window.clearTimeout(timeoutId);
      finish(null);
    };
    audio.src = url;
  });

  if (fromAudioEl !== null) return fromAudioEl;

  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    const ctx = new AudioCtx();
    try {
      const arrayBuf = await blob.arrayBuffer();
      const decoded = await ctx.decodeAudioData(arrayBuf.slice(0));
      if (Number.isFinite(decoded.duration) && decoded.duration > 0) {
        return Math.max(1, Math.round(decoded.duration));
      }
    } finally {
      void ctx.close().catch(() => {});
    }
  } catch {
    // Ignore decode failures; server-side container parser will resolve duration if possible
  }
  return null;
}

export default function RecordUploadMeetingPage() {
  const params = useParams();
  const router = useRouter();
  const projectId = String(params?.id || '');
  const { state, can, apiFetch, refresh, showToast } = useJointwork();

  const [title, setTitle] = useState('');
  const [recordedAt, setRecordedAt] = useState('');
  const [recording, setRecording] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [uploadedFile, setUploadedFile] = useState<File | null>(null);
  const [uploadedDurationSec, setUploadedDurationSec] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const timerRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
    };
  }, []);

  if (!state) return null;
  const project = state.projects.find((p) => p.id === projectId);
  if (!project || !can(projectId, 'access_meetings')) {
    return <PermissionDenied message="شما مجوز ثبت یا بارگذاری جلسات این پروژه را ندارید." />;
  }

  const startRecording = async () => {
    setError(null);
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setError('مرورگر شما از ضبط مستقیم میکروفن پشتیبانی نمی‌کند. لطفاً فایل صوتی را بارگذاری کنید.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream);
      chunksRef.current = [];
      mr.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      mr.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: mr.mimeType || 'audio/webm' });
        setRecordedBlob(blob);
        stream.getTracks().forEach((tr) => tr.stop());
      };
      mediaRecorderRef.current = mr;
      mr.start();
      setRecording(true);
      setElapsedSec(0);
      setUploadedFile(null);
      setUploadedDurationSec(null);
      timerRef.current = window.setInterval(() => {
        setElapsedSec((prev) => prev + 1);
      }, 1000);
    } catch {
      setError('دسترسی به میکروفن رد شد یا میکروفن در دسترس نیست. می‌توانید فایل صوتی آماده را بارگذاری کنید.');
    }
  };

  const stopRecording = () => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    setRecording(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!title.trim()) {
      setError('عنوان جلسه الزامی است.');
      return;
    }
    setSaving(true);
    try {
      const form = new FormData();
      form.append('projectId', projectId);
      form.append('title', title.trim());
      if (recordedAt) form.append('recordedAt', new Date(recordedAt).toISOString());
      if (uploadedFile) {
        form.append('sourceType', 'uploaded_audio');
        const detectedDuration =
          uploadedDurationSec ?? (await detectAudioBlobDurationSec(uploadedFile));
        if (detectedDuration !== null && detectedDuration > 0) {
          form.append('durationSec', String(Math.max(1, Math.round(detectedDuration))));
        }
        form.append('file', uploadedFile, uploadedFile.name);
      } else if (recordedBlob) {
        form.append('sourceType', 'in_person_recording');
        const detectedRecorded = await detectAudioBlobDurationSec(recordedBlob);
        const realDuration = detectedRecorded ?? Math.max(1, elapsedSec);
        form.append('durationSec', String(Math.max(1, Math.round(realDuration))));
        form.append('file', recordedBlob, `meeting-${Date.now()}.webm`);
      } else {
        form.append('sourceType', 'in_person_recording');
        form.append('durationSec', '1');
      }

      const res = await apiFetch('/api/meetings', { method: 'POST', body: form });
      const json = (await res.json()) as { meeting?: { id: string }; error?: string };
      if (!res.ok || !json.meeting) throw new Error(json.error || 'خطا در ثبت جلسه');
      await refresh();
      showToast('جلسه با موفقیت ثبت شد. اکنون می‌توانید تبدیل به متن و تحلیل هوشمند را اجرا کنید.');
      router.push(`/projects/${projectId}/meetings/${json.meeting.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <PageHeader
        title={`ضبط جلسه و بارگذاری فایل صوتی · ${project.title}`}
        subtitle="ضبط مستقیم جلسه حضوری از مرورگر (دسکتاپ یا موبایل) یا بارگذاری فایل صوتی تماس"
        actions={
          <Link
            href={`/projects/${projectId}/meetings`}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 bg-white text-sm text-slate-700 hover:bg-slate-50"
          >
            <ArrowRight className="w-4 h-4" />
            <span>بازگشت به فهرست جلسات</span>
          </Link>
        }
      />

      <ProjectSubNav projectId={projectId} />

      {error && <ErrorBanner message={error} />}

      <form onSubmit={handleSubmit} className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
        <div>
          <label htmlFor="mtg-title" className="block text-xs font-semibold text-slate-700 mb-1.5">
            عنوان جلسه یا مکالمه *
          </label>
          <input
            id="mtg-title"
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="مثلاً: جلسه هماهنگی هفتگی کارگاه — بررسی تأخیر فونداسیون"
            className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#0E7C7B]"
          />
        </div>

        <label className="block text-sm">
          زمان برگزاری جلسه
          <input type="datetime-local" value={recordedAt} onChange={(event) => setRecordedAt(event.target.value)}
            className="mt-1 block w-full rounded-lg border border-slate-200 px-3 py-2 sm:w-auto" />
          <span className="mt-1 block text-xs text-slate-600">برای صدای جلسهٔ قبلی، تاریخ و ساعت برگزاری را وارد کنید.</span>
        </label>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {/* In-Person Browser Recorder */}
          <div className="border border-slate-200 rounded-xl p-5 bg-slate-50/70 space-y-4 text-center">
            <div className="text-sm font-bold text-[#0F2537]">ضبط جلسه حضوری</div>
            <p className="text-xs text-slate-500">
              مناسب برای ضبط مستقیم صدای جلسه در کارگاه یا دفتر پروژه
            </p>
            <div className="text-2xl font-extrabold text-[#0E7C7B] tabular-nums">
              {formatSecondsPersian(elapsedSec)}
            </div>
            <div className="flex items-center justify-center gap-2">
              {!recording ? (
                <button
                  type="button"
                  onClick={() => void startRecording()}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0E7C7B] text-white text-sm font-semibold hover:bg-[#0A6261]"
                >
                  <Mic className="w-4 h-4" />
                  <span>شروع ضبط</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={stopRecording}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-rose-600 text-white text-sm font-semibold hover:bg-rose-700"
                >
                  <Square className="w-4 h-4" />
                  <span>توقف ضبط</span>
                </button>
              )}
            </div>
            {recordedBlob && !recording && (
              <div className="text-xs text-emerald-700 font-semibold">
                صدای ضبط‌شده آماده ارسال است ({formatSecondsPersian(Math.max(1, elapsedSec))}).
              </div>
            )}
          </div>

          {/* Audio File Upload */}
          <div className="border border-dashed border-slate-300 rounded-xl p-5 bg-slate-50/70 space-y-4 text-center flex flex-col justify-center">
            <div className="text-sm font-bold text-[#0F2537]">بارگذاری فایل صوتی تماس یا جلسه</div>
            <p className="text-xs text-slate-500">فرمت‌های مجاز: MP3, WAV, M4A, WEBM, OGG (حداکثر ۲۵ مگابایت)</p>
            <input
              ref={fileInputRef}
              type="file"
              accept="audio/*,.mp3,.wav,.m4a,.webm,.ogg"
              data-testid="meeting-audio-file-input"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0] || null;
                setUploadedFile(f);
                setUploadedDurationSec(null);
                if (f) {
                  setRecordedBlob(null);
                  void detectAudioBlobDurationSec(f).then((dur) => {
                    if (dur !== null) setUploadedDurationSec(dur);
                  });
                }
              }}
            />
            <div>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-[#0E7C7B] bg-white text-[#0E7C7B] text-sm font-semibold hover:bg-[#E6F6F3]"
              >
                <Upload className="w-4 h-4" />
                <span>انتخاب فایل صوتی</span>
              </button>
            </div>
            {uploadedFile && (
              <div className="inline-flex items-center justify-center gap-1.5 text-xs text-emerald-700 font-semibold">
                <FileAudio className="w-4 h-4" />
                <span dir="ltr">{uploadedFile.name}</span>
                {uploadedDurationSec !== null && (
                  <span className="tabular-nums">({formatSecondsPersian(uploadedDurationSec)})</span>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="flex justify-end gap-3 pt-2 border-t border-slate-100">
          <Link
            href={`/projects/${projectId}/meetings`}
            className="px-4 py-2 rounded-lg border border-slate-200 text-sm text-slate-700"
          >
            انصراف
          </Link>
          <button
            type="submit"
            disabled={saving || recording}
            className="px-5 py-2 rounded-lg bg-[#0E7C7B] text-white text-sm font-semibold hover:bg-[#0A6261] disabled:opacity-50"
          >
            {saving ? 'در حال ثبت...' : 'ذخیره جلسه و رفتن به صورت‌جلسه'}
          </button>
        </div>
      </form>
    </div>
  );
}
