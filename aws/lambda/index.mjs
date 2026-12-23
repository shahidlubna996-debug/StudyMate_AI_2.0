import { GoogleGenAI } from '@google/genai';

const MODEL = 'gemini-3.5-flash-lite';
const ALLOWED_ORIGIN = process.env.ALLOWED_ORIGIN || '*';
// AWS Lambda HTTP API request payload limit is 6 MB
const MAX_LAMBDA_BASE64_LENGTH = 4.2 * 1024 * 1024;
const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);

const FALLBACK_QUOTES = [
  { quote: 'Study hard what interests you the most in the most undisciplined, irreverent and original manner possible.', author: 'Richard Feynman' },
  { quote: 'The capacity to learn is a gift; the ability to learn is a skill; the willingness to learn is a choice.', author: 'Brian Herbert' },
  { quote: 'An investment in knowledge pays the best interest.', author: 'Benjamin Franklin' },
  { quote: 'Small daily improvements over time lead to remarkable mastery.', author: 'StudyMate Daily' },
];

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

function corsHeaders() {
  return {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': ALLOWED_ORIGIN,
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type,Authorization',
  };
}

function respond(statusCode, body) {
  return {
    statusCode,
    headers: corsHeaders(),
    body: JSON.stringify(body),
  };
}

function parseBody(event) {
  if (!event?.body) return {};
  const raw = event.isBase64Encoded
    ? Buffer.from(event.body, 'base64').toString('utf8')
    : event.body;
  try {
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

function extractError(err) {
  const message = err?.message || 'An unexpected AI service error occurred.';
  const rawStatus = err?.status ?? err?.code;
  if (typeof rawStatus === 'number' && rawStatus >= 400 && rawStatus < 600) {
    return { status: rawStatus, message };
  }
  if (/API_KEY_INVALID|PERMISSION_DENIED/i.test(message)) {
    return { status: 403, message: 'Server API key is missing or invalid.' };
  }
  if (/RESOURCE_EXHAUSTED|429/i.test(message)) {
    return { status: 429, message: 'Rate limit reached. Please wait a moment and try again.' };
  }
  return { status: 500, message };
}

function safeParseJson(raw, fallbackMsg) {
  const cleaned = (raw || '')
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  if (!cleaned) throw new Error(fallbackMsg);
  return JSON.parse(cleaned);
}

function buildSystemPrompt(section, syllabus, planner) {
  switch (section) {
    case 'explain':
      return [
        'You are an expert academic tutor inside StudyMate AI.',
        'Explain any concept clearly, accurately, and conversationally.',
        'Include one concrete real-world example.',
        'Keep responses under 320 words unless more detail is requested.',
        'Use plain paragraphs, **bold** key terms, inline `code` where appropriate, and `- ` bullet lists. Avoid markdown ### headers.',
      ].join('\n');
    case 'quiz':
      return [
        'You are a quiz coach inside StudyMate AI.',
        'Generate practice questions numbered 1. 2. 3. with options A) B) C) D).',
        'Do not reveal correct answers until the student responds.',
        'Use plain text and bullet lists. Avoid markdown ### headers.',
      ].join('\n');
    case 'summarize':
      return [
        'You are a notes and revision assistant inside StudyMate AI.',
        'Start with a 2-3 sentence overview, then key bullet points.',
        'When asked for flashcards, format each as: Q: [question] / A: [answer].',
        'Avoid markdown ### headers.',
      ].join('\n');
    case 'career':
      return [
        'You are a practical career mentor inside StudyMate AI.',
        'Suggest 2-3 concrete career paths with role overview, fit reasoning, and one immediate next step.',
        'Recommend reputable free learning resources. Use numbered lists and `- ` bullets.',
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
        'When adding tasks, output each on its own line starting with: SAVE_TASK: <concise task title>',
        'Avoid markdown ### headers.',
      ].join('\n');
    }
    case 'syllabus': {
      const parts = [
        'You are a syllabus analyst inside StudyMate AI.',
        'Help identify hard/high-weight topics, revision order, and mock exam questions.',
        'Avoid markdown ### headers.',
      ];
      if (syllabus?.text) {
        parts.push(`Course file: ${syllabus.name || 'syllabus.pdf'}`);
        if (syllabus.topics?.length) {
          parts.push(`Extracted topics: ${syllabus.topics.slice(0, 60).join(', ')}`);
        }
        parts.push('--- SYLLABUS EXCERPT ---');
        parts.push(syllabus.text.slice(0, 12000));
        parts.push('--- END EXCERPT ---');
      } else {
        parts.push('No syllabus is uploaded yet. Gently remind the student to upload a PDF.');
      }
      return parts.join('\n');
    }
    default:
      return 'You are a helpful academic study assistant.';
  }
}

export async function handler(event) {
  const method = (event?.requestContext?.http?.method || event?.httpMethod || 'GET').toUpperCase();
  const rawPath = event?.rawPath || event?.path || '/';
  const path = rawPath.replace(/\/+$/, '') || '/';

  if (method === 'OPTIONS') {
    return { statusCode: 204, headers: corsHeaders(), body: '' };
  }

  try {
    // Health / Quote
    if (method === 'GET' && path.endsWith('/api/quote')) {
      try {
        const todaySeed = new Date().toISOString().slice(0, 10).replace(/-/g, '');
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 3000);
        const res = await fetch(
          `https://quotesapi.prayushadhikari.com.np/api/quotes?order=random&seed=${todaySeed}&limit=1&category=motivation`,
          { signal: controller.signal }
        );
        clearTimeout(timer);
        if (!res.ok) throw new Error('Quote upstream unavailable');
        const json = await res.json();
        const first = json?.data?.[0];
        if (first?.quote) {
          return respond(200, { quote: first.quote, author: first.author || 'Unknown' });
        }
      } catch {
        // fall through to local fallback quote
      }
      const dayIndex = new Date().getDate() % FALLBACK_QUOTES.length;
      return respond(200, FALLBACK_QUOTES[dayIndex]);
    }

    const body = parseBody(event);

    // Chat (also handles /api/chat/stream with standard JSON fallback)
    if (method === 'POST' && (path.endsWith('/api/chat') || path.endsWith('/api/chat/stream'))) {
      const trimmed = (body.message || '').trim();
      if (!trimmed) return respond(400, { error: 'Message cannot be empty.' });
      const activeSection = body.section || 'explain';
      const safeHistory = Array.isArray(body.history) ? body.history.slice(-10) : [];
      const input = [
        ...safeHistory
          .filter((t) => t && typeof t.content === 'string' && t.content.trim())
          .map((t) => ({
            type: t.role === 'user' ? 'user_input' : 'model_output',
            content: [{ type: 'text', text: t.content }],
          })),
        { type: 'user_input', content: [{ type: 'text', text: trimmed }] },
      ];
      const thinkingLevel =
        activeSection === 'quiz' || activeSection === 'syllabus' ? 'low' : 'minimal';
      const interaction = await ai.interactions.create({
        model: MODEL,
        system_instruction: buildSystemPrompt(activeSection, body.syllabus, body.planner),
        input,
        generation_config: { thinking_level: thinkingLevel },
        store: false,
      });
      const reply = interaction.output_text?.trim();
      if (!reply) return respond(502, { error: 'Received an empty response from the AI service.' });
      return respond(200, { reply });
    }

    // Syllabus extraction
    if (method === 'POST' && path.endsWith('/api/syllabus/extract')) {
      const schema = {
        type: 'object',
        properties: {
          courseTitle: { type: 'string' },
          overview: { type: 'string' },
          extractedText: { type: 'string' },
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
                    properties: { title: { type: 'string' }, summary: { type: 'string' } },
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
      const instruction =
        'Analyze this course syllabus. Extract units and individual study topics with difficulty, priority, estimated hours, 1-sentence summaries, and clean extractedText.';
      let input;
      if (body.base64Data) {
        if (body.base64Data.length > MAX_LAMBDA_BASE64_LENGTH) {
          return respond(413, {
            error: 'PDF exceeds the 3 MB Lambda direct upload limit. Paste the syllabus text instead.',
          });
        }
        input = [
          { type: 'document', mime_type: 'application/pdf', data: body.base64Data },
          { type: 'text', text: `${instruction}\nFilename: ${body.fileName || 'syllabus.pdf'}` },
        ];
      } else if (body.rawText?.trim()) {
        input = `${instruction}\n\nSyllabus Text:\n${body.rawText.trim().slice(0, 20000)}`;
      } else {
        return respond(400, { error: 'Please provide a PDF file or syllabus text.' });
      }
      const interaction = await ai.interactions.create({
        model: MODEL,
        input,
        generation_config: { thinking_level: 'low' },
        store: false,
        response_format: { type: 'text', mime_type: 'application/json', schema },
      });
      return respond(200, safeParseJson(interaction.output_text, 'Could not parse syllabus.'));
    }

    // Image OCR
    if (method === 'POST' && path.endsWith('/api/notes/ocr')) {
      if (!body.base64Data || !body.mimeType) {
        return respond(400, { error: 'Please upload an image file.' });
      }
      if (!ALLOWED_IMAGE_MIMES.has(body.mimeType)) {
        return respond(400, { error: 'Only JPG, PNG, or WEBP images are supported.' });
      }
      if (body.base64Data.length > MAX_LAMBDA_BASE64_LENGTH) {
        return respond(413, { error: 'Compressed image exceeds 3 MB Lambda limit.' });
      }
      const schema = {
        type: 'object',
        properties: {
          detectedType: { type: 'string', enum: ['handwritten', 'printed', 'mixed', 'diagram'] },
          extractedText: { type: 'string' },
          summary: { type: 'string' },
          keyPoints: { type: 'array', items: { type: 'string' } },
          flashcards: {
            type: 'array',
            items: {
              type: 'object',
              properties: { question: { type: 'string' }, answer: { type: 'string' } },
              required: ['question', 'answer'],
            },
          },
        },
        required: ['detectedType', 'extractedText', 'summary', 'keyPoints', 'flashcards'],
      };
      const interaction = await ai.interactions.create({
        model: MODEL,
        input: [
          { type: 'image', mime_type: body.mimeType, data: body.base64Data },
          {
            type: 'text',
            text: 'Perform accurate OCR on this study note image. Transcribe verbatim, summarize concisely, list 4-6 key points, and create 4-6 flashcards.',
          },
        ],
        generation_config: { thinking_level: 'low' },
        store: false,
        response_format: { type: 'text', mime_type: 'application/json', schema },
      });
      return respond(200, safeParseJson(interaction.output_text, 'OCR failed to parse output.'));
    }

    // Notes text analysis
    if (method === 'POST' && path.endsWith('/api/notes/analyze')) {
      const clean = (body.text || '').trim();
      if (!clean) return respond(400, { error: 'Notes text cannot be empty.' });
      const schema = {
        type: 'object',
        properties: {
          summary: { type: 'string' },
          keyPoints: { type: 'array', items: { type: 'string' } },
          flashcards: {
            type: 'array',
            items: {
              type: 'object',
              properties: { question: { type: 'string' }, answer: { type: 'string' } },
              required: ['question', 'answer'],
            },
          },
        },
        required: ['summary', 'keyPoints', 'flashcards'],
      };
      const interaction = await ai.interactions.create({
        model: MODEL,
        input: `Summarize these notes, extract 5-7 key points, and generate 5 flashcards.\n\nNotes:\n${clean.slice(0, 18000)}`,
        generation_config: { thinking_level: 'minimal' },
        store: false,
        response_format: { type: 'text', mime_type: 'application/json', schema },
      });
      return respond(200, safeParseJson(interaction.output_text, 'Could not analyze notes.'));
    }

    // Quiz generation
    if (method === 'POST' && path.endsWith('/api/quiz/generate')) {
      const cleanTopic = (body.topic || '').trim();
      if (!cleanTopic) return respond(400, { error: 'Please enter a quiz topic.' });
      const count = Math.min(Math.max(Number(body.questionCount) || 5, 3), 10);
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
                options: { type: 'array', items: { type: 'string' } },
                correctIndex: { type: 'integer' },
                explanation: { type: 'string' },
              },
              required: ['question', 'options', 'correctIndex', 'explanation'],
            },
          },
        },
        required: ['title', 'topic', 'difficulty', 'questions'],
      };
      const prompt = [
        `Create a ${count}-question multiple-choice quiz on "${cleanTopic}" at ${body.difficulty || 'Intermediate'} difficulty.`,
        'Each question must have exactly 4 distinct options without A/B/C/D prefixes.',
        body.sourceText ? `Study material:\n${body.sourceText.slice(0, 12000)}` : '',
      ].filter(Boolean).join('\n\n');
      const interaction = await ai.interactions.create({
        model: MODEL,
        input: prompt,
        generation_config: { thinking_level: 'low' },
        store: false,
        response_format: { type: 'text', mime_type: 'application/json', schema },
      });
      return respond(200, safeParseJson(interaction.output_text, 'Could not generate quiz.'));
    }

    // Study schedule generation
    if (method === 'POST' && path.endsWith('/api/schedule/generate')) {
      const numDays = Math.min(Math.max(Number(body.daysCount) || 5, 1), 14);
      const hrs = Math.min(Math.max(Number(body.hoursPerDay) || 2.5, 0.5), 10);
      const blockMin = Math.min(Math.max(Number(body.sessionMinutes) || 45, 20), 120);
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
                date: { type: 'string' },
                dayLabel: { type: 'string' },
                focus: { type: 'string' },
                totalMinutes: { type: 'number' },
                blocks: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      startTime: { type: 'string' },
                      durationMinutes: { type: 'number' },
                      subject: { type: 'string' },
                      topic: { type: 'string' },
                      activity: { type: 'string' },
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
        `Create a realistic ${numDays}-day personalized study schedule starting ${body.startDate || new Date().toISOString().slice(0, 10)}.`,
        `Goal: ${body.goal || 'Master coursework and exam topics'}`,
        `Budget: ~${hrs} hrs/day in ~${blockMin}-min blocks (${body.focusWindow || 'Evening'}).`,
        body.syllabusTopics?.length ? `Topics: ${body.syllabusTopics.slice(0, 30).join(', ')}` : '',
        body.pendingTasks?.length ? `Tasks: ${body.pendingTasks.slice(0, 15).join(', ')}` : '',
        body.deadlines?.length
          ? `Deadlines: ${body.deadlines.filter((d) => !d.done).slice(0, 12).map((d) => `${d.title} (${d.dueDate})`).join('; ')}`
          : '',
      ].filter(Boolean).join('\n');
      const interaction = await ai.interactions.create({
        model: MODEL,
        input: prompt,
        generation_config: { thinking_level: 'low' },
        store: false,
        response_format: { type: 'text', mime_type: 'application/json', schema },
      });
      return respond(200, safeParseJson(interaction.output_text, 'Could not generate schedule.'));
    }

    // Recommendations
    if (method === 'POST' && path.endsWith('/api/recommendations')) {
      const schema = {
        type: 'object',
        properties: {
          assessment: { type: 'string' },
          strengthObservation: { type: 'string' },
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
        `Academic coach review for ${body.today || new Date().toDateString()}.`,
        `Streak: ${body.streakDays || 0}d | Messages: ${body.totalMessages || 0} | Syllabus: ${body.hasSyllabus ? 'Yes' : 'No'}`,
        `Completed: ${(body.completedTopics || []).slice(0, 20).join(', ') || 'None'}`,
        `Remaining: ${(body.remainingTopics || []).slice(0, 20).join(', ') || 'None'}`,
        `Quizzes: ${(body.quizHistory || []).slice(-8).map((q) => `${q.topic} (${q.percentage}%)`).join(', ') || 'None'}`,
        `Tasks: ${(body.pendingTasks || []).slice(0, 12).join(', ') || 'None'}`,
        `Overdue: ${(body.overdueDeadlines || []).map((d) => d.title).join(', ') || 'None'}`,
        `Upcoming: ${(body.upcomingDeadlines || []).map((d) => `${d.title} (${d.dueDate})`).join(', ') || 'None'}`,
      ].join('\n');
      const interaction = await ai.interactions.create({
        model: MODEL,
        input: prompt,
        generation_config: { thinking_level: 'minimal' },
        store: false,
        response_format: { type: 'text', mime_type: 'application/json', schema },
      });
      return respond(200, safeParseJson(interaction.output_text, 'Could not generate recommendations.'));
    }

    return respond(404, { error: `Route not found: ${method} ${path}` });
  } catch (err) {
    const { status, message } = extractError(err);
    return respond(status, { error: message });
  }
}
