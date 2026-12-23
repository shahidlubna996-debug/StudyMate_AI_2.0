import type {
  AIRecommendation,
  ChatMessage,
  ChatSection,
  DeadlineItem,
  GeneratedQuiz,
  PlannerTask,
  StudySchedule,
  SyllabusData,
} from '../types';

const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');

function apiUrl(path: string): string {
  return `${API_BASE}${path}`;
}

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const response = await fetch(apiUrl(url), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = (await response.json().catch(() => ({}))) as { error?: string } & T;
  if (!response.ok) {
    if (response.status === 502 || response.status === 504) {
      throw new Error('The AI service timed out. Please try your question again.');
    }
    throw new Error(data?.error || `Request failed (${response.status}).`);
  }
  return data;
}

function buildChatPayload(params: {
  section: ChatSection;
  message: string;
  history: ChatMessage[];
  syllabus?: SyllabusData | null;
  tasks?: PlannerTask[];
  deadlines?: DeadlineItem[];
}) {
  const needsSyllabus = params.section === 'syllabus' && params.syllabus;
  const needsPlanner = params.section === 'planner';
  const syllabusTopics = needsSyllabus
    ? params.syllabus!.units.flatMap((u) => u.topics.map((t) => t.title))
    : [];
  return {
    section: params.section,
    message: params.message,
    history: params.history
      .slice(-10)
      .map((m) => ({ role: m.role, content: m.content })),
    syllabus: needsSyllabus
      ? {
          name: params.syllabus!.fileName,
          text: params.syllabus!.extractedText.slice(0, 12000),
          topics: syllabusTopics,
        }
      : undefined,
    planner: needsPlanner
      ? {
          tasks: params.tasks?.map((t) => ({ text: t.text, done: t.done })),
          deadlines: params.deadlines?.map((d) => ({
            title: d.title,
            type: d.type,
            dueDate: d.dueDate,
            done: d.done,
          })),
        }
      : undefined,
  };
}

export async function sendChatMessage(params: {
  section: ChatSection;
  message: string;
  history: ChatMessage[];
  syllabus?: SyllabusData | null;
  tasks?: PlannerTask[];
  deadlines?: DeadlineItem[];
}): Promise<string> {
  const data = await postJson<{ reply: string }>('/api/chat', buildChatPayload(params));
  return data.reply;
}

export async function streamChatMessage(
  params: {
    section: ChatSection;
    message: string;
    history: ChatMessage[];
    syllabus?: SyllabusData | null;
    tasks?: PlannerTask[];
    deadlines?: DeadlineItem[];
  },
  onDelta: (fullTextSoFar: string) => void
): Promise<string> {
  if (API_BASE) {
    // External serverless backend (e.g. AWS Lambda HTTP API) uses single-turn JSON
    const reply = await sendChatMessage(params);
    onDelta(reply);
    return reply;
  }

  const response = await fetch(apiUrl('/api/chat/stream'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(buildChatPayload(params)),
  });

  const contentType = response.headers.get('content-type') || '';
  if (!response.ok || !response.body || !contentType.includes('text/event-stream')) {
    const reply = await sendChatMessage(params);
    onDelta(reply);
    return reply;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let fullText = '';

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      let sepIndex = buffer.indexOf('\n\n');
      while (sepIndex !== -1) {
        const rawChunk = buffer.slice(0, sepIndex).trim();
        buffer = buffer.slice(sepIndex + 2);
        sepIndex = buffer.indexOf('\n\n');

        if (!rawChunk.startsWith('data:')) continue;
        const jsonText = rawChunk.slice(5).trim();
        if (!jsonText) continue;
        const event = JSON.parse(jsonText) as {
          type: 'delta' | 'done' | 'error';
          text?: string;
          error?: string;
        };
        if (event.type === 'delta' && event.text) {
          fullText += event.text;
          onDelta(fullText);
        } else if (event.type === 'error') {
          throw new Error(event.error || 'AI service error.');
        }
      }
    }
  } finally {
    reader.releaseLock();
  }

  const finalText = fullText.trim();
  if (!finalText) {
    throw new Error('Received an empty response from the AI service.');
  }
  return finalText;
}

export interface RawSyllabusResponse {
  courseTitle: string;
  overview: string;
  extractedText: string;
  units: Array<{
    name: string;
    difficulty: 'Foundational' | 'Intermediate' | 'Advanced';
    priority: 'High' | 'Medium' | 'Low';
    estimatedHours: number;
    topics: Array<{ title: string; summary: string }>;
  }>;
}

export async function extractSyllabus(params: {
  fileName?: string;
  mimeType?: string;
  base64Data?: string;
  rawText?: string;
}): Promise<RawSyllabusResponse> {
  return postJson<RawSyllabusResponse>('/api/syllabus/extract', params);
}

export interface OcrResponse {
  detectedType: 'handwritten' | 'printed' | 'mixed' | 'diagram';
  extractedText: string;
  summary: string;
  keyPoints: string[];
  flashcards: Array<{ question: string; answer: string }>;
}

export async function runNoteOcr(params: {
  fileName: string;
  mimeType: string;
  base64Data: string;
}): Promise<OcrResponse> {
  return postJson<OcrResponse>('/api/notes/ocr', params);
}

export interface AnalyzeNotesResponse {
  summary: string;
  keyPoints: string[];
  flashcards: Array<{ question: string; answer: string }>;
}

export async function analyzeNotesText(text: string): Promise<AnalyzeNotesResponse> {
  return postJson<AnalyzeNotesResponse>('/api/notes/analyze', { text });
}

export async function generateInteractiveQuiz(params: {
  topic: string;
  difficulty: 'Easy' | 'Intermediate' | 'Hard';
  questionCount: number;
  sourceText?: string;
}): Promise<GeneratedQuiz> {
  return postJson<GeneratedQuiz>('/api/quiz/generate', params);
}

export async function generateStudySchedule(params: {
  goal: string;
  startDate: string;
  daysCount: number;
  hoursPerDay: number;
  sessionMinutes: number;
  focusWindow: string;
  syllabusTopics: string[];
  pendingTasks: string[];
  deadlines: Array<{ title: string; type: string; dueDate: string; done: boolean }>;
}): Promise<Omit<StudySchedule, 'createdAt'>> {
  return postJson<Omit<StudySchedule, 'createdAt'>>('/api/schedule/generate', params);
}

export async function generateRecommendations(params: {
  today: string;
  streakDays: number;
  totalMessages: number;
  topicsStudied: string[];
  completedTopics: string[];
  remainingTopics: string[];
  quizHistory: Array<{ topic: string; percentage: number; date: string }>;
  pendingTasks: string[];
  overdueDeadlines: Array<{ title: string; type: string; dueDate: string; done: boolean }>;
  upcomingDeadlines: Array<{ title: string; type: string; dueDate: string; done: boolean }>;
  hasSyllabus: boolean;
}): Promise<Omit<AIRecommendation, 'generatedAt'>> {
  return postJson<Omit<AIRecommendation, 'generatedAt'>>('/api/recommendations', params);
}

export async function fetchDailyQuote(): Promise<{ quote: string; author: string }> {
  const response = await fetch(apiUrl('/api/quote'));
  if (!response.ok) {
    return {
      quote: 'Small daily improvements over time lead to remarkable mastery.',
      author: 'StudyMate Daily',
    };
  }
  return (await response.json()) as { quote: string; author: string };
}
