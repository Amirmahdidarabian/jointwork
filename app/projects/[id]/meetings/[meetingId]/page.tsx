'use client';

import { MeetingDrafts } from '@/components/design/MeetingDrafts';

import React, { useRef, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import {
  Play,
  Sparkles,
  FileText,
  Users,
  Check,
  ArrowRight,
  AlertCircle,
} from 'lucide-react';
import { useJointwork } from '@/components/JointworkProvider';
import {
  ErrorBanner,
  PageHeader,
  PermissionDenied,
  ProjectSubNav,
} from '@/components/ui/JointworkPrimitives';
import { formatJalaliDateTime, formatSecondsPersian } from '@/lib/jalali';

export default function MeetingDetailPage() {
  const params = useParams();
  const router = useRouter();
  const projectId = String(params?.id || '');
  const meetingId = String(params?.meetingId || '');
  const { state, can, apiFetch, refresh, showToast } = useJointwork();

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [speakerDrafts, setSpeakerDrafts] = useState<Record<string, string>>({});
  const [segmentOverrideId, setSegmentOverrideId] = useState<string | null>(null);
  const [segmentOverrideName, setSegmentOverrideName] = useState('');
  const [manualText, setManualText] = useState('');
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!state) return null;
  const project = state.projects.find((p) => p.id === projectId);
  const meeting = state.meetings.find((m) => m.id === meetingId && m.projectId === projectId);

  if (!project || !can(projectId, 'access_meetings')) {
    return <PermissionDenied message="شما مجوز مشاهده این صورت‌جلسه را ندارید." />;
  }
  if (!meeting) {
    return <PermissionDenied message="جلسه مورد نظر یافت نشد." />;
  }

  const seekTo = (sec: number) => {
    if (audioRef.current) {
      audioRef.current.currentTime = sec;
      void audioRef.current.play().catch(() => {});
    }
  };

  const runAiAction = async (action: 'transcribe_meeting' | 'analyze_meeting') => {
    setBusyAction(action);
    setError(null);
    try {
      const res = await apiFetch('/api/ai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, projectId, meetingId }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error || 'خطا در سرویس هوش مصنوعی');
      await refresh();
      showToast(
        action === 'transcribe_meeting'
          ? 'پیاده‌سازی متن جلسه با موفقیت انجام شد.'
          : 'تحلیل صورت‌جلسه و استخراج تصمیم‌ها تکمیل شد.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطای سرویس هوش مصنوعی');
    } finally {
      setBusyAction(null);
    }
  };

  const handleRenameSpeakerGroup = async (speakerKey: string) => {
    const name = (speakerDrafts[speakerKey] ?? meeting.speakerMap[speakerKey] ?? '').trim();
    if (!name) return;
    setBusyAction(`spk_${speakerKey}`);
    try {
      const res = await apiFetch('/api/meetings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          meetingId,
          projectId,
          action: 'rename_speaker_group',
          speakerKey,
          speakerName: name,
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error || 'خطا در تغییر نام گوینده');
      await refresh();
      showToast(`نام همه بخش‌های ${speakerKey} به «${name}» تغییر یافت.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا');
    } finally {
      setBusyAction(null);
    }
  };

  const handleOverrideSegment = async (segmentId: string) => {
    if (!segmentOverrideName.trim()) return;
    setBusyAction(`seg_${segmentId}`);
    try {
      const res = await apiFetch('/api/meetings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          meetingId,
          projectId,
          action: 'override_segment_speaker',
          segmentId,
          speakerName: segmentOverrideName.trim(),
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error || 'خطا در اصلاح گوینده بخش');
      setSegmentOverrideId(null);
      setSegmentOverrideName('');
      await refresh();
      showToast('گوینده این بخش به‌صورت مستقل اصلاح شد.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا');
    } finally {
      setBusyAction(null);
    }
  };

  const handleAddManualSegment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualText.trim()) return;
    setBusyAction('manual');
    try {
      const res = await apiFetch('/api/meetings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          meetingId,
          projectId,
          action: 'add_manual_segment',
          speakerKey: 'SPK_1',
          speakerName: state.currentUser.fullName,
          text: manualText.trim(),
        }),
      });
      if (!res.ok) throw new Error('خطا در افزودن بند متن');
      setManualText('');
      await refresh();
      showToast('بند جدید به متن صورت‌جلسه افزوده شد.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا');
    } finally {
      setBusyAction(null);
    }
  };

  const handleCreateReportDraft = async () => {
    setBusyAction('report');
    try {
      const res = await apiFetch('/api/meetings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          meetingId,
          projectId,
          action: 'create_report_draft',
        }),
      });
      const json = (await res.json()) as { report?: { id: string }; error?: string };
      if (!res.ok || !json.report) throw new Error(json.error || 'خطا در ایجاد پیش‌نویس گزارش');
      await refresh();
      showToast('پیش‌نویس گزارش با پیوند مستقیم به این جلسه ایجاد شد.');
      router.push(`/reports/${json.report.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا');
    } finally {
      setBusyAction(null);
    }
  };

  const speakerKeys = Array.from(
    new Set([
      ...Object.keys(meeting.speakerMap),
      ...meeting.transcriptSegments.map((s) => s.speakerKey),
    ])
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title={`متن و تحلیل صورت‌جلسه · ${meeting.title}`}
        subtitle={`${project.title} · زمان برگزاری ${formatJalaliDateTime(meeting.recordedAt)} · مدت: ${formatSecondsPersian(meeting.durationSec)}`}
        actions={
          <>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleCreateReportDraft()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0E7C7B] text-white text-sm font-medium hover:bg-[#0A6261] disabled:opacity-50"
            >
              <FileText className="w-4 h-4" />
              <span>ایجاد پیش‌نویس گزارش</span>
            </button>
            <Link
              href={`/projects/${projectId}/meetings`}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 bg-white text-sm text-slate-700"
            >
              <ArrowRight className="w-4 h-4" />
              <span>فهرست جلسات</span>
            </Link>
          </>
        }
      />

      <ProjectSubNav projectId={projectId} />

      {error && <ErrorBanner message={error} />}

      <MeetingDrafts meeting={meeting} seekTo={seekTo} />

      {/* Audio Player & AI Triggers */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex-1 space-y-2">
          <div className="text-xs font-bold text-[#0F2537]">پخش‌کننده صوتی جلسه</div>
          {meeting.audioFileId ? (
            <audio
              ref={audioRef}
              controls
              className="w-full h-10"
              src={`/api/audio/${meeting.audioFileId}?projectId=${projectId}`}
            />
          ) : (
            <div className="text-xs text-slate-500">فایل صوتی متصل نیست.</div>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => void runAiAction('transcribe_meeting')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#0E7C7B] bg-white text-[#0E7C7B] text-xs font-semibold hover:bg-[#E6F6F3] disabled:opacity-50"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>{busyAction === 'transcribe_meeting' ? 'در حال پیاده‌سازی...' : 'تبدیل صوت به متن (AI)'}</span>
          </button>
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => void runAiAction('analyze_meeting')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#E6F6F3] text-[#0D7A72] text-xs font-semibold hover:bg-[#d2f0ea] disabled:opacity-50"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>{busyAction === 'analyze_meeting' ? 'در حال تحلیل...' : 'تحلیل هوشمند صورت‌جلسه'}</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Transcript Segments & Speaker Identification */}
        <div className="lg:col-span-7 space-y-5">
          {speakerKeys.length > 0 && (
            <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <div className="flex items-center gap-2 text-sm font-bold text-[#0F2537]">
                <Users className="w-4 h-4 text-[#0E7C7B]" />
                <span>شناسایی و تغییر نام گروهی گویندگان</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {speakerKeys.map((sk) => (
                  <div key={sk} className="flex items-center gap-2">
                    <span className="text-[11px] font-bold px-2 py-1 rounded bg-slate-100 text-slate-600 shrink-0">
                      {sk}
                    </span>
                    <input
                      type="text"
                      value={speakerDrafts[sk] ?? meeting.speakerMap[sk] ?? ''}
                      onChange={(e) =>
                        setSpeakerDrafts((prev) => ({ ...prev, [sk]: e.target.value }))
                      }
                      placeholder="نام گوینده..."
                      className="flex-1 px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg"
                    />
                    <button
                      type="button"
                      onClick={() => void handleRenameSpeakerGroup(sk)}
                      className="p-1.5 rounded-lg bg-[#0E7C7B] text-white hover:bg-[#0A6261]"
                      aria-label={`ذخیره نام ${sk}`}
                    >
                      <Check className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}

          <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <h2 className="text-sm font-bold text-[#0F2537]">متن زمان‌بندی‌شده جلسه</h2>
            {meeting.transcriptSegments.length === 0 ? (
              <p className="text-xs text-slate-500">
                هنوز متنی برای این جلسه ثبت نشده است. از دکمه «تبدیل صوت به متن» استفاده کنید یا بند جدیدی به‌صورت دستی اضافه نمایید.
              </p>
            ) : (
              <div className="space-y-3">
                {meeting.transcriptSegments.map((seg) => (
                  <div
                    key={seg.id}
                    id={`segment-${seg.id}`}
                    className="p-3.5 rounded-xl border border-slate-200 hover:border-[#0E7C7B]/60 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2 flex-wrap text-xs">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => seekTo(seg.startSec)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#E6F6F3] text-[#0D7A72] font-bold tabular-nums hover:bg-[#d2f0ea]"
                        >
                          <Play className="w-3 h-3" />
                          <span>{formatSecondsPersian(seg.startSec)}</span>
                        </button>
                        <span className="font-bold text-[#0F2537]">{seg.speakerName}</span>
                        {seg.overriddenIndividually && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">
                            اصلاح موردی
                          </span>
                        )}
                      </div>
                      {segmentOverrideId === seg.id ? (
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={segmentOverrideName}
                            onChange={(e) => setSegmentOverrideName(e.target.value)}
                            placeholder="نام گوینده این بند"
                            className="px-2 py-1 text-xs border border-slate-200 rounded"
                          />
                          <button
                            type="button"
                            onClick={() => void handleOverrideSegment(seg.id)}
                            className="px-2 py-1 rounded bg-[#0E7C7B] text-white text-[11px]"
                          >
                            ثبت
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setSegmentOverrideId(seg.id);
                            setSegmentOverrideName(seg.speakerName);
                          }}
                          className="text-[11px] text-slate-500 hover:text-[#0E7C7B]"
                        >
                          اصلاح گوینده این بند
                        </button>
                      )}
                    </div>
                    <p className="text-xs sm:text-sm text-slate-700 leading-relaxed">{seg.text}</p>
                    <Link className="inline-block text-xs font-medium text-teal-800 hover:underline" href={`/projects/${projectId}/decisions/new?${new URLSearchParams({ meetingId: meeting.id, segmentId: seg.id })}`}>
                      ثبت پرونده با شاهد این بند
                    </Link>
                  </div>
                ))}
              </div>
            )}

            <form onSubmit={handleAddManualSegment} className="pt-3 border-t border-slate-100 flex gap-2">
              <input
                type="text"
                value={manualText}
                onChange={(e) => setManualText(e.target.value)}
                placeholder="افزودن یادداشت یا بند دستی به متن جلسه..."
                className="flex-1 px-3 py-2 text-xs border border-slate-200 rounded-lg"
              />
              <button
                type="submit"
                disabled={busyAction !== null}
                className="px-3.5 py-2 rounded-lg bg-slate-800 text-white text-xs font-semibold hover:bg-slate-900"
              >
                افزودن
              </button>
            </form>
          </section>
        </div>

        {/* AI Analysis Panel */}
        <aside className="lg:col-span-5 space-y-5">
          <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <h2 className="text-sm font-bold text-[#0F2537]">تحلیل و خروجی صورت‌جلسه</h2>
            {!meeting.analysis ? (
              <p className="text-xs text-slate-500">
                هنوز تحلیلی ثبت نشده است. پس از آماده شدن متن، دکمه «تحلیل هوشمند صورت‌جلسه» را بزنید.
              </p>
            ) : (
              <div className="space-y-4 text-xs">
                <div>
                  <div className="font-bold text-slate-500 mb-1">موضوع اصلی</div>
                  <div className="text-sm font-bold text-[#0F2537]">{meeting.analysis.topic}</div>
                </div>
                <div>
                  <div className="font-bold text-slate-500 mb-1">خلاصه اجرایی</div>
                  <p className="text-slate-700 leading-relaxed bg-slate-50 p-3 rounded-lg border border-slate-100">
                    {meeting.analysis.summary}
                  </p>
                </div>

                {meeting.analysis.decisions.length > 0 && (
                  <div className="space-y-2">
                    <div className="font-bold text-slate-600">تصمیم‌ها و تغییرات استخراج‌شده</div>
                    {meeting.analysis.decisions.map((d, i) => (
                      <div key={i} className="p-3 rounded-lg border border-slate-200 space-y-1">
                        <div className="font-bold text-[#0F2537]">{d.title}</div>
                        <div className="text-slate-600">{d.reason}</div>
                      </div>
                    ))}
                  </div>
                )}

                {meeting.analysis.actionItems.length > 0 && (
                  <div className="space-y-2">
                    <div className="font-bold text-slate-600">اقدامات پیشنهادی</div>
                    {meeting.analysis.actionItems.map((a, i) => (
                      <div key={i} className="p-2.5 rounded-lg bg-[#F0FAF8] border border-[#99DDD6]/60">
                        <div className="font-bold text-[#0B5D56]">{a.title}</div>
                        <div className="text-slate-600 mt-0.5">
                          مسئول پیشنهادی: {a.assigneeHint} · موعد: {a.dueHint}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {meeting.analysis.ambiguities.length > 0 && (
                  <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 space-y-1 text-amber-900">
                    <div className="font-bold inline-flex items-center gap-1">
                      <AlertCircle className="w-3.5 h-3.5" />
                      <span>ابهامات نیازمند شفاف‌سازی</span>
                    </div>
                    <ul className="list-disc pr-4 space-y-0.5">
                      {meeting.analysis.ambiguities.map((ab, i) => (
                        <li key={i}>{ab}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}
