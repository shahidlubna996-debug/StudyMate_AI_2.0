export interface StorageSaveResult {
  saved: boolean;
  evictedKeys: string[];
  evictedCount: number;
}

export const FIFO_STORAGE_KEYS = {
  localHistory: 'studymate-v3-local-history',
  notes: 'studymate-v3-notes',
  progress: 'studymate-v3-progress',
  deadlines: 'studymate-v3-deadlines',
};

export function loadFromStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function isQuotaError(err: unknown): boolean {
  if (!err) return false;
  if (err instanceof DOMException) {
    return (
      err.name === 'QuotaExceededError' ||
      err.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
      err.code === 22 ||
      err.code === 1014
    );
  }
  const msg = err instanceof Error ? err.message : String(err);
  return /quota|storage.*full/i.test(msg);
}

function trySetItem(key: string, serialized: string): boolean {
  try {
    localStorage.setItem(key, serialized);
    return true;
  } catch {
    return false;
  }
}

function timestampOf(item: unknown): number {
  if (!item || typeof item !== 'object') return 0;
  const rec = item as Record<string, unknown>;
  if (typeof rec.lastMessageAtMs === 'number') return rec.lastMessageAtMs;
  if (typeof rec.createdAt === 'string') {
    const parsed = Date.parse(rec.createdAt);
    if (!Number.isNaN(parsed)) return parsed;
  }
  if (typeof rec.dueDate === 'string') {
    const parsed = Date.parse(rec.dueDate);
    if (!Number.isNaN(parsed)) return parsed;
  }
  return 0;
}

/**
 * Attempts to free browser localStorage in FIFO (oldest-first) order:
 * 1. Oldest archived offline chats (localHistory)
 * 2. Oldest note image thumbnails (keeps text/summaries/flashcards intact)
 * 3. Oldest note records
 * 4. Oldest completed quiz history entries
 * 5. Oldest completed deadlines
 */
function evictOneOldestEntry(skipKey?: string): string | null {
  // 1. Oldest localHistory session
  if (skipKey !== FIFO_STORAGE_KEYS.localHistory) {
    try {
      const raw = localStorage.getItem(FIFO_STORAGE_KEYS.localHistory);
      if (raw) {
        const list = JSON.parse(raw) as Array<Record<string, unknown>>;
        if (Array.isArray(list) && list.length > 0) {
          let oldestIdx = 0;
          let oldestTs = timestampOf(list[0]);
          for (let i = 1; i < list.length; i++) {
            const ts = timestampOf(list[i]);
            if (ts < oldestTs) {
              oldestTs = ts;
              oldestIdx = i;
            }
          }
          list.splice(oldestIdx, 1);
          localStorage.setItem(FIFO_STORAGE_KEYS.localHistory, JSON.stringify(list));
          return FIFO_STORAGE_KEYS.localHistory;
        }
      }
    } catch {
      // continue to next bucket
    }
  }

  // 2. Oldest note imagePreview thumbnail
  if (skipKey !== FIFO_STORAGE_KEYS.notes) {
    try {
      const raw = localStorage.getItem(FIFO_STORAGE_KEYS.notes);
      if (raw) {
        const list = JSON.parse(raw) as Array<Record<string, unknown>>;
        if (Array.isArray(list) && list.length > 0) {
          let oldestPreviewIdx = -1;
          let oldestTs = Infinity;
          for (let i = 0; i < list.length; i++) {
            if (list[i]?.imagePreview) {
              const ts = timestampOf(list[i]);
              if (ts < oldestTs) {
                oldestTs = ts;
                oldestPreviewIdx = i;
              }
            }
          }
          if (oldestPreviewIdx >= 0) {
            delete list[oldestPreviewIdx].imagePreview;
            localStorage.setItem(FIFO_STORAGE_KEYS.notes, JSON.stringify(list));
            return `${FIFO_STORAGE_KEYS.notes}:preview`;
          }
        }
      }
    } catch {
      // continue
    }
  }

  // 3. Oldest note record
  if (skipKey !== FIFO_STORAGE_KEYS.notes) {
    try {
      const raw = localStorage.getItem(FIFO_STORAGE_KEYS.notes);
      if (raw) {
        const list = JSON.parse(raw) as Array<Record<string, unknown>>;
        if (Array.isArray(list) && list.length > 0) {
          let oldestIdx = 0;
          let oldestTs = timestampOf(list[0]);
          for (let i = 1; i < list.length; i++) {
            const ts = timestampOf(list[i]);
            if (ts < oldestTs) {
              oldestTs = ts;
              oldestIdx = i;
            }
          }
          list.splice(oldestIdx, 1);
          localStorage.setItem(FIFO_STORAGE_KEYS.notes, JSON.stringify(list));
          return FIFO_STORAGE_KEYS.notes;
        }
      }
    } catch {
      // continue
    }
  }

  // 4. Oldest quiz attempt
  if (skipKey !== FIFO_STORAGE_KEYS.progress) {
    try {
      const raw = localStorage.getItem(FIFO_STORAGE_KEYS.progress);
      if (raw) {
        const prog = JSON.parse(raw) as { quizHistory?: Array<Record<string, unknown>> };
        if (Array.isArray(prog.quizHistory) && prog.quizHistory.length > 1) {
          prog.quizHistory.shift();
          localStorage.setItem(FIFO_STORAGE_KEYS.progress, JSON.stringify(prog));
          return `${FIFO_STORAGE_KEYS.progress}:quizHistory`;
        }
      }
    } catch {
      // continue
    }
  }

  // 5. Oldest completed deadline
  if (skipKey !== FIFO_STORAGE_KEYS.deadlines) {
    try {
      const raw = localStorage.getItem(FIFO_STORAGE_KEYS.deadlines);
      if (raw) {
        const list = JSON.parse(raw) as Array<Record<string, unknown>>;
        if (Array.isArray(list)) {
          const doneIdx = list.findIndex((d) => Boolean(d?.done));
          if (doneIdx >= 0) {
            list.splice(doneIdx, 1);
            localStorage.setItem(FIFO_STORAGE_KEYS.deadlines, JSON.stringify(list));
            return FIFO_STORAGE_KEYS.deadlines;
          }
        }
      }
    } catch {
      // continue
    }
  }

  return null;
}

