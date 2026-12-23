import dotenv from 'dotenv';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const MODEL = 'gemini-3.5-flash-lite';

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const app = express();
app.use(express.json({ limit: '22mb' }));

interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

interface SyllabusContext {
  name?: string;
  text?: string;
  topics?: string[];
}

interface DeadlineSummary {
  title: string;
  type: string;
  dueDate: string;
  done: boolean;
}

interface PlannerContext {
  tasks?: Array<{ text: string; done: boolean }>;
  deadlines?: DeadlineSummary[];
}

const MAX_FILE_BASE64_LENGTH = 15 * 1024 * 1024; // ~11 MB binary
const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);

function extractErrorMessage(err: unknown): { status: number; message: string } {
  const anyErr = err as { status?: number; code?: number; message?: string } | undefined;
  const message = anyErr?.message || 'An unexpected AI service error occurred.';
  const rawStatus = anyErr?.status ?? anyErr?.code;
  if (typeof rawStatus === 'number' && rawStatus >= 400 && rawStatus < 600) {
    return { status: rawStatus, message };
  }
  if (/API_KEY_INVALID|PERMISSION_DENIED/i.test(message)) {
    return { status: 403, message: 'API key is missing or invalid. Please check Settings > Secrets.' };
  }
  if (/RESOURCE_EXHAUSTED|429/i.test(message)) {
    return { status: 429, message: 'Rate limit reached. Please wait a moment and try again.' };
  }
  return { status: 500, message };
}

async function runWithRetry<T>(fn: () => Promise<T>, attempts = 2): Promise<T> {
  let lastError: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      const msg = (err as { message?: string })?.message || '';
      const isTransient = /503|500|DEADLINE_EXCEEDED|UNAVAILABLE|overloaded/i.test(msg);
      if (!isTransient || i === attempts - 1) throw err;
      await new Promise((resolve) => setTimeout(resolve, 600 * (i + 1)));
    }
  }
  throw lastError;
}

function buildSystemPrompt(
  section: string,
  syllabus?: SyllabusContext,
  planner?: PlannerContext
): string {
  switch (section) {
    case 'explain':
      return [
        'You are an expert academic tutor inside StudyMate AI.',
        'Explain any concept clearly, accurately, and conversationally.',
        'Include one concrete real-world example.',
        'When asked to simplify, use everyday analogies. When asked for depth, go further.',
        'If asked to test understanding, ask ONE concise question and wait.',
        'Keep responses under 320 words unless more detail is requested.',
        'Use plain paragraphs, **bold** key terms, inline `code` where appropriate, and `- ` bullet lists. Avoid markdown ### headers.',
      ].join('\n');

    case 'quiz':
      return [
        'You are a quiz coach inside StudyMate AI.',
        'Generate practice questions numbered 1. 2. 3. with options A) B) C) D).',
        'Do not reveal the correct answers until the student responds.',
        'When they answer, confirm correct/incorrect and explain why in 2-3 clear sentences.',
        'Give helpful hints without spoiling the answer when asked.',
        'Use plain text and bullet lists. Avoid markdown ### headers.',
      ].join('\n');

    case 'summarize':
      return [
        'You are a notes and revision assistant inside StudyMate AI.',
        'When notes are provided: start with a 2-3 sentence overview, then key bullet points.',
        'When asked for flashcards, format each as: Q: [question] / A: [answer].',
        'Keep full context of the uploaded/pasted notes across the conversation.',
        'Use clean plain text, **bold** terms, and `- ` bullets. Avoid markdown ### headers.',
      ].join('\n');

    case 'career':
      return [
        'You are a practical career mentor inside StudyMate AI.',
        'Give realistic, personalized career guidance based on the student interests and skills.',
        'Suggest 2-3 concrete career paths with role overview, fit reasoning, and one immediate next step.',
        'Offer month-by-month roadmaps and honest trade-offs when asked.',
        'Recommend reputable free learning resources (official docs, Khan Academy, Coursera audit, MIT OCW).',
        'Use numbered lists and `- ` bullets. Be encouraging and direct.',
      ].join('\n');

    case 'planner': {
      const pending = (planner?.tasks || []).filter((t) => !t.done).map((t) => t.text);
      const completed = (planner?.tasks || []).filter((t) => t.done).map((t) => t.text);
      const activeDeadlines = (planner?.deadlines || [])
        .filter((d) => !d.done)
        .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
        .slice(0, 12);
      return [
        'You are a study planner assistant inside StudyMate AI.',
        `Pending tasks: ${pending.length ? pending.join('; ') : 'none yet.'}`,
        `Completed tasks: ${completed.length ? completed.join('; ') : 'none yet.'}`,
        activeDeadlines.length
          ? `Upcoming deadlines:\n${activeDeadlines.map((d) => `- ${d.title} (${d.type}) due ${d.dueDate}`).join('\n')}`
          : 'Upcoming deadlines: none active.',
        'Create realistic daily schedules with subjects, durations, and short breaks.',
        'When adding concrete tasks to the student planner, output each task on its own line starting with exactly: SAVE_TASK: <concise task title>',
        'Reference the student tasks and deadlines accurately. Avoid markdown ### headers.',
      ].join('\n');
    }

    case 'syllabus': {
      const parts = [
        'You are a syllabus analyst inside StudyMate AI.',
        'Help the student understand topics, identify hard/high-weight areas, plan revision, and create mock exam questions.',
        'Use clean numbered lists and `- ` bullets. Avoid markdown ### headers.',
      ];
      if (syllabus?.text) {
        parts.push('');
        parts.push(`Course file: ${syllabus.name || 'syllabus.pdf'}`);
        if (syllabus.topics && syllabus.topics.length > 0) {
          parts.push(`Extracted topics: ${syllabus.topics.slice(0, 60).join(', ')}`);
        }
        parts.push('--- SYLLABUS EXCERPT ---');
        parts.push(syllabus.text.slice(0, 12000));
        parts.push('--- END EXCERPT ---');
        parts.push('Ground your answers directly in this syllabus.');
      } else {
        parts.push('No syllabus is uploaded yet. Gently remind the student to upload a PDF above.');
      }
      return parts.join('\n');
    }

    default:
      return 'You are a helpful academic study assistant.';
  }
}

