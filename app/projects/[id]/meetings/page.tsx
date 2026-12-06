'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Mic, Upload, MessageSquare, FileAudio, Plus } from 'lucide-react';
import { useJointwork } from '@/components/JointworkProvider';
import {
  EmptyState,
  PageHeader,
  PermissionDenied,
  ProjectSubNav,
} from '@/components/ui/JointworkPrimitives';
import { formatJalaliDateTime, formatSecondsPersian, toPersianDigits } from '@/lib/jalali';
import type { MeetingProcessingStatus, MeetingSourceType } from '@/lib/types';

const SOURCE_LABELS: Record<MeetingSourceType, string> = {
  in_person_recording: 'ضبط حضوری',
  uploaded_audio: 'فایل صوتی بارگذاری‌شده',
  chat_voice: 'پیام صوتی چت داخلی',
};

const STATUS_META: Record<MeetingProcessingStatus, { label: string; className: string }> = {
  uploaded: { label: 'بارگذاری‌شده', className: 'bg-slate-100 text-slate-700' },
  transcribing: { label: 'در حال تبدیل به متن', className: 'bg-sky-50 text-sky-700' },
  transcribed: { label: 'متن آماده', className: 'bg-amber-50 text-amber-800' },
  analyzing: { label: 'در حال تحلیل هوشمند', className: 'bg-sky-50 text-sky-700' },
  ready: { label: 'متن و تحلیل آماده', className: 'bg-emerald-50 text-emerald-800' },
  error: { label: 'خطا در پردازش', className: 'bg-rose-50 text-rose-700' },
};

export default function ProjectMeetingsPage() {
  const params = useParams();
  const projectId = String(params?.id || '');
  const { state, getUser, can } = useJointwork();
  const [sourceFilter, setSourceFilter] = useState<'all' | MeetingSourceType>('all');

  const project = state?.projects.find((p) => p.id === projectId);
  const meetings = useMemo(() => {
    if (!state) return [];
    return state.meetings.filter((m) => {
      if (m.projectId !== projectId) return false;
      if (sourceFilter !== 'all' && m.sourceType !== sourceFilter) return false;
      return true;
    });
  }, [state, projectId, sourceFilter]);

  if (!state) return null;
  if (!project || !can(projectId, 'access_meetings')) {
    return <PermissionDenied message="شما مجوز مشاهده جلسات و مکالمات این پروژه را ندارید." />;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={`فهرست جلسات و مکالمات · ${project.title}`}
        subtitle="ضبط‌های حضوری، فایل‌های تماس بارگذاری‌شده و پیام‌های صوتی افزوده‌شده از چت داخلی همراه با وضعیت پردازش"
        actions={
          <Link
            href={`/projects/${projectId}/meetings/record`}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0E7C7B] text-white text-sm font-medium hover:bg-[#0A6261]"
          >
            <Plus className="w-4 h-4" />
            <span>ضبط جلسه یا بارگذاری صوت</span>
          </Link>
        }
      />

      <ProjectSubNav projectId={projectId} />

      <div className="inline-flex p-1 bg-slate-200/70 rounded-xl gap-1 flex-wrap">
        {(['all', 'in_person_recording', 'uploaded_audio', 'chat_voice'] as const).map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => setSourceFilter(k)}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
              sourceFilter === k ? 'bg-white text-[#0F2537] shadow-xs' : 'text-slate-600'
            }`}
          >
            {k === 'all' ? 'همه موارد' : SOURCE_LABELS[k]}
          </button>
        ))}
      </div>

      {meetings.length === 0 ? (
        <EmptyState
          title="جلسه یا مکالمه‌ای ثبت نشده است"
          description="می‌توانید جلسه حضوری را ضبط کنید، فایل صوتی تماس را بارگذاری کنید یا پیام صوتی چت را به جریان جلسات بیفزایید."
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {meetings.map((m) => {
            const st = STATUS_META[m.status] ?? STATUS_META.uploaded;
            const uploader = getUser(m.uploadedBy);
            return (
              <Link
                key={m.id}
                href={`/projects/${projectId}/meetings/${m.id}`}
                className="bg-white border border-slate-200 rounded-xl p-5 hover:border-[#0E7C7B] transition-colors flex flex-col justify-between gap-3"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="inline-flex items-center gap-1.5 text-xs text-slate-500 font-medium">
                      {m.sourceType === 'in_person_recording' ? (
                        <Mic className="w-3.5 h-3.5 text-[#0E7C7B]" />
                      ) : m.sourceType === 'chat_voice' ? (
                        <MessageSquare className="w-3.5 h-3.5 text-sky-600" />
                      ) : (
                        <Upload className="w-3.5 h-3.5 text-amber-600" />
                      )}
                      <span>{SOURCE_LABELS[m.sourceType]}</span>
                    </div>
                    <span className={`px-2.5 py-0.5 rounded-md text-xs font-semibold ${st.className}`}>
                      {st.label}
                    </span>
                  </div>
                  <h2 className="text-sm sm:text-base font-bold text-[#0F2537]">{m.title}</h2>
                  {m.analysis?.summary && (
                    <p className="text-xs text-slate-600 line-clamp-2 leading-relaxed">
                      {m.analysis.summary}
                    </p>
                  )}
                </div>

                <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
                  <div className="flex items-center gap-2">
                    <FileAudio className="w-3.5 h-3.5 text-slate-400" />
                    <span className="tabular-nums">{formatSecondsPersian(m.durationSec)}</span>
                    <span>·</span>
                    <span>{toPersianDigits(m.transcriptSegments.length)} بخش متن</span>
                  </div>
                  <span className="tabular-nums">
                    {uploader?.fullName || '—'} · {formatJalaliDateTime(m.recordedAt)}
                  </span>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
