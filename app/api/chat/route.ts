import { readDatabaseAsync } from '@/lib/db';
import fs from 'node:fs';
import { NextRequest, NextResponse } from 'next/server';
import { requireAuth, requireProjectAccess } from '@/lib/auth';
import { resolveMeetingDurationSec } from '@/lib/audioDuration';
import {
  clampChatLimit,
  compareChatMessages,
  encodeChatCursor,
  sliceChatChannelMessages,
} from '@/lib/chatPagination';
import {
  createUniqueStorageKey,
  deleteUploadedBuffer,
  mutateDatabase,
  promoteTempUploadToStorage,
} from '@/lib/db';
import { MultipartUploadError, parseMultipartStream } from '@/lib/multipartStream';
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
  const auth = requireAuth(req, await readDatabaseAsync());
  if ('errorStatus' in auth) {
    return NextResponse.json({ error: auth.errorMessage }, { status: auth.errorStatus });
  }

  const accessibleIds = new Set(getAccessibleProjects(auth.db, auth.user.id).map((p) => p.id));
  const chatChannels = auth.db.chatChannels.filter(
    (c) => accessibleIds.has(c.projectId) && c.participantIds.includes(auth.user.id)
  );
  const channelMap = new Map(chatChannels.map((c) => [c.id, c]));

  const url = req.nextUrl;
  const channelId = url.searchParams.get('channelId')?.trim() || '';
  const before = url.searchParams.get('before')?.trim() || null;
  const after = url.searchParams.get('after')?.trim() || null;
  const limit = clampChatLimit(url.searchParams.get('limit'));

  if (channelId) {
    const channel = channelMap.get(channelId);
    if (!channel) {
      const existsInDb = auth.db.chatChannels.some((c) => c.id === channelId);
      return NextResponse.json(
        { error: existsInDb ? 'دسترسی به این کانال چت مجاز نیست.' : 'کانال چت یافت نشد.' },
        { status: existsInDb ? 403 : 404 }
      );
    }

    const channelMsgs = auth.db.chatMessages.filter(
      (m) => m.channelId === channel.id && m.projectId === channel.projectId
    );
    const slice = sliceChatChannelMessages(channelMsgs, { limit, before, after });

    return NextResponse.json({
      chatChannels,
      chatMessages: slice.messages,
      hasMoreOlder: slice.hasMoreOlder,
      hasMoreByChannel: { [channel.id]: slice.hasMoreOlder },
      oldestCursor: slice.oldestCursor,
      newestCursor: slice.newestCursor,
    });
  }

  const allSliced: ChatMessage[] = [];
  const hasMoreByChannel: Record<string, boolean> = {};

  for (const ch of chatChannels) {
    const chMsgs = auth.db.chatMessages.filter(
      (m) => m.channelId === ch.id && m.projectId === ch.projectId
    );
    const slice = sliceChatChannelMessages(chMsgs, { limit, before, after });
    allSliced.push(...slice.messages);
    hasMoreByChannel[ch.id] = slice.hasMoreOlder;
  }

  allSliced.sort(compareChatMessages);

  return NextResponse.json({
    chatChannels,
    chatMessages: allSliced,
    hasMoreByChannel,
    oldestCursor: allSliced.length > 0 ? encodeChatCursor(allSliced[0]) : null,
    newestCursor: allSliced.length > 0 ? encodeChatCursor(allSliced[allSliced.length - 1]) : null,
  });
}

