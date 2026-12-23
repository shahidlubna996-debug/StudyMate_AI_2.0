import React, { useMemo, useRef, useState } from 'react';
import {
  Archive,
  ArrowUpRight,
  Clock,
  Cloud,
  LogIn,
  LogOut,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import type { ChatMessage, ChatSection, ChatSessionRecord } from '../types';
import { SECTION_META, formatTimeRemaining } from '../lib/chatHistory';
import { FormattedText } from './FormattedText';

interface HistoryViewProps {
  user: User | null;
  authReady: boolean;
  authBusy: boolean;
  sessions: ChatSessionRecord[];
  isLoading: boolean;
  error: string | null;
  onSignIn: () => void;
  onSignOut: () => void;
  onRefresh: () => void;
  onLoadMessages: (session: ChatSessionRecord) => Promise<ChatMessage[]>;
  onArchiveSession: (session: ChatSessionRecord) => Promise<void>;
  onDeleteSession: (session: ChatSessionRecord) => Promise<void>;
  onResumeSession: (session: ChatSessionRecord, messages: ChatMessage[]) => void;
}

const SECTION_FILTERS: Array<{ id: 'all' | ChatSection; label: string }> = [
  { id: 'all', label: 'All sections' },
  { id: 'explain', label: 'AI Tutor' },
  { id: 'quiz', label: 'Quiz & Scores' },
  { id: 'summarize', label: 'Notes & OCR' },
  { id: 'syllabus', label: 'Syllabus PDF' },
  { id: 'planner', label: 'Study Schedule' },
  { id: 'career', label: 'Career Mentor' },
];

function formatSessionTimestamp(ms: number): string {
  const d = new Date(ms);
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function getDateGroupLabel(ms: number): string {
  const now = new Date();
  const target = new Date(ms);
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfTarget = new Date(
    target.getFullYear(),
    target.getMonth(),
    target.getDate()
  ).getTime();
  const diffDays = Math.round((startOfToday - startOfTarget) / (24 * 60 * 60 * 1000));
  if (diffDays <= 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 7) return 'Last 7 days';
  return target.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
}

export function HistoryView({
  user,
  authReady,
  authBusy,
  sessions,
  isLoading,
  error,
  onSignIn,
  onSignOut,
  onRefresh,
  onLoadMessages,
  onArchiveSession,
  onDeleteSession,
  onResumeSession,
}: HistoryViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [sectionFilter, setSectionFilter] = useState<'all' | ChatSection>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'archived'>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [transcriptCache, setTranscriptCache] = useState<Record<string, ChatMessage[]>>({});
  const cacheOrderRef = useRef<string[]>([]);
  const [loadingTranscriptId, setLoadingTranscriptId] = useState<string | null>(null);
  const [transcriptError, setTranscriptError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyActionId, setBusyActionId] = useState<string | null>(null);

  const MAX_TRANSCRIPT_CACHE = 12;

  const storeTranscriptFifo = (id: string, messages: ChatMessage[]) => {
    const order = cacheOrderRef.current.filter((k) => k !== id);
    order.push(id);
    const evicted: string[] = [];
    while (order.length > MAX_TRANSCRIPT_CACHE) {
      const oldest = order.shift();
      if (oldest) evicted.push(oldest);
    }
    cacheOrderRef.current = order;
    setTranscriptCache((prev) => {
      const next = { ...prev, [id]: messages };
      evicted.forEach((key) => {
        delete next[key];
      });
      return next;
    });
  };

  const filteredSessions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return sessions
      .filter((s) => (statusFilter === 'archived' ? s.status === 'archived' : true))
      .filter((s) => (sectionFilter === 'all' ? true : s.section === sectionFilter))
      .filter((s) => {
        if (!q) return true;
        return (
          s.title.toLowerCase().includes(q) ||
          s.preview.toLowerCase().includes(q) ||
          SECTION_META[s.section].label.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.lastMessageAtMs - a.lastMessageAtMs);
  }, [sessions, sectionFilter, statusFilter, searchQuery]);

  const groupedSessions = useMemo(() => {
    const groups: Array<{ label: string; items: ChatSessionRecord[] }> = [];
    for (const item of filteredSessions) {
      const label = getDateGroupLabel(item.lastMessageAtMs);
      const last = groups[groups.length - 1];
      if (!last || last.label !== label) {
        groups.push({ label, items: [item] });
      } else {
        last.items.push(item);
      }
    }
    return groups;
  }, [filteredSessions]);

  const archivedCount = useMemo(
    () => sessions.filter((s) => s.status === 'archived').length,
    [sessions]
  );

  const selectedSession = useMemo(
    () => filteredSessions.find((s) => s.id === selectedId) ?? filteredSessions[0] ?? null,
    [filteredSessions, selectedId]
  );

  const selectedMessages = useMemo(() => {
    if (!selectedSession) return [];
    if (selectedSession.messages) return selectedSession.messages;
    return transcriptCache[selectedSession.id] ?? [];
  }, [selectedSession, transcriptCache]);

  const handleSelectSession = async (session: ChatSessionRecord) => {
    setSelectedId(session.id);
    setConfirmDeleteId(null);
    setTranscriptError(null);
    if (session.messages || transcriptCache[session.id]) return;

    setLoadingTranscriptId(session.id);
    try {
      const loaded = await onLoadMessages(session);
      storeTranscriptFifo(session.id, loaded);
    } catch (err) {
      setTranscriptError(
        err instanceof Error ? err.message : 'Could not load chat messages.'
      );
    } finally {
      setLoadingTranscriptId(null);
    }
  };

  const ensureMessagesLoaded = async (session: ChatSessionRecord): Promise<ChatMessage[]> => {
    if (session.messages) return session.messages;
    if (transcriptCache[session.id]) return transcriptCache[session.id];
    const loaded = await onLoadMessages(session);
    storeTranscriptFifo(session.id, loaded);
    return loaded;
  };

  const handleArchiveClick = async (session: ChatSessionRecord) => {
    setBusyActionId(session.id);
    try {
      await onArchiveSession(session);
    } finally {
      setBusyActionId(null);
    }
  };

  const handleDeleteClick = async (session: ChatSessionRecord) => {
    setBusyActionId(session.id);
    try {
      await onDeleteSession(session);
      setConfirmDeleteId(null);
      if (selectedId === session.id) setSelectedId(null);
      cacheOrderRef.current = cacheOrderRef.current.filter((k) => k !== session.id);
      setTranscriptCache((prev) => {
        const next = { ...prev };
        delete next[session.id];
        return next;
      });
    } finally {
      setBusyActionId(null);
    }
  };

  const handleResumeClick = async (session: ChatSessionRecord) => {
    setBusyActionId(session.id);
    try {
      const messages = await ensureMessagesLoaded(session);
      onResumeSession(session, messages);
    } catch (err) {
      setTranscriptError(
        err instanceof Error ? err.message : 'Could not load chat messages to resume.'
      );
    } finally {
      setBusyActionId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-[#1e2a42]">
        <div className="space-y-1">
          <h2 className="font-display text-xl font-semibold tracking-tight text-[#eef2ff]">
            Chat History
          </h2>
          <p className="text-sm text-[#8d9ebd]">
            Every conversation automatically moves into History after 24 hours so your workspace stays fresh and searchable.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onRefresh}
            disabled={isLoading}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-[#1e2a42] text-[#98a8c7] hover:text-[#eef2ff] hover:border-[#2b3c5d] disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            Refresh
          </button>

          {authReady &&
            (user ? (
              <button
                type="button"
                onClick={onSignOut}
                disabled={authBusy}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-[#2b3c5d] text-[#c7d5f0] hover:text-[#eef2ff] hover:border-[#3b7ef8] disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign out
              </button>
            ) : (
              <button
                type="button"
                onClick={onSignIn}
                disabled={authBusy}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-[#3b7ef8] hover:bg-[#2d6fe0] disabled:opacity-40 text-white transition-colors whitespace-nowrap shrink-0"
              >
                <LogIn className="w-3.5 h-3.5" />
                Sign in with Google
              </button>
            ))}
        </div>
      </div>

      {/* Sync status strip (unboxed text with · separators) */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl bg-[#161f33] border border-[#1e2a42]">
        <div className="flex items-center gap-2.5 min-w-0">
          <Cloud className={`w-4 h-4 shrink-0 ${user ? 'text-[#22c55e]' : 'text-[#647597]'}`} />
          <p className="text-xs text-[#c7d5f0] truncate">
            {user ? (
              <>
                <span className="font-medium text-[#eef2ff]">Online sync active</span>
                <span className="text-[#7e91b5]">
                  {' · '}
                  {user.email}
                  {' · '}
                  {archivedCount} archived
                  {' · '}
                  {sessions.length} total
                </span>
              </>
            ) : (
              <>
                <span className="font-medium text-[#eef2ff]">Saved in this browser only</span>
                <span className="text-[#7e91b5]">
                  {' · '}Sign in with Google to store every chat online across devices.
                </span>
              </>
            )}
          </p>
        </div>
        <span className="text-xs font-mono text-[#7e91b5] tabular-nums shrink-0">
          Auto-archive: 24h
        </span>
      </div>

      {error && (
        <div className="rounded-lg px-4 py-3 bg-[#dc2626]/10 border border-[#dc2626]/30 text-sm text-[#fca5a5]">
          {error}
        </div>
      )}

      {/* Search & filters */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-[#647597] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search saved chats by topic or preview..."
            className="w-full h-10 bg-[#0e1526] border border-[#1e2a42] focus:border-[#3b7ef8] focus:outline-none rounded-lg pl-9 pr-3 text-sm text-[#eef2ff] placeholder-[#5a6c8e]"
          />
        </div>

        <select
          aria-label="Filter by study section"
          value={sectionFilter}
          onChange={(e) => setSectionFilter(e.target.value as 'all' | ChatSection)}
          className="h-10 bg-[#0e1526] border border-[#1e2a42] focus:border-[#3b7ef8] focus:outline-none rounded-lg px-3 text-xs text-[#eef2ff]"
        >
          {SECTION_FILTERS.map((opt) => (
            <option key={opt.id} value={opt.id}>
              {opt.label}
            </option>
          ))}
        </select>

        <div className="inline-flex rounded-lg border border-[#1e2a42] bg-[#0e1526] p-0.5 shrink-0">
          <button
            type="button"
            onClick={() => setStatusFilter('all')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              statusFilter === 'all'
                ? 'bg-[#3b7ef8] text-white'
                : 'text-[#8d9ebd] hover:text-[#eef2ff]'
            }`}
          >
            All ({sessions.length})
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter('archived')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              statusFilter === 'archived'
                ? 'bg-[#3b7ef8] text-white'
                : 'text-[#8d9ebd] hover:text-[#eef2ff]'
            }`}
          >
            History ({archivedCount})
          </button>
        </div>
      </div>

      {/* Main split reader */}
      {isLoading && sessions.length === 0 ? (
        <div className="py-12 text-center text-sm text-[#8d9ebd]">
          Loading saved conversations...
        </div>
      ) : filteredSessions.length === 0 ? (
        <div className="py-12 px-6 text-center rounded-xl bg-[#0e1526] border border-[#1e2a42] space-y-2">
          <Clock className="w-6 h-6 text-[#647597] mx-auto" />
          <p className="text-sm font-medium text-[#eef2ff]">
            {sessions.length === 0
              ? 'No saved chats yet'
              : 'No chats match your current filter'}
          </p>
          <p className="text-xs text-[#8d9ebd] max-w-md mx-auto leading-relaxed">
            {sessions.length === 0
              ? 'Start a conversation in AI Tutor, Quiz, Notes, Syllabus, Schedule, or Career Mentor. After 24 hours it moves here automatically, or click Archive on any active chat to save it now.'
              : 'Try clearing the search query or switching between All and History.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 min-h-[420px]">
          {/* Session list */}
          <div className="lg:col-span-5 space-y-4 max-h-[580px] overflow-y-auto pr-1">
            {groupedSessions.map((group) => (
              <div key={group.label} className="space-y-2">
                <h3 className="text-xs font-semibold text-[#647597] px-1">
                  {group.label}
                </h3>
                {group.items.map((session) => {
                  const active = selectedSession?.id === session.id;
                  const sectionLabel = SECTION_META[session.section].label;
                  const metaLine =
                    session.status === 'active'
                      ? `Active · ${formatTimeRemaining(session.startedAtMs)}`
                      : `Archived · ${formatSessionTimestamp(session.lastMessageAtMs)}`;
                  return (
                    <button
                      key={session.id}
                      type="button"
                      onClick={() => void handleSelectSession(session)}
                      className={`w-full text-left p-3.5 rounded-xl border transition-colors ${
                        active
                          ? 'bg-[#161f33] border-[#3b7ef8]'
                          : 'bg-[#0e1526] border-[#1e2a42] hover:border-[#2b3c5d]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className="text-xs font-medium text-[#60a5fa] truncate">
                          {sectionLabel}
                        </span>
                        <span className="text-[11px] font-mono text-[#647597] tabular-nums shrink-0">
                          {session.messageCount} msgs
                        </span>
                      </div>
                      <p className="text-sm font-medium text-[#eef2ff] line-clamp-1">
                        {session.title}
                      </p>
                      {session.preview && (
                        <p className="text-xs text-[#8d9ebd] line-clamp-2 mt-1 leading-relaxed">
                          {session.preview}
                        </p>
                      )}
                      <p
                        className={`text-[11px] font-mono mt-2 tabular-nums ${
                          session.status === 'active' ? 'text-[#fbbf24]' : 'text-[#647597]'
                        }`}
                      >
                        {metaLine}
                      </p>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>

          {/* Transcript reader */}
          <div className="lg:col-span-7 flex flex-col rounded-xl bg-[#0e1526] border border-[#1e2a42] p-4 sm:p-5 min-h-[420px]">
            {selectedSession ? (
              <>
                <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-[#1e2a42]">
                  <div className="min-w-0">
                    <p className="text-xs text-[#7e91b5] font-mono tabular-nums">
                      {SECTION_META[selectedSession.section].label} ·{' '}
                      {selectedSession.status === 'archived'
                        ? 'Archived in History'
                        : formatTimeRemaining(selectedSession.startedAtMs)}{' '}
                      · Started {formatSessionTimestamp(selectedSession.startedAtMs)}
                    </p>
                    <h3 className="font-display text-lg font-semibold text-[#eef2ff] mt-1 break-words">
                      {selectedSession.title}
                    </h3>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={busyActionId === selectedSession.id}
                      onClick={() => void handleResumeClick(selectedSession)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-[#3b7ef8] hover:bg-[#2d6fe0] disabled:opacity-40 text-white transition-colors whitespace-nowrap shrink-0"
                    >
                      <ArrowUpRight className="w-3.5 h-3.5" />
                      Resume in {SECTION_META[selectedSession.section].label}
                    </button>

                    {selectedSession.status === 'active' && (
                      <button
                        type="button"
                        disabled={busyActionId === selectedSession.id}
                        onClick={() => void handleArchiveClick(selectedSession)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-[#2b3c5d] text-[#c7d5f0] hover:text-[#eef2ff] hover:border-[#3b7ef8] disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
                      >
                        <Archive className="w-3.5 h-3.5" />
                        Archive now
                      </button>
                    )}

                    {confirmDeleteId === selectedSession.id ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={busyActionId === selectedSession.id}
                          onClick={() => void handleDeleteClick(selectedSession)}
                          className="px-2.5 py-1.5 text-xs font-medium rounded-md bg-[#dc2626] hover:bg-[#b91c1c] text-white transition-colors whitespace-nowrap shrink-0"
                        >
                          Confirm delete
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-2 py-1.5 text-xs font-medium rounded-md border border-[#2b3c5d] text-[#98a8c7] hover:text-[#eef2ff] transition-colors whitespace-nowrap shrink-0"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(selectedSession.id)}
                        aria-label="Delete session"
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-[#1e2a42] text-[#8d9ebd] hover:text-[#fca5a5] hover:border-[#dc2626]/40 transition-colors whitespace-nowrap shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Delete
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex-1 overflow-y-auto py-4 space-y-4 max-h-[460px]">
                  {transcriptError && (
                    <div className="rounded-lg px-3 py-2 bg-[#dc2626]/10 border border-[#dc2626]/30 text-xs text-[#fca5a5]">
                      {transcriptError}
                    </div>
                  )}

                  {loadingTranscriptId === selectedSession.id ? (
                    <p className="text-sm text-[#8d9ebd] py-6 text-center">
                      Loading conversation transcript...
                    </p>
                  ) : selectedMessages.length === 0 ? (
                    <p className="text-sm text-[#8d9ebd] py-6 text-center">
                      {selectedSession.source === 'cloud'
                        ? 'Click this chat again to load its saved messages.'
                        : 'No messages recorded in this session.'}
                    </p>
                  ) : (
                    selectedMessages.map((msg) => {
                      const isUser = msg.role === 'user';
                      return (
                        <div
                          key={msg.id}
                          className={`flex gap-3 ${isUser ? 'justify-end' : 'justify-start'}`}
                        >
                          {!isUser && (
                            <div className="w-7 h-7 rounded-md bg-[#1c2842] border border-[#2b3c5d] text-[#98a8c7] flex items-center justify-center text-[11px] font-mono font-semibold shrink-0 mt-0.5">
                              AI
                            </div>
                          )}
                          <div
                            className={`max-w-[86%] rounded-lg px-3.5 py-2.5 ${
                              isUser
                                ? 'bg-[#3b7ef8] text-white text-[14px] leading-relaxed whitespace-pre-wrap'
                                : 'bg-[#161f33] border border-[#1e2a42] text-[#e2e8f7]'
                            }`}
                          >
                            {isUser ? msg.content : <FormattedText text={msg.content} />}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </>
            ) : (
              <div className="flex-1 flex items-center justify-center text-sm text-[#647597]">
                Select a conversation to read its transcript.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