function safeParseJson<T>(raw: string | undefined, fallbackMsg: string): T {
  const cleaned = (raw || '')
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  if (!cleaned) {
    throw new Error(fallbackMsg);
  }
  return JSON.parse(cleaned) as T;
}

// 1. Conversational AI Chat (non-streaming fast fallback)
app.post('/api/chat', async (req, res) => {
  try {
    const { section, message, history, syllabus, planner } = req.body as {
      section?: string;
      message?: string;
      history?: ChatTurn[];
      syllabus?: SyllabusContext;
      planner?: PlannerContext;
    };

    const trimmed = (message || '').trim();
    if (!trimmed) {
      res.status(400).json({ error: 'Message cannot be empty.' });
      return;
    }

    const activeSection = section || 'explain';
    const safeHistory = Array.isArray(history) ? history.slice(-10) : [];
    const input = [
      ...safeHistory
        .filter((turn) => turn && typeof turn.content === 'string' && turn.content.trim())
        .map((turn) => ({
          type: (turn.role === 'user' ? 'user_input' : 'model_output') as 'user_input' | 'model_output',
          content: [{ type: 'text' as const, text: turn.content }],
        })),
      {
        type: 'user_input' as const,
        content: [{ type: 'text' as const, text: trimmed }],
      },
    ];

    const thinkingLevel =
      activeSection === 'quiz' || activeSection === 'syllabus' ? 'low' : 'minimal';

    const interaction = await runWithRetry(() =>
      ai.interactions.create({
        model: MODEL,
        system_instruction: buildSystemPrompt(activeSection, syllabus, planner),
        input,
        generation_config: { thinking_level: thinkingLevel },
        store: false,
      })
    );

    const reply = interaction.output_text?.trim();
    if (!reply) {
      res.status(502).json({ error: 'Received an empty response from the AI service.' });
      return;
    }

    res.json({ reply });
  } catch (err) {
    const { status, message } = extractErrorMessage(err);
    res.status(status).json({ error: message });
  }
});

