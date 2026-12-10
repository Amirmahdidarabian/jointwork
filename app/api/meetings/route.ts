import { NextRequest, NextResponse } from 'next/server';
import { requireAuth, requireProjectAccess } from '@/lib/auth';
import { createUniqueStorageKey, mutateDatabase, saveUploadedBuffer } from '@/lib/db';
import { resolveMeetingDurationSec } from '@/lib/audioDuration';
import { renameSpeakerGroup, overrideSingleSegmentSpeaker } from '@/lib/speakers';
import type { MeetingRecord, MeetingSourceType } from '@/lib/types';

const MAX_MEETING_AUDIO_BYTES = 25 * 1024 * 1024; // 25 MB

export async function POST(req: NextRequest) {
  const contentType = req.headers.get('content-type') || '';

  if (contentType.includes('multipart/form-data')) {
    const auth = requireAuth(req);
    if ('errorStatus' in auth) {
      return NextResponse.json({ error: auth.errorMessage }, { status: auth.errorStatus });
    }
    const contentLength = Number(req.headers.get('content-length') || 0);
    if (Number.isFinite(contentLength) && contentLength > MAX_MEETING_AUDIO_BYTES + 2 * 1024 * 1024) {
      return NextResponse.json(
        { error: 'حجم فایل صوتی نباید بیشتر از ۲۵ مگابایت باشد.' },
        { status: 413 }
      );
    }

    const formData = await req.formData();
    const projectId = String(formData.get('projectId') || '');
    const title = String(formData.get('title') || '').trim();
    const sourceType = (String(formData.get('sourceType') || 'uploaded_audio') as MeetingSourceType);
    const clientDurationRaw = formData.get('durationSec');
    const file = formData.get('file');

    if (!projectId || !title) {
      return NextResponse.json({ error: 'پروژه و عنوان جلسه الزامی است.' }, { status: 400 });
    }
    const access = requireProjectAccess(req, projectId, 'access_meetings', auth.db);
    if ('errorStatus' in access) {
      return NextResponse.json({ error: access.errorMessage }, { status: access.errorStatus });
    }

    let audioFileId = 'aud_sample_1.wav';
    let audioFileName = `${title.slice(0, 24)}.wav`;
    let audioMimeType = 'audio/wav';
    let uploadedBuf: Buffer | null = null;

    if (file && typeof file !== 'string') {
      const arrayBuf = await file.arrayBuffer();
      const buf = Buffer.from(arrayBuf);
      if (buf.length > MAX_MEETING_AUDIO_BYTES) {
        return NextResponse.json(
          { error: 'حجم فایل صوتی نباید بیشتر از ۲۵ مگابایت باشد.' },
          { status: 413 }
        );
      }
      uploadedBuf = buf;
      const ext = file.name.split('.').pop()?.replace(/[^a-zA-Z0-9]/g, '').toLowerCase() || 'webm';
      const storageKey = saveUploadedBuffer(createUniqueStorageKey('aud', ext), buf);
      audioFileId = storageKey;
      audioFileName = file.name || storageKey;
      audioMimeType = file.type || 'audio/webm';
    }

    const durationSec = resolveMeetingDurationSec({
      buffer: uploadedBuf,
      fileNameOrMime: `${audioFileName} ${audioMimeType}`,
      clientDurationSec: clientDurationRaw,
    });

    const meeting = await mutateDatabase((db) => {
      const now = new Date().toISOString();
      const rec: MeetingRecord = {
        id: `mtg_${Date.now()}`,
        projectId,
        title,
        sourceType,
        status: 'uploaded',
        recordedAt: now,
        durationSec,
        uploadedBy: access.user.id,
        audioFileId,
        audioFileName,
        audioMimeType,
        speakerMap: {},
        transcriptSegments: [],
      };
      db.meetings.unshift(rec);
      db.activityEvents.unshift({
        id: `act_${Date.now()}_aud`,
        projectId,
        userId: access.user.id,
        category: 'upload',
        actionLabel: `بارگذاری صوت جلسه «${title}»`,
        outcome: 'success',
        source: 'server_observed',
        verificationStatus: 'verified',
        detail: `فایل صوتی ${audioFileName} با موفقیت ذخیره شد.`,
        createdAt: now,
      });
      return rec;
    });

    return NextResponse.json({ meeting }, { status: 201 });
  }

  const body = (await req.json().catch(() => ({}))) as {
    projectId?: string;
    title?: string;
    sourceType?: MeetingSourceType;
    durationSec?: number;
  };
  if (!body.projectId || !body.title?.trim()) {
    return NextResponse.json({ error: 'پروژه و عنوان جلسه الزامی است.' }, { status: 400 });
  }
  const access = requireProjectAccess(req, body.projectId, 'access_meetings');
  if ('errorStatus' in access) {
    return NextResponse.json({ error: access.errorMessage }, { status: access.errorStatus });
  }

  const meeting = await mutateDatabase((db) => {
    const now = new Date().toISOString();
    const rec: MeetingRecord = {
      id: `mtg_${Date.now()}`,
      projectId: body.projectId!,
      title: body.title!.trim(),
      sourceType: body.sourceType || 'in_person_recording',
      status: 'uploaded',
      recordedAt: now,
      durationSec: resolveMeetingDurationSec({ clientDurationSec: body.durationSec }),
      uploadedBy: access.user.id,
      audioFileId: 'aud_sample_1.wav',
      audioFileName: 'recording.wav',
      audioMimeType: 'audio/wav',
      speakerMap: {},
      transcriptSegments: [],
    };
    db.meetings.unshift(rec);
    return rec;
  });

  return NextResponse.json({ meeting }, { status: 201 });
}

