import React, { useState } from 'react';
import { CalendarPlus, CheckSquare, Plus, Square } from 'lucide-react';
import type { ChatMessage, DeadlineItem, PlannerTask, StudySchedule, SyllabusData } from '../types';
import { generateStudySchedule } from '../lib/api';
import { getLocalDateKey } from '../lib/dates';
import { makeId } from '../lib/storage';
import { ChatPanel } from './ChatPanel';

interface ScheduleViewProps {
  schedule: StudySchedule | null;
  onSaveSchedule: (schedule: StudySchedule | null) => void;
  onToggleBlock: (dayDate: string, blockId: string) => void;
  onAddTask: (text: string) => void;
  syllabus: SyllabusData | null;
  tasks: PlannerTask[];
  deadlines: DeadlineItem[];
  messages: ChatMessage[];
  isChatLoading: boolean;
  chatError: string | null;
  onSendChat: (text: string) => void;
  onClearChat: () => void;
  onArchiveChat?: () => void;
  chatArchiveHint?: string;
}

export function ScheduleView({
  schedule,
  onSaveSchedule,
  onToggleBlock,
  onAddTask,
  syllabus,
  tasks,
  deadlines,
  messages,
  isChatLoading,
  chatError,
  onSendChat,
  onClearChat,
  onArchiveChat,
  chatArchiveHint,
}: ScheduleViewProps) {
  const [mode, setMode] = useState<'generator' | 'chat'>('generator');
  const [goal, setGoal] = useState('Prepare systematically for upcoming exams and finish pending coursework');
  const [daysCount, setDaysCount] = useState(5);
  const [hoursPerDay, setHoursPerDay] = useState(2.5);
  const [sessionMinutes, setSessionMinutes] = useState(45);
  const [focusWindow, setFocusWindow] = useState('Evening (18:00 - 22:00)');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const remainingTopics = syllabus
    ? syllabus.units.flatMap((u) => u.topics.filter((t) => !t.completed).map((t) => t.title))
    : [];
  const pendingTasks = tasks.filter((t) => !t.done).map((t) => t.text);

  const handleGenerate = async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await generateStudySchedule({
        goal: goal.trim(),
        startDate: getLocalDateKey(),
        daysCount,
        hoursPerDay,
        sessionMinutes,
        focusWindow,
        syllabusTopics: remainingTopics,
        pendingTasks,
        deadlines: deadlines.map((d) => ({
          title: d.title,
          type: d.type,
          dueDate: d.dueDate,
          done: d.done,
        })),
      });
      const enriched: StudySchedule = {
        ...result,
        createdAt: new Date().toISOString(),
        days: (result.days || []).map((day) => ({
          ...day,
          blocks: (day.blocks || []).map((block) => ({
            ...block,
            id: makeId('blk'),
            done: false,
          })),
        })),
      };
      onSaveSchedule(enriched);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate schedule.');
    } finally {
      setLoading(false);
    }
  };

  const handleSaveBlockToTasks = (subject: string, topic: string) => {
    onAddTask(`${subject}: ${topic}`);
    setSavedNotice(`Saved "${topic}" to Study Planner tasks.`);
    setTimeout(() => setSavedNotice(null), 2400);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#1e2a42]">
        <div>
          <h2 className="font-display text-xl font-semibold tracking-tight text-[#eef2ff]">
            Study Schedule
          </h2>
          <p className="text-sm text-[#8d9ebd] mt-0.5">
            Generate a realistic day-by-day plan built around your syllabus, tasks, and deadlines.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#161f33] border border-[#1e2a42] rounded-lg shrink-0">
          <button
            type="button"
            onClick={() => setMode('generator')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              mode === 'generator' ? 'bg-[#3b7ef8] text-white' : 'text-[#8d9ebd] hover:text-[#eef2ff]'
            }`}
          >
            Schedule Builder
          </button>
          <button
            type="button"
            onClick={() => setMode('chat')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              mode === 'chat' ? 'bg-[#3b7ef8] text-white' : 'text-[#8d9ebd] hover:text-[#eef2ff]'
            }`}
          >
            Planner Chat
          </button>
        </div>
      </div>

      {mode === 'chat' ? (
        <ChatPanel
          title="Planner Assistant"
          subtitle="Adjust plans conversationally — tasks prefixed with SAVE_TASK save automatically to your planner."
          placeholder="Ask to reschedule, catch up on a missed day, or prioritize subjects..."
          messages={messages}
          isLoading={isChatLoading}
          error={chatError}
          onSend={onSendChat}
          onClear={onClearChat}
          onArchive={onArchiveChat}
          archiveHint={chatArchiveHint}
          suggestions={[
            { label: '7-day exam plan', prompt: 'Create a 7-day study schedule prioritizing my earliest deadlines.' },
            { label: '2 hours/day plan', prompt: 'I only have 2 hours a day this week — help me prioritize.' },
            { label: 'Review my tasks', prompt: 'Review my current planner tasks and tell me what to tackle first.' },
          ]}
          followups={[
            { label: 'Save to planner', prompt: 'Output the top 4 tasks using SAVE_TASK: so they save to my planner.' },
            { label: 'Catch up plan', prompt: 'I missed a study session today. How should I catch up tomorrow?' },
          ]}
        />
      ) : (
        <div className="space-y-6">
          <div className="bg-[#161f33] border border-[#1e2a42] rounded-xl p-5 space-y-4">
            <div>
              <label className="block text-xs font-medium text-[#8d9ebd] mb-1.5">
                Study Goal
              </label>
              <input
                type="text"
                value={goal}
                onChange={(e) => setGoal(e.target.value)}
                placeholder="e.g. Finish Calculus midterm prep and Physics assignment"
                className="w-full h-[42px] bg-[#0e1526] border border-[#1e2a42] focus:border-[#3b7ef8] focus:outline-none rounded-lg px-3.5 text-sm text-[#eef2ff]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#8d9ebd] mb-1.5">
                  Duration
                </label>
                <select
                  value={daysCount}
                  onChange={(e) => setDaysCount(Number(e.target.value))}
                  className="w-full h-[42px] bg-[#0e1526] border border-[#1e2a42] focus:border-[#3b7ef8] focus:outline-none rounded-lg px-3 text-sm text-[#eef2ff]"
                >
                  <option value={3}>3 days</option>
                  <option value={5}>5 days</option>
                  <option value={7}>7 days</option>
                  <option value={14}>14 days</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#8d9ebd] mb-1.5">
                  Hours per day
                </label>
                <select
                  value={hoursPerDay}
                  onChange={(e) => setHoursPerDay(Number(e.target.value))}
                  className="w-full h-[42px] bg-[#0e1526] border border-[#1e2a42] focus:border-[#3b7ef8] focus:outline-none rounded-lg px-3 text-sm text-[#eef2ff] tabular-nums"
                >
                  <option value={1}>1 hr / day</option>
                  <option value={2}>2 hrs / day</option>
                  <option value={2.5}>2.5 hrs / day</option>
                  <option value={4}>4 hrs / day</option>
                  <option value={6}>6 hrs / day</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#8d9ebd] mb-1.5">
                  Block length
                </label>
                <select
                  value={sessionMinutes}
                  onChange={(e) => setSessionMinutes(Number(e.target.value))}
                  className="w-full h-[42px] bg-[#0e1526] border border-[#1e2a42] focus:border-[#3b7ef8] focus:outline-none rounded-lg px-3 text-sm text-[#eef2ff] tabular-nums"
                >
                  <option value={30}>30 min blocks</option>
                  <option value={45}>45 min blocks</option>
                  <option value={60}>60 min blocks</option>
                  <option value={90}>90 min blocks</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#8d9ebd] mb-1.5">
                  Preferred window
                </label>
                <select
                  value={focusWindow}
                  onChange={(e) => setFocusWindow(e.target.value)}
                  className="w-full h-[42px] bg-[#0e1526] border border-[#1e2a42] focus:border-[#3b7ef8] focus:outline-none rounded-lg px-3 text-sm text-[#eef2ff]"
                >
                  <option value="Morning (07:00 - 11:00)">Morning (07:00 - 11:00)</option>
                  <option value="Afternoon (13:00 - 17:00)">Afternoon (13:00 - 17:00)</option>
                  <option value="Evening (18:00 - 22:00)">Evening (18:00 - 22:00)</option>
                  <option value="Flexible">Flexible</option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <p className="text-xs text-[#7e91b5] tabular-nums">
                Context included: {remainingTopics.length} remaining syllabus topics · {pendingTasks.length} pending tasks · {deadlines.filter((d) => !d.done).length} active deadlines
              </p>
              <button
                type="button"
                disabled={loading}
                onClick={() => void handleGenerate()}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-lg bg-[#3b7ef8] hover:bg-[#2d6fe0] disabled:opacity-40 text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0"
              >
                <CalendarPlus className="w-4 h-4" />
                {loading ? 'Building Schedule...' : 'Generate Schedule'}
              </button>
            </div>

            {error && (
              <div className="rounded-lg px-4 py-2.5 bg-[#dc2626]/10 border border-[#dc2626]/30 text-sm text-[#fca5a5]">
                {error}
              </div>
            )}
            {savedNotice && (
              <div className="rounded-lg px-4 py-2 bg-[#22c55e]/10 border border-[#22c55e]/30 text-xs text-[#86efac]">
                {savedNotice}
              </div>
            )}
          </div>

          {schedule && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <h3 className="font-display text-lg font-semibold text-[#eef2ff]">
                    {schedule.title}
                  </h3>
                  <p className="text-sm text-[#8d9ebd] mt-0.5">{schedule.strategy}</p>
                </div>
                <button
                  type="button"
                  onClick={() => onSaveSchedule(null)}
                  className="text-xs text-[#647597] hover:text-[#fca5a5] transition-colors whitespace-nowrap shrink-0"
                >
                  Clear schedule
                </button>
              </div>

              <div className="space-y-4">
                {schedule.days.map((day) => (
                  <div
                    key={day.date}
                    className="bg-[#161f33] border border-[#1e2a42] rounded-xl overflow-hidden"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 border-b border-[#1e2a42]">
                      <div className="flex items-center gap-2.5">
                        <span className="font-mono text-xs text-[#60a5fa] tabular-nums">
                          {day.dayLabel}
                        </span>
                        <span className="text-sm font-semibold text-[#eef2ff]">{day.focus}</span>
                      </div>
                      <span className="text-xs font-mono text-[#8d9ebd] tabular-nums">
                        {day.date} · {day.totalMinutes} min
                      </span>
                    </div>

                    <ul className="divide-y divide-[#1e2a42]/70">
                      {day.blocks.map((block) => (
                        <li
                          key={block.id}
                          className="flex flex-wrap sm:flex-nowrap items-start justify-between gap-3 px-5 py-3 hover:bg-[#1c2842]/50 transition-colors"
                        >
                          <div className="flex items-start gap-3 flex-1 min-w-0">
                            <button
                              type="button"
                              onClick={() => onToggleBlock(day.date, block.id)}
                              className="mt-0.5 shrink-0"
                              aria-label="Toggle block completion"
                            >
                              {block.done ? (
                                <CheckSquare className="w-4 h-4 text-[#22c55e]" />
                              ) : (
                                <Square className="w-4 h-4 text-[#647597]" />
                              )}
                            </button>
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-baseline gap-x-2 text-sm">
                                <span className="font-mono text-xs text-[#8d9ebd] tabular-nums">
                                  {block.startTime} · {block.durationMinutes}m
                                </span>
                                <span
                                  className={`font-medium ${
                                    block.done ? 'line-through text-[#647597]' : 'text-[#eef2ff]'
                                  }`}
                                >
                                  {block.subject}: {block.topic}
                                </span>
                                <span className="text-xs text-[#647597]">{block.kind}</span>
                              </div>
                              <p className="text-xs text-[#8d9ebd] mt-0.5">{block.activity}</p>
                            </div>
                          </div>

                          {block.kind !== 'Break' && (
                            <button
                              type="button"
                              onClick={() => handleSaveBlockToTasks(block.subject, block.topic)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded-md border border-[#1e2a42] text-[#98a8c7] hover:border-[#3b7ef8] hover:text-[#eef2ff] transition-colors whitespace-nowrap shrink-0"
                            >
                              <Plus className="w-3 h-3" />
                              Add Task
                            </button>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
