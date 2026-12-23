import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  Bell,
  BookOpen,
  CalendarClock,
  CalendarDays,
  CheckSquare,
  Cloud,
  Compass,
  FileScan,
  Gamepad2,
  History,
  LayoutDashboard,
  LogIn,
  LogOut,
  Menu,
  MessageSquare,
  Plus,
  Square,
  Trash2,
  Trophy,
  X,
} from 'lucide-react';
import type {
  ActiveSessionMeta,
  AIRecommendation,
  ChatMessage,
  ChatSection,
  ChatSessionRecord,
  DeadlineItem,
  NoteRecord,
  PlannerTask,
  ProgressState,
  QuizAttempt,
  ReminderSettings,
  StudySchedule,
  SyllabusData,
  TabId,
} from './types';
import { fetchDailyQuote, streamChatMessage } from './lib/api';
import { daysUntilLocal, formatDueLabel, getLocalDateKey, offsetLocalDateKey } from './lib/dates';
import {
  FIFO_STORAGE_KEYS,
  capArrayFifo,
  loadFromStorage,
  makeId,
  saveToStorageWithFifo,
} from './lib/storage';
import {
  auth,
  formatCloudError,
  signInWithGoogle,
  signOutUser,
} from './lib/firebase';
import {
  SECTION_META,
  appendCloudMessage,
  archiveCloudSession,
  createCloudSession,
  deleteCloudSession,
  evictOldestArchivedCloudSession,
  formatTimeRemaining,
  getSessionMessages,
  isCloudQuotaError,
  isSessionExpired,
  listUserChatSessions,
  makeSafeId,
  sanitizePreview,
  sanitizeTitle,
} from './lib/chatHistory';
import { ChatPanel } from './components/ChatPanel';
import { QuizView } from './components/QuizView';
import { NotesOcrView } from './components/NotesOcrView';
import { SyllabusView } from './components/SyllabusView';
import { ScheduleView } from './components/ScheduleView';
import { DeadlinesView } from './components/DeadlinesView';
import { DashboardView } from './components/DashboardView';
import { HistoryView } from './components/HistoryView';
import { BrainBreakView } from './components/BrainBreakView';
import { AwsChallengeView } from './components/AwsChallengeView';

const STORAGE_KEYS = {
  chats: 'studymate-v3-chats',
  sessionMeta: 'studymate-v3-session-meta',
  localHistory: 'studymate-v3-local-history',
  tasks: 'studymate-v3-tasks',
  deadlines: 'studymate-v3-deadlines',
  syllabus: 'studymate-v3-syllabus',
  notes: 'studymate-v3-notes',
  schedule: 'studymate-v3-schedule',
  progress: 'studymate-v3-progress',
  recommendation: 'studymate-v3-recommendation',
  reminders: 'studymate-v3-reminders',
};

const ALL_CHAT_SECTIONS: ChatSection[] = [
  'explain',
  'quiz',
  'summarize',
  'career',
  'planner',
  'syllabus',
];

const MAX_ACTIVE_CHAT_MESSAGES = 200;
const MAX_LOCAL_HISTORY_SESSIONS = 40;
const MAX_NOTES = 30;
const MAX_QUIZ_HISTORY = 100;

function createEmptySessionMeta(): Record<ChatSection, ActiveSessionMeta> {
  const now = Date.now();
  return {
    explain: { id: makeSafeId('sess'), startedAtMs: now, cloudCreated: false },
    quiz: { id: makeSafeId('sess'), startedAtMs: now, cloudCreated: false },
    summarize: { id: makeSafeId('sess'), startedAtMs: now, cloudCreated: false },
    career: { id: makeSafeId('sess'), startedAtMs: now, cloudCreated: false },
    planner: { id: makeSafeId('sess'), startedAtMs: now, cloudCreated: false },
    syllabus: { id: makeSafeId('sess'), startedAtMs: now, cloudCreated: false },
  };
}

const EMPTY_CHATS: Record<ChatSection, ChatMessage[]> = {
  explain: [],
  quiz: [],
  summarize: [],
  career: [],
  planner: [],
  syllabus: [],
};

const INITIAL_PROGRESS: ProgressState = {
  topicsStudied: [],
  notesProcessed: 0,
  totalMessages: 0,
  sessions: {},
  streakDays: 0,
  lastActiveDate: '',
  quizHistory: [],
};

const NAV_ITEMS: Array<{ id: TabId; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'explain', label: 'AI Tutor', icon: MessageSquare },
  { id: 'quiz', label: 'Quiz & Scores', icon: Trophy },
  { id: 'notes', label: 'Notes & OCR', icon: FileScan },
  { id: 'syllabus', label: 'Syllabus PDF', icon: BookOpen },
  { id: 'schedule', label: 'Study Schedule', icon: CalendarDays },
  { id: 'deadlines', label: 'Deadlines', icon: CalendarClock },
  { id: 'career', label: 'Career Mentor', icon: Compass },
  { id: 'history', label: 'History', icon: History },
  { id: 'brainbreak', label: 'Brain Break', icon: Gamepad2 },
  { id: 'aws', label: 'AWS Guide', icon: Cloud },
];

