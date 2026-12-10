import type { ChatMessage } from './types';

export const DEFAULT_CHAT_PAGE_LIMIT = 30;
export const MAX_CHAT_PAGE_LIMIT = 100;

export interface DecodedChatCursor {
  createdAt: string;
  id: string;
}

export interface ChatSliceOptions {
  limit?: number;
  before?: string | null;
  after?: string | null;
}

export interface ChatSliceResult {
  messages: ChatMessage[];
  hasMoreOlder: boolean;
  oldestCursor: string | null;
  newestCursor: string | null;
}

export function clampChatLimit(raw: unknown): number {
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return DEFAULT_CHAT_PAGE_LIMIT;
  return Math.max(1, Math.min(MAX_CHAT_PAGE_LIMIT, Math.floor(num)));
}

/**
 * Deterministic total ordering for chat messages:
 * ascending by ISO timestamp, tie-broken lexicographically by message id.
 */
export function compareChatMessages(
  a: Pick<ChatMessage, 'createdAt' | 'id'>,
  b: Pick<ChatMessage, 'createdAt' | 'id'>
): number {
  if (a.createdAt !== b.createdAt) {
    return a.createdAt < b.createdAt ? -1 : 1;
  }
  if (a.id !== b.id) {
    return a.id < b.id ? -1 : 1;
  }
  return 0;
}

export function encodeChatCursor(msg: Pick<ChatMessage, 'createdAt' | 'id'>): string {
  return `${msg.createdAt}::${msg.id}`;
}

export function decodeChatCursor(cursor: string | null | undefined): DecodedChatCursor | null {
  if (!cursor) return null;
  const trimmed = cursor.trim();
  if (!trimmed) return null;
  const sep = trimmed.indexOf('::');
  if (sep === -1) {
    // Allow plain ISO timestamp cursor as a fallback (treats id as empty string)
    return { createdAt: trimmed, id: '' };
  }
  const createdAt = trimmed.slice(0, sep);
  const id = trimmed.slice(sep + 2);
  if (!createdAt) return null;
  return { createdAt, id };
}

/**
 * Slices a channel's messages using composite (createdAt, id) cursors:
 * - Neither `before` nor `after`: returns latest `limit` messages in ascending order.
 * - `before`: returns up to `limit` messages strictly older than cursor, in ascending order.
 * - `after`: returns messages strictly newer than cursor (up to `limit`, ascending) for incremental sync.
 */
export function sliceChatChannelMessages(
  channelMessages: ChatMessage[],
  options: ChatSliceOptions = {}
): ChatSliceResult {
  const limit = clampChatLimit(options.limit);
  const sorted = [...channelMessages].sort(compareChatMessages);

  const afterCursor = decodeChatCursor(options.after);
  if (afterCursor) {
    const newer = sorted.filter((m) => compareChatMessages(m, afterCursor) > 0);
    const sliced = newer.slice(0, limit);
    return {
      messages: sliced,
      hasMoreOlder: false,
      oldestCursor: sliced.length > 0 ? encodeChatCursor(sliced[0]) : null,
      newestCursor: sliced.length > 0 ? encodeChatCursor(sliced[sliced.length - 1]) : null,
    };
  }

  const beforeCursor = decodeChatCursor(options.before);
  if (beforeCursor) {
    const older = sorted.filter((m) => compareChatMessages(m, beforeCursor) < 0);
    const hasMoreOlder = older.length > limit;
    const sliced = hasMoreOlder ? older.slice(older.length - limit) : older;
    return {
      messages: sliced,
      hasMoreOlder,
      oldestCursor: sliced.length > 0 ? encodeChatCursor(sliced[0]) : null,
      newestCursor: sliced.length > 0 ? encodeChatCursor(sliced[sliced.length - 1]) : null,
    };
  }

  const hasMoreOlder = sorted.length > limit;
  const sliced = hasMoreOlder ? sorted.slice(sorted.length - limit) : sorted;
  return {
    messages: sliced,
    hasMoreOlder,
    oldestCursor: sliced.length > 0 ? encodeChatCursor(sliced[0]) : null,
    newestCursor: sliced.length > 0 ? encodeChatCursor(sliced[sliced.length - 1]) : null,
  };
}

/**
 * Merges incoming chat messages (from `after` incremental sync or `before` older-page fetch)
 * with existing client messages, deduplicating by id (latest payload wins for updated
 * transcript/linkedMeeting fields) and preserving stable ascending (createdAt, id) order.
 */
export function mergeChatMessages(
  existing: ChatMessage[],
  incoming: ChatMessage[]
): ChatMessage[] {
  if (incoming.length === 0) return existing;
  const byId = new Map<string, ChatMessage>();
  for (const m of existing) {
    byId.set(m.id, m);
  }
  for (const m of incoming) {
    byId.set(m.id, m);
  }
  return Array.from(byId.values()).sort(compareChatMessages);
}
