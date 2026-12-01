/**
 * Lightweight client-side workspace persistence for:
 *  - Recently viewed report IDs (max 3 shown on Dashboard)
 *  - Bookmarked report IDs
 *  - Per-report AI Research Assistant chat histories
 */

const RECENT_KEY = "verdictai-recently-viewed";
const BOOKMARK_KEY = "verdictai-bookmarks";
const CHAT_PREFIX = "verdictai-chat:";

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  citations?: string[];
  createdAt: string;
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore quota errors
  }
}

export function getRecentlyViewedIds(): string[] {
  return readJson<string[]>(RECENT_KEY, []);
}

export function recordRecentlyViewed(id: string): void {
  const prev = getRecentlyViewedIds().filter((x) => x !== id);
  writeJson(RECENT_KEY, [id, ...prev].slice(0, 6));
}

export function getBookmarkedIds(): string[] {
  return readJson<string[]>(BOOKMARK_KEY, []);
}

export function toggleBookmark(id: string): string[] {
  const current = getBookmarkedIds();
  const next = current.includes(id) ? current.filter((x) => x !== id) : [id, ...current];
  writeJson(BOOKMARK_KEY, next);
  return next;
}

export function getReportChatHistory(reportId: string): ChatMessage[] {
  return readJson<ChatMessage[]>(`${CHAT_PREFIX}${reportId}`, []);
}

export function saveReportChatHistory(reportId: string, messages: ChatMessage[]): void {
  writeJson(`${CHAT_PREFIX}${reportId}`, messages.slice(-50));
}

export function clearReportChatHistory(reportId: string): void {
  try {
    window.localStorage.removeItem(`${CHAT_PREFIX}${reportId}`);
  } catch {
    // ignore
  }
}

export function removeReportLocalState(reportId: string): void {
  writeJson(
    RECENT_KEY,
    getRecentlyViewedIds().filter((x) => x !== reportId),
  );
  writeJson(
    BOOKMARK_KEY,
    getBookmarkedIds().filter((x) => x !== reportId),
  );
  clearReportChatHistory(reportId);
}