const RESOURCES = [
  { label: 'NCERT Textbooks', url: 'https://ncert.nic.in' },
  { label: 'NEET Official', url: 'https://neet.nta.nic.in' },
  { label: 'UPSC Official', url: 'https://upsc.gov.in' },
  { label: 'Khan Academy', url: 'https://www.khanacademy.org' },
  { label: 'Wolfram Alpha', url: 'https://www.wolframalpha.com' },
  { label: 'Google Scholar', url: 'https://scholar.google.com' },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<TabId>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [reminderDrawerOpen, setReminderDrawerOpen] = useState(false);
  const [bannerCollapsed, setBannerCollapsed] = useState(false);
  const [quizSeedTopic, setQuizSeedTopic] = useState('');

  // Persistent state
  const [chats, setChats] = useState<Record<ChatSection, ChatMessage[]>>(() =>
    loadFromStorage(STORAGE_KEYS.chats, EMPTY_CHATS)
  );
  const [sessionMeta, setSessionMeta] = useState<Record<ChatSection, ActiveSessionMeta>>(() => {
    const fallback = createEmptySessionMeta();
    const stored = loadFromStorage<Partial<Record<ChatSection, ActiveSessionMeta>>>(
      STORAGE_KEYS.sessionMeta,
      {}
    );
    const merged = { ...fallback };
    ALL_CHAT_SECTIONS.forEach((sec) => {
      const s = stored[sec];
      if (s?.id && typeof s.startedAtMs === 'number') {
        merged[sec] = {
          id: s.id,
          startedAtMs: s.startedAtMs,
          cloudCreated: Boolean(s.cloudCreated),
        };
      }
    });
    return merged;
  });
  const [localHistory, setLocalHistory] = useState<ChatSessionRecord[]>(() =>
    loadFromStorage(STORAGE_KEYS.localHistory, [])
  );
  const [tasks, setTasks] = useState<PlannerTask[]>(() =>
    loadFromStorage(STORAGE_KEYS.tasks, [])
  );
  const [deadlines, setDeadlines] = useState<DeadlineItem[]>(() =>
    loadFromStorage(STORAGE_KEYS.deadlines, [])
  );
  const [syllabus, setSyllabus] = useState<SyllabusData | null>(() =>
    loadFromStorage(STORAGE_KEYS.syllabus, null)
  );
  const [notes, setNotes] = useState<NoteRecord[]>(() =>
    loadFromStorage(STORAGE_KEYS.notes, [])
  );
  const [schedule, setSchedule] = useState<StudySchedule | null>(() =>
    loadFromStorage(STORAGE_KEYS.schedule, null)
  );
  const [progress, setProgress] = useState<ProgressState>(() =>
    loadFromStorage(STORAGE_KEYS.progress, INITIAL_PROGRESS)
  );
  const [recommendation, setRecommendation] = useState<AIRecommendation | null>(() =>
    loadFromStorage(STORAGE_KEYS.recommendation, null)
  );
  const [reminderSettings, setReminderSettings] = useState<ReminderSettings>(() =>
    loadFromStorage(STORAGE_KEYS.reminders, { leadDays: 3, dismissedIdsByDate: {} })
  );

  // Firebase Auth & online chat history state
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [cloudSessions, setCloudSessions] = useState<ChatSessionRecord[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [historyNotice, setHistoryNotice] = useState<string | null>(null);

  // Refs to coordinate async Firestore writes sequentially per section
  const sessionMetaRef = useRef(sessionMeta);
  const chatsRef = useRef(chats);
  const cloudQueueRef = useRef<Partial<Record<ChatSection, Promise<void>>>>({});
  const archivingCloudIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    sessionMetaRef.current = sessionMeta;
  }, [sessionMeta]);
  useEffect(() => {
    chatsRef.current = chats;
  }, [chats]);

  // Ephemeral UI state
  const [newTaskText, setNewTaskText] = useState('');
  const [chatLoading, setChatLoading] = useState<Partial<Record<ChatSection, boolean>>>({});
  const [chatErrors, setChatErrors] = useState<Partial<Record<ChatSection, string | null>>>({});
  const [quote, setQuote] = useState<{ quote: string; author: string } | null>(null);
  const [storageWarning, setStorageWarning] = useState<string | null>(null);

  // Persist to localStorage with automatic FIFO eviction when browser storage is exhausted
  const persistWithFifo = useCallback(<T,>(key: string, value: T): boolean => {
    const result = saveToStorageWithFifo(key, value);
    if (result.evictedCount > 0) {
      const evictedSet = new Set(result.evictedKeys);
      if (key !== FIFO_STORAGE_KEYS.localHistory && evictedSet.has(FIFO_STORAGE_KEYS.localHistory)) {
        setLocalHistory(loadFromStorage(FIFO_STORAGE_KEYS.localHistory, []));
      }
      if (
        key !== FIFO_STORAGE_KEYS.notes &&
        (evictedSet.has(FIFO_STORAGE_KEYS.notes) ||
          evictedSet.has(`${FIFO_STORAGE_KEYS.notes}:preview`))
      ) {
        setNotes(loadFromStorage(FIFO_STORAGE_KEYS.notes, []));
      }
      if (
        key !== FIFO_STORAGE_KEYS.progress &&
        evictedSet.has(`${FIFO_STORAGE_KEYS.progress}:quizHistory`)
      ) {
        setProgress(loadFromStorage(FIFO_STORAGE_KEYS.progress, INITIAL_PROGRESS));
      }
      if (key !== FIFO_STORAGE_KEYS.deadlines && evictedSet.has(FIFO_STORAGE_KEYS.deadlines)) {
        setDeadlines(loadFromStorage(FIFO_STORAGE_KEYS.deadlines, []));
      }
      setHistoryNotice(
        `Storage limit reached — automatically removed ${result.evictedCount} oldest item${result.evictedCount > 1 ? 's' : ''} to make room.`
      );
    }
    return result.saved;
  }, []);

  const isAnyChatStreaming = Object.values(chatLoading).some(Boolean);

  // Save effects
  useEffect(() => {
    if (isAnyChatStreaming) return;
    persistWithFifo(STORAGE_KEYS.chats, chats);
  }, [chats, isAnyChatStreaming, persistWithFifo]);
  useEffect(() => {
    persistWithFifo(STORAGE_KEYS.sessionMeta, sessionMeta);
  }, [sessionMeta, persistWithFifo]);
  useEffect(() => {
    persistWithFifo(STORAGE_KEYS.localHistory, localHistory);
  }, [localHistory, persistWithFifo]);
  useEffect(() => {
    persistWithFifo(STORAGE_KEYS.tasks, tasks);
  }, [tasks, persistWithFifo]);
  useEffect(() => {
    persistWithFifo(STORAGE_KEYS.deadlines, deadlines);
  }, [deadlines, persistWithFifo]);
  useEffect(() => {
    if (syllabus) {
      const ok = persistWithFifo(STORAGE_KEYS.syllabus, syllabus);
      setStorageWarning(
        ok ? null : 'Syllabus is large and could not be fully cached in browser storage.'
      );
    } else {
      localStorage.removeItem(STORAGE_KEYS.syllabus);
      setStorageWarning(null);
    }
  }, [syllabus, persistWithFifo]);
  useEffect(() => {
    const ok = persistWithFifo(STORAGE_KEYS.notes, notes);
    if (!ok && notes.some((n) => n.imagePreview)) {
      const slim = notes.map((n) => ({ ...n, imagePreview: undefined }));
      setNotes(slim);
      persistWithFifo(STORAGE_KEYS.notes, slim);
    }
  }, [notes, persistWithFifo]);
  useEffect(() => {
    if (schedule) persistWithFifo(STORAGE_KEYS.schedule, schedule);
    else localStorage.removeItem(STORAGE_KEYS.schedule);
  }, [schedule, persistWithFifo]);
  useEffect(() => {
    persistWithFifo(STORAGE_KEYS.progress, progress);
  }, [progress, persistWithFifo]);
  useEffect(() => {
    if (recommendation) persistWithFifo(STORAGE_KEYS.recommendation, recommendation);
  }, [recommendation, persistWithFifo]);
  useEffect(() => {
    persistWithFifo(STORAGE_KEYS.reminders, reminderSettings);
  }, [reminderSettings, persistWithFifo]);

  // Daily quote
  useEffect(() => {
    void fetchDailyQuote().then(setQuote);
  }, []);

  // Auto-dismiss transient history notice
  useEffect(() => {
    if (!historyNotice) return;
    const t = window.setTimeout(() => setHistoryNotice(null), 4000);
    return () => window.clearTimeout(t);
  }, [historyNotice]);

  // Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (!nextUser) {
        setCloudSessions([]);
        setHistoryError(null);
      }
    });
    return unsub;
  }, []);

  const refreshCloudHistory = useCallback(
    async (targetUser?: User | null) => {
      const activeUser = targetUser ?? user;
      if (!activeUser || !activeUser.emailVerified) {
        setCloudSessions([]);
        return;
      }
      setHistoryLoading(true);
      setHistoryError(null);
      try {
        const fetched = await listUserChatSessions(activeUser.uid);
        const now = Date.now();
        // Automatically archive any online chat older than 24 hours
        const expired = fetched.filter(
          (s) =>
            s.status === 'active' &&
            isSessionExpired(s.startedAtMs, now) &&
            !archivingCloudIdsRef.current.has(s.id)
        );
        if (expired.length > 0) {
          expired.forEach((s) => archivingCloudIdsRef.current.add(s.id));
          await Promise.allSettled(
            expired.map(async (s) => {
              await archiveCloudSession(activeUser.uid, s.id);
              archivingCloudIdsRef.current.delete(s.id);
            })
          );
          const expiredSet = new Set(expired.map((s) => s.id));
          setCloudSessions(
            fetched.map((s) => (expiredSet.has(s.id) ? { ...s, status: 'archived' } : s))
          );
        } else {
          setCloudSessions(fetched);
        }
      } catch (err) {
        setHistoryError(formatCloudError(err));
      } finally {
        setHistoryLoading(false);
      }
    },
    [user]
  );

  // Load cloud history once authenticated
  useEffect(() => {
    if (!authReady || !user?.emailVerified) return;
    void refreshCloudHistory(user);
  }, [authReady, user, refreshCloudHistory]);

  // Helper to archive a section's current chat (both manually and after 24h)
  const archiveSectionChat = useCallback(
    async (section: ChatSection, reason: 'manual' | 'expired' = 'manual') => {
      const msgs = chatsRef.current[section];
      const meta = sessionMetaRef.current[section];
      if (!msgs || msgs.length === 0) return;

      const firstUser = msgs.find((m) => m.role === 'user') ?? msgs[0];
      const lastMsg = msgs[msgs.length - 1];
      const lastMs = Date.parse(lastMsg.createdAt) || Date.now();

      const localRecord: ChatSessionRecord = {
        id: meta.id,
        section,
        title: sanitizeTitle(firstUser.content),
        preview: sanitizePreview(lastMsg.content),
        status: 'archived',
        messageCount: msgs.length,
        startedAtMs: meta.startedAtMs,
        lastMessageAtMs: lastMs,
        source: 'local',
        messages: msgs,
      };

      // Reset the active tab immediately with a fresh 24-hour session ID
      const freshMeta: ActiveSessionMeta = {
        id: makeSafeId('sess'),
        startedAtMs: Date.now(),
        cloudCreated: false,
      };
      setChats((prev) => ({ ...prev, [section]: [] }));
      setChatErrors((prev) => ({ ...prev, [section]: null }));
      setSessionMeta((prev) => ({ ...prev, [section]: freshMeta }));

      if (user?.emailVerified && meta.cloudCreated) {
        try {
          await archiveCloudSession(user.uid, meta.id);
          await refreshCloudHistory(user);
          if (reason === 'manual') {
            setHistoryNotice(`Saved ${SECTION_META[section].label} chat to online History.`);
          }
        } catch (err) {
          setHistoryError(formatCloudError(err));
          setLocalHistory((prev) =>
            capArrayFifo(
              [localRecord, ...prev.filter((r) => r.id !== localRecord.id)],
              MAX_LOCAL_HISTORY_SESSIONS,
              (r) => r.lastMessageAtMs
            ).items
          );
        }
      } else {
        setLocalHistory((prev) =>
          capArrayFifo(
            [localRecord, ...prev.filter((r) => r.id !== localRecord.id)],
            MAX_LOCAL_HISTORY_SESSIONS,
            (r) => r.lastMessageAtMs
          ).items
        );
        if (reason === 'manual') {
          setHistoryNotice(`Saved ${SECTION_META[section].label} chat to History.`);
        }
      }
    },
    [user, refreshCloudHistory]
  );

  // Run 24-hour auto-archive check on boot and whenever switching tabs
  const runAutoArchiveCheck = useCallback(() => {
    const now = Date.now();
    ALL_CHAT_SECTIONS.forEach((sec) => {
      const msgs = chatsRef.current[sec];
      const meta = sessionMetaRef.current[sec];
      if (msgs.length > 0 && isSessionExpired(meta.startedAtMs, now)) {
        void archiveSectionChat(sec, 'expired');
      } else if (msgs.length === 0 && isSessionExpired(meta.startedAtMs, now)) {
        setSessionMeta((prev) => ({
          ...prev,
          [sec]: { id: makeSafeId('sess'), startedAtMs: now, cloudCreated: false },
        }));
      }
    });
  }, [archiveSectionChat]);

  useEffect(() => {
    runAutoArchiveCheck();
    const interval = window.setInterval(runAutoArchiveCheck, 60 * 1000);
    return () => window.clearInterval(interval);
  }, [runAutoArchiveCheck]);

  const handleSignIn = async () => {
    setAuthBusy(true);
    setHistoryError(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      setHistoryError(formatCloudError(err));
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignOut = async () => {
    setAuthBusy(true);
    setHistoryError(null);
    try {
      await signOutUser();
      // Reset cloudCreated flags so new messages after re-login start clean sessions
      setSessionMeta((prev) => {
        const next = { ...prev };
        ALL_CHAT_SECTIONS.forEach((sec) => {
          next[sec] = { ...next[sec], cloudCreated: false };
        });
        return next;
      });
    } catch (err) {
      setHistoryError(formatCloudError(err));
    } finally {
      setAuthBusy(false);
    }
  };

  const enqueueCloudSync = useCallback(
    (
      section: ChatSection,
      msg: ChatMessage,
      nextCount: number,
      titleCandidate?: string
    ) => {
      if (!user?.emailVerified) return;
      const uid = user.uid;
      const prevTask = cloudQueueRef.current[section] ?? Promise.resolve();
      const writeOnce = async () => {
        let meta = sessionMetaRef.current[section];
        if (!meta.cloudCreated) {
          const safeSessionId = makeSafeId('sess');
          const chosenId = /^[a-zA-Z0-9_-]{1,128}$/.test(meta.id) ? meta.id : safeSessionId;
          await createCloudSession(uid, chosenId, section, titleCandidate || msg.content);
          meta = { id: chosenId, startedAtMs: meta.startedAtMs, cloudCreated: true };
          sessionMetaRef.current = { ...sessionMetaRef.current, [section]: meta };
          setSessionMeta((p) => ({ ...p, [section]: meta }));
        }
        const safeMsgId = /^[a-zA-Z0-9_-]{1,128}$/.test(msg.id)
          ? msg.id
          : makeSafeId('msg');
        await appendCloudMessage(
          uid,
          meta.id,
          safeMsgId,
          msg.role,
          msg.content,
          nextCount,
          titleCandidate
        );
      };

      const nextTask = prevTask
        .then(async () => {
          try {
            await writeOnce();
          } catch (firstErr) {
            if (!isCloudQuotaError(firstErr)) throw firstErr;
            // FIFO eviction in cloud: remove oldest archived session and retry once
            const evictedId = await evictOldestArchivedCloudSession(
              uid,
              sessionMetaRef.current[section]?.id
            );
            if (!evictedId) throw firstErr;
            setCloudSessions((prev) => prev.filter((s) => s.id !== evictedId));
            setHistoryNotice(
              'Online history was full — removed the oldest archived chat automatically.'
            );
            await writeOnce();
          }
        })
        .catch((err) => {
          setHistoryError(formatCloudError(err));
        });
      cloudQueueRef.current[section] = nextTask;
    },
    [user]
  );

  // Merged history list (online cloud sessions + any local-only archived chats)
  const allHistorySessions = useMemo(() => {
    const map = new Map<string, ChatSessionRecord>();
    cloudSessions.forEach((s) => map.set(s.id, s));
    localHistory.forEach((s) => {
      if (!map.has(s.id)) map.set(s.id, s);
    });
    // Also expose non-empty local-only active sessions so users can inspect or archive them from History
    ALL_CHAT_SECTIONS.forEach((sec) => {
      const msgs = chats[sec];
      const meta = sessionMeta[sec];
      if (msgs.length === 0) return;
      if (map.has(meta.id)) return;
      const firstUser = msgs.find((m) => m.role === 'user') ?? msgs[0];
      const lastMsg = msgs[msgs.length - 1];
      map.set(meta.id, {
        id: meta.id,
        section: sec,
        title: sanitizeTitle(firstUser.content),
        preview: sanitizePreview(lastMsg.content),
        status: isSessionExpired(meta.startedAtMs) ? 'archived' : 'active',
        messageCount: msgs.length,
        startedAtMs: meta.startedAtMs,
        lastMessageAtMs: Date.parse(lastMsg.createdAt) || Date.now(),
        source: 'local',
        messages: msgs,
      });
    });
    return Array.from(map.values()).sort((a, b) => b.lastMessageAtMs - a.lastMessageAtMs);
  }, [cloudSessions, localHistory, chats, sessionMeta]);

  const archivedHistoryCount = useMemo(
    () => allHistorySessions.filter((s) => s.status === 'archived').length,
    [allHistorySessions]
  );

  // Activity tracking (only increments streak on real study activity!)
  const recordStudyActivity = useCallback((topic?: string) => {
    const today = getLocalDateKey();
    const yesterday = offsetLocalDateKey(-1);
    setProgress((prev) => {
      const sessions = { ...prev.sessions, [today]: (prev.sessions[today] || 0) + 1 };
      const sortedKeys = Object.keys(sessions).sort();
      if (sortedKeys.length > 30) {
        delete sessions[sortedKeys[0]];
      }

      let streakDays = prev.streakDays;
      if (prev.lastActiveDate !== today) {
        streakDays = prev.lastActiveDate === yesterday ? (prev.streakDays || 0) + 1 : 1;
      }

      const topicsStudied = [...prev.topicsStudied];
      if (topic) {
        const clean = topic.trim().slice(0, 64);
        if (clean && !topicsStudied.some((t) => t.toLowerCase() === clean.toLowerCase())) {
          topicsStudied.push(clean);
        }
      }

      return {
        ...prev,
        totalMessages: prev.totalMessages + 1,
        sessions,
        streakDays,
        lastActiveDate: today,
        topicsStudied,
      };
    });
  }, []);

  // Reminder calculations (local timezone)
  const todayKey = getLocalDateKey();
  const dismissedToday = reminderSettings.dismissedIdsByDate[todayKey] || [];
  const activeReminders = useMemo(() => {
    return deadlines
      .filter((d) => {
        if (d.done) return false;
        const daysLeft = daysUntilLocal(d.dueDate);
        return daysLeft <= reminderSettings.leadDays;
      })
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  }, [deadlines, reminderSettings.leadDays]);

  const visibleReminders = activeReminders.filter((r) => !dismissedToday.includes(r.id));
  const overdueCount = activeReminders.filter((d) => daysUntilLocal(d.dueDate) < 0).length;

  const dismissReminderToday = (id: string) => {
    setReminderSettings((prev) => {
      const existing = prev.dismissedIdsByDate[todayKey] || [];
      if (existing.includes(id)) return prev;
      return {
        ...prev,
        dismissedIdsByDate: {
          [todayKey]: [...existing, id],
        },
      };
    });
  };

  // Tasks
  const addTask = useCallback((text: string) => {
    const clean = text.trim();
    if (!clean) return;
    setTasks((prev) => [
      { id: makeId('task'), text: clean, done: false, createdAt: new Date().toISOString() },
      ...prev,
    ]);
  }, []);

  // Chat handler (fixes duplicate message bug: passes prior history WITHOUT new message)
  const handleSendChat = useCallback(
    async (section: ChatSection, text: string) => {
      const now = Date.now();
      let priorHistory = chatsRef.current[section];
      let currentMeta = sessionMetaRef.current[section];

      // Auto-archive expired chat before accepting a new turn
      if (priorHistory.length > 0 && isSessionExpired(currentMeta.startedAtMs, now)) {
        await archiveSectionChat(section, 'expired');
        priorHistory = [];
        currentMeta = sessionMetaRef.current[section];
      } else if (priorHistory.length === 0) {
        currentMeta = { ...currentMeta, startedAtMs: now };
        sessionMetaRef.current = { ...sessionMetaRef.current, [section]: currentMeta };
        setSessionMeta((prev) => ({ ...prev, [section]: currentMeta }));
      }

      const userMsg: ChatMessage = {
        id: makeSafeId('msg'),
        role: 'user',
        content: text,
        createdAt: new Date().toISOString(),
      };

      const isFirstMessage = priorHistory.length === 0;
      setChats((prev) => ({
        ...prev,
        [section]: [...prev[section], userMsg].slice(-MAX_ACTIVE_CHAT_MESSAGES),
      }));
      setChatLoading((prev) => ({ ...prev, [section]: true }));
      setChatErrors((prev) => ({ ...prev, [section]: null }));

      enqueueCloudSync(
        section,
        userMsg,
        priorHistory.length + 1,
        isFirstMessage ? text : undefined
      );

      if (section === 'explain') {
        const match = text.match(/explain\s+(.+?)(?:\s+simply|\s+in detail|\s+please|\?|$)/i);
        recordStudyActivity(match ? match[1] : text.slice(0, 48));
      } else {
        recordStudyActivity();
      }

      const assistantId = makeSafeId('msg');
      let streamedStarted = false;

      try {
        const reply = await streamChatMessage(
          {
            section,
            message: text,
            history: priorHistory,
            syllabus,
            tasks,
            deadlines,
          },
          (partialText) => {
            if (!streamedStarted) {
              streamedStarted = true;
              const initialMsg: ChatMessage = {
                id: assistantId,
                role: 'assistant',
                content: partialText,
                createdAt: new Date().toISOString(),
              };
              setChats((prev) => ({
                ...prev,
                [section]: [...prev[section], initialMsg].slice(-MAX_ACTIVE_CHAT_MESSAGES),
              }));
            } else {
              setChats((prev) => ({
                ...prev,
                [section]: prev[section].map((m) =>
                  m.id === assistantId ? { ...m, content: partialText } : m
                ),
              }));
            }
          }
        );

        const assistantMsg: ChatMessage = {
          id: assistantId,
          role: 'assistant',
          content: reply,
          createdAt: new Date().toISOString(),
        };
        if (!streamedStarted) {
          setChats((prev) => ({
            ...prev,
            [section]: [...prev[section], assistantMsg].slice(-MAX_ACTIVE_CHAT_MESSAGES),
          }));
        } else {
          setChats((prev) => ({
            ...prev,
            [section]: prev[section].map((m) => (m.id === assistantId ? assistantMsg : m)),
          }));
        }
        enqueueCloudSync(section, assistantMsg, priorHistory.length + 2);

        // Auto-extract SAVE_TASK: lines in planner chat
        if (section === 'planner') {
          const lines = reply.split('\n');
          lines.forEach((line) => {
            const match = line.match(/^SAVE_TASK:\s*(.+)$/i);
            if (match?.[1]?.trim()) {
              addTask(match[1].trim());
            }
          });
        }
      } catch (err) {
        if (streamedStarted) {
          setChats((prev) => ({
            ...prev,
            [section]: prev[section].filter((m) => m.id !== assistantId),
          }));
        }
        const message = err instanceof Error ? err.message : 'Unable to reach AI service.';
        setChatErrors((prev) => ({ ...prev, [section]: message }));
      } finally {
        setChatLoading((prev) => ({ ...prev, [section]: false }));
      }
    },
    [syllabus, tasks, deadlines, recordStudyActivity, addTask, archiveSectionChat, enqueueCloudSync]
  );

  const handleClearChat = (section: ChatSection) => {
    setChats((prev) => ({ ...prev, [section]: [] }));
    setChatErrors((prev) => ({ ...prev, [section]: null }));
    setSessionMeta((prev) => ({
      ...prev,
      [section]: { id: makeSafeId('sess'), startedAtMs: Date.now(), cloudCreated: false },
    }));
  };

  // Cross-tab actions
  const handleRecordQuiz = (attempt: QuizAttempt) => {
    recordStudyActivity(attempt.topic);
    setProgress((prev) => ({
      ...prev,
      quizHistory: [...prev.quizHistory, attempt].slice(-MAX_QUIZ_HISTORY),
    }));
  };

  const handleAddNote = (note: NoteRecord) => {
    setNotes((prev) =>
      capArrayFifo([note, ...prev], MAX_NOTES, (n) => Date.parse(n.createdAt) || 0).items
    );
    recordStudyActivity(note.title);
    setProgress((prev) => ({ ...prev, notesProcessed: prev.notesProcessed + 1 }));
  };

  const handleToggleSyllabusTopic = (unitId: string, topicId: string) => {
    setSyllabus((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        units: prev.units.map((unit) =>
          unit.id !== unitId
            ? unit
            : {
                ...unit,
                topics: unit.topics.map((t) =>
                  t.id === topicId ? { ...t, completed: !t.completed } : t
                ),
              }
        ),
      };
    });
  };

  const handleToggleScheduleBlock = (dayDate: string, blockId: string) => {
    setSchedule((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        days: prev.days.map((day) =>
          day.date !== dayDate
            ? day
            : {
                ...day,
                blocks: day.blocks.map((b) =>
                  b.id === blockId ? { ...b, done: !b.done } : b
                ),
              }
        ),
      };
    });
  };

  const navigateTo = (tab: TabId) => {
    runAutoArchiveCheck();
    setActiveTab(tab);
    setMobileMenuOpen(false);
    if (tab === 'history' && user?.emailVerified) {
      void refreshCloudHistory(user);
    }
  };

  const handleLoadHistoryMessages = useCallback(
    async (session: ChatSessionRecord): Promise<ChatMessage[]> => {
      if (session.messages) return session.messages;
      if (session.source === 'cloud' && user?.emailVerified) {
        try {
          return await getSessionMessages(user.uid, session.id);
        } catch (err) {
          throw new Error(formatCloudError(err));
        }
      }
      return [];
    },
    [user]
  );

  const handleArchiveHistorySession = useCallback(
    async (session: ChatSessionRecord) => {
      const isActiveTabSession = sessionMetaRef.current[session.section]?.id === session.id;
      if (isActiveTabSession) {
        await archiveSectionChat(session.section, 'manual');
        return;
      }
      if (session.source === 'cloud' && user?.emailVerified) {
        try {
          await archiveCloudSession(user.uid, session.id);
          setCloudSessions((prev) =>
            prev.map((s) => (s.id === session.id ? { ...s, status: 'archived' } : s))
          );
          setHistoryNotice('Moved chat into History.');
        } catch (err) {
          setHistoryError(formatCloudError(err));
        }
      } else {
        setLocalHistory((prev) =>
          prev.map((s) => (s.id === session.id ? { ...s, status: 'archived' } : s))
        );
        setHistoryNotice('Moved chat into History.');
      }
    },
    [user, archiveSectionChat]
  );

  const handleDeleteHistorySession = useCallback(
    async (session: ChatSessionRecord) => {
      const isActiveTabSession = sessionMetaRef.current[session.section]?.id === session.id;
      if (session.source === 'cloud' && user?.emailVerified) {
        try {
          await deleteCloudSession(user.uid, session.id);
          setCloudSessions((prev) => prev.filter((s) => s.id !== session.id));
        } catch (err) {
          setHistoryError(formatCloudError(err));
          return;
        }
      }
      setLocalHistory((prev) => prev.filter((s) => s.id !== session.id));
      if (isActiveTabSession) {
        handleClearChat(session.section);
      }
      setHistoryNotice('Deleted saved chat.');
    },
    [user]
  );

  const handleResumeHistorySession = useCallback(
    (session: ChatSessionRecord, messages: ChatMessage[]) => {
      const section = session.section;
      // Start a brand-new active 24h session so the archived record stays immutable
      const freshMeta: ActiveSessionMeta = {
        id: makeSafeId('sess'),
        startedAtMs: Date.now(),
        cloudCreated: false,
      };
      setChats((prev) => ({ ...prev, [section]: messages }));
      setSessionMeta((prev) => ({ ...prev, [section]: freshMeta }));
      setChatErrors((prev) => ({ ...prev, [section]: null }));
      setActiveTab(SECTION_META[section].targetTab);
      setHistoryNotice(
        `Resumed in ${SECTION_META[section].label} as a new 24-hour session.`
      );
    },
    []
  );

  const handleStudyTopic = (topic: string) => {
    setActiveTab('explain');
    void handleSendChat('explain', `Explain ${topic} clearly with a practical example.`);
  };

  const handleQuizTopic = (topic: string) => {
    setQuizSeedTopic(topic);
    setActiveTab('quiz');
  };

  const sidebarContent = (
    <div className="flex flex-col gap-6 h-full">
      <nav aria-label="Workspace navigation" className="space-y-1">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          const badge =
            item.id === 'deadlines' && activeReminders.length > 0
              ? activeReminders.length
              : item.id === 'history' && archivedHistoryCount > 0
                ? archivedHistoryCount
                : null;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => navigateTo(item.id)}
              className={`w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-[#3b7ef8]/14 text-[#eef2ff]'
                  : 'text-[#8d9ebd] hover:bg-[#161f33] hover:text-[#eef2ff]'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#3b7ef8]' : 'text-[#647597]'}`} />
                <span className="truncate">{item.label}</span>
              </span>
              {badge !== null && (
                <span
                  className={`font-mono text-[11px] tabular-nums ${
                    item.id === 'deadlines' && overdueCount > 0
                      ? 'text-[#fca5a5]'
                      : item.id === 'deadlines'
                        ? 'text-[#fbbf24]'
                        : 'text-[#647597]'
                  }`}
                >
                  {badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Quick Study Planner Tasks */}
      <div className="pt-5 border-t border-[#1e2a42] space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold text-[#98a8c7]">Quick Tasks</h3>
          <span className="font-mono text-[11px] text-[#647597] tabular-nums">
            {tasks.filter((t) => !t.done).length} open
          </span>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!newTaskText.trim()) return;
            addTask(newTaskText);
            setNewTaskText('');
          }}
          className="flex gap-1.5"
        >
          <input
            type="text"
            value={newTaskText}
            onChange={(e) => setNewTaskText(e.target.value)}
            placeholder="Add task..."
            className="flex-1 min-w-0 h-9 bg-[#0e1526] border border-[#1e2a42] focus:border-[#3b7ef8] focus:outline-none rounded-md px-2.5 text-xs text-[#eef2ff] placeholder-[#5a6c8e]"
          />
          <button
            type="submit"
            aria-label="Add task"
            className="w-9 h-9 rounded-md bg-[#3b7ef8] hover:bg-[#2d6fe0] text-white flex items-center justify-center shrink-0 transition-colors"
          >
            <Plus className="w-4 h-4" />
          </button>
        </form>

        <ul className="space-y-1.5 max-h-52 overflow-y-auto pr-0.5">
          {tasks.length === 0 ? (
            <li className="text-xs text-[#647597] py-1">No tasks yet.</li>
          ) : (
            tasks.map((task) => (
              <li
                key={task.id}
                className="flex items-start justify-between gap-2 py-1.5 px-2 rounded-md bg-[#161f33]/70 border border-[#1e2a42]/70"
              >
                <button
                  type="button"
                  onClick={() =>
                    setTasks((prev) =>
                      prev.map((t) => (t.id === task.id ? { ...t, done: !t.done } : t))
                    )
                  }
                  className="flex items-start gap-2 text-left flex-1 min-w-0"
                >
                  {task.done ? (
                    <CheckSquare className="w-3.5 h-3.5 text-[#22c55e] shrink-0 mt-0.5" />
                  ) : (
                    <Square className="w-3.5 h-3.5 text-[#647597] shrink-0 mt-0.5" />
                  )}
                  <span
                    className={`text-xs leading-snug break-words ${
                      task.done ? 'line-through text-[#647597]' : 'text-[#d7e0f5]'
                    }`}
                  >
                    {task.text}
                  </span>
                </button>
                <button
                  type="button"
                  aria-label="Delete task"
                  onClick={() => setTasks((prev) => prev.filter((t) => t.id !== task.id))}
                  className="text-[#647597] hover:text-[#dc2626] shrink-0"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </li>
            ))
          )}
        </ul>
      </div>

      {/* Study Resources */}
      <div className="pt-5 border-t border-[#1e2a42] space-y-2 mt-auto">
        <h3 className="text-xs font-semibold text-[#98a8c7]">Study Resources</h3>
        <div className="grid grid-cols-1 gap-1">
          {RESOURCES.map((res) => (
            <a
              key={res.url}
              href={res.url}
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs text-[#8d9ebd] hover:text-[#eef2ff] py-1 transition-colors truncate"
            >
              {res.label}
            </a>
          ))}
        </div>
      </div>

      {/* Account / Online History Sync */}
      {authReady && (
        <div className="pt-4 border-t border-[#1e2a42]">
          {user ? (
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[11px] font-medium text-[#eef2ff] truncate">
                  {user.displayName || 'Signed in'}
                </p>
                <p className="text-[11px] text-[#647597] truncate">{user.email}</p>
              </div>
              <button
                type="button"
                onClick={() => void handleSignOut()}
                disabled={authBusy}
                aria-label="Sign out"
                title="Sign out"
                className="p-2 rounded-md text-[#8d9ebd] hover:text-[#eef2ff] hover:bg-[#161f33] disabled:opacity-40 shrink-0 transition-colors"
              >
                <LogOut className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => void handleSignIn()}
              disabled={authBusy}
              className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-[#161f33] border border-[#2b3c5d] hover:border-[#3b7ef8] text-xs font-medium text-[#eef2ff] disabled:opacity-40 transition-colors"
            >
              <LogIn className="w-3.5 h-3.5 text-[#3b7ef8]" />
              <span>Sync History Online</span>
            </button>
          )}
        </div>
      )}
    </div>
  );

  return (
    <div className="min-h-screen bg-[#0a0e1a] text-[#eef2ff] flex flex-col">
      {/* Top Bar Contract: 3 zones (Brand · 5 concise nav links · 1 primary action) */}
      <header className="sticky top-0 z-40 h-16 bg-[#111827] border-b border-[#1e2a42]">
        <div className="max-w-[1440px] mx-auto h-full px-4 lg:px-6 flex items-center justify-between gap-8">
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              aria-label="Toggle navigation menu"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="lg:hidden p-2 -ml-2 rounded-md text-[#98a8c7] hover:text-[#eef2ff] hover:bg-[#161f33]"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
            <button
              type="button"
              onClick={() => navigateTo('dashboard')}
              className="font-display text-lg font-bold tracking-tight text-[#eef2ff] whitespace-nowrap shrink-0"
            >
              StudyMate AI
            </button>
          </div>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-[#8d9ebd]">
            {(
              [
                ['dashboard', 'Dashboard'],
                ['syllabus', 'Syllabus'],
                ['notes', 'Notes OCR'],
                ['schedule', 'Schedule'],
                ['explain', 'Tutor'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => navigateTo(id)}
                className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === id
                    ? 'text-[#eef2ff] border-[#3b7ef8]'
                    : 'border-transparent hover:text-[#eef2ff]'
                }`}
              >
                {label}
              </button>
            ))}
          </nav>

          <button
            type="button"
            onClick={() => setReminderDrawerOpen(true)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#161f33] border border-[#2b3c5d] hover:border-[#3b7ef8] text-xs font-medium text-[#eef2ff] transition-colors whitespace-nowrap shrink-0"
          >
            <Bell className={`w-3.5 h-3.5 ${overdueCount > 0 ? 'text-[#fca5a5]' : 'text-[#98a8c7]'}`} />
            <span>Reminders</span>
            {activeReminders.length > 0 && (
              <span className="font-mono text-[11px] tabular-nums text-[#60a5fa]">
                ({activeReminders.length})
              </span>
            )}
          </button>
        </div>
      </header>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="lg:hidden fixed inset-0 top-16 z-30 flex">
          <div className="w-72 max-w-[85vw] bg-[#111827] border-r border-[#1e2a42] p-5 overflow-y-auto">
            {sidebarContent}
          </div>
          <div
            className="flex-1 bg-black/60"
            onClick={() => setMobileMenuOpen(false)}
          />
        </div>
      )}

      {/* Main Layout */}
      <div className="max-w-[1440px] w-full mx-auto flex-1 flex">
        {/* Desktop Sidebar */}
        <aside className="hidden lg:block w-[252px] shrink-0 bg-[#111827]/70 border-r border-[#1e2a42] p-5 min-h-[calc(100vh-4rem)]">
          {sidebarContent}
        </aside>

        {/* Main Content Viewport */}
        <main className="flex-1 min-w-0 px-4 sm:px-6 lg:px-8 py-6 space-y-5">
          {/* In-app deadline reminder bar */}
          {visibleReminders.length > 0 && !bannerCollapsed && (
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl bg-[#161f33] border border-[#2b3c5d]">
              <div className="flex items-center gap-3 min-w-0">
                <Bell className={`w-4 h-4 shrink-0 ${overdueCount > 0 ? 'text-[#fca5a5]' : 'text-[#fbbf24]'}`} />
                <p className="text-sm text-[#e2e8f7] truncate">
                  <span className="font-medium">
                    {overdueCount > 0
                      ? `${overdueCount} overdue deadline${overdueCount > 1 ? 's' : ''}`
                      : `${visibleReminders.length} upcoming deadline${visibleReminders.length > 1 ? 's' : ''}`}
                  </span>
                  <span className="text-[#8d9ebd]">
                    {' · '}
                    {visibleReminders[0].title} ({formatDueLabel(daysUntilLocal(visibleReminders[0].dueDate))})
                  </span>
                </p>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <button
                  type="button"
                  onClick={() => navigateTo('deadlines')}
                  className="text-xs font-medium text-[#60a5fa] hover:text-[#93c5fd] whitespace-nowrap shrink-0"
                >
                  View Deadlines
                </button>
                <button
                  type="button"
                  onClick={() => setBannerCollapsed(true)}
                  className="text-xs text-[#647597] hover:text-[#eef2ff] whitespace-nowrap shrink-0"
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}

          {/* Storage warning (if large PDF exceeds localStorage quota) */}
          {storageWarning && (
            <div className="px-4 py-2.5 rounded-lg bg-[#d97706]/10 border border-[#d97706]/30 text-xs text-[#fcd34d]">
              {storageWarning}
            </div>
          )}

          {/* Transient notice for History save / resume actions */}
          {historyNotice && (
            <div className="flex items-center justify-between gap-3 px-4 py-2.5 rounded-lg bg-[#161f33] border border-[#2b3c5d] text-xs text-[#c7d5f0]">
              <span>{historyNotice}</span>
              <button
                type="button"
                onClick={() => navigateTo('history')}
                className="text-[#60a5fa] hover:text-[#93c5fd] font-medium whitespace-nowrap shrink-0"
              >
                Open History
              </button>
            </div>
          )}

          {/* Daily insight strip */}
          {quote && activeTab === 'dashboard' && (
            <p className="text-xs text-[#7e91b5] leading-relaxed">
              &ldquo;{quote.quote}&rdquo; — {quote.author}
            </p>
          )}

          {/* Workspace Panel */}
          <div className="bg-[#111827] border border-[#1e2a42] rounded-2xl p-5 sm:p-6">
            {activeTab === 'dashboard' && (
              <DashboardView
                progress={progress}
                syllabus={syllabus}
                tasks={tasks}
                deadlines={deadlines}
                recommendation={recommendation}
                onSaveRecommendation={setRecommendation}
                onNavigate={navigateTo}
                onStudyTopic={handleStudyTopic}
              />
            )}

            {activeTab === 'explain' && (
              <ChatPanel
                title="AI Tutor"
                subtitle="Ask for clear concept explanations, analogies, real-world examples, or quick understanding checks."
                placeholder="Ask a question or enter a topic to learn..."
                messages={chats.explain}
                isLoading={Boolean(chatLoading.explain)}
                error={chatErrors.explain}
                onSend={(text) => void handleSendChat('explain', text)}
                onClear={() => handleClearChat('explain')}
                onArchive={() => void archiveSectionChat('explain', 'manual')}
                archiveHint={
                  chats.explain.length > 0
                    ? formatTimeRemaining(sessionMeta.explain.startedAtMs)
                    : undefined
                }
                suggestions={[
                  { label: 'Photosynthesis simply', prompt: 'Explain photosynthesis simply with a real-world analogy.' },
                  { label: 'Bayes theorem', prompt: 'What is Bayes theorem and when is it used?' },
                  { label: 'Recursion', prompt: 'Explain recursion with a simple coding example.' },
                  { label: 'Modular exponentiation', prompt: 'What is modular exponentiation and why is it fast?' },
                ]}
                followups={[
                  { label: 'Simplify this', prompt: 'Explain that in simpler terms.' },
                  { label: 'Real-world example', prompt: 'Give me another concrete real-world example.' },
                  { label: 'More depth', prompt: 'Go deeper and explain the technical details.' },
                  { label: 'Test me', prompt: 'Ask me one question to test my understanding.' },
                ]}
              />
            )}

            {activeTab === 'quiz' && (
              <QuizView
                key={quizSeedTopic}
                initialTopic={quizSeedTopic}
                messages={chats.quiz}
                isChatLoading={Boolean(chatLoading.quiz)}
                chatError={chatErrors.quiz ?? null}
                onSendChat={(text) => void handleSendChat('quiz', text)}
                onClearChat={() => handleClearChat('quiz')}
                onArchiveChat={() => void archiveSectionChat('quiz', 'manual')}
                chatArchiveHint={
                  chats.quiz.length > 0
                    ? formatTimeRemaining(sessionMeta.quiz.startedAtMs)
                    : undefined
                }
                onRecordAttempt={handleRecordQuiz}
                quizHistory={progress.quizHistory}
                syllabus={syllabus}
              />
            )}

            {activeTab === 'notes' && (
              <NotesOcrView
                notes={notes}
                onAddNote={handleAddNote}
                onDeleteNote={(id) => setNotes((prev) => prev.filter((n) => n.id !== id))}
                messages={chats.summarize}
                isChatLoading={Boolean(chatLoading.summarize)}
                chatError={chatErrors.summarize ?? null}
                onSendChat={(text) => void handleSendChat('summarize', text)}
                onClearChat={() => handleClearChat('summarize')}
                onArchiveChat={() => void archiveSectionChat('summarize', 'manual')}
                chatArchiveHint={
                  chats.summarize.length > 0
                    ? formatTimeRemaining(sessionMeta.summarize.startedAtMs)
                    : undefined
                }
              />
            )}

            {activeTab === 'syllabus' && (
              <SyllabusView
                syllabus={syllabus}
                onSaveSyllabus={setSyllabus}
                onToggleTopic={handleToggleSyllabusTopic}
                onQuizTopic={handleQuizTopic}
                onExplainTopic={handleStudyTopic}
                messages={chats.syllabus}
                isChatLoading={Boolean(chatLoading.syllabus)}
                chatError={chatErrors.syllabus ?? null}
                onSendChat={(text) => void handleSendChat('syllabus', text)}
                onClearChat={() => handleClearChat('syllabus')}
                onArchiveChat={() => void archiveSectionChat('syllabus', 'manual')}
                chatArchiveHint={
                  chats.syllabus.length > 0
                    ? formatTimeRemaining(sessionMeta.syllabus.startedAtMs)
                    : undefined
                }
              />
            )}

            {activeTab === 'schedule' && (
              <ScheduleView
                schedule={schedule}
                onSaveSchedule={setSchedule}
                onToggleBlock={handleToggleScheduleBlock}
                onAddTask={addTask}
                syllabus={syllabus}
                tasks={tasks}
                deadlines={deadlines}
                messages={chats.planner}
                isChatLoading={Boolean(chatLoading.planner)}
                chatError={chatErrors.planner ?? null}
                onSendChat={(text) => void handleSendChat('planner', text)}
                onClearChat={() => handleClearChat('planner')}
                onArchiveChat={() => void archiveSectionChat('planner', 'manual')}
                chatArchiveHint={
                  chats.planner.length > 0
                    ? formatTimeRemaining(sessionMeta.planner.startedAtMs)
                    : undefined
                }
              />
            )}

            {activeTab === 'deadlines' && (
              <DeadlinesView
                deadlines={deadlines}
                onAddDeadline={(item) => setDeadlines((prev) => [...prev, item])}
                onToggleDone={(id) =>
                  setDeadlines((prev) =>
                    prev.map((d) => (d.id === id ? { ...d, done: !d.done } : d))
                  )
                }
                onDeleteDeadline={(id) => setDeadlines((prev) => prev.filter((d) => d.id !== id))}
                reminderSettings={reminderSettings}
                onChangeLeadDays={(leadDays) =>
                  setReminderSettings((prev) => ({ ...prev, leadDays }))
                }
                onResetDismissedToday={() =>
                  setReminderSettings((prev) => ({
                    ...prev,
                    dismissedIdsByDate: {},
                  }))
                }
              />
            )}

            {activeTab === 'career' && (
              <ChatPanel
                title="Career Mentor"
                subtitle="Explore career paths, skill roadmaps, beginner projects, and honest comparisons."
                placeholder="Share your interests, strengths, or career questions..."
                messages={chats.career}
                isLoading={Boolean(chatLoading.career)}
                error={chatErrors.career}
                onSend={(text) => void handleSendChat('career', text)}
                onClear={() => handleClearChat('career')}
                onArchive={() => void archiveSectionChat('career', 'manual')}
                archiveHint={
                  chats.career.length > 0
                    ? formatTimeRemaining(sessionMeta.career.startedAtMs)
                    : undefined
                }
                suggestions={[
                  { label: 'Coding + Biology', prompt: 'I enjoy coding, math, and biology — what careers suit me?' },
                  { label: 'Data Science path', prompt: 'What core skills and projects do I need to become a data scientist?' },
                  { label: 'SWE vs PM', prompt: 'Compare software engineering and product management honestly.' },
                  { label: 'Cloud Engineering', prompt: 'Give me a beginner roadmap to learn AWS and cloud engineering.' },
                ]}
                followups={[
                  { label: 'Beginner projects', prompt: 'Suggest 3 portfolio-ready beginner projects.' },
                  { label: '3-month roadmap', prompt: 'Give me a practical 3-month learning roadmap.' },
                  { label: 'Free courses', prompt: 'Recommend free courses and official documentation to start.' },
                ]}
              />
            )}

            {activeTab === 'history' && (
              <HistoryView
                user={user}
                authReady={authReady}
                authBusy={authBusy}
                sessions={allHistorySessions}
                isLoading={historyLoading}
                error={historyError}
                onSignIn={() => void handleSignIn()}
                onSignOut={() => void handleSignOut()}
                onRefresh={() => void refreshCloudHistory(user)}
                onLoadMessages={handleLoadHistoryMessages}
                onArchiveSession={handleArchiveHistorySession}
                onDeleteSession={handleDeleteHistorySession}
                onResumeSession={handleResumeHistorySession}
              />
            )}

            {activeTab === 'brainbreak' && <BrainBreakView />}

            {activeTab === 'aws' && <AwsChallengeView />}
          </div>
        </main>
      </div>

      {/* In-App Reminder Slide-over Drawer (only opens on user click) */}
      {reminderDrawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div
            className="flex-1 bg-black/60"
            onClick={() => setReminderDrawerOpen(false)}
          />
          <div className="w-full max-w-sm bg-[#111827] border-l border-[#1e2a42] p-5 flex flex-col h-full">
            <div className="flex items-center justify-between pb-4 border-b border-[#1e2a42]">
              <div>
                <h3 className="font-display text-lg font-semibold text-[#eef2ff]">
                  In-App Reminders
                </h3>
                <p className="text-xs text-[#8d9ebd]">
                  Showing deadlines due within {reminderSettings.leadDays} day(s) or overdue
                </p>
              </div>
              <button
                type="button"
                aria-label="Close reminders"
                onClick={() => setReminderDrawerOpen(false)}
                className="p-1.5 rounded-md text-[#8d9ebd] hover:text-[#eef2ff] hover:bg-[#161f33]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto py-4 space-y-3">
              {activeReminders.length === 0 ? (
                <p className="text-sm text-[#8d9ebd] py-8 text-center">
                  You have no urgent deadlines right now.
                </p>
              ) : (
                activeReminders.map((item) => {
                  const daysLeft = daysUntilLocal(item.dueDate);
                  const isOverdue = daysLeft < 0;
                  const snoozed = dismissedToday.includes(item.id);
                  return (
                    <div
                      key={item.id}
                      className="p-4 rounded-xl bg-[#161f33] border border-[#1e2a42] space-y-2.5"
                    >
                      <div>
                        <p className="text-sm font-medium text-[#eef2ff]">{item.title}</p>
                        <p className="text-xs font-mono mt-0.5 tabular-nums">
                          <span className={isOverdue ? 'text-[#fca5a5]' : 'text-[#fbbf24]'}>
                            {formatDueLabel(daysLeft)}
                          </span>
                          <span className="text-[#647597]"> · {item.type} · {item.dueDate}</span>
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setDeadlines((prev) =>
                              prev.map((d) => (d.id === item.id ? { ...d, done: true } : d))
                            );
                          }}
                          className="px-2.5 py-1 text-xs font-medium rounded-md bg-[#3b7ef8] hover:bg-[#2d6fe0] text-white transition-colors"
                        >
                          Mark Done
                        </button>
                        {!snoozed ? (
                          <button
                            type="button"
                            onClick={() => dismissReminderToday(item.id)}
                            className="px-2.5 py-1 text-xs font-medium rounded-md border border-[#2b3c5d] text-[#98a8c7] hover:text-[#eef2ff] transition-colors"
                          >
                            Snooze Today
                          </button>
                        ) : (
                          <span className="text-xs text-[#647597]">Snoozed today</span>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div className="pt-4 border-t border-[#1e2a42] flex items-center justify-between gap-3">
              <select
                value={reminderSettings.leadDays}
                onChange={(e) =>
                  setReminderSettings((prev) => ({
                    ...prev,
                    leadDays: Number(e.target.value) as 1 | 3 | 7,
                  }))
                }
                className="h-9 bg-[#0e1526] border border-[#1e2a42] rounded-md px-2.5 text-xs text-[#eef2ff]"
              >
                <option value={1}>Lead: 1 day</option>
                <option value={3}>Lead: 3 days</option>
                <option value={7}>Lead: 7 days</option>
              </select>
              <button
                type="button"
                onClick={() => {
                  setReminderDrawerOpen(false);
                  navigateTo('deadlines');
                }}
                className="text-xs font-medium text-[#60a5fa] hover:text-[#93c5fd]"
              >
                Manage All Deadlines
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