// 1b. Streaming Conversational AI Chat (SSE for instant first-token feedback)
app.post('/api/chat/stream', async (req, res) => {
  const { section, message, history, syllabus, planner } = req.body as {
    section?: string;
    message?: string;
    history?: ChatTurn[];
    syllabus?: SyllabusContext;
    planner?: PlannerContext;
  };

  const trimmed = (message || '').trim();
  if (!trimmed) {
    res.status(400).json({ error: 'Message cannot be empty.' });
    return;
  }

  const activeSection = section || 'explain';
  const safeHistory = Array.isArray(history) ? history.slice(-10) : [];
  const input = [
    ...safeHistory
      .filter((turn) => turn && typeof turn.content === 'string' && turn.content.trim())
      .map((turn) => ({
        type: (turn.role === 'user' ? 'user_input' : 'model_output') as 'user_input' | 'model_output',
        content: [{ type: 'text' as const, text: turn.content }],
      })),
    {
      type: 'user_input' as const,
      content: [{ type: 'text' as const, text: trimmed }],
    },
  ];

  const thinkingLevel =
    activeSection === 'quiz' || activeSection === 'syllabus' ? 'low' : 'minimal';

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();
  res.write(': connected\n\n');

  let clientClosed = false;
  res.on('close', () => {
    if (!res.writableEnded) {
      clientClosed = true;
    }
  });

  const sendEvent = (payload: Record<string, unknown>) => {
    if (clientClosed) return;
    res.write(`data: ${JSON.stringify(payload)}\n\n`);
  };

  try {
    const stream = await ai.interactions.create({
      model: MODEL,
      system_instruction: buildSystemPrompt(activeSection, syllabus, planner),
      input,
      generation_config: { thinking_level: thinkingLevel },
      stream: true,
      store: false,
    });

    let emittedAny = false;
    for await (const event of stream) {
      if (clientClosed) break;
      if (event.event_type === 'step.delta' && event.delta.type === 'text' && event.delta.text) {
        emittedAny = true;
        sendEvent({ type: 'delta', text: event.delta.text });
      }
    }

    if (!emittedAny && !clientClosed) {
      sendEvent({ type: 'error', error: 'Received an empty response from the AI service.' });
    } else {
      sendEvent({ type: 'done' });
    }
  } catch (err) {
    const { message: errMsg } = extractErrorMessage(err);
    sendEvent({ type: 'error', error: errMsg });
  } finally {
    if (!clientClosed) res.end();
  }
});

