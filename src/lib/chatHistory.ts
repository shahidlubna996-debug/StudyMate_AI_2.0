import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import type { ChatMessage, ChatSection, ChatSessionRecord, TabId } from '../types';
import { OperationType, db, handleFirestoreError } from './firebase';

export const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;

export const SECTION_META: Record<
  ChatSection,
  { label: string; targetTab: Exclude<TabId, 'history' | 'dashboard' | 'deadlines' | 'brainbreak' | 'aws'> }
> = {
  explain: { label: 'AI Tutor', targetTab: 'explain' },
  quiz: { label: 'Quiz & Scores', targetTab: 'quiz' },
  summarize: { label: 'Notes & OCR', targetTab: 'notes' },
  career: { label: 'Career Mentor', targetTab: 'career' },
  planner: { label: 'Study Schedule', targetTab: 'schedule' },
  syllabus: { label: 'Syllabus PDF', targetTab: 'syllabus' },
};

const SAFE_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

export function makeSafeId(prefix = 'id'): string {
  const rand = Math.random().toString(36).slice(2, 10);
  const cleanPrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 16) || 'id';
  return `${cleanPrefix}-${Date.now()}-${rand}`;
}

export function isValidFirestoreId(id: string): boolean {
  return SAFE_ID_REGEX.test(id);
}

export function sanitizeTitle(raw: string): string {
  const singleLine = raw.replace(/\s+/g, ' ').trim();
  const clipped = singleLine.slice(0, 116);
  return clipped || 'Study Session';
}

export function sanitizePreview(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim().slice(0, 236);
}

export function sanitizeContent(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '(empty message)';
  return trimmed.slice(0, 15950);
}

function toMillis(value: unknown, fallback = Date.now()): number {
  if (value instanceof Timestamp) return value.toMillis();
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    if (!Number.isNaN(parsed)) return parsed;
  }
  return fallback;
}

export function isSessionExpired(startedAtMs: number, nowMs = Date.now()): boolean {
  return startedAtMs > 0 && nowMs - startedAtMs >= TWENTY_FOUR_HOURS_MS;
}

export function formatTimeRemaining(startedAtMs: number, nowMs = Date.now()): string {
  const remainingMs = TWENTY_FOUR_HOURS_MS - (nowMs - startedAtMs);
  if (remainingMs <= 0) return 'Moving to history';
  const totalMinutes = Math.ceil(remainingMs / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours >= 1) return `Archives in ${hours}h ${minutes}m`;
  return `Archives in ${minutes}m`;
}

function sessionsPath(uid: string): string {
  return `users/${uid}/chatSessions`;
}

function messagesPath(uid: string, sessionId: string): string {
  return `users/${uid}/chatSessions/${sessionId}/messages`;
}

