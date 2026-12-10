import { NextRequest, NextResponse } from 'next/server';
import { requireAuth, requireProjectAccess } from '@/lib/auth';
import { createUniqueStorageKey, mutateDatabase, saveUploadedBuffer } from '@/lib/db';
import { getAccessibleProjects } from '@/lib/rbac';
import type { ChatMessage } from '@/lib/types';

const MAX_AUDIO_BYTES = 25 * 1024 * 1024; // 25 MB
const ALLOWED_AUDIO_EXTS: Record<string, string> = {
  webm: 'audio/webm',
  wav: 'audio/wav',
  mp3: 'audio/mpeg',
  ogg: 'audio/ogg',
  m4a: 'audio/mp4',
  mp4: 'audio/mp4',
  aac: 'audio/aac',
};

export async function GET(req: NextRequest) {
  const auth = requireAuth(req);
  if ('errorStatus' in auth) {
    return NextResponse.json({ error: auth.errorMessage }, { status: auth.errorStatus });
  }
  const accessibleIds = new Set(getAccessibleProjects(auth.db, auth.user.id).map((p) => p.id));
  const chatChannels = auth.db.chatChannels.filter(
    (c) => accessibleIds.has(c.projectId) && c.participantIds.includes(auth.user.id)
  );
  const channelIds = new Set(chatChannels.map((c) => c.id));
  const chatMessages = auth.db.chatMessages.filter(
    (m) => accessibleIds.has(m.projectId) && channelIds.has(m.channelId)
  );
  return NextResponse.json({ chatChannels, chatMessages });
}