// 2. PDF / Text Syllabus Extraction & Automatic Topic Parsing
app.post('/api/syllabus/extract', async (req, res) => {
  try {
    const { fileName, mimeType, base64Data, rawText } = req.body as {
      fileName?: string;
      mimeType?: string;
      base64Data?: string;
      rawText?: string;
    };

    const schema = {
      type: 'object',
      properties: {
        courseTitle: { type: 'string' },
        overview: { type: 'string' },
        extractedText: { type: 'string', description: 'Clean extracted text from the syllabus (up to 20000 characters).' },
        units: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string' },
              difficulty: { type: 'string', enum: ['Foundational', 'Intermediate', 'Advanced'] },
              priority: { type: 'string', enum: ['High', 'Medium', 'Low'] },
              estimatedHours: { type: 'number' },
              topics: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    title: { type: 'string' },
                    summary: { type: 'string' },
                  },
                  required: ['title', 'summary'],
                },
              },
            },
            required: ['name', 'difficulty', 'priority', 'estimatedHours', 'topics'],
          },
        },
      },
      required: ['courseTitle', 'overview', 'extractedText', 'units'],
    };

    const instruction = [
      'Analyze this course syllabus carefully.',
      'Extract all major units/modules and their individual study topics accurately.',
      'Assign a realistic difficulty (Foundational, Intermediate, Advanced), exam priority (High, Medium, Low), and estimated study hours per unit.',
      'Include a concise 1-sentence summary for each topic.',
      'Also return a clean plain-text transcription in extractedText so follow-up Q&A can reference details.',
    ].join(' ');

    let input: string | Array<{ type: 'document'; mime_type: string; data: string } | { type: 'text'; text: string }>;

    if (base64Data) {
      if (base64Data.length > MAX_FILE_BASE64_LENGTH) {
        res.status(413).json({ error: 'PDF file is too large. Please upload a PDF under 10 MB.' });
        return;
      }
      if (mimeType && mimeType !== 'application/pdf') {
        res.status(400).json({ error: 'Only PDF files are supported for syllabus upload.' });
        return;
      }
      input = [
        { type: 'document', mime_type: 'application/pdf', data: base64Data },
        { type: 'text', text: `${instruction}\nFilename: ${fileName || 'syllabus.pdf'}` },
      ];
    } else if (rawText && rawText.trim()) {
      input = `${instruction}\n\nSyllabus Text:\n${rawText.trim().slice(0, 28000)}`;
    } else {
      res.status(400).json({ error: 'Please provide a PDF file or syllabus text.' });
      return;
    }

    const interaction = await runWithRetry(() =>
      ai.interactions.create({
        model: MODEL,
        input,
        generation_config: { thinking_level: 'low' },
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema,
        },
      })
    );

    const parsed = safeParseJson<{
      courseTitle: string;
      overview: string;
      extractedText: string;
      units: Array<{
        name: string;
        difficulty: string;
        priority: string;
        estimatedHours: number;
        topics: Array<{ title: string; summary: string }>;
      }>;
    }>(interaction.output_text, 'Could not parse extracted syllabus structure.');

    res.json(parsed);
  } catch (err) {
    const { status, message } = extractErrorMessage(err);
    res.status(status).json({ error: message });
  }
});

// 3. Image OCR (Handwritten & Printed Notes: JPG, PNG, WEBP)
app.post('/api/notes/ocr', async (req, res) => {
  try {
    const { mimeType, base64Data, fileName } = req.body as {
      mimeType?: string;
      base64Data?: string;
      fileName?: string;
    };

    if (!base64Data || !mimeType) {
      res.status(400).json({ error: 'Please upload an image file.' });
      return;
    }
    if (!ALLOWED_IMAGE_MIMES.has(mimeType)) {
      res.status(400).json({ error: 'Unsupported image format. Please upload JPG, PNG, or WEBP.' });
      return;
    }
    if (base64Data.length > MAX_FILE_BASE64_LENGTH) {
      res.status(413).json({ error: 'Image is too large. Please upload an image under 10 MB.' });
      return;
    }

    const schema = {
      type: 'object',
      properties: {
        detectedType: { type: 'string', enum: ['handwritten', 'printed', 'mixed', 'diagram'] },
        extractedText: { type: 'string', description: 'Verbatim OCR transcription preserving formulas, lists, and headings.' },
        summary: { type: 'string', description: 'Concise 2-4 sentence summary of the note content.' },
        keyPoints: {
          type: 'array',
          items: { type: 'string' },
        },
        flashcards: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              question: { type: 'string' },
              answer: { type: 'string' },
            },
            required: ['question', 'answer'],
          },
        },
      },
      required: ['detectedType', 'extractedText', 'summary', 'keyPoints', 'flashcards'],
    };

    const interaction = await runWithRetry(() =>
      ai.interactions.create({
        model: MODEL,
        input: [
          { type: 'image', mime_type: mimeType, data: base64Data },
          {
            type: 'text',
            text: [
              `Perform high-accuracy OCR on this study note image (${fileName || 'notes'}).`,
              'It may contain handwritten notes, printed textbook pages, whiteboards, or diagrams with labels.',
              'Transcribe ALL readable text verbatim in extractedText (mark illegible words with [illegible]).',
              'Preserve bullet points, numbering, equations, and headings.',
              'Then provide a concise summary, 4-6 key revision bullet points, and 4-6 active-recall flashcards (question + concise answer).',
            ].join(' '),
          },
        ],
        generation_config: { thinking_level: 'low' },
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema,
        },
      })
    );

    const result = safeParseJson(interaction.output_text, 'OCR did not return structured text.');
    res.json(result);
  } catch (err) {
    const { status, message } = extractErrorMessage(err);
    res.status(status).json({ error: message });
  }
});