export async function listUserChatSessions(uid: string): Promise<ChatSessionRecord[]> {
  if (!isValidFirestoreId(uid)) return [];
  const path = sessionsPath(uid);
  try {
    // Bounded query scoped to owner; sort client-side to avoid composite index requirements
    const q = query(
      collection(db, path),
      where('userId', '==', uid),
      limit(100)
    );
    const snap = await getDocs(q);
    const now = Date.now();
    const records: ChatSessionRecord[] = snap.docs.map((d) => {
      const data = d.data();
      const startedAtMs = toMillis(data.startedAt, now);
      const lastMessageAtMs = toMillis(data.lastMessageAt, startedAtMs);
      const rawStatus = data.status === 'archived' ? 'archived' : 'active';
      const section = (
        data.section in SECTION_META ? data.section : 'explain'
      ) as ChatSection;
      return {
        id: d.id,
        section,
        title: typeof data.title === 'string' && data.title.trim() ? data.title : 'Study Session',
        preview: typeof data.preview === 'string' ? data.preview : '',
        status: rawStatus,
        messageCount: typeof data.messageCount === 'number' ? data.messageCount : 0,
        startedAtMs,
        lastMessageAtMs,
        source: 'cloud',
      };
    });
    return records.sort((a, b) => b.lastMessageAtMs - a.lastMessageAtMs);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function getSessionMessages(
  uid: string,
  sessionId: string
): Promise<ChatMessage[]> {
  if (!isValidFirestoreId(uid) || !isValidFirestoreId(sessionId)) return [];
  const path = messagesPath(uid, sessionId);
  try {
    const q = query(
      collection(db, path),
      where('userId', '==', uid),
      limit(150)
    );
    const snap = await getDocs(q);
    const items = snap.docs.map((d) => {
      const data = d.data();
      const ms = toMillis(data.createdAt, 0);
      return {
        ms,
        message: {
          id: d.id,
          role: (data.role === 'assistant' ? 'assistant' : 'user') as 'user' | 'assistant',
          content: typeof data.content === 'string' ? data.content : '',
          createdAt: ms > 0 ? new Date(ms).toISOString() : new Date().toISOString(),
        },
      };
    });
    items.sort((a, b) => a.ms - b.ms);
    return items.map((i) => i.message);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createCloudSession(
  uid: string,
  sessionId: string,
  section: ChatSection,
  title: string
): Promise<void> {
  if (!isValidFirestoreId(uid) || !isValidFirestoreId(sessionId)) return;
  const path = `${sessionsPath(uid)}/${sessionId}`;
  try {
    await setDoc(doc(db, sessionsPath(uid), sessionId), {
      userId: uid,
      section,
      title: sanitizeTitle(title),
      preview: '',
      status: 'active',
      messageCount: 0,
      startedAt: serverTimestamp(),
      lastMessageAt: serverTimestamp(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function appendCloudMessage(
  uid: string,
  sessionId: string,
  messageId: string,
  role: 'user' | 'assistant',
  content: string,
  nextMessageCount: number,
  optionalTitle?: string
): Promise<void> {
  if (
    !isValidFirestoreId(uid) ||
    !isValidFirestoreId(sessionId) ||
    !isValidFirestoreId(messageId)
  ) {
    return;
  }

  const msgColPath = messagesPath(uid, sessionId);
  const safeContent = sanitizeContent(content);

  try {
    await setDoc(doc(db, msgColPath, messageId), {
      userId: uid,
      sessionId,
      role,
      content: safeContent,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `${msgColPath}/${messageId}`);
  }

  const sessionDocPath = `${sessionsPath(uid)}/${sessionId}`;
  try {
    const updatePayload: Record<string, unknown> = {
      preview: sanitizePreview(safeContent),
      messageCount: Math.max(0, Math.min(500, Math.floor(nextMessageCount))),
      lastMessageAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (optionalTitle) {
      updatePayload.title = sanitizeTitle(optionalTitle);
    }
    await updateDoc(doc(db, sessionsPath(uid), sessionId), updatePayload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, sessionDocPath);
  }
}

export async function archiveCloudSession(uid: string, sessionId: string): Promise<void> {
  if (!isValidFirestoreId(uid) || !isValidFirestoreId(sessionId)) return;
  const path = `${sessionsPath(uid)}/${sessionId}`;
  try {
    await updateDoc(doc(db, sessionsPath(uid), sessionId), {
      status: 'archived',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteCloudSession(uid: string, sessionId: string): Promise<void> {
  if (!isValidFirestoreId(uid) || !isValidFirestoreId(sessionId)) return;
  const msgPath = messagesPath(uid, sessionId);
  try {
    // Delete child messages in bounded batches before deleting the parent doc
    // (parentSessionOwnedBy checks parent existence during message deletes).
    const q = query(collection(db, msgPath), where('userId', '==', uid), limit(200));
    const snap = await getDocs(q);
    if (!snap.empty) {
      const batch = writeBatch(db);
      snap.docs.forEach((msgDoc) => batch.delete(msgDoc.ref));
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, msgPath);
  }

  const sessionDocPath = `${sessionsPath(uid)}/${sessionId}`;
  try {
    await deleteDoc(doc(db, sessionsPath(uid), sessionId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, sessionDocPath);
  }
}

export function isCloudQuotaError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error);
  return /resource-exhausted|quota/i.test(msg);
}

/**
 * Deletes the oldest archived cloud chat session (FIFO by lastMessageAtMs)
 * to free Firestore quota when a write encounters resource-exhausted.
 * Returns the deleted session ID, or null if no archived session exists.
 */
export async function evictOldestArchivedCloudSession(
  uid: string,
  excludeSessionId?: string
): Promise<string | null> {
  if (!isValidFirestoreId(uid)) return null;
  const sessions = await listUserChatSessions(uid);
  const archived = sessions
    .filter((s) => s.status === 'archived' && s.id !== excludeSessionId)
    .sort((a, b) => a.lastMessageAtMs - b.lastMessageAtMs);
  if (archived.length === 0) return null;
  const oldest = archived[0];
  await deleteCloudSession(uid, oldest.id);
  return oldest.id;
}
