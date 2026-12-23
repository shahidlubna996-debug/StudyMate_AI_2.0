import React, { useState } from 'react';
import { Bell, CheckSquare, Plus, Square, Trash2 } from 'lucide-react';
import type { DeadlineItem, DeadlineType, ReminderSettings } from '../types';
import { daysUntilLocal, formatDueLabel, formatReadableDate, getLocalDateKey } from '../lib/dates';
import { makeId } from '../lib/storage';

interface DeadlinesViewProps {
  deadlines: DeadlineItem[];
  onAddDeadline: (item: DeadlineItem) => void;
  onToggleDone: (id: string) => void;
  onDeleteDeadline: (id: string) => void;
  reminderSettings: ReminderSettings;
  onChangeLeadDays: (days: 1 | 3 | 7) => void;
  onResetDismissedToday: () => void;
}

type FilterKey = 'all' | 'active' | 'overdue' | 'done';

export function DeadlinesView({
  deadlines,
  onAddDeadline,
  onToggleDone,
  onDeleteDeadline,
  reminderSettings,
  onChangeLeadDays,
  onResetDismissedToday,
}: DeadlinesViewProps) {
  const [title, setTitle] = useState('');
  const [type, setType] = useState<DeadlineType>('Assignment');
  const [dueDate, setDueDate] = useState('');
  const [subject, setSubject] = useState('');
  const [filter, setFilter] = useState<FilterKey>('all');
  const [error, setError] = useState('');

  const todayKey = getLocalDateKey();

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!title.trim()) {
      setError('Please enter a deadline title.');
      return;
    }
    if (!dueDate) {
      setError('Please select a due date.');
      return;
    }
    onAddDeadline({
      id: makeId('dl'),
      title: title.trim(),
      type,
      dueDate,
      subject: subject.trim() || undefined,
      done: false,
    });
    setTitle('');
    setSubject('');
    setDueDate('');
  };

  const filtered = deadlines
    .filter((item) => {
      if (filter === 'done') return item.done;
      if (filter === 'overdue') return !item.done && item.dueDate < todayKey;
      if (filter === 'active') return !item.done && item.dueDate >= todayKey;
      return true;
    })
    .slice()
    .sort((a, b) => {
      if (a.done !== b.done) return a.done ? 1 : -1;
      return a.dueDate.localeCompare(b.dueDate);
    });

  const dismissedToday = reminderSettings.dismissedIdsByDate[todayKey] || [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-[#1e2a42]">
        <div>
          <h2 className="font-display text-xl font-semibold tracking-tight text-[#eef2ff]">
            Deadlines &amp; Reminders
          </h2>
          <p className="text-sm text-[#8d9ebd] mt-0.5">
            Track assignments, exams, and practicals using your local calendar date with automatic in-app reminders.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Bell className="w-4 h-4 text-[#647597]" />
          <label className="text-xs text-[#8d9ebd]" htmlFor="lead-days-select">
            Remind within
          </label>
          <select
            id="lead-days-select"
            value={reminderSettings.leadDays}
            onChange={(e) => onChangeLeadDays(Number(e.target.value) as 1 | 3 | 7)}
            className="h-[34px] bg-[#161f33] border border-[#1e2a42] rounded-md px-2.5 text-xs text-[#eef2ff] focus:border-[#3b7ef8] focus:outline-none"
          >
            <option value={1}>1 day</option>
            <option value={3}>3 days</option>
            <option value={7}>7 days</option>
          </select>
        </div>
      </div>

      {/* Form */}
      <form
        onSubmit={handleAdd}
        className="bg-[#161f33] border border-[#1e2a42] rounded-xl p-5 space-y-4"
      >
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-5">
            <label className="block text-xs font-medium text-[#8d9ebd] mb-1.5">Title</label>
            <input
              type="text"
              value={title}
              maxLength={80}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Physics Assignment 2"
              className="w-full h-[42px] bg-[#0e1526] border border-[#1e2a42] focus:border-[#3b7ef8] focus:outline-none rounded-lg px-3.5 text-sm text-[#eef2ff] placeholder-[#5a6c8e]"
            />
          </div>
          <div className="md:col-span-3">
            <label className="block text-xs font-medium text-[#8d9ebd] mb-1.5">Subject (optional)</label>
            <input
              type="text"
              value={subject}
              maxLength={40}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="e.g. Physics"
              className="w-full h-[42px] bg-[#0e1526] border border-[#1e2a42] focus:border-[#3b7ef8] focus:outline-none rounded-lg px-3.5 text-sm text-[#eef2ff] placeholder-[#5a6c8e]"
            />
          </div>
          <div className="md:col-span-2">
            <label className="block text-xs font-medium text-[#8d9ebd] mb-1.5">Type</label>
            <select
              value={type}
              onChange={(e) => setType(e.target.value as DeadlineType)}
              className="w-full h-[42px] bg-[#0e1526] border border-[#1e2a42] focus:border-[#3b7ef8] focus:outline-none rounded-lg px-3 text-sm text-[#eef2ff]"
            >
              <option value="Assignment">Assignment</option>
              <option value="Exam">Exam</option>
              <option value="Practical">Practical</option>
            </select>
          </div>
          <div className="md:col-span-2">
            <label className="block text-xs font-medium text-[#8d9ebd] mb-1.5">Due date</label>
            <input
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              className="w-full h-[42px] bg-[#0e1526] border border-[#1e2a42] focus:border-[#3b7ef8] focus:outline-none rounded-lg px-2.5 text-sm text-[#eef2ff]"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          {error ? (
            <p className="text-xs text-[#fca5a5]">{error}</p>
          ) : (
            <span className="text-xs text-[#647597]">
              Deadlines due within {reminderSettings.leadDays} day(s) or overdue appear in your in-app reminders.
            </span>
          )}
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#3b7ef8] hover:bg-[#2d6fe0] text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            Add Deadline
          </button>
        </div>
      </form>

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-[#161f33] border border-[#1e2a42] rounded-lg">
          {(
            [
              ['all', 'All'],
              ['active', 'Active'],
              ['overdue', 'Overdue'],
              ['done', 'Completed'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                filter === key ? 'bg-[#3b7ef8] text-white' : 'text-[#8d9ebd] hover:text-[#eef2ff]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {dismissedToday.length > 0 && (
          <button
            type="button"
            onClick={onResetDismissedToday}
            className="text-xs text-[#60a5fa] hover:text-[#93c5fd] transition-colors whitespace-nowrap shrink-0"
          >
            Restore {dismissedToday.length} snoozed reminder(s)
          </button>
        )}
      </div>

      {/* List */}
      {filtered.length === 0 ? (
        <div className="bg-[#161f33] border border-[#1e2a42] rounded-xl p-10 text-center">
          <p className="text-sm text-[#8d9ebd]">
            {filter === 'overdue'
              ? 'No overdue deadlines.'
              : filter === 'done'
                ? 'No completed deadlines yet.'
                : filter === 'active'
                  ? 'No upcoming deadlines.'
                  : 'No deadlines added yet. Add your first assignment, exam, or practical above.'}
          </p>
        </div>
      ) : (
        <div className="bg-[#161f33] border border-[#1e2a42] rounded-xl overflow-hidden">
          <ul className="divide-y divide-[#1e2a42]">
            {filtered.map((item) => {
              const daysLeft = daysUntilLocal(item.dueDate);
              const isOverdue = !item.done && daysLeft < 0;
              const isUrgent = !item.done && daysLeft >= 0 && daysLeft <= reminderSettings.leadDays;

              return (
                <li
                  key={item.id}
                  className="flex items-center justify-between gap-4 px-5 py-3.5 hover:bg-[#1c2842]/50 transition-colors"
                >
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => onToggleDone(item.id)}
                      className="mt-0.5 shrink-0"
                      aria-label={`Mark ${item.title} complete`}
                    >
                      {item.done ? (
                        <CheckSquare className="w-4 h-4 text-[#22c55e]" />
                      ) : (
                        <Square className="w-4 h-4 text-[#647597]" />
                      )}
                    </button>
                    <div className="min-w-0">
                      <p
                        className={`text-sm font-medium ${
                          item.done ? 'line-through text-[#647597]' : 'text-[#eef2ff]'
                        }`}
                      >
                        {item.title}
                      </p>
                      <p className="text-xs mt-0.5 font-mono tabular-nums text-[#8d9ebd]">
                        <span>{item.type}</span>
                        {item.subject && (
                          <>
                            <span aria-hidden="true"> · </span>
                            <span>{item.subject}</span>
                          </>
                        )}
                        <span aria-hidden="true"> · </span>
                        <span>{formatReadableDate(item.dueDate)}</span>
                        {!item.done && (
                          <>
                            <span aria-hidden="true"> · </span>
                            <span
                              className={
                                isOverdue
                                  ? 'text-[#fca5a5] font-semibold'
                                  : isUrgent
                                    ? 'text-[#fbbf24] font-semibold'
                                    : 'text-[#8d9ebd]'
                              }
                            >
                              {formatDueLabel(daysLeft)}
                            </span>
                          </>
                        )}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    aria-label="Delete deadline"
                    onClick={() => onDeleteDeadline(item.id)}
                    className="p-1.5 text-[#647597] hover:text-[#dc2626] transition-colors shrink-0"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