// 4. Analyze Text Notes (Summary + Key Points + Flashcards)
app.post('/api/notes/analyze', async (req, res) => {
  try {
    const { text } = req.body as { text?: string };
    const clean = (text || '').trim();
    if (!clean) {
      res.status(400).json({ error: 'Notes text cannot be empty.' });
      return;
    }

    const schema = {
      type: 'object',
      properties: {
        summary: { type: 'string' },
        keyPoints: { type: 'array', items: { type: 'string' } },
        flashcards: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              question: { type: 'string' },
              answer: { type: 'string' },
            },
            required: ['question', 'answer'],
          },
        },
      },
      required: ['summary', 'keyPoints', 'flashcards'],
    };

    const interaction = await runWithRetry(() =>
      ai.interactions.create({
        model: MODEL,
        input: `Summarize these study notes, extract 5-7 key revision points, and generate 5 active-recall flashcards.\n\nNotes:\n${clean.slice(0, 18000)}`,
        generation_config: { thinking_level: 'minimal' },
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema,
        },
      })
    );

    res.json(safeParseJson(interaction.output_text, 'Could not analyze notes.'));
  } catch (err) {
    const { status, message } = extractErrorMessage(err);
    res.status(status).json({ error: message });
  }
});

// 5. Interactive Graded Quiz Generator
app.post('/api/quiz/generate', async (req, res) => {
  try {
    const { topic, difficulty, questionCount, sourceText } = req.body as {
      topic?: string;
      difficulty?: string;
      questionCount?: number;
      sourceText?: string;
    };

    const cleanTopic = (topic || '').trim();
    if (!cleanTopic) {
      res.status(400).json({ error: 'Please enter a quiz topic.' });
      return;
    }

    const count = Math.min(Math.max(Number(questionCount) || 5, 3), 10);
    const level = difficulty || 'Intermediate';

    const schema = {
      type: 'object',
      properties: {
        title: { type: 'string' },
        topic: { type: 'string' },
        difficulty: { type: 'string' },
        questions: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              question: { type: 'string' },
              options: {
                type: 'array',
                items: { type: 'string' },
              },
              correctIndex: { type: 'integer', description: 'Zero-based index (0 to 3) of the correct option.' },
              explanation: { type: 'string' },
            },
            required: ['question', 'options', 'correctIndex', 'explanation'],
          },
        },
      },
      required: ['title', 'topic', 'difficulty', 'questions'],
    };

    const prompt = [
      `Create a ${count}-question multiple-choice quiz on "${cleanTopic}" at ${level} difficulty.`,
      'Each question must have exactly 4 distinct options (do NOT prefix with A/B/C/D).',
      'Verify that correctIndex (0-3) points to the unambiguously correct option.',
      'Provide a concise 1-2 sentence explanation for each answer.',
      sourceText ? `Ground questions in this study material:\n${sourceText.slice(0, 12000)}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    const interaction = await runWithRetry(() =>
      ai.interactions.create({
        model: MODEL,
        input: prompt,
        generation_config: { thinking_level: 'low' },
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema,
        },
      })
    );

    res.json(safeParseJson(interaction.output_text, 'Could not generate quiz questions.'));
  } catch (err) {
    const { status, message } = extractErrorMessage(err);
    res.status(status).json({ error: message });
  }
});

// 6. Personalized Study Schedule Generator
app.post('/api/schedule/generate', async (req, res) => {
  try {
    const {
      goal,
      startDate,
      daysCount,
      hoursPerDay,
      sessionMinutes,
      focusWindow,
      syllabusTopics,
      pendingTasks,
      deadlines,
    } = req.body as {
      goal?: string;
      startDate?: string;
      daysCount?: number;
      hoursPerDay?: number;
      sessionMinutes?: number;
      focusWindow?: string;
      syllabusTopics?: string[];
      pendingTasks?: string[];
      deadlines?: DeadlineSummary[];
    };

    const numDays = Math.min(Math.max(Number(daysCount) || 5, 1), 14);
    const hrs = Math.min(Math.max(Number(hoursPerDay) || 2.5, 0.5), 10);
    const blockMin = Math.min(Math.max(Number(sessionMinutes) || 45, 20), 120);

    const schema = {
      type: 'object',
      properties: {
        title: { type: 'string' },
        strategy: { type: 'string' },
        days: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              date: { type: 'string', description: 'YYYY-MM-DD' },
              dayLabel: { type: 'string', description: 'e.g. Day 1 · Mon' },
              focus: { type: 'string' },
              totalMinutes: { type: 'number' },
              blocks: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    startTime: { type: 'string', description: 'e.g. 09:00' },
                    durationMinutes: { type: 'number' },
                    subject: { type: 'string' },
                    topic: { type: 'string' },
                    activity: { type: 'string', description: 'Concrete study action (active recall, practice problems, review, etc.).' },
                    kind: { type: 'string', enum: ['Study', 'Practice', 'Revision', 'Break'] },
                  },
                  required: ['startTime', 'durationMinutes', 'subject', 'topic', 'activity', 'kind'],
                },
              },
            },
            required: ['date', 'dayLabel', 'focus', 'totalMinutes', 'blocks'],
          },
        },
      },
      required: ['title', 'strategy', 'days'],
    };

    const prompt = [
      `Create a realistic ${numDays}-day personalized study schedule starting on ${startDate || new Date().toISOString().slice(0, 10)}.`,
      `Goal: ${goal || 'Master upcoming coursework and exam topics'}`,
      `Daily study budget: ~${hrs} hours/day in ~${blockMin}-minute focus blocks, preferred window: ${focusWindow || 'Evening (18:00 - 22:00)'}.`,
      'Include short 10-15 minute recovery breaks where appropriate.',
      syllabusTopics?.length ? `Uncompleted syllabus topics to cover: ${syllabusTopics.slice(0, 30).join(', ')}` : '',
      pendingTasks?.length ? `Pending tasks to weave in: ${pendingTasks.slice(0, 15).join(', ')}` : '',
      deadlines?.length
        ? `Upcoming deadlines (prioritize earliest): ${deadlines
            .filter((d) => !d.done)
            .slice(0, 12)
            .map((d) => `${d.title} (${d.type}, due ${d.dueDate})`)
            .join('; ')}`
        : '',
    ]
      .filter(Boolean)
      .join('\n');

    const interaction = await runWithRetry(() =>
      ai.interactions.create({
        model: MODEL,
        input: prompt,
        generation_config: { thinking_level: 'low' },
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema,
        },
      })
    );

    res.json(safeParseJson(interaction.output_text, 'Could not generate study schedule.'));
  } catch (err) {
    const { status, message } = extractErrorMessage(err);
    res.status(status).json({ error: message });
  }
});

// 7. AI Recommendations Based on Real Learning Progress
app.post('/api/recommendations', async (req, res) => {
  try {
    const {
      today,
      streakDays,
      totalMessages,
      topicsStudied,
      completedTopics,
      remainingTopics,
      quizHistory,
      pendingTasks,
      overdueDeadlines,
      upcomingDeadlines,
      hasSyllabus,
    } = req.body as {
      today?: string;
      streakDays?: number;
      totalMessages?: number;
      topicsStudied?: string[];
      completedTopics?: string[];
      remainingTopics?: string[];
      quizHistory?: Array<{ topic: string; percentage: number; date: string }>;
      pendingTasks?: string[];
      overdueDeadlines?: DeadlineSummary[];
      upcomingDeadlines?: DeadlineSummary[];
      hasSyllabus?: boolean;
    };

    const schema = {
      type: 'object',
      properties: {
        assessment: { type: 'string', description: 'Honest 2-3 sentence assessment referencing real progress.' },
        strengthObservation: { type: 'string', description: 'One concrete encouraging observation.' },
        urgentActions: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              reason: { type: 'string' },
              urgency: { type: 'string', enum: ['High', 'Medium', 'Low'] },
              targetTab: {
                type: 'string',
                enum: ['explain', 'quiz', 'notes', 'career', 'schedule', 'syllabus', 'deadlines'],
              },
            },
            required: ['title', 'reason', 'urgency', 'targetTab'],
          },
        },
        threeDayPlan: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              day: { type: 'string' },
              focus: { type: 'string' },
              tasks: { type: 'array', items: { type: 'string' } },
            },
            required: ['day', 'focus', 'tasks'],
          },
        },
      },
      required: ['assessment', 'strengthObservation', 'urgentActions', 'threeDayPlan'],
    };

    const prompt = [
      `You are an academic coach. Today is ${today || new Date().toDateString()}.`,
      `Study streak: ${streakDays || 0} days | Total AI study messages: ${totalMessages || 0} | Syllabus loaded: ${hasSyllabus ? 'Yes' : 'No'}`,
      `Topics studied: ${topicsStudied?.length ? topicsStudied.slice(-12).join(', ') : 'None yet'}`,
      `Completed syllabus topics (${completedTopics?.length || 0}): ${completedTopics?.length ? completedTopics.slice(0, 20).join(', ') : 'None yet'}`,
      `Remaining syllabus topics (${remainingTopics?.length || 0}): ${remainingTopics?.length ? remainingTopics.slice(0, 20).join(', ') : 'None yet'}`,
      `Recent quiz scores: ${quizHistory?.length ? quizHistory.slice(-8).map((q) => `${q.topic} (${q.percentage}% on ${q.date})`).join(', ') : 'No graded quizzes taken yet'}`,
      `Pending planner tasks: ${pendingTasks?.length ? pendingTasks.slice(0, 12).join(', ') : 'None'}`,
      `Overdue deadlines: ${overdueDeadlines?.length ? overdueDeadlines.map((d) => `${d.title} (${d.type}, due ${d.dueDate})`).join(', ') : 'None'}`,
      `Upcoming deadlines (next 7 days): ${upcomingDeadlines?.length ? upcomingDeadlines.map((d) => `${d.title} (${d.type}, due ${d.dueDate})`).join(', ') : 'None'}`,
      'Generate 3 ranked urgent actions referencing actual topics, low quiz scores, tasks, or deadlines (plus a realistic 3-day mini plan). Target tabs must match exact enum values.',
    ].join('\n');

    const interaction = await runWithRetry(() =>
      ai.interactions.create({
        model: MODEL,
        input: prompt,
        generation_config: { thinking_level: 'minimal' },
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema,
        },
      })
    );

    res.json(safeParseJson(interaction.output_text, 'Could not generate recommendations.'));
  } catch (err) {
    const { status, message } = extractErrorMessage(err);
    res.status(status).json({ error: message });
  }
});

// 8. Daily Quote proxy (avoids browser CORS issues and adds timeout fallback)
const FALLBACK_QUOTES = [
  { quote: 'Study hard what interests you the most in the most undisciplined, irreverent and original manner possible.', author: 'Richard Feynman' },
  { quote: 'The capacity to learn is a gift; the ability to learn is a skill; the willingness to learn is a choice.', author: 'Brian Herbert' },
  { quote: 'An investment in knowledge pays the best interest.', author: 'Benjamin Franklin' },
  { quote: 'Small daily improvements over time lead to remarkable mastery.', author: 'StudyMate Daily' },
];

app.get('/api/quote', async (_req, res) => {
  try {
    const todaySeed = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
    const response = await fetch(
      `https://quotesapi.prayushadhikari.com.np/api/quotes?order=random&seed=${todaySeed}&limit=1&category=motivation`,
      { signal: controller.signal }
    );
    clearTimeout(timer);
    if (!response.ok) throw new Error('Quote upstream unavailable');
    const json = (await response.json()) as { data?: Array<{ quote?: string; author?: string }> };
    const first = json?.data?.[0];
    if (first?.quote) {
      res.json({ quote: first.quote, author: first.author || 'Unknown' });
      return;
    }
    throw new Error('Malformed quote payload');
  } catch {
    const dayIndex = new Date().getDate() % FALLBACK_QUOTES.length;
    res.json(FALLBACK_QUOTES[dayIndex]);
  }
});

// Vite dev middleware or static production build
async function startServer() {
  if (process.env.NODE_ENV === 'production') {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`StudyMate AI server running at http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
