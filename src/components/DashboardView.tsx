import React, { useState } from 'react';
import { ArrowRight, RefreshCw } from 'lucide-react';
import type {
  AIRecommendation,
  DeadlineItem,
  PlannerTask,
  ProgressState,
  SyllabusData,
  TabId,
} from '../types';
import { generateRecommendations } from '../lib/api';
import { daysUntilLocal, formatDueLabel, getLocalDateKey, offsetLocalDateKey } from '../lib/dates';

interface DashboardViewProps {
  progress: ProgressState;
  syllabus: SyllabusData | null;
  tasks: PlannerTask[];
  deadlines: DeadlineItem[];
  recommendation: AIRecommendation | null;
  onSaveRecommendation: (rec: AIRecommendation) => void;
  onNavigate: (tab: TabId) => void;
  onStudyTopic: (topic: string) => void;
}

export function DashboardView({
  progress,
  syllabus,
  tasks,
  deadlines,
  recommendation,
  onSaveRecommendation,
  onNavigate,
  onStudyTopic,
}: DashboardViewProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const todayKey = getLocalDateKey();
  const totalSyllabusTopics = syllabus
    ? syllabus.units.reduce((sum, u) => sum + u.topics.length, 0)
    : 0;
  const completedSyllabusTopics = syllabus
    ? syllabus.units.flatMap((u) => u.topics.filter((t) => t.completed).map((t) => t.title))
    : [];
  const remainingSyllabusTopics = syllabus
    ? syllabus.units.flatMap((u) => u.topics.filter((t) => !t.completed).map((t) => t.title))
    : [];

  const quizHistory = progress.quizHistory || [];
  const avgQuizScore = quizHistory.length
    ? Math.round(quizHistory.reduce((sum, q) => sum + q.percentage, 0) / quizHistory.length)
    : null;

  const overdueDeadlines = deadlines.filter((d) => !d.done && d.dueDate < todayKey);
  const upcomingDeadlines = deadlines.filter((d) => {
    if (d.done) return false;
    const diff = daysUntilLocal(d.dueDate);
    return diff >= 0 && diff <= 7;
  });
  const pendingTasks = tasks.filter((t) => !t.done);

  const last7Days = Array.from({ length: 7 }, (_, i) => {
    const key = offsetLocalDateKey(-(6 - i));
    const [y, m, d] = key.split('-').map(Number);
    const label = new Date(y, m - 1, d).toLocaleDateString('en-GB', { weekday: 'short' });
    const count = progress.sessions[key] || 0;
    return { key, label, count, isToday: key === todayKey };
  });
  const maxSessionCount = Math.max(1, ...last7Days.map((d) => d.count));

  const nextActions: Array<{ text: string; urgency: string; tab: TabId }> = [];
  overdueDeadlines.slice(0, 2).forEach((d) => {
    nextActions.push({
      text: `Overdue: ${d.title} (${d.type}) — ${formatDueLabel(daysUntilLocal(d.dueDate))}`,
      urgency: 'Overdue',
      tab: 'deadlines',
    });
  });
  upcomingDeadlines
    .filter((d) => daysUntilLocal(d.dueDate) <= 3)
    .slice(0, 2)
    .forEach((d) => {
      nextActions.push({
        text: `Upcoming: ${d.title} (${d.type}) — ${formatDueLabel(daysUntilLocal(d.dueDate))}`,
        urgency: 'Soon',
        tab: 'deadlines',
      });
    });
  if (remainingSyllabusTopics.length > 0) {
    nextActions.push({
      text: `Continue syllabus: "${remainingSyllabusTopics[0]}"`,
      urgency: 'Syllabus',
      tab: 'syllabus',
    });
  }
  const weakQuiz = quizHistory.slice().reverse().find((q) => q.percentage < 70);
  if (weakQuiz) {
    nextActions.push({
      text: `Retake quiz on "${weakQuiz.topic}" (last score: ${weakQuiz.percentage}%)`,
      urgency: 'Review',
      tab: 'quiz',
    });
  }
  if (pendingTasks.length > 0) {
    nextActions.push({
      text: `Next task: ${pendingTasks[0].text}`,
      urgency: 'Task',
      tab: 'schedule',
    });
  }
  if (nextActions.length === 0) {
    nextActions.push({
      text: 'Start by uploading a syllabus PDF, scanning handwritten notes, or taking a graded quiz.',
      urgency: 'Start',
      tab: 'syllabus',
    });
  }

  const handleGenerateRecommendations = async () => {
    setLoading(true);
    setError(null);
    try {
      const rec = await generateRecommendations({
        today: new Date().toLocaleDateString('en-GB', {
          weekday: 'long',
          day: 'numeric',
          month: 'long',
          year: 'numeric',
        }),
        streakDays: progress.streakDays,
        totalMessages: progress.totalMessages,
        topicsStudied: progress.topicsStudied,
        completedTopics: completedSyllabusTopics,
        remainingTopics: remainingSyllabusTopics,
        quizHistory: quizHistory.map((q) => ({
          topic: q.topic,
          percentage: q.percentage,
          date: q.date,
        })),
        pendingTasks: pendingTasks.map((t) => t.text),
        overdueDeadlines: overdueDeadlines.map((d) => ({
          title: d.title,
          type: d.type,
          dueDate: d.dueDate,
          done: d.done,
        })),
        upcomingDeadlines: upcomingDeadlines.map((d) => ({
          title: d.title,
          type: d.type,
          dueDate: d.dueDate,
          done: d.done,
        })),
        hasSyllabus: Boolean(syllabus),
      });
      onSaveRecommendation({ ...rec, generatedAt: new Date().toISOString() });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not generate recommendations.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-8">
      <div className="pb-4 border-b border-[#1e2a42]">
        <h2 className="font-display text-xl font-semibold tracking-tight text-[#eef2ff]">
          Progress Dashboard
        </h2>
        <p className="text-sm text-[#8d9ebd] mt-0.5">
          Completed topics, quiz scores, 7-day study consistency, and personalized recommendations.
        </p>
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        {[
          { label: 'Study streak', value: `${progress.streakDays}d` },
          {
            label: 'Topics done',
            value:
              totalSyllabusTopics > 0
                ? `${completedSyllabusTopics.length}/${totalSyllabusTopics}`
                : `${progress.topicsStudied.length}`,
          },
          {
            label: 'Avg quiz score',
            value: avgQuizScore !== null ? `${avgQuizScore}%` : '—',
          },
          { label: 'Quizzes taken', value: `${quizHistory.length}` },
          { label: 'Notes processed', value: `${progress.notesProcessed}` },
          {
            label: overdueDeadlines.length > 0 ? 'Overdue' : 'Active deadlines',
            value: `${overdueDeadlines.length > 0 ? overdueDeadlines.length : deadlines.filter((d) => !d.done).length}`,
            warn: overdueDeadlines.length > 0,
          },
        ].map((metric) => (
          <div
            key={metric.label}
            className={`rounded-xl p-4 border ${
              metric.warn
                ? 'bg-[#dc2626]/10 border-[#dc2626]/35'
                : 'bg-[#161f33] border-[#1e2a42]'
            }`}
          >
            <p className="font-display text-2xl font-bold text-[#eef2ff] tabular-nums">
              {metric.value}
            </p>
            <p className="text-xs text-[#8d9ebd] mt-1">{metric.label}</p>
          </div>
        ))}
      </div>

      {/* AI Recommendations */}
      <section className="bg-[#161f33] border border-[#1e2a42] rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-semibold text-[#eef2ff]">
              Personalized Learning Recommendations
            </h3>
            <p className="text-xs text-[#8d9ebd] mt-0.5">
              Generated from your completed topics, quiz scores, pending tasks, and upcoming deadlines.
            </p>
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={() => void handleGenerateRecommendations()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#3b7ef8] hover:bg-[#2d6fe0] disabled:opacity-40 text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            {loading ? 'Analyzing...' : recommendation ? 'Refresh Plan' : 'Generate Plan'}
          </button>
        </div>

        {error && (
          <div className="rounded-lg px-4 py-2.5 bg-[#dc2626]/10 border border-[#dc2626]/30 text-sm text-[#fca5a5]">
            {error}
          </div>
        )}

        {recommendation && (
          <div className="space-y-5 pt-2 border-t border-[#1e2a42]">
            <div className="space-y-2">
              <p className="text-sm text-[#e2e8f7] leading-relaxed">{recommendation.assessment}</p>
              <p className="text-xs text-[#86efac]">{recommendation.strengthObservation}</p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {recommendation.urgentActions.map((action, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => onNavigate(action.targetTab)}
                  className="text-left p-4 rounded-lg bg-[#0e1526] border border-[#1e2a42] hover:border-[#3b7ef8] transition-colors flex flex-col justify-between gap-3"
                >
                  <div>
                    <p className="text-[11px] font-mono text-[#8d9ebd] mb-1">
                      Priority {idx + 1} · {action.urgency}
                    </p>
                    <p className="text-sm font-semibold text-[#eef2ff]">{action.title}</p>
                    <p className="text-xs text-[#8d9ebd] mt-1 leading-relaxed">{action.reason}</p>
                  </div>
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-[#60a5fa]">
                    Open {action.targetTab}
                    <ArrowRight className="w-3 h-3" />
                  </span>
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
              {recommendation.threeDayPlan.map((day, idx) => (
                <div key={idx} className="p-3.5 rounded-lg border border-[#1e2a42] bg-[#111827]/70">
                  <p className="text-xs font-mono text-[#60a5fa]">{day.day}</p>
                  <p className="text-sm font-medium text-[#eef2ff] mt-0.5">{day.focus}</p>
                  <ul className="list-disc pl-4 mt-2 space-y-1 text-xs text-[#98a8c7]">
                    {day.tasks.map((t, tIdx) => (
                      <li key={tIdx}>{t}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Two-Column Analytics */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Quiz Scores Chart */}
        <section className="bg-[#161f33] border border-[#1e2a42] rounded-xl p-5 space-y-4">
          <div className="flex items-baseline justify-between">
            <h3 className="text-sm font-semibold text-[#eef2ff]">Quiz Scores</h3>
            <span className="text-xs font-mono text-[#647597] tabular-nums">
              {quizHistory.length} recorded
            </span>
          </div>

          {quizHistory.length === 0 ? (
            <div className="py-8 text-center space-y-3">
              <p className="text-xs text-[#8d9ebd]">
                Take a graded quiz to track accuracy across topics.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('quiz')}
                className="px-3.5 py-2 text-xs font-medium rounded-md border border-[#2b3c5d] text-[#c7d5f0] hover:border-[#3b7ef8] hover:text-[#eef2ff] transition-colors"
              >
                Open Quiz
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {quizHistory
                .slice()
                .reverse()
                .slice(0, 6)
                .map((attempt) => (
                  <div key={attempt.id} className="space-y-1">
                    <div className="flex items-center justify-between text-xs gap-2">
                      <span className="text-[#e2e8f7] truncate">{attempt.topic}</span>
                      <span className="font-mono text-[#98a8c7] tabular-nums shrink-0">
                        {attempt.score}/{attempt.total} · {attempt.percentage}%
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-[#0e1526] overflow-hidden">
                      <div
                        className="h-full transition-all duration-300"
                        style={{
                          width: `${attempt.percentage}%`,
                          backgroundColor:
                            attempt.percentage >= 75
                              ? '#22c55e'
                              : attempt.percentage >= 50
                                ? '#d97706'
                                : '#dc2626',
                        }}
                      />
                    </div>
                  </div>
                ))}
            </div>
          )}
        </section>

        {/* 7-Day Activity */}
        <section className="bg-[#161f33] border border-[#1e2a42] rounded-xl p-5 space-y-4">
          <div className="flex items-baseline justify-between">
            <h3 className="text-sm font-semibold text-[#eef2ff]">7-Day Activity</h3>
            <span className="text-xs font-mono text-[#647597]">Study interactions</span>
          </div>

          <div className="flex items-end justify-between gap-2 h-36 pt-4">
            {last7Days.map((day) => {
              const heightPct = day.count > 0 ? Math.max(12, Math.round((day.count / maxSessionCount) * 100)) : 4;
              return (
                <div key={day.key} className="flex-1 flex flex-col items-center justify-end h-full gap-2">
                  <div className="flex-1 w-full flex items-end">
                    <div
                      title={`${day.count} interactions on ${day.key}`}
                      className={`w-full rounded-t-md transition-all ${
                        day.isToday
                          ? 'bg-[#3b7ef8]'
                          : day.count > 0
                            ? 'bg-[#2b4c8f]'
                            : 'bg-[#1e2a42]'
                      }`}
                      style={{ height: `${heightPct}%` }}
                    />
                  </div>
                  <div className="text-center leading-tight">
                    <p className="font-mono text-[10px] text-[#98a8c7] tabular-nums">{day.count}</p>
                    <p className={`font-mono text-[10px] ${day.isToday ? 'text-[#60a5fa] font-semibold' : 'text-[#647597]'}`}>
                      {day.label}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* Syllabus Progress & Next Actions */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <section className="bg-[#161f33] border border-[#1e2a42] rounded-xl p-5 space-y-3">
          <div className="flex items-baseline justify-between">
            <h3 className="text-sm font-semibold text-[#eef2ff]">Completed Syllabus Topics</h3>
            {syllabus && (
              <span className="text-xs font-mono text-[#647597] tabular-nums">
                {completedSyllabusTopics.length}/{totalSyllabusTopics}
              </span>
            )}
          </div>

          {!syllabus ? (
            <div className="py-6 text-center space-y-3">
              <p className="text-xs text-[#8d9ebd]">Upload a syllabus PDF to track unit-by-unit completion.</p>
              <button
                type="button"
                onClick={() => onNavigate('syllabus')}
                className="px-3.5 py-2 text-xs font-medium rounded-md border border-[#2b3c5d] text-[#c7d5f0] hover:border-[#3b7ef8] hover:text-[#eef2ff] transition-colors"
              >
                Upload Syllabus
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {syllabus.units.map((unit) => {
                const done = unit.topics.filter((t) => t.completed).length;
                const total = unit.topics.length;
                const pct = total > 0 ? Math.round((done / total) * 100) : 0;
                return (
                  <div key={unit.id} className="space-y-1">
                    <div className="flex items-center justify-between text-xs gap-2">
                      <span className="text-[#e2e8f7] truncate">{unit.name}</span>
                      <span className="font-mono text-[#8d9ebd] tabular-nums shrink-0">
                        {done}/{total} ({pct}%)
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-[#0e1526] overflow-hidden">
                      <div className="h-full bg-[#3b7ef8]" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="bg-[#161f33] border border-[#1e2a42] rounded-xl p-5 space-y-3">
          <h3 className="text-sm font-semibold text-[#eef2ff]">What to Do Next</h3>
          <ul className="divide-y divide-[#1e2a42]/70">
            {nextActions.slice(0, 5).map((item, idx) => (
              <li key={idx}>
                <button
                  type="button"
                  onClick={() => onNavigate(item.tab)}
                  className="w-full flex items-center justify-between gap-3 py-2.5 text-left hover:text-[#eef2ff] transition-colors"
                >
                  <span className="text-sm text-[#c7d5f0] leading-snug">{item.text}</span>
                  <span className="text-xs font-mono text-[#647597] shrink-0">{item.urgency}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      </div>

      {/* Recently Studied Topics (safe React buttons — fixes broken onclick escaping bug) */}
      {progress.topicsStudied.length > 0 && (
        <section className="bg-[#161f33] border border-[#1e2a42] rounded-xl p-5 space-y-3">
          <div className="flex items-baseline justify-between">
            <h3 className="text-sm font-semibold text-[#eef2ff]">Recently Studied Topics</h3>
            <span className="text-xs text-[#647597]">Select any topic to explore deeper</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {progress.topicsStudied
              .slice()
              .reverse()
              .slice(0, 12)
              .map((topic) => (
                <button
                  key={topic}
                  type="button"
                  onClick={() => onStudyTopic(topic)}
                  className="px-3.5 py-1.5 text-xs font-medium rounded-lg bg-[#0e1526] border border-[#1e2a42] text-[#c7d5f0] hover:border-[#3b7ef8] hover:text-[#eef2ff] transition-colors"
                >
                  {topic}
                </button>
              ))}
          </div>
        </section>
      )}
    </div>
  );
}
