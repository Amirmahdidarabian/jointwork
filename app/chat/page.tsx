'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { Send, Mic, Sparkles, FolderInput, MessageSquare } from 'lucide-react';
import { useJointwork } from '@/components/JointworkProvider';
import { EmptyState, ErrorBanner, PageHeader } from '@/components/ui/JointworkPrimitives';
import { formatJalaliDateTime, formatSecondsPersian } from '@/lib/jalali';

export default function InternalChatPage() {
  const { state, getUser, getProject, can, apiFetch, refresh, showToast } = useJointwork();
  const [selectedChannelId, setSelectedChannelId] = useState<string>('');
  const [messageText, setMessageText] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const channels = state?.chatChannels ?? [];
  const activeChannel =
    channels.find((c) => c.id === selectedChannelId) ?? channels[0] ?? null;

  const messages = useMemo(() => {
    if (!state || !activeChannel) return [];
    return state.chatMessages.filter((m) => m.channelId === activeChannel.id);
  }, [state, activeChannel]);

  if (!state) return null;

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
      if (!res.ok) throw new Error('خطا در ارسال پیام');
      setMessageText('');
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا');
    } finally {
      setBusyId(null);
    }
  };

  const sendSampleVoice = async () => {
    if (!activeChannel) return;
    setBusyId('voice');
    setError(null);
    try {
      const res = await apiFetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'send_voice_sample',
          projectId: activeChannel.projectId,
          channelId: activeChannel.id,
          durationSec: 22,
        }),
      });
      if (!res.ok) throw new Error('خطا در ارسال پیام صوتی');
      await refresh();
      showToast('پیام صوتی جدید در کانال ارسال شد.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا');
    } finally {
      setBusyId(null);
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
    <div className="space-y-6">
      <PageHeader
        title="چت داخلی"
        subtitle="ارسال پیام متنی و صوتی در کانال‌های پروژه، درخواست تبدیل به متن و تحلیل هوشمند پیام‌های صوتی و انتقال به جریان جلسات"
      />

      {error && <ErrorBanner message={error} />}

      {channels.length === 0 ? (
        <EmptyState title="کانال چتی در پروژه‌های شما یافت نشد" />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Channels List */}
          <aside className="lg:col-span-4 bg-white border border-slate-200 rounded-xl overflow-hidden divide-y divide-slate-100 h-fit">
            {channels.map((ch) => {
              const selected = activeChannel?.id === ch.id;
              return (
                <button
                  key={ch.id}
                  type="button"
                  onClick={() => setSelectedChannelId(ch.id)}
                  className={`w-full p-4 text-right flex items-center gap-3 transition-colors ${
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
                    <div className="text-[11px] text-[#0E7C7B] mt-0.5">
                      {getProject(ch.projectId)?.title}
                    </div>
                  </div>
                </button>
              );
            })}
          </aside>

          {/* Messages Area */}
          {activeChannel && (
            <section className="lg:col-span-8 bg-white border border-slate-200 rounded-xl flex flex-col min-h-[520px]">
              <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <MessageSquare className="w-4 h-4 text-[#0E7C7B]" />
                  <div>
                    <div className="text-sm font-bold text-[#0F2537]">{activeChannel.name}</div>
                    <div className="text-[11px] text-slate-500">{activeChannel.subtitle}</div>
                  </div>
                </div>
                <span className="text-xs text-slate-500">
                  {getProject(activeChannel.projectId)?.title}
                </span>
              </div>

              <div className="flex-1 p-5 space-y-4 overflow-y-auto max-h-[500px]">
                {messages.map((m) => {
                  const sender = getUser(m.senderId);
                  const isMine = m.senderId === state.currentUser.id;
                  return (
                    <div
                      key={m.id}
                      className={`flex flex-col ${isMine ? 'items-start' : 'items-end'}`}
                    >
                      <div
                        className={`max-w-[85%] rounded-2xl p-4 space-y-2 ${
                          isMine
                            ? 'bg-[#E6F6F3] text-[#0F2537] border border-[#99DDD6]/70'
                            : 'bg-slate-50 text-slate-800 border border-slate-200'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-4 text-[11px] text-slate-500">
                          <span className="font-bold text-[#0F2537]">{sender?.fullName}</span>
                          <span className="tabular-nums">{formatJalaliDateTime(m.createdAt)}</span>
                        </div>

                        {m.kind === 'text' ? (
                          <p className="text-xs sm:text-sm leading-relaxed">{m.text}</p>
                        ) : (
                          <div className="space-y-2.5">
                            <div className="flex items-center gap-2 text-xs font-semibold text-[#0D7A72]">
                              <Mic className="w-4 h-4" />
                              <span>
                                پیام صوتی ({formatSecondsPersian(m.audioDurationSec || 15)})
                              </span>
                            </div>
                            {m.audioFileId && (
                              <audio
                                controls
                                className="w-full h-9"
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
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-[#0E7C7B]/40 text-[#0D7A72] text-[11px] font-semibold hover:bg-[#E6F6F3]"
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
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-slate-700 text-[11px] font-semibold hover:border-[#0E7C7B]"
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

              <form
                onSubmit={sendText}
                className="p-3.5 border-t border-slate-200 flex items-center gap-2 bg-slate-50/70"
              >
                <button
                  type="button"
                  disabled={busyId !== null}
                  onClick={() => void sendSampleVoice()}
                  title="ارسال پیام صوتی"
                  className="p-2.5 rounded-lg border border-slate-200 bg-white text-[#0E7C7B] hover:bg-[#E6F6F3]"
                >
                  <Mic className="w-4 h-4" />
                </button>
                <input
                  type="text"
                  value={messageText}
                  onChange={(e) => setMessageText(e.target.value)}
                  placeholder="پیام خود را بنویسید..."
                  className="flex-1 px-3.5 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-[#0E7C7B]"
                />
                <button
                  type="submit"
                  disabled={busyId !== null || !messageText.trim()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0E7C7B] text-white text-sm font-semibold hover:bg-[#0A6261] disabled:opacity-50"
                >
                  <Send className="w-4 h-4" />
                  <span>ارسال</span>
                </button>
              </form>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
