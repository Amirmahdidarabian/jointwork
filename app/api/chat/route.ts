import { NextRequest, NextResponse } from 'next/server';
import { requireProjectAccess } from '@/lib/auth';
import { mutateDatabase, saveUploadedBuffer } from '@/lib/db';
import type { ChatMessage } from '@/lib/types';

export async function POST(req: NextRequest) {
  const contentType = req.headers.get('content-type') || '';

  if (contentType.includes('multipart/form-data')) {
    const formData = await req.formData();
    const projectId = String(formData.get('projectId') || '');
    const channelId = String(formData.get('channelId') || '');
    const durationSec = Math.max(1, Math.round(Number(formData.get('durationSec') || 12)));
    const file = formData.get('file');

    if (!projectId || !channelId) {
      return NextResponse.json({ error: 'پروژه و کانال چت الزامی است.' }, { status: 400 });
    }
    const access = requireProjectAccess(req, projectId, 'view_project');
    if ('errorStatus' in access) {
      return NextResponse.json({ error: access.errorMessage }, { status: access.errorStatus });
    }

    let audioFileId = 'aud_sample_voice_1.wav';
    if (file && typeof file !== 'string') {
      const buf = Buffer.from(await file.arrayBuffer());
      const ext = file.name.split('.').pop()?.replace(/[^a-zA-Z0-9]/g, '') || 'webm';
      audioFileId = saveUploadedBuffer(`voice_${Date.now()}.${ext}`, buf);
    }

    const msg = await mutateDatabase((db) => {
      const ch = db.chatChannels.find(
        (c) => c.id === channelId && c.projectId === projectId && c.participantIds.includes(access.user.id)
      );
      if (!ch) return null;
      const item: ChatMessage = {
        id: `msg_${Date.now()}`,
        channelId,
        projectId,
        senderId: access.user.id,
        kind: 'voice',
        audioFileId,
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
    action?: 'send_text' | 'send_voice_sample' | 'add_voice_to_meetings';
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

  if (body.action === 'add_voice_to_meetings' && body.messageId) {
    const meetingAccess = requireProjectAccess(req, body.projectId, 'access_meetings');
    if ('errorStatus' in meetingAccess) {
      return NextResponse.json({ error: meetingAccess.errorMessage }, { status: meetingAccess.errorStatus });
    }
    const created = await mutateDatabase((db) => {
      const msg = db.chatMessages.find((m) => m.id === body.messageId && m.projectId === body.projectId);
      if (!msg || msg.kind !== 'voice') return null;
      if (msg.linkedMeetingId) {
        return db.meetings.find((m) => m.id === msg.linkedMeetingId) || null;
      }
      const sender = db.users.find((u) => u.id === msg.senderId);
      const mtg = {
        id: `mtg_${Date.now()}_v`,
        projectId: msg.projectId,
        title: `پیام صوتی چت — ${sender?.fullName || 'عضو تیم'}`,
        sourceType: 'chat_voice' as const,
        status: msg.transcriptText ? ('transcribed' as const) : ('uploaded' as const),
        recordedAt: msg.createdAt,
        durationSec: msg.audioDurationSec || 18,
        uploadedBy: access.user.id,
        audioFileId: msg.audioFileId || 'aud_sample_voice_1.wav',
        audioFileName: 'chat-voice.wav',
        audioMimeType: 'audio/wav',
        sourceChatMessageId: msg.id,
        speakerMap: { SPK_1: sender?.fullName || 'گوینده ۱' },
        transcriptSegments: msg.transcriptText
          ? [
              {
                id: `seg_${Date.now()}`,
                speakerKey: 'SPK_1',
                speakerName: sender?.fullName || 'گوینده ۱',
                startSec: 0,
                endSec: msg.audioDurationSec || 18,
                text: msg.transcriptText,
              },
            ]
          : [],
      };
      db.meetings.unshift(mtg);
      msg.linkedMeetingId = mtg.id;
      return mtg;
    });
    if (!created) return NextResponse.json({ error: 'پیام صوتی یافت نشد.' }, { status: 404 });
    return NextResponse.json({ meeting: created });
  }

  if (!body.channelId) {
    return NextResponse.json({ error: 'شناسه کانال چت الزامی است.' }, { status: 400 });
  }

  const msg = await mutateDatabase((db) => {
    const ch = db.chatChannels.find(
      (c) => c.id === body.channelId && c.projectId === body.projectId && c.participantIds.includes(access.user.id)
    );
    if (!ch) return null;
    const item: ChatMessage =
      body.action === 'send_voice_sample'
        ? {
            id: `msg_${Date.now()}`,
            channelId: body.channelId!,
            projectId: body.projectId!,
            senderId: access.user.id,
            kind: 'voice',
            audioFileId: 'aud_sample_voice_1.wav',
            audioDurationSec: body.durationSec || 18,
            createdAt: new Date().toISOString(),
            analysisStatus: 'idle',
          }
        : {
            id: `msg_${Date.now()}`,
            channelId: body.channelId!,
            projectId: body.projectId!,
            senderId: access.user.id,
            kind: 'text',
            text: body.text?.trim() || '',
            createdAt: new Date().toISOString(),
          };
    db.chatMessages.push(item);
    return item;
  });

  if (!msg) return NextResponse.json({ error: 'دسترسی به کانال چت مجاز نیست.' }, { status: 403 });
  return NextResponse.json({ message: msg }, { status: 201 });
}
