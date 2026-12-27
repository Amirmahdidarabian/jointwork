import { Readable } from 'node:stream';
import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth';
import { openUploadedFileStream, readDatabaseAsync } from '@/lib/db';
import { parseByteRangeHeader } from '@/lib/httpRange';
import { hasProjectPermission } from '@/lib/rbac';

const ALLOWED_AUDIO_MIMES = new Set([
  'audio/webm',
  'audio/wav',
  'audio/x-wav',
  'audio/mpeg',
  'audio/mp3',
  'audio/ogg',
  'audio/mp4',
  'audio/aac',
  'audio/m4a',
]);

function resolveAudioMime(rawMime: string | undefined, audioId: string): string {
  const clean = (rawMime || '').split(';')[0].trim().toLowerCase();
  if (ALLOWED_AUDIO_MIMES.has(clean)) return clean;
  const lower = audioId.toLowerCase();
  if (lower.endsWith('.webm')) return 'audio/webm';
  if (lower.endsWith('.ogg')) return 'audio/ogg';
  if (lower.endsWith('.mp3')) return 'audio/mpeg';
  if (lower.endsWith('.m4a') || lower.endsWith('.mp4')) return 'audio/mp4';
  if (lower.endsWith('.wav')) return 'audio/wav';
  return 'application/octet-stream';
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ audioId: string }> }
) {
  const { audioId } = await context.params;
  const db = await readDatabaseAsync();

  const auth = requireAuth(req, db);
  if ('errorStatus' in auth) {
    return NextResponse.json({ error: auth.errorMessage }, { status: auth.errorStatus });
  }

  const meeting = db.meetings.find((m) => m.audioFileId === audioId);
  const chatMsg = db.chatMessages.find((m) => m.audioFileId === audioId);
  if (!meeting && !chatMsg) {
    return NextResponse.json({ error: 'فایل صوتی یافت نشد.' }, { status: 404 });
  }

  const canAccessViaMeeting = Boolean(
    meeting && hasProjectPermission(db, auth.user.id, meeting.projectId, 'access_meetings')
  );

  let canAccessViaChat = false;
  if (chatMsg && hasProjectPermission(db, auth.user.id, chatMsg.projectId, 'view_project')) {
    const channel = db.chatChannels.find(
      (c) => c.id === chatMsg.channelId && c.projectId === chatMsg.projectId
    );
    canAccessViaChat = Boolean(channel && channel.participantIds.includes(auth.user.id));
  }

  if (!canAccessViaMeeting && !canAccessViaChat) {
    return NextResponse.json(
      { error: 'شما مجوز دسترسی به این فایل صوتی را ندارید.' },
      { status: 403 }
    );
  }

  const mime = resolveAudioMime(chatMsg?.audioMimeType || meeting?.audioMimeType, audioId);
  const rangeHeader = req.headers.get('range');

  // Probe file size first via full stream metadata or open directly
  const fullProbe = openUploadedFileStream(audioId);
  if (!fullProbe) {
    return NextResponse.json({ error: 'محتوای صوتی در دسترس نیست.' }, { status: 404 });
  }
  const totalSize = fullProbe.size;

  const parsedRange = parseByteRangeHeader(rangeHeader, totalSize);
  if (parsedRange.ok === false) {
    fullProbe.stream.destroy();
    return new NextResponse(null, {
      status: 416,
      headers: {
        'Content-Range': parsedRange.contentRange,
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'private, no-store, no-transform',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }

  if (parsedRange.ok === true) {
    fullProbe.stream.destroy();
    const ranged = openUploadedFileStream(audioId, {
      start: parsedRange.start,
      end: parsedRange.end,
    });
    if (!ranged) {
      return NextResponse.json({ error: 'محتوای صوتی در دسترس نیست.' }, { status: 404 });
    }
    return new NextResponse(Readable.toWeb(ranged.stream) as ReadableStream<Uint8Array>, {
      status: 206,
      headers: {
        'Content-Type': mime,
        'Content-Length': String(parsedRange.length),
        'Content-Range': parsedRange.contentRange,
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'private, no-store, no-transform',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }

  return new NextResponse(Readable.toWeb(fullProbe.stream) as ReadableStream<Uint8Array>, {
    status: 200,
    headers: {
      'Content-Type': mime,
      'Content-Length': String(totalSize),
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'private, no-store, no-transform',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