export async function POST(req: NextRequest) {
  const contentType = req.headers.get('content-type') || '';

  if (contentType.includes('multipart/form-data')) {
    const auth = requireAuth(req);
    if ('errorStatus' in auth) {
      return NextResponse.json({ error: auth.errorMessage }, { status: auth.errorStatus });
    }
    const contentLength = Number(req.headers.get('content-length') || 0);
    if (Number.isFinite(contentLength) && contentLength > MAX_AUDIO_BYTES + 2 * 1024 * 1024) {
      return NextResponse.json(
        { error: 'حجم فایل صوتی نباید بیشتر از ۲۵ مگابایت باشد.' },
        { status: 413 }
      );
    }

    const formData = await req.formData();
    const projectId = String(formData.get('projectId') || '');
    const channelId = String(formData.get('channelId') || '');
    const rawDuration = Number(formData.get('durationSec') || 1);
    const durationSec = Number.isFinite(rawDuration)
      ? Math.max(1, Math.min(3600, Math.round(rawDuration)))
      : 1;
    const file = formData.get('file');

    if (!projectId || !channelId) {
      return NextResponse.json({ error: 'پروژه و کانال چت الزامی است.' }, { status: 400 });
    }
    const access = requireProjectAccess(req, projectId, 'view_project', auth.db);
    if ('errorStatus' in access) {
      return NextResponse.json({ error: access.errorMessage }, { status: access.errorStatus });
    }

    if (!file || typeof file === 'string') {
      return NextResponse.json(
        { error: 'فایل صوتی واقعی برای ارسال پیام صوتی الزامی است.' },
        { status: 400 }
      );
    }

    const buf = Buffer.from(await file.arrayBuffer());
    if (buf.length === 0) {
      return NextResponse.json({ error: 'فایل صوتی خالی است.' }, { status: 400 });
    }
    if (buf.length > MAX_AUDIO_BYTES) {
      return NextResponse.json(
        { error: 'حجم فایل صوتی نباید بیشتر از ۲۵ مگابایت باشد.' },
        { status: 413 }
      );
    }

    const rawExt = file.name.split('.').pop()?.replace(/[^a-zA-Z0-9]/g, '').toLowerCase() || '';
    const inferredExt =
      rawExt && ALLOWED_AUDIO_EXTS[rawExt]
        ? rawExt
        : file.type.includes('ogg')
          ? 'ogg'
          : file.type.includes('mp4') || file.type.includes('m4a')
            ? 'm4a'
            : file.type.includes('mpeg') || file.type.includes('mp3')
              ? 'mp3'
              : file.type.includes('wav')
                ? 'wav'
                : 'webm';
    if (!ALLOWED_AUDIO_EXTS[inferredExt]) {
      return NextResponse.json(
        { error: 'فرمت فایل صوتی پشتیبانی نمی‌شود. فرمت‌های مجاز: WebM، WAV، MP3، OGG، M4A.' },
        { status: 400 }
      );
    }

    const audioMimeType = ALLOWED_AUDIO_EXTS[inferredExt];
    const audioFileId = saveUploadedBuffer(createUniqueStorageKey('voice', inferredExt), buf);

    const msg = await mutateDatabase((db) => {
      const ch = db.chatChannels.find(
        (c) =>
          c.id === channelId &&
          c.projectId === projectId &&
          c.participantIds.includes(access.user.id)
      );
      if (!ch) return null;
      const item: ChatMessage = {
        id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        channelId,
        projectId,
        senderId: access.user.id,
        kind: 'voice',
        audioFileId,
        audioMimeType,
        audioDurationSec: durationSec,
        createdAt: new Date().toISOString(),
        analysisStatus: 'idle',
      };
      db.chatMessages.push(item);
      return item;
    });

    if (!msg) return NextResponse.json({ error: 'دسترسی به کانال چت مجاز نیست.' }, { status: 403 });
    return NextResponse.json({ message: msg }, { status: 201 });
  }

  const body = (await req.json().catch(() => ({}))) as {
    action?: 'send_text' | 'add_voice_to_meetings' | string;
    projectId?: string;
    channelId?: string;
    messageId?: string;
    text?: string;
    durationSec?: number;
  };

  if (!body.projectId) {
    return NextResponse.json({ error: 'شناسه پروژه الزامی است.' }, { status: 400 });
  }
  const access = requireProjectAccess(req, body.projectId, 'view_project');
  if ('errorStatus' in access) {
    return NextResponse.json({ error: access.errorMessage }, { status: access.errorStatus });
  }

  if (body.action === 'send_voice_sample') {
    return NextResponse.json(
      { error: 'ارسال پیام صوتی نمایشی غیرفعال شده است. لطفاً صوت واقعی ضبط یا بارگذاری کنید.' },
      { status: 400 }
    );
  }

  if (body.action === 'add_voice_to_meetings' && body.messageId) {
    const meetingAccess = requireProjectAccess(req, body.projectId, 'access_meetings', access.db);
    if ('errorStatus' in meetingAccess) {
      return NextResponse.json(
        { error: meetingAccess.errorMessage },
        { status: meetingAccess.errorStatus }
      );
    }
    const outcome = await mutateDatabase((db) => {
      const msg = db.chatMessages.find(
        (m) => m.id === body.messageId && m.projectId === body.projectId
      );
      if (!msg || msg.kind !== 'voice' || !msg.audioFileId) {
        return { error: 'پیام صوتی یافت نشد.', status: 404 as const };
      }
      const ch = db.chatChannels.find(
        (c) => c.id === msg.channelId && c.projectId === body.projectId
      );
      if (!ch || !ch.participantIds.includes(access.user.id)) {
        return { error: 'شما عضو این کانال چت نیستید.', status: 403 as const };
      }
      if (msg.linkedMeetingId) {
        const existing = db.meetings.find((m) => m.id === msg.linkedMeetingId);
        if (existing) return { meeting: existing };
      }
      const sender = db.users.find((u) => u.id === msg.senderId);
      const ext = msg.audioFileId.split('.').pop() || 'webm';
      const mtg = {
        id: `mtg_${Date.now()}_v`,
        projectId: msg.projectId,
        title: `پیام صوتی چت — ${sender?.fullName || 'عضو تیم'}`,
        sourceType: 'chat_voice' as const,
        status: msg.transcriptText ? ('transcribed' as const) : ('uploaded' as const),
        recordedAt: msg.createdAt,
        durationSec: msg.audioDurationSec || 12,
        uploadedBy: access.user.id,
        audioFileId: msg.audioFileId,
        audioFileName: `chat-voice.${ext}`,
        audioMimeType: msg.audioMimeType || ALLOWED_AUDIO_EXTS[ext] || 'audio/webm',
        sourceChatMessageId: msg.id,
        speakerMap: { SPK_1: sender?.fullName || 'گوینده ۱' },
        transcriptSegments: msg.transcriptText
          ? [
              {
                id: `seg_${Date.now()}`,
                speakerKey: 'SPK_1',
                speakerName: sender?.fullName || 'گوینده ۱',
                startSec: 0,
                endSec: msg.audioDurationSec || 12,
                text: msg.transcriptText,
              },
            ]
          : [],
      };
      db.meetings.unshift(mtg);
      msg.linkedMeetingId = mtg.id;
      return { meeting: mtg };
    });
    if ('error' in outcome) {
      return NextResponse.json({ error: outcome.error }, { status: outcome.status });
    }
    return NextResponse.json({ meeting: outcome.meeting });
  }

  if (!body.channelId) {
    return NextResponse.json({ error: 'شناسه کانال چت الزامی است.' }, { status: 400 });
  }

  const trimmedText = (body.text || '').trim();
  if (!trimmedText) {
    return NextResponse.json({ error: 'متن پیام نمی‌تواند خالی باشد.' }, { status: 400 });
  }

  const msg = await mutateDatabase((db) => {
    const ch = db.chatChannels.find(
      (c) =>
        c.id === body.channelId &&
        c.projectId === body.projectId &&
        c.participantIds.includes(access.user.id)
    );
    if (!ch) return null;
    const item: ChatMessage = {
      id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      channelId: body.channelId!,
      projectId: body.projectId!,
      senderId: access.user.id,
      kind: 'text',
      text: trimmedText.slice(0, 4000),
      createdAt: new Date().toISOString(),
    };
    db.chatMessages.push(item);
    return item;
  });

  if (!msg) return NextResponse.json({ error: 'دسترسی به کانال چت مجاز نیست.' }, { status: 403 });
  return NextResponse.json({ message: msg }, { status: 201 });
}