export async function PATCH(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as {
    meetingId?: string;
    projectId?: string;
    action?: 'rename_speaker_group' | 'override_segment_speaker' | 'add_manual_segment' | 'create_report_draft';
    speakerKey?: string;
    speakerName?: string;
    segmentId?: string;
    startSec?: number;
    endSec?: number;
    text?: string;
  };

  if (!body.meetingId || !body.projectId) {
    return NextResponse.json({ error: 'شناسه جلسه و پروژه الزامی است.' }, { status: 400 });
  }
  const access = requireProjectAccess(req, body.projectId, 'access_meetings');
  if ('errorStatus' in access) {
    return NextResponse.json({ error: access.errorMessage }, { status: access.errorStatus });
  }

  const outcome = await mutateDatabase((db) => {
    const meeting = db.meetings.find((m) => m.id === body.meetingId && m.projectId === body.projectId);
    if (!meeting) return { error: 'جلسه یافت نشد.', status: 404 as const };

    if (body.action === 'rename_speaker_group' && body.speakerKey && body.speakerName?.trim()) {
      const updated = renameSpeakerGroup(meeting, body.speakerKey, body.speakerName.trim());
      Object.assign(meeting, updated);
      return { meeting };
    }

    if (body.action === 'override_segment_speaker' && body.segmentId && body.speakerName?.trim()) {
      const updated = overrideSingleSegmentSpeaker(meeting, body.segmentId, body.speakerName.trim());
      Object.assign(meeting, updated);
      return { meeting };
    }

    if (body.action === 'add_manual_segment' && body.text?.trim()) {
      const idx = meeting.transcriptSegments.length;
      const speakerKey = body.speakerKey || 'SPK_1';
      meeting.transcriptSegments.push({
        id: `seg_${Date.now()}`,
        speakerKey,
        speakerName: body.speakerName?.trim() || meeting.speakerMap[speakerKey] || 'گوینده ۱',
        startSec: Number(body.startSec ?? idx * 15),
        endSec: Number(body.endSec ?? (idx + 1) * 15),
        text: body.text.trim(),
      });
      if (meeting.status === 'uploaded' || meeting.status === 'error') {
        meeting.status = 'transcribed';
      }
      return { meeting };
    }

    if (body.action === 'create_report_draft') {
      const now = new Date().toISOString();
      const summary =
        meeting.analysis?.summary ||
        meeting.transcriptSegments.map((s) => `${s.speakerName}: ${s.text}`).join('\n');
      const report = {
        id: `rep_${Date.now()}`,
        projectId: meeting.projectId,
        title: `گزارش صورت‌جلسه — ${meeting.title}`,
        reportType: 'صورت‌جلسه',
        summary: summary || 'پیش‌نویس گزارش ایجادشده از جلسه',
        authorId: access.user.id,
        recipientId: null,
        status: 'draft' as const,
        version: 1,
        sourceType: 'meeting' as const,
        sourceMeetingId: meeting.id,
        attachments: [],
        reviewHistory: [],
        versions: [
          {
            version: 1,
            title: `گزارش صورت‌جلسه — ${meeting.title}`,
            summary: summary || 'پیش‌نویس گزارش ایجادشده از جلسه',
            savedAt: now,
          },
        ],
        createdAt: now,
        updatedAt: now,
      };
      db.reports.unshift(report);
      return { meeting, report };
    }

    return { error: 'عملیات جلسه نامعتبر است.', status: 400 as const };
  });

  if ('error' in outcome) {
    return NextResponse.json({ error: outcome.error }, { status: outcome.status });
  }
  return NextResponse.json(outcome);
}