export async function POST(req: NextRequest) {
  const contentType = req.headers.get('content-type') || '';

  if (contentType.includes('multipart/form-data')) {
    const auth = requireAuth(req, await readDatabaseAsync());
    if ('errorStatus' in auth) {
      return NextResponse.json({ error: auth.errorMessage }, { status: auth.errorStatus });
    }

    let parsed: Awaited<ReturnType<typeof parseMultipartStream>>;
    try {
      parsed = await parseMultipartStream(req, {
        maxFileBytes: MAX_AUDIO_BYTES,
        limitExceededMessage: 'حجم فایل صوتی نباید بیشتر از ۲۵ مگابایت باشد.',
      });
    } catch (err) {
      if (err instanceof MultipartUploadError) {
        return NextResponse.json({ error: err.message }, { status: err.httpStatus });
      }
      return NextResponse.json({ error: 'خطا در دریافت فایل صوتی.' }, { status: 400 });
    }

    let promotedKey: string | null = null;
    try {
      const projectId = (parsed.fields.projectId || '').trim();
      const channelId = (parsed.fields.channelId || '').trim();
      const rawDuration = parsed.fields.durationSec;
      const file = parsed.getFile('file') || parsed.getFile();

      if (!projectId || !channelId) {
        return NextResponse.json({ error: 'پروژه و کانال چت الزامی است.' }, { status: 400 });
      }
      const access = requireProjectAccess(req, projectId, 'view_project', auth.db);
      if ('errorStatus' in access) {
        return NextResponse.json({ error: access.errorMessage }, { status: access.errorStatus });
      }

      const precheckChannel = auth.db.chatChannels.find(
        (c) =>
          c.id === channelId &&
          c.projectId === projectId &&
          c.participantIds.includes(access.user.id)
      );
      if (!precheckChannel) {
        return NextResponse.json({ error: 'دسترسی به کانال چت مجاز نیست.' }, { status: 403 });
      }

      if (!file) {
        return NextResponse.json(
          { error: 'فایل صوتی واقعی برای ارسال پیام صوتی الزامی است.' },
          { status: 400 }
        );
      }
      if (file.sizeBytes === 0) {
        return NextResponse.json({ error: 'فایل صوتی خالی است.' }, { status: 400 });
      }
      if (file.sizeBytes > MAX_AUDIO_BYTES) {
        return NextResponse.json(
          { error: 'حجم فایل صوتی نباید بیشتر از ۲۵ مگابایت باشد.' },
          { status: 413 }
        );
      }

      const rawExt = file.fileName.split('.').pop()?.replace(/[^a-zA-Z0-9]/g, '').toLowerCase() || '';
      const inferredExt =
        rawExt && ALLOWED_AUDIO_EXTS[rawExt]
          ? rawExt
          : file.mimeType.includes('ogg')
            ? 'ogg'
            : file.mimeType.includes('mp4') || file.mimeType.includes('m4a')
              ? 'm4a'
              : file.mimeType.includes('mpeg') || file.mimeType.includes('mp3')
                ? 'mp3'
                : file.mimeType.includes('wav')
                  ? 'wav'
                  : 'webm';
      if (!ALLOWED_AUDIO_EXTS[inferredExt]) {
        return NextResponse.json(
          { error: 'فرمت فایل صوتی پشتیبانی نمی‌شود. فرمت‌های مجاز: WebM، WAV، MP3، OGG، M4A.' },
          { status: 400 }
        );
      }

      const audioMimeType = ALLOWED_AUDIO_EXTS[inferredExt];
      // Inspect audio duration using bounded read (<= 2 MB) to keep memory minimal
      let durationInspectBuf: Buffer | null = null;
      if (file.sizeBytes <= 2 * 1024 * 1024) {
        durationInspectBuf = fs.readFileSync(file.tempPath);
      }
      const durationSec = resolveMeetingDurationSec({
        buffer: durationInspectBuf,
        fileNameOrMime: `${file.fileName} ${audioMimeType}`,
        clientDurationSec: rawDuration,
      });

      const audioFileId = promoteTempUploadToStorage(
        file.tempPath,
        createUniqueStorageKey('voice', inferredExt)
      );
      promotedKey = audioFileId;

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

      if (!msg) {
        if (promotedKey) deleteUploadedBuffer(promotedKey);
        promotedKey = null;
        return NextResponse.json({ error: 'دسترسی به کانال چت مجاز نیست.' }, { status: 403 });
      }
      promotedKey = null;
      return NextResponse.json({ message: msg }, { status: 201 });
    } catch (err) {
      if (promotedKey) deleteUploadedBuffer(promotedKey);
      return NextResponse.json(
        { error: err instanceof Error ? err.message : 'خطا در ذخیره پیام صوتی.' },
        { status: 500 }
      );
    } finally {
      parsed.cleanup();
    }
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
  const access = requireProjectAccess(req, body.projectId, 'view_project', await readDatabaseAsync());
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
