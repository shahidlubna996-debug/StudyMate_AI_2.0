import React, { useState } from 'react';
import { CheckCircle2, RotateCcw, XCircle } from 'lucide-react';
import type { ChatMessage, GeneratedQuiz, QuizAttempt, SyllabusData } from '../types';
import { generateInteractiveQuiz } from '../lib/api';
import { getLocalDateKey } from '../lib/dates';
import { makeId } from '../lib/storage';
import { ChatPanel } from './ChatPanel';

interface QuizViewProps {
  messages: ChatMessage[];
  isChatLoading: boolean;
  chatError: string | null;
  onSendChat: (text: string) => void;
  onClearChat: () => void;
  onArchiveChat?: () => void;
  chatArchiveHint?: string;
  onRecordAttempt: (attempt: QuizAttempt) => void;
  quizHistory: QuizAttempt[];
  syllabus: SyllabusData | null;
  initialTopic?: string;
}

const QUIZ_STARTERS = [
  'Data structures & pointers',
  'Graph theory basics',
  'Probability distributions',
  'Cell biology & genetics',
];

export function QuizView({
  messages,
  isChatLoading,
  chatError,
  onSendChat,
  onClearChat,
  onArchiveChat,
  chatArchiveHint,
  onRecordAttempt,
  quizHistory,
  syllabus,
  initialTopic = '',
}: QuizViewProps) {
  const [mode, setMode] = useState<'graded' | 'coach'>('graded');
  const [topic, setTopic] = useState(initialTopic);
  const [difficulty, setDifficulty] = useState<'Easy' | 'Intermediate' | 'Hard'>('Intermediate');
  const [questionCount, setQuestionCount] = useState(5);
  const [useSyllabus, setUseSyllabus] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [quiz, setQuiz] = useState<GeneratedQuiz | null>(null);
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [submitted, setSubmitted] = useState(false);

  const handleGenerate = async (overrideTopic?: string) => {
    const cleanTopic = (overrideTopic ?? topic).trim();
    if (!cleanTopic) {
      setError('Enter a topic to generate a graded quiz.');
      return;
    }
    if (overrideTopic) setTopic(overrideTopic);
    setLoading(true);
    setError(null);
    setSubmitted(false);
    setAnswers({});
    try {
      const generated = await generateInteractiveQuiz({
        topic: cleanTopic,
        difficulty,
        questionCount,
        sourceText: useSyllabus && syllabus ? syllabus.extractedText : undefined,
      });
      setQuiz(generated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate quiz.');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = () => {
    if (!quiz) return;
    let score = 0;
    quiz.questions.forEach((q, idx) => {
      if (answers[idx] === q.correctIndex) score += 1;
    });
    const total = quiz.questions.length;
    const percentage = Math.round((score / total) * 100);
    setSubmitted(true);
    onRecordAttempt({
      id: makeId('quiz'),
      topic: quiz.topic,
      difficulty: quiz.difficulty,
      score,
      total,
      percentage,
      date: getLocalDateKey(),
      createdAt: new Date().toISOString(),
    });
  };

  const answeredCount = Object.keys(answers).length;
  const score = quiz
    ? quiz.questions.reduce((acc, q, idx) => acc + (answers[idx] === q.correctIndex ? 1 : 0), 0)
    : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#1e2a42]">
        <div>
          <h2 className="font-display text-xl font-semibold tracking-tight text-[#eef2ff]">
            Quiz &amp; Assessment
          </h2>
          <p className="text-sm text-[#8d9ebd] mt-0.5">
            Take graded multiple-choice quizzes or practice interactively with hints.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#161f33] border border-[#1e2a42] rounded-lg shrink-0">
          <button
            type="button"
            onClick={() => setMode('graded')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              mode === 'graded'
                ? 'bg-[#3b7ef8] text-white'
                : 'text-[#8d9ebd] hover:text-[#eef2ff]'
            }`}
          >
            Graded Quiz
          </button>
          <button
            type="button"
            onClick={() => setMode('coach')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              mode === 'coach'
                ? 'bg-[#3b7ef8] text-white'
                : 'text-[#8d9ebd] hover:text-[#eef2ff]'
            }`}
          >
            Quiz Coach Chat
          </button>
        </div>
      </div>

      {mode === 'coach' ? (
        <ChatPanel
          title="Quiz Coach"
          subtitle="Ask for open-ended practice questions, step-by-step hints, or answer breakdowns."
          placeholder="Ask for a quiz, a hint, or explain an answer..."
          messages={messages}
          isLoading={isChatLoading}
          error={chatError}
          onSend={onSendChat}
          onClear={onClearChat}
          onArchive={onArchiveChat}
          archiveHint={chatArchiveHint}
          suggestions={[
            { label: 'C++ pointers quiz', prompt: 'Give me 5 quiz questions on C++ pointers' },
            { label: 'Graph theory', prompt: 'Quiz me on graph theory basics with 3 easy questions' },
            { label: 'Probability (hard)', prompt: 'Generate a hard quiz on probability distributions' },
            { label: 'NEET biology', prompt: 'Give me 5 NEET-style biology questions' },
          ]}
          followups={[
            { label: 'Hint', prompt: 'Give me a hint for the last question' },
            { label: 'Explain answer', prompt: 'Explain the correct answer to the last question' },
            { label: 'More questions', prompt: 'Give me 3 more questions on this topic' },
            { label: 'Make it harder', prompt: 'Make the next questions more challenging' },
          ]}
        />
      ) : (
        <div className="space-y-6">
          {/* Quiz Generator Controls */}
          <div className="bg-[#161f33] border border-[#1e2a42] rounded-xl p-5 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
              <div className="md:col-span-6">
                <label className="block text-xs font-medium text-[#8d9ebd] mb-1.5">
                  Quiz Topic
                </label>
                <input
                  type="text"
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleGenerate()}
                  placeholder="e.g. Recursion, Thermodynamics, AWS Lambda..."
                  className="w-full h-[42px] bg-[#0e1526] border border-[#1e2a42] focus:border-[#3b7ef8] focus:outline-none rounded-lg px-3.5 text-sm text-[#eef2ff] placeholder-[#5a6c8e]"
                />
              </div>

              <div className="md:col-span-3">
                <label className="block text-xs font-medium text-[#8d9ebd] mb-1.5">
                  Difficulty
                </label>
                <select
                  value={difficulty}
                  onChange={(e) => setDifficulty(e.target.value as 'Easy' | 'Intermediate' | 'Hard')}
                  className="w-full h-[42px] bg-[#0e1526] border border-[#1e2a42] focus:border-[#3b7ef8] focus:outline-none rounded-lg px-3 text-sm text-[#eef2ff]"
                >
                  <option value="Easy">Easy</option>
                  <option value="Intermediate">Intermediate</option>
                  <option value="Hard">Hard</option>
                </select>
              </div>

              <div className="md:col-span-3">
                <label className="block text-xs font-medium text-[#8d9ebd] mb-1.5">
                  Questions
                </label>
                <select
                  value={questionCount}
                  onChange={(e) => setQuestionCount(Number(e.target.value))}
                  className="w-full h-[42px] bg-[#0e1526] border border-[#1e2a42] focus:border-[#3b7ef8] focus:outline-none rounded-lg px-3 text-sm text-[#eef2ff] tabular-nums"
                >
                  <option value={3}>3 questions</option>
                  <option value={5}>5 questions</option>
                  <option value={8}>8 questions</option>
                  <option value={10}>10 questions</option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                {QUIZ_STARTERS.map((starter) => (
                  <button
                    key={starter}
                    type="button"
                    onClick={() => handleGenerate(starter)}
                    disabled={loading}
                    className="px-3 py-1.5 text-xs rounded-md bg-[#0e1526] border border-[#1e2a42] text-[#98a8c7] hover:border-[#3b7ef8] hover:text-[#eef2ff] transition-colors whitespace-nowrap shrink-0"
                  >
                    {starter}
                  </button>
                ))}
                {syllabus && (
                  <label className="inline-flex items-center gap-2 text-xs text-[#98a8c7] ml-1 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={useSyllabus}
                      onChange={(e) => setUseSyllabus(e.target.checked)}
                      className="accent-[#3b7ef8] rounded"
                    />
                    Ground in syllabus
                  </label>
                )}
              </div>

              <button
                type="button"
                onClick={() => handleGenerate()}
                disabled={loading}
                className="px-5 py-2.5 rounded-lg bg-[#3b7ef8] hover:bg-[#2d6fe0] disabled:opacity-40 text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0"
              >
                {loading ? 'Generating...' : 'Generate Quiz'}
              </button>
            </div>

            {error && (
              <div className="rounded-lg px-4 py-2.5 bg-[#dc2626]/10 border border-[#dc2626]/30 text-sm text-[#fca5a5]">
                {error}
              </div>
            )}
          </div>

          {/* Active Quiz */}
          {quiz && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-display text-lg font-semibold text-[#eef2ff]">
                    {quiz.title}
                  </h3>
                  <p className="text-xs text-[#8d9ebd] mt-0.5 tabular-nums">
                    {quiz.topic} · {quiz.difficulty} · {answeredCount}/{quiz.questions.length} answered
                  </p>
                </div>
                {submitted && (
                  <div className="flex items-center gap-4">
                    <span className="font-mono text-base font-semibold text-[#eef2ff] tabular-nums">
                      Score: {score}/{quiz.questions.length} ({Math.round((score / quiz.questions.length) * 100)}%)
                    </span>
                    <button
                      type="button"
                      onClick={() => handleGenerate()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#2b3c5d] text-xs font-medium text-[#c7d5f0] hover:text-[#eef2ff] transition-colors whitespace-nowrap shrink-0"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      New Set
                    </button>
                  </div>
                )}
              </div>

              <div className="space-y-4">
                {quiz.questions.map((q, qIdx) => {
                  const selected = answers[qIdx];
                  const isCorrect = submitted && selected === q.correctIndex;
                  return (
                    <div
                      key={`${qIdx}-${q.question.slice(0, 16)}`}
                      className="bg-[#161f33] border border-[#1e2a42] rounded-xl p-5 space-y-3"
                    >
                      <p className="text-[15px] font-medium text-[#eef2ff] leading-relaxed">
                        <span className="font-mono text-[#647597] mr-2 tabular-nums">
                          {String(qIdx + 1).padStart(2, '0')}.
                        </span>
                        {q.question}
                      </p>

                      <div className="grid grid-cols-1 gap-2">
                        {q.options.map((opt, oIdx) => {
                          const letter = String.fromCharCode(65 + oIdx);
                          const chosen = selected === oIdx;
                          const rightOption = submitted && oIdx === q.correctIndex;
                          const wrongChosen = submitted && chosen && !rightOption;

                          let style =
                            'bg-[#0e1526] border-[#1e2a42] text-[#c7d5f0] hover:border-[#3b7ef8] hover:text-[#eef2ff]';
                          if (!submitted && chosen) {
                            style = 'bg-[#3b7ef8]/15 border-[#3b7ef8] text-[#eef2ff]';
                          } else if (rightOption) {
                            style = 'bg-[#22c55e]/12 border-[#22c55e] text-[#86efac]';
                          } else if (wrongChosen) {
                            style = 'bg-[#dc2626]/12 border-[#dc2626] text-[#fca5a5]';
                          }

                          return (
                            <button
                              key={oIdx}
                              type="button"
                              disabled={submitted}
                              onClick={() => setAnswers((prev) => ({ ...prev, [qIdx]: oIdx }))}
                              className={`flex items-center justify-between gap-3 w-full text-left px-4 py-2.5 rounded-lg border text-sm transition-colors ${style}`}
                            >
                              <span>
                                <span className="font-mono text-xs opacity-70 mr-2.5">{letter}.</span>
                                {opt}
                              </span>
                              {rightOption && <CheckCircle2 className="w-4 h-4 text-[#22c55e] shrink-0" />}
                              {wrongChosen && <XCircle className="w-4 h-4 text-[#dc2626] shrink-0" />}
                            </button>
                          );
                        })}
                      </div>

                      {submitted && (
                        <div className="pt-2 border-t border-[#1e2a42] text-sm text-[#98a8c7] leading-relaxed">
                          <span className={`font-medium mr-2 ${isCorrect ? 'text-[#4ade80]' : 'text-[#fca5a5]'}`}>
                            {isCorrect ? 'Correct.' : 'Incorrect.'}
                          </span>
                          {q.explanation}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {!submitted && (
                <div className="flex items-center justify-between pt-2">
                  <span className="text-xs text-[#647597] tabular-nums">
                    {answeredCount < quiz.questions.length
                      ? `Answer ${quiz.questions.length - answeredCount} more question(s) to grade.`
                      : 'All questions answered. Ready to grade.'}
                  </span>
                  <button
                    type="button"
                    disabled={answeredCount < quiz.questions.length}
                    onClick={handleSubmit}
                    className="px-5 py-2.5 rounded-lg bg-[#3b7ef8] hover:bg-[#2d6fe0] disabled:opacity-40 disabled:cursor-not-allowed text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0"
                  >
                    Submit &amp; Save Score
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Recent Scores strip */}
          {!quiz && quizHistory.length > 0 && (
            <div className="border-t border-[#1e2a42] pt-5">
              <h3 className="text-sm font-semibold text-[#eef2ff] mb-3">Recent Quiz Scores</h3>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-[#1e2a42] text-left text-xs text-[#647597]">
                      <th className="py-2 pr-4 font-medium">Topic</th>
                      <th className="py-2 px-4 font-medium">Difficulty</th>
                      <th className="py-2 px-4 font-medium">Date</th>
                      <th className="py-2 pl-4 font-medium text-right">Score</th>
                    </tr>
                  </thead>
                  <tbody>
                    {quizHistory
                      .slice()
                      .reverse()
                      .slice(0, 6)
                      .map((entry) => (
                        <tr key={entry.id} className="border-b border-[#1e2a42]/60 text-[#c7d5f0]">
                          <td className="py-2.5 pr-4">{entry.topic}</td>
                          <td className="py-2.5 px-4 text-[#8d9ebd]">{entry.difficulty}</td>
                          <td className="py-2.5 px-4 text-[#8d9ebd] font-mono text-xs tabular-nums">
                            {entry.date}
                          </td>
                          <td className="py-2.5 pl-4 text-right font-mono tabular-nums text-[#eef2ff]">
                            {entry.score}/{entry.total} ({entry.percentage}%)
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
