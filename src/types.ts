export type TabId =
  | 'explain'
  | 'quiz'
  | 'notes'
  | 'career'
  | 'schedule'
  | 'syllabus'
  | 'deadlines'
  | 'dashboard'
  | 'history'
  | 'brainbreak'
  | 'aws';

export type ChatSection = 'explain' | 'quiz' | 'summarize' | 'career' | 'planner' | 'syllabus';

export type ChatSessionStatus = 'active' | 'archived';

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
}

export interface ActiveSessionMeta {
  id: string;
  startedAtMs: number;
  cloudCreated: boolean;
}

export interface ChatSessionRecord {
  id: string;
  section: ChatSection;
  title: string;
  preview: string;
  status: ChatSessionStatus;
  messageCount: number;
  startedAtMs: number;
  lastMessageAtMs: number;
  source: 'cloud' | 'local';
  messages?: ChatMessage[];
}

export interface PlannerTask {
  id: string;
  text: string;
  done: boolean;
  createdAt: string;
}

export type DeadlineType = 'Assignment' | 'Exam' | 'Practical';

export interface DeadlineItem {
  id: string;
  title: string;
  type: DeadlineType;
  dueDate: string; // YYYY-MM-DD (local calendar date)
  done: boolean;
  subject?: string;
}

export interface SyllabusTopic {
  id: string;
  title: string;
  summary: string;
  completed: boolean;
}

export interface SyllabusUnit {
  id: string;
  name: string;
  difficulty: 'Foundational' | 'Intermediate' | 'Advanced';
  priority: 'High' | 'Medium' | 'Low';
  estimatedHours: number;
  topics: SyllabusTopic[];
}

export interface SyllabusData {
  fileName: string;
  uploadedAt: string;
  courseTitle: string;
  overview: string;
  extractedText: string;
  units: SyllabusUnit[];
}

export interface Flashcard {
  question: string;
  answer: string;
}

export interface NoteRecord {
  id: string;
  title: string;
  source: 'ocr' | 'text';
  detectedType?: 'handwritten' | 'printed' | 'mixed' | 'diagram';
  imagePreview?: string;
  extractedText: string;
  summary: string;
  keyPoints: string[];
  flashcards: Flashcard[];
  createdAt: string;
}

export interface QuizQuestion {
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

export interface GeneratedQuiz {
  title: string;
  topic: string;
  difficulty: 'Easy' | 'Intermediate' | 'Hard';
  questions: QuizQuestion[];
}

export interface QuizAttempt {
  id: string;
  topic: string;
  difficulty: string;
  score: number;
  total: number;
  percentage: number;
  date: string; // YYYY-MM-DD
  createdAt: string;
}

export interface ScheduleBlock {
  id: string;
  startTime: string;
  durationMinutes: number;
  subject: string;
  topic: string;
  activity: string;
  kind: 'Study' | 'Practice' | 'Revision' | 'Break';
  done: boolean;
}

export interface ScheduleDay {
  date: string;
  dayLabel: string;
  focus: string;
  totalMinutes: number;
  blocks: ScheduleBlock[];
}

export interface StudySchedule {
  title: string;
  strategy: string;
  createdAt: string;
  days: ScheduleDay[];
}

export interface AIRecommendation {
  assessment: string;
  strengthObservation: string;
  urgentActions: Array<{
    title: string;
    reason: string;
    urgency: 'High' | 'Medium' | 'Low';
    targetTab: Exclude<TabId, 'dashboard' | 'brainbreak' | 'aws'>;
  }>;
  threeDayPlan: Array<{
    day: string;
    focus: string;
    tasks: string[];
  }>;
  generatedAt: string;
}

export interface ProgressState {
  topicsStudied: string[];
  notesProcessed: number;
  totalMessages: number;
  sessions: Record<string, number>;
  streakDays: number;
  lastActiveDate: string;
  quizHistory: QuizAttempt[];
}

export interface ReminderSettings {
  leadDays: 1 | 3 | 7;
  dismissedIdsByDate: Record<string, string[]>;
}
