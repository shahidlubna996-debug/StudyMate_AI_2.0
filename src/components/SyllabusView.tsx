import React, { useRef, useState } from 'react';
import { BookOpen, CheckSquare, FileUp, Square, Trash2 } from 'lucide-react';
import type { ChatMessage, SyllabusData } from '../types';
import { extractSyllabus } from '../lib/api';
import { fileToBase64, makeId } from '../lib/storage';
import { ChatPanel } from './ChatPanel';

interface SyllabusViewProps {
  syllabus: SyllabusData | null;
  onSaveSyllabus: (data: SyllabusData | null) => void;
  onToggleTopic: (unitId: string, topicId: string) => void;
  onQuizTopic: (topicTitle: string) => void;
  onExplainTopic: (topicTitle: string) => void;
  messages: ChatMessage[];
  isChatLoading: boolean;
  chatError: string | null;
  onSendChat: (text: string) => void;
  onClearChat: () => void;
  onArchiveChat?: () => void;
  chatArchiveHint?: string;
}

export function SyllabusView({
  syllabus,
  onSaveSyllabus,
  onToggleTopic,
  onQuizTopic,
  onExplainTopic,
  messages,
  isChatLoading,
  chatError,
  onSendChat,
  onClearChat,
  onArchiveChat,
  chatArchiveHint,
}: SyllabusViewProps) {
  const [subTab, setSubTab] = useState<'topics' | 'chat'>('topics');
  const [isDragging, setIsDragging] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pasteMode, setPasteMode] = useState(false);
  const [rawText, setRawText] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handlePdf = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
      setError('Only PDF files are supported.');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setError('PDF exceeds 10 MB. Please upload a smaller PDF or paste the syllabus text.');
      return;
    }
    setLoading(true);
    try {
      const base64Data = await fileToBase64(file);
      const parsed = await extractSyllabus({
        fileName: file.name,
        mimeType: 'application/pdf',
        base64Data,
      });
      const structured: SyllabusData = {
        fileName: file.name,
        uploadedAt: new Date().toISOString(),
        courseTitle: parsed.courseTitle || file.name.replace(/\.pdf$/i, ''),
        overview: parsed.overview || '',
        extractedText: parsed.extractedText || '',
        units: (parsed.units || []).map((u) => ({
          id: makeId('unit'),
          name: u.name,
          difficulty: u.difficulty,
          priority: u.priority,
          estimatedHours: Number(u.estimatedHours) || 2,
          topics: (u.topics || []).map((t) => ({
            id: makeId('topic'),
            title: t.title,
            summary: t.summary,
            completed: false,
          })),
        })),
      };
      onSaveSyllabus(structured);
      setSubTab('topics');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not extract syllabus.');
    } finally {
      setLoading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleExtractText = async () => {
    const clean = rawText.trim();
    if (!clean) {
      setError('Paste your syllabus text first.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const parsed = await extractSyllabus({
        fileName: 'pasted-syllabus.txt',
        rawText: clean,
      });
      const structured: SyllabusData = {
        fileName: 'Pasted Syllabus',
        uploadedAt: new Date().toISOString(),
        courseTitle: parsed.courseTitle || 'Course Syllabus',
        overview: parsed.overview || '',
        extractedText: parsed.extractedText || clean,
        units: (parsed.units || []).map((u) => ({
          id: makeId('unit'),
          name: u.name,
          difficulty: u.difficulty,
          priority: u.priority,
          estimatedHours: Number(u.estimatedHours) || 2,
          topics: (u.topics || []).map((t) => ({
            id: makeId('topic'),
            title: t.title,
            summary: t.summary,
            completed: false,
          })),
        })),
      };
      onSaveSyllabus(structured);
      setRawText('');
      setPasteMode(false);
      setSubTab('topics');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not extract topics.');
    } finally {
      setLoading(false);
    }
  };

  const totalTopics = syllabus ? syllabus.units.reduce((sum, u) => sum + u.topics.length, 0) : 0;
  const completedTopics = syllabus
    ? syllabus.units.reduce(
        (sum, u) => sum + u.topics.filter((t) => t.completed).length,
        0
      )
    : 0;
  const pct = totalTopics > 0 ? Math.round((completedTopics / totalTopics) * 100) : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#1e2a42]">
        <div>
          <h2 className="font-display text-xl font-semibold tracking-tight text-[#eef2ff]">
            Syllabus Analyzer
          </h2>
          <p className="text-sm text-[#8d9ebd] mt-0.5">
            Upload a PDF syllabus (including scanned PDFs) to extract structured topics and track mastery.
          </p>
        </div>

        {syllabus && (
          <div className="flex items-center gap-1 p-1 bg-[#161f33] border border-[#1e2a42] rounded-lg shrink-0">
            <button
              type="button"
              onClick={() => setSubTab('topics')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                subTab === 'topics' ? 'bg-[#3b7ef8] text-white' : 'text-[#8d9ebd] hover:text-[#eef2ff]'
              }`}
            >
              Topics Checklist
            </button>
            <button
              type="button"
              onClick={() => setSubTab('chat')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                subTab === 'chat' ? 'bg-[#3b7ef8] text-white' : 'text-[#8d9ebd] hover:text-[#eef2ff]'
              }`}
            >
              Syllabus Q&amp;A
            </button>
          </div>
        )}
      </div>

      {/* Upload Box */}
      {!syllabus && (
        <div className="bg-[#161f33] border border-[#1e2a42] rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-sm font-semibold text-[#eef2ff]">Import Course Syllabus</h3>
            <button
              type="button"
              onClick={() => setPasteMode((v) => !v)}
              className="text-xs font-medium text-[#60a5fa] hover:text-[#93c5fd] transition-colors whitespace-nowrap shrink-0"
            >
              {pasteMode ? 'Upload PDF instead' : 'Or paste syllabus text'}
            </button>
          </div>

          {pasteMode ? (
            <div className="space-y-3">
              <textarea
                rows={7}
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
                placeholder="Paste your course syllabus modules, units, and topics here..."
                className="w-full bg-[#0e1526] border border-[#1e2a42] focus:border-[#3b7ef8] focus:outline-none rounded-lg px-4 py-3 text-sm text-[#eef2ff] placeholder-[#5a6c8e]"
              />
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={loading || !rawText.trim()}
                  onClick={() => void handleExtractText()}
                  className="px-5 py-2.5 rounded-lg bg-[#3b7ef8] hover:bg-[#2d6fe0] disabled:opacity-40 text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0"
                >
                  {loading ? 'Extracting Topics...' : 'Extract Syllabus Topics'}
                </button>
              </div>
            </div>
          ) : (
            <div
              role="button"
              tabIndex={0}
              onClick={() => fileInputRef.current?.click()}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  fileInputRef.current?.click();
                }
              }}
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                void handlePdf(e.dataTransfer.files?.[0]);
              }}
              className={`border-2 border-dashed rounded-xl p-10 text-center cursor-pointer transition-colors ${
                isDragging
                  ? 'border-[#3b7ef8] bg-[#3b7ef8]/10'
                  : 'border-[#2b3c5d] bg-[#0e1526] hover:border-[#3b7ef8]'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,application/pdf"
                className="hidden"
                onChange={(e) => void handlePdf(e.target.files?.[0])}
              />
              <div className="flex flex-col items-center gap-2">
                <FileUp className="w-8 h-8 text-[#647597]" />
                <p className="text-sm font-medium text-[#eef2ff]">
                  {loading
                    ? 'Reading PDF and extracting structured topics...'
                    : 'Drop your syllabus PDF here, or click anywhere to browse'}
                </p>
                <p className="text-xs text-[#647597]">
                  Works with text and scanned PDFs · Up to 10 MB
                </p>
              </div>
            </div>
          )}

          {error && (
            <div className="rounded-lg px-4 py-2.5 bg-[#dc2626]/10 border border-[#dc2626]/30 text-sm text-[#fca5a5]">
              {error}
            </div>
          )}
        </div>
      )}

      {/* Loaded Syllabus */}
      {syllabus && subTab === 'topics' && (
        <div className="space-y-5">
          {/* Header summary */}
          <div className="bg-[#161f33] border border-[#1e2a42] rounded-xl p-5 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-lg font-semibold text-[#eef2ff]">
                  {syllabus.courseTitle}
                </h3>
                <p className="text-xs text-[#8d9ebd] mt-0.5 tabular-nums">
                  {syllabus.fileName} · {syllabus.units.length} units · {completedTopics}/{totalTopics} topics completed ({pct}%)
                </p>
              </div>
              <button
                type="button"
                onClick={() => onSaveSyllabus(null)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-[#2b3c5d] text-[#98a8c7] hover:text-[#fca5a5] hover:border-[#dc2626] transition-colors whitespace-nowrap shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Remove PDF
              </button>
            </div>
            {syllabus.overview && (
              <p className="text-sm text-[#c7d5f0] leading-relaxed">{syllabus.overview}</p>
            )}
            <div className="h-2 rounded-full bg-[#0e1526] overflow-hidden">
              <div
                className="h-full bg-[#3b7ef8] transition-all duration-300"
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>

          {/* Units and Topics */}
          <div className="space-y-4">
            {syllabus.units.map((unit, uIdx) => {
              const doneInUnit = unit.topics.filter((t) => t.completed).length;
              return (
                <div
                  key={unit.id}
                  className="bg-[#161f33] border border-[#1e2a42] rounded-xl overflow-hidden"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 border-b border-[#1e2a42]">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <BookOpen className="w-4 h-4 text-[#3b7ef8] shrink-0" />
                      <h4 className="font-semibold text-sm text-[#eef2ff] truncate">
                        {uIdx + 1}. {unit.name}
                      </h4>
                    </div>
                    <p className="text-xs font-mono text-[#8d9ebd] tabular-nums shrink-0">
                      {unit.difficulty} · {unit.priority} priority · ~{unit.estimatedHours}h · {doneInUnit}/{unit.topics.length} done
                    </p>
                  </div>

                  <ul className="divide-y divide-[#1e2a42]/70">
                    {unit.topics.map((topic) => (
                      <li
                        key={topic.id}
                        className="flex flex-wrap sm:flex-nowrap items-start justify-between gap-3 px-5 py-3 hover:bg-[#1c2842]/60 transition-colors"
                      >
                        <button
                          type="button"
                          onClick={() => onToggleTopic(unit.id, topic.id)}
                          className="flex items-start gap-3 text-left flex-1 min-w-0"
                        >
                          {topic.completed ? (
                            <CheckSquare className="w-4 h-4 text-[#22c55e] shrink-0 mt-0.5" />
                          ) : (
                            <Square className="w-4 h-4 text-[#647597] shrink-0 mt-0.5" />
                          )}
                          <div className="min-w-0">
                            <p
                              className={`text-sm font-medium ${
                                topic.completed
                                  ? 'line-through text-[#647597]'
                                  : 'text-[#eef2ff]'
                              }`}
                            >
                              {topic.title}
                            </p>
                            <p className="text-xs text-[#8d9ebd] mt-0.5 leading-relaxed">
                              {topic.summary}
                            </p>
                          </div>
                        </button>

                        <div className="flex items-center gap-2 shrink-0 pl-7 sm:pl-0">
                          <button
                            type="button"
                            onClick={() => onExplainTopic(topic.title)}
                            className="px-2.5 py-1 text-xs rounded-md border border-[#1e2a42] text-[#98a8c7] hover:border-[#3b7ef8] hover:text-[#eef2ff] transition-colors whitespace-nowrap shrink-0"
                          >
                            Explain
                          </button>
                          <button
                            type="button"
                            onClick={() => onQuizTopic(topic.title)}
                            className="px-2.5 py-1 text-xs rounded-md border border-[#1e2a42] text-[#98a8c7] hover:border-[#3b7ef8] hover:text-[#eef2ff] transition-colors whitespace-nowrap shrink-0"
                          >
                            Quiz
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {syllabus && subTab === 'chat' && (
        <ChatPanel
          title="Syllabus Q&A"
          subtitle={`Grounded in ${syllabus.courseTitle} (${syllabus.fileName})`}
          placeholder="Ask about exam priorities, topic connections, or revision order..."
          messages={messages}
          isLoading={isChatLoading}
          error={chatError}
          onSend={onSendChat}
          onClear={onClearChat}
          onArchive={onArchiveChat}
          archiveHint={chatArchiveHint}
          suggestions={[
            { label: 'Hardest topics', prompt: 'Which topics in my syllabus are likely to be most difficult and why?' },
            { label: 'Where to start', prompt: 'Which unit and topic should I study first based on prerequisites?' },
            { label: 'Topic connections', prompt: 'Show how the main units in this syllabus connect to each other.' },
            { label: 'Mock exam prompts', prompt: 'Generate 5 high-value exam questions covering the high-priority units.' },
          ]}
          followups={[
            { label: 'Priority order', prompt: 'If I only have one week, which topics should I prioritize?' },
            { label: 'Explain first topic', prompt: 'Explain the first high-priority topic simply with an example.' },
          ]}
        />
      )}
    </div>
  );
}