export function saveToStorage<T>(key: string, value: T): boolean {
  return saveToStorageWithFifo(key, value).saved;
}

export function saveToStorageWithFifo<T>(key: string, value: T): StorageSaveResult {
  let serialized: string;
  try {
    serialized = JSON.stringify(value);
  } catch {
    return { saved: false, evictedKeys: [], evictedCount: 0 };
  }

  if (trySetItem(key, serialized)) {
    return { saved: true, evictedKeys: [], evictedCount: 0 };
  }

  const evictedKeys: string[] = [];
  const maxAttempts = 40;
  for (let i = 0; i < maxAttempts; i++) {
    const evicted = evictOneOldestEntry(key);
    if (!evicted) break;
    evictedKeys.push(evicted);
    if (trySetItem(key, serialized)) {
      return { saved: true, evictedKeys, evictedCount: evictedKeys.length };
    }
  }

  return { saved: false, evictedKeys, evictedCount: evictedKeys.length };
}

/**
 * Keeps an array within `maxItems` by removing the oldest entries first (FIFO).
 */
export function capArrayFifo<T>(
  items: T[],
  maxItems: number,
  getAgeMs: (item: T) => number
): { items: T[]; removed: number } {
  if (items.length <= maxItems) return { items, removed: 0 };
  const indexed = items.map((item, idx) => ({ item, idx, age: getAgeMs(item) }));
  indexed.sort((a, b) => a.age - b.age); // oldest first
  const dropCount = items.length - maxItems;
  const dropSet = new Set(indexed.slice(0, dropCount).map((e) => e.idx));
  return {
    items: items.filter((_, idx) => !dropSet.has(idx)),
    removed: dropCount,
  };
}

export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIndex = result.indexOf(',');
      resolve(commaIndex >= 0 ? result.slice(commaIndex + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to read the selected file.'));
    reader.readAsDataURL(file);
  });
}

export function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(new Error('Failed to preview the selected image.'));
    reader.readAsDataURL(file);
  });
}

function loadImageFromFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not decode image file.'));
    };
    img.src = url;
  });
}

function renderResizedDataUrl(
  img: HTMLImageElement,
  maxDimension: number,
  quality: number
): string {
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;
  const scale = Math.min(1, maxDimension / Math.max(srcW, srcH, 1));
  const width = Math.max(1, Math.round(srcW * scale));
  const height = Math.max(1, Math.round(srcH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas context unavailable.');
  }
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);
  const dataUrl = canvas.toDataURL('image/jpeg', quality);
  // Release canvas backing store immediately
  canvas.width = 0;
  canvas.height = 0;
  return dataUrl;
}

export interface CompressedImageResult {
  ocrBase64: string;
  ocrMimeType: string;
  thumbnailDataUrl: string;
}

/**
 * Compresses note images before OCR (keeps sharp 1600px max for text accuracy,
 * stays well under 6 MB AWS Lambda payload limits) and builds a tiny 320px thumbnail
 * so browser memory and localStorage stay lightweight.
 */
export async function compressImageForOcr(file: File): Promise<CompressedImageResult> {
  try {
    const img = await loadImageFromFile(file);
    const ocrDataUrl = renderResizedDataUrl(img, 1600, 0.82);
    const thumbnailDataUrl = renderResizedDataUrl(img, 320, 0.65);
    const commaIdx = ocrDataUrl.indexOf(',');
    return {
      ocrBase64: commaIdx >= 0 ? ocrDataUrl.slice(commaIdx + 1) : ocrDataUrl,
      ocrMimeType: 'image/jpeg',
      thumbnailDataUrl,
    };
  } catch {
    const fallbackBase64 = await fileToBase64(file);
    const fallbackUrl = await fileToDataUrl(file);
    return {
      ocrBase64: fallbackBase64,
      ocrMimeType: file.type || 'image/jpeg',
      thumbnailDataUrl: fallbackUrl.length <= 200_000 ? fallbackUrl : '',
    };
  }
}

export function makeId(prefix = 'id'): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}
