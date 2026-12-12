'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Send,
  Mic,
  Square,
  Upload,
  Trash2,
  Sparkles,
  FolderInput,
  MessageSquare,
  ShieldAlert,
} from 'lucide-react';
import { useJointwork } from '@/components/JointworkProvider';
import { EmptyState, ErrorBanner, PageHeader } from '@/components/ui/JointworkPrimitives';
import { formatJalaliDateTime, formatSecondsPersian } from '@/lib/jalali';

import { compareChatMessages } from '@/lib/chatPagination';

export default function InternalChatPage() {
  const {
    state,
    getUser,
    getProject,
    can,
    apiFetch,
    refresh,
    refreshChat,
    loadOlderChatMessages,
    showToast,
  } = useJointwork();
  const [selectedChannelId, setSelectedChannelId] = useState<string>('');
  const [messageText, setMessageText] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Real browser MediaRecorder state
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [recordedUrl, setRecordedUrl] = useState<string | null>(null);
  const [recordedDurationSec, setRecordedDurationSec] = useState(1);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const recordStartMsRef = useRef<number>(0);
  const audioUploadInputRef = useRef<HTMLInputElement | null>(null);

  const channels = state?.chatChannels ?? [];
  const activeChannel =
    channels.find((c) => c.id === selectedChannelId) ?? channels[0] ?? null;
  const activeChannelId = activeChannel?.id ?? '';

  // Incremental visibility-aware polling via GET /api/chat?channelId=...&after=...
  useEffect(() => {
    if (!activeChannelId) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void refreshChat(activeChannelId);
      }
    }, 12000);
    return () => window.clearInterval(timer);
  }, [activeChannelId, refreshChat]);

  // Clean up object URL & active recorder tracks on unmount
  useEffect(() => {
    return () => {
      if (recordTimerRef.current) window.clearInterval(recordTimerRef.current);
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      }
      if (recordedUrl) URL.revokeObjectURL(recordedUrl);
    };
  }, [recordedUrl]);

  const messages = useMemo(() => {
    if (!state || !activeChannel) return [];
    return state.chatMessages
      .filter((m) => m.channelId === activeChannel.id)
      .sort(compareChatMessages);
  }, [state, activeChannel]);

  const hasMoreOlder = Boolean(
    activeChannel && state?.chatHasMoreByChannel?.[activeChannel.id]
  );

  if (!state) return null;

  const isLocalOnlyAi =
    state.aiSettings?.provider === 'ollama_local' && !state.aiSettings?.allowCloudFallback;

  const clearRecordedAudio = () => {
    if (recordedUrl) URL.revokeObjectURL(recordedUrl);
    setRecordedBlob(null);
    setRecordedUrl(null);
    setRecordedDurationSec(1);
    setRecordSeconds(0);
  };

  const startRecording = async () => {
    if (!activeChannel || isRecording) return;
    setError(null);

    if (
      typeof window === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setError(
        'مرورگر فعلی از ضبط مستقیم میکروفون پشتیبانی نمی‌کند. می‌توانید فایل صوتی آماده را با دکمه بارگذاری صدا ارسال کنید.'
      );
      return;
    }

    try {
      clearRecordedAudio();
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;

      const preferredMime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'].find(
        (m) => MediaRecorder.isTypeSupported(m)
      );
      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);

      chunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };
      recorder.onstop = () => {
        const mime = recorder.mimeType || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: mime });
        const elapsed = Math.max(1, Math.round((Date.now() - recordStartMsRef.current) / 1000));
        if (blob.size > 0) {
          setRecordedBlob(blob);
          setRecordedUrl(URL.createObjectURL(blob));
          setRecordedDurationSec(elapsed);
        }
        stream.getTracks().forEach((t) => t.stop());
        mediaStreamRef.current = null;
        setIsRecording(false);
        if (recordTimerRef.current) {
          window.clearInterval(recordTimerRef.current);
          recordTimerRef.current = null;
        }
      };

      mediaRecorderRef.current = recorder;
      recordStartMsRef.current = Date.now();
      setRecordSeconds(0);
      setIsRecording(true);
      recorder.start(250);
      recordTimerRef.current = window.setInterval(() => {
        setRecordSeconds((s) => s + 1);
      }, 1000);
    } catch {
      setError(
        'دسترسی به میکروفون برقرار نشد. مجوز میکروفون مرورگر را بررسی کنید یا از دکمه بارگذاری فایل صوتی استفاده نمایید.'
      );
      setIsRecording(false);
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
  };

  const uploadAudioBlob = async (fileOrBlob: File | Blob, durationSec: number, filename?: string) => {
    if (!activeChannel) return;
    setBusyId('voice');
    setError(null);
    try {
      const ext =
        fileOrBlob.type.includes('ogg')
          ? 'ogg'
          : fileOrBlob.type.includes('mp4') || fileOrBlob.type.includes('m4a')
            ? 'm4a'
            : fileOrBlob.type.includes('mpeg') || fileOrBlob.type.includes('mp3')
              ? 'mp3'
              : fileOrBlob.type.includes('wav')
                ? 'wav'
                : 'webm';
      const fileToSend =
        fileOrBlob instanceof File
          ? fileOrBlob
          : new File([fileOrBlob], filename || `voice-${Date.now()}.${ext}`, {
              type: fileOrBlob.type || `audio/${ext}`,
            });

      const fd = new FormData();
      fd.append('projectId', activeChannel.projectId);
      fd.append('channelId', activeChannel.id);
      fd.append('durationSec', String(Math.max(1, Math.round(durationSec))));
      fd.append('file', fileToSend);

      const res = await apiFetch('/api/chat', {
        method: 'POST',
        body: fd,
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(json.error || 'خطا در ارسال پیام صوتی');
      clearRecordedAudio();
      await refreshChat(activeChannel.id);
      showToast('پیام صوتی با موفقیت در کانال ارسال شد.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در ارسال پیام صوتی');
    } finally {
      setBusyId(null);
    }
  };

  const handleAudioFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await uploadAudioBlob(file, Math.max(1, Math.round(file.size / 16000)), file.name);
  };

  const sendText = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeChannel || !messageText.trim()) return;
    setBusyId('send');
    setError(null);
    try {
      const res = await apiFetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'send_text',
          projectId: activeChannel.projectId,
          channelId: activeChannel.id,
          text: messageText.trim(),
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(json.error || 'خطا در ارسال پیام');
      setMessageText('');
      await refreshChat(activeChannel.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا');
    } finally {
      setBusyId(null);
    }
  };

  const handleLoadOlder = async () => {
    if (!activeChannel || loadingOlder) return;
    setLoadingOlder(true);
    setError(null);
    try {
      await loadOlderChatMessages(activeChannel.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در بارگیری پیام‌های قدیمی‌تر');
    } finally {
      setLoadingOlder(false);
    }
  };

  const analyzeVoiceMessage = async (msgId: string, projectId: string) => {
    setBusyId(`ai_${msgId}`);
    setError(null);
    try {
      const res = await apiFetch('/api/ai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'transcribe_voice_message',
          projectId,
          messageId: msgId,
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error || 'خطا در تحلیل پیام صوتی');
      await refresh();
      showToast('متن و خلاصه پیام صوتی آماده شد.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا');
    } finally {
      setBusyId(null);
    }
  };

  const addVoiceToMeetings = async (msgId: string, projectId: string) => {
    setBusyId(`mtg_${msgId}`);
    setError(null);
    try {
      const res = await apiFetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'add_voice_to_meetings',
          projectId,
          messageId: msgId,
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error || 'خطا در افزودن به جلسات');
      await refresh();
      showToast('پیام صوتی به فهرست جلسات و مکالمات پروژه اضافه شد.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6 min-w-0 max-w-full overflow-x-hidden">
      <PageHeader
        title="چت داخلی"
        subtitle="ارسال پیام متنی و ضبط یا بارگذاری پیام صوتی واقعی در کانال‌های پروژه و انتقال به جریان جلسات"
      />

      {error && <ErrorBanner message={error} />}

      {isLocalOnlyAi && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-2.5 text-xs text-amber-950 flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0" />
          <span>
            حالت هوش مصنوعی محلی فعال است؛ هیچ فایل صوتی برای پیاده‌سازی به سرویس ابری ارسال نمی‌شود مگر اینکه مدیر مجوز پشتیبان ابری را فعال کند.
          </span>
        </div>
      )}

      {channels.length === 0 ? (
        <EmptyState title="کانال چتی در پروژه‌های شما یافت نشد" />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 min-w-0">
          {/* Channels List */}
          <aside className="lg:col-span-4 bg-white border border-slate-200 rounded-xl overflow-hidden divide-y divide-slate-100 h-fit min-w-0">
            {channels.map((ch) => {
              const selected = activeChannel?.id === ch.id;
              return (
                <button
                  key={ch.id}
                  type="button"
                  onClick={() => setSelectedChannelId(ch.id)}
                  className={`w-full p-4 text-right flex items-center gap-3 transition-colors min-w-0 ${
                    selected ? 'bg-[#E6F6F3]/80' : 'hover:bg-slate-50'
                  }`}
                >
                  <div
                    style={{ backgroundColor: ch.avatarBg }}
                    className="w-10 h-10 rounded-full text-white font-bold text-xs flex items-center justify-center shrink-0"
                  >
                    {ch.avatarInitials}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-bold text-[#0F2537] truncate">{ch.name}</div>
                    <div className="text-xs text-slate-500 truncate">{ch.subtitle}</div>
                    <div className="text-[11px] text-[#0E7C7B] mt-0.5 truncate">
                      {getProject(ch.projectId)?.title}
                    </div>
                  </div>
                </button>
              );
            })}
          </aside>

          {/* Messages Area */}
          {activeChannel && (
            <section className="lg:col-span-8 bg-white border border-slate-200 rounded-xl flex flex-col min-h-[520px] min-w-0 overflow-hidden">
              <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 min-w-0">
                <div className="flex items-center gap-2.5 min-w-0">
                  <MessageSquare className="w-4 h-4 text-[#0E7C7B] shrink-0" />
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-[#0F2537] truncate">{activeChannel.name}</div>
                    <div className="text-[11px] text-slate-500 truncate">{activeChannel.subtitle}</div>
                  </div>
                </div>
                <span className="text-xs text-slate-500 truncate max-w-full">
                  {getProject(activeChannel.projectId)?.title}
                </span>
              </div>

              <div className="flex-1 p-3.5 sm:p-5 space-y-4 overflow-y-auto max-h-[500px] min-w-0">
                {hasMoreOlder && (
                  <div className="flex justify-center pb-1">
                    <button
                      type="button"
                      data-testid="chat-load-older-btn"
                      disabled={loadingOlder}
                      onClick={() => void handleLoadOlder()}
                      className="px-3.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-[#E6F6F3] hover:border-[#0E7C7B]/40 text-xs font-semibold text-[#0F2537] disabled:opacity-50 transition-colors"
                    >
                      {loadingOlder ? 'در حال بارگیری پیام‌های قدیمی‌تر...' : 'بارگیری پیام‌های قدیمی‌تر'}
                    </button>
                  </div>
                )}
                {messages.length === 0 && (
                  <div className="text-center py-12 text-xs text-slate-400">
                    هنوز پیامی در این کانال ثبت نشده است. اولین پیام متنی یا صوتی را ارسال کنید.
                  </div>
                )}
                {messages.map((m) => {
                  const sender = getUser(m.senderId);
                  const isMine = m.senderId === state.currentUser.id;
                  return (
                    <div
                      key={m.id}
                      className={`flex flex-col min-w-0 ${isMine ? 'items-start' : 'items-end'}`}
                    >
                      <div
                        className={`max-w-[92%] sm:max-w-[85%] rounded-2xl p-3.5 sm:p-4 space-y-2 min-w-0 break-words ${
                          isMine
                            ? 'bg-[#E6F6F3] text-[#0F2537] border border-[#99DDD6]/70'
                            : 'bg-slate-50 text-slate-800 border border-slate-200'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-3 text-[11px] text-slate-500 flex-wrap">
                          <span className="font-bold text-[#0F2537]">{sender?.fullName}</span>
                          <span className="tabular-nums">{formatJalaliDateTime(m.createdAt)}</span>
                        </div>

                        {m.kind === 'text' ? (
                          <p className="text-xs sm:text-sm leading-relaxed whitespace-pre-wrap break-words">
                            {m.text}
                            <Link className="mt-2 block text-xs font-semibold text-teal-800 underline" href={`/projects/${m.projectId}/decisions/new?messageId=${m.id}`}>ثبت پرونده از این پیام</Link>
                          </p>
                        ) : (
                          <div className="space-y-2.5 min-w-0">
                            <div className="flex items-center gap-2 text-xs font-semibold text-[#0D7A72]">
                              <Mic className="w-4 h-4 shrink-0" />
                              <span>
                                پیام صوتی ({formatSecondsPersian(m.audioDurationSec || 1)})
                              </span>
                            </div>
                            {m.audioFileId && (
                              <audio
                                controls
                                preload="metadata"
                                className="w-full max-w-full h-9"
                                src={`/api/audio/${m.audioFileId}?projectId=${m.projectId}`}
                              />
                            )}
                            {m.transcriptText && (
                              <div className="bg-white/90 rounded-lg p-2.5 border border-slate-200 text-xs space-y-1">
                                <div className="font-bold text-[#0F2537]">متن استخراج‌شده:</div>
                                <p className="text-slate-700 leading-relaxed">{m.transcriptText}</p>
                                {m.analysisSummary && (
                                  <div className="text-[11px] text-[#0D7A72] pt-1 border-t border-slate-100">
                                    تحلیل: {m.analysisSummary}
                                  </div>
                                )}
                              </div>
                            )}

                            <div className="flex flex-wrap items-center gap-2 pt-1">
                              <button
                                type="button"
                                disabled={busyId !== null}
                                onClick={() => void analyzeVoiceMessage(m.id, m.projectId)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-[#0E7C7B]/40 text-[#0D7A72] text-[11px] font-semibold hover:bg-[#E6F6F3] disabled:opacity-50"
                              >
                                <Sparkles className="w-3 h-3" />
                                <span>
                                  {busyId === `ai_${m.id}` ? 'در حال تحلیل...' : 'متن و تحلیل هوشمند'}
                                </span>
                              </button>
                              {can(m.projectId, 'access_meetings') &&
                                (m.linkedMeetingId ? (
                                  <Link
                                    href={`/projects/${m.projectId}/meetings/${m.linkedMeetingId}`}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0E7C7B] text-white text-[11px] font-semibold"
                                  >
                                    مشاهده در جلسات
                                  </Link>
                                ) : (
                                  <button
                                    type="button"
                                    disabled={busyId !== null}
                                    onClick={() => void addVoiceToMeetings(m.id, m.projectId)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-slate-700 text-[11px] font-semibold hover:border-[#0E7C7B] disabled:opacity-50"
                                  >
                                    <FolderInput className="w-3 h-3" />
                                    <span>افزودن به جلسات</span>
                                  </button>
                                ))}
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Active Recording or Preview Strip */}
              {(isRecording || recordedUrl) && (
                <div className="px-3.5 py-2.5 border-t border-slate-200 bg-[#F0FAF8] flex flex-wrap items-center justify-between gap-2.5">
                  {isRecording ? (
                    <>
                      <div className="flex items-center gap-2 text-xs font-bold text-rose-700">
                        <span className="w-2.5 h-2.5 rounded-full bg-rose-600 animate-pulse" />
                        <span>در حال ضبط صدا... ({formatSecondsPersian(recordSeconds)})</span>
                      </div>
                      <button
                        type="button"
                        onClick={stopRecording}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-bold hover:bg-rose-700"
                      >
                        <Square className="w-3.5 h-3.5" />
                        <span>توقف ضبط</span>
                      </button>
                    </>
                  ) : (
                    recordedUrl &&
                    recordedBlob && (
                      <div className="w-full flex flex-wrap items-center gap-2.5">
                        <audio controls src={recordedUrl} className="h-9 flex-1 min-w-[180px] max-w-full" />
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            disabled={busyId !== null}
                            onClick={() => void uploadAudioBlob(recordedBlob, recordedDurationSec)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#0E7C7B] text-white text-xs font-bold hover:bg-[#0A6261] disabled:opacity-50"
                          >
                            <Send className="w-3.5 h-3.5" />
                            <span>{busyId === 'voice' ? 'در حال ارسال...' : 'ارسال صوت'}</span>
                          </button>
                          <button
                            type="button"
                            disabled={busyId !== null}
                            onClick={clearRecordedAudio}
                            aria-label="حذف صدای ضبط‌شده"
                            className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-500 hover:text-rose-600"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    )
                  )}
                </div>
              )}

              <form
                onSubmit={sendText}
                className="p-2.5 sm:p-3.5 border-t border-slate-200 flex items-center gap-1.5 sm:gap-2 bg-slate-50/70 min-w-0 max-w-full"
              >
                <button
                  type="button"
                  disabled={busyId !== null}
                  onClick={() => (isRecording ? stopRecording() : void startRecording())}
                  aria-label={isRecording ? 'توقف ضبط پیام صوتی' : 'ضبط پیام صوتی'}
                  title={isRecording ? 'توقف ضبط صدا' : 'ضبط پیام صوتی با میکروفون'}
                  className={`p-2 sm:p-2.5 rounded-lg border shrink-0 transition-colors ${
                    isRecording
                      ? 'border-rose-500 bg-rose-600 text-white'
                      : 'border-slate-200 bg-white text-[#0E7C7B] hover:bg-[#E6F6F3]'
                  }`}
                >
                  {isRecording ? <Square className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                </button>
                <input
                  ref={audioUploadInputRef}
                  type="file"
                  accept="audio/*,.webm,.wav,.mp3,.ogg,.m4a"
                  data-testid="chat-audio-upload-input"
                  className="hidden"
                  onChange={(e) => void handleAudioFileSelected(e)}
                />
                <button
                  type="button"
                  disabled={busyId !== null || isRecording}
                  onClick={() => audioUploadInputRef.current?.click()}
                  aria-label="بارگذاری فایل صوتی"
                  title="بارگذاری فایل صوتی از سیستم"
                  className="p-2 sm:p-2.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:text-[#0E7C7B] hover:bg-[#E6F6F3] shrink-0 disabled:opacity-50"
                >
                  <Upload className="w-4 h-4" />
                </button>
                <input
                  type="text"
                  value={messageText}
                  onChange={(e) => setMessageText(e.target.value)}
                  placeholder="پیام خود را بنویسید..."
                  className="flex-1 min-w-0 px-3 py-2 text-xs sm:text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-[#0E7C7B]"
                />
                <button
                  type="submit"
                  disabled={busyId !== null || !messageText.trim()}
                  aria-label="ارسال پیام"
                  className="inline-flex items-center justify-center gap-1.5 px-3 sm:px-4 py-2 rounded-lg bg-[#0E7C7B] text-white text-xs sm:text-sm font-semibold hover:bg-[#0A6261] disabled:opacity-50 shrink-0"
                >
                  <Send className="w-4 h-4" />
                  <span className="hidden sm:inline">ارسال</span>
                </button>
              </form>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
