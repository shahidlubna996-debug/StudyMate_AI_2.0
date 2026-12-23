import React, { useRef, useState } from 'react';
import { Copy, Check, FileText, Image as ImageIcon, RotateCw, Trash2, Upload } from 'lucide-react';
import type { ChatMessage, Flashcard, NoteRecord } from '../types';
import { analyzeNotesText, runNoteOcr } from '../lib/api';
import { compressImageForOcr, makeId } from '../lib/storage';
import { ChatPanel } from './ChatPanel';

interface NotesOcrViewProps {
  notes: NoteRecord[];
  onAddNote: (note: NoteRecord) => void;
  onDeleteNote: (id: string) => void;
  messages: ChatMessage[];
  isChatLoading: boolean;
  chatError: string | null;
  onSendChat: (text: string) => void;
  onClearChat: () => void;
  onArchiveChat?: () => void;
  chatArchiveHint?: string;
}

const ACCEPTED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

function FlashcardDeck({ cards }: { cards: Flashcard[] }) {
  const [flipped, setFlipped] = useState<Record<number, boolean>>({});
  if (cards.length === 0) return null;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h4 className="text-sm font-semibold text-[#eef2ff]">Flashcards ({cards.length})</h4>
        <span className="text-xs text-[#647597]">Click a card to flip</span>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {cards.map((card, idx) => {
          const showAnswer = Boolean(flipped[idx]);
          return (
            <button
              key={idx}
              type="button"
              onClick={() => setFlipped((prev) => ({ ...prev, [idx]: !prev[idx] }))}
              className="text-left p-4 rounded-lg bg-[#0e1526] border border-[#1e2a42] hover:border-[#3b7ef8] transition-colors min-h-[104px] flex flex-col justify-between gap-2"
            >
              <div className="flex items-center justify-between text-[11px] font-mono text-[#647597]">
                <span>{showAnswer ? 'Answer' : `Card ${idx + 1} · Question`}</span>
                <RotateCw className="w-3 h-3" />
              </div>
              <p className={`text-sm leading-relaxed ${showAnswer ? 'text-[#93c5fd]' : 'text-[#eef2ff]'}`}>
                {showAnswer ? card.answer : card.question}
              </p>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function NotesOcrView({
  notes,
  onAddNote,
  onDeleteNote,
  messages,
  isChatLoading,
  chatError,
  onSendChat,
  onClearChat,
  onArchiveChat,
  chatArchiveHint,
}: NotesOcrViewProps) {
  const [tab, setTab] = useState<'ocr' | 'paste' | 'chat'>('ocr');
  const [isDragging, setIsDragging] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pastedText, setPastedText] = useState('');
  const [activeNoteId, setActiveNoteId] = useState<string | null>(notes[0]?.id || null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const pendingOcrRef = useRef<{ ocrBase64: string; ocrMimeType: string; thumbnailDataUrl: string } | null>(null);

  const activeNote = notes.find((n) => n.id === activeNoteId) || notes[0] || null;

  const handleFileSelected = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    if (!ACCEPTED_TYPES.includes(file.type)) {
      setError('Unsupported file format. Please upload a JPG, PNG, or WEBP image.');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setError('Image is larger than 10 MB. Please choose a smaller photo or screenshot.');
      return;
    }
    setSelectedFile(file);
    try {
      const compressed = await compressImageForOcr(file);
      pendingOcrRef.current = compressed;
      setPreviewUrl(compressed.thumbnailDataUrl || null);
    } catch (err) {
      pendingOcrRef.current = null;
      setError(err instanceof Error ? err.message : 'Unable to preview image.');
    }
  };

  const handleRunOcr = async () => {
    if (!selectedFile) return;
    setProcessing(true);
    setError(null);
    try {
      const compressed = pendingOcrRef.current ?? (await compressImageForOcr(selectedFile));
      const result = await runNoteOcr({
        fileName: selectedFile.name,
        mimeType: compressed.ocrMimeType,
        base64Data: compressed.ocrBase64,
      });
      const record: NoteRecord = {
        id: makeId('note'),
        title: selectedFile.name.replace(/\.[^.]+$/, ''),
        source: 'ocr',
        detectedType: result.detectedType,
        imagePreview: compressed.thumbnailDataUrl || undefined,
        extractedText: result.extractedText,
        summary: result.summary,
        keyPoints: result.keyPoints,
        flashcards: result.flashcards,
        createdAt: new Date().toISOString(),
      };
      onAddNote(record);
      setActiveNoteId(record.id);
      setSelectedFile(null);
      setPreviewUrl(null);
      pendingOcrRef.current = null;
      if (fileInputRef.current) fileInputRef.current.value = '';
    } catch (err) {
      setError(err instanceof Error ? err.message : 'OCR processing failed.');
    } finally {
      setProcessing(false);
    }
  };

  const handleAnalyzePasted = async () => {
    const clean = pastedText.trim();
    if (!clean) {
      setError('Paste your lecture notes first.');
      return;
    }
    setProcessing(true);
    setError(null);
    try {
      const result = await analyzeNotesText(clean);
      const firstLine = clean.split('\n')[0].slice(0, 48).trim() || 'Study Notes';
      const record: NoteRecord = {
        id: makeId('note'),
        title: firstLine,
        source: 'text',
        extractedText: clean,
        summary: result.summary,
        keyPoints: result.keyPoints,
        flashcards: result.flashcards,
        createdAt: new Date().toISOString(),
      };
      onAddNote(record);
      setActiveNoteId(record.id);
      setPastedText('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to summarize notes.');
    } finally {
      setProcessing(false);
    }
  };

  const copyText = (id: string, text: string) => {
    navigator.clipboard.writeText(text).catch(() => {});
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1600);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#1e2a42]">
        <div>
          <h2 className="font-display text-xl font-semibold tracking-tight text-[#eef2ff]">
            Notes &amp; Image OCR
          </h2>
          <p className="text-sm text-[#8d9ebd] mt-0.5">
            Upload handwritten or printed note images (JPG, PNG, WEBP) to transcribe, summarize, and create flashcards.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#161f33] border border-[#1e2a42] rounded-lg shrink-0">
          {(
            [
              ['ocr', 'Image OCR'],
              ['paste', 'Paste Notes'],
              ['chat', 'Notes Chat'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setTab(id);
                setError(null);
              }}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                tab === id ? 'bg-[#3b7ef8] text-white' : 'text-[#8d9ebd] hover:text-[#eef2ff]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {tab === 'chat' ? (
        <ChatPanel
          title="Notes Assistant Chat"
          subtitle="Ask follow-up questions about your notes or request custom flashcards."
          placeholder="Ask about your notes or request flashcards..."
          messages={messages}
          isLoading={isChatLoading}
          error={chatError}
          onSend={onSendChat}
          onClear={onClearChat}
          onArchive={onArchiveChat}
          archiveHint={chatArchiveHint}
          suggestions={[
            { label: 'Flashcards from notes', prompt: 'Create flashcard-style questions from my latest notes.' },
            { label: 'Key revision points', prompt: 'What are the most important points I should revise before the exam?' },
            { label: 'Simplify concepts', prompt: 'Explain the hardest concepts in my notes using simple analogies.' },
          ]}
          followups={[
            { label: 'Simplify', prompt: 'Simplify that summary even further.' },
            { label: 'Practice questions', prompt: 'Generate 5 short-answer practice questions.' },
            { label: 'Memory tricks', prompt: 'Give me mnemonics to remember these points.' },
          ]}
        />
      ) : (
        <div className="space-y-6">
          {tab === 'ocr' ? (
            <div className="bg-[#161f33] border border-[#1e2a42] rounded-xl p-5 space-y-4">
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
                  void handleFileSelected(e.dataTransfer.files?.[0]);
                }}
                className={`border-2 border-dashed rounded-xl p-8 text-center cursor-pointer transition-colors ${
                  isDragging
                    ? 'border-[#3b7ef8] bg-[#3b7ef8]/10'
                    : 'border-[#2b3c5d] bg-[#0e1526] hover:border-[#3b7ef8]'
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={(e) => void handleFileSelected(e.target.files?.[0])}
                />
                {previewUrl && selectedFile ? (
                  <div className="space-y-3">
                    <img
                      src={previewUrl}
                      alt={selectedFile.name}
                      referrerPolicy="no-referrer"
                      className="max-h-56 mx-auto rounded-lg border border-[#1e2a42] object-contain"
                    />
                    <p className="text-xs font-mono text-[#98a8c7]">
                      {selectedFile.name} · {(selectedFile.size / 1024).toFixed(0)} KB · Click to replace
                    </p>
                  </div>
                ) : (
                  <div className="flex flex-col items-center gap-2">
                    <Upload className="w-7 h-7 text-[#647597]" />
                    <p className="text-sm font-medium text-[#eef2ff]">
                      Drop handwritten or printed note image here, or click to browse
                    </p>
                    <p className="text-xs text-[#647597]">
                      Supports JPG, PNG, and WEBP · Up to 10 MB
                    </p>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-[#7e91b5]">
                  Detects handwritten text, printed pages, formulas, and labeled diagrams.
                </p>
                <div className="flex items-center gap-2">
                  {selectedFile && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedFile(null);
                        setPreviewUrl(null);
                        if (fileInputRef.current) fileInputRef.current.value = '';
                      }}
                      className="px-3.5 py-2 text-xs font-medium rounded-lg border border-[#2b3c5d] text-[#98a8c7] hover:text-[#eef2ff] transition-colors whitespace-nowrap shrink-0"
                    >
                      Remove
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={!selectedFile || processing}
                    onClick={() => void handleRunOcr()}
                    className="px-5 py-2.5 rounded-lg bg-[#3b7ef8] hover:bg-[#2d6fe0] disabled:opacity-40 disabled:cursor-not-allowed text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0"
                  >
                    {processing ? 'Transcribing...' : 'Extract Text & Summarize'}
                  </button>
                </div>
              </div>

              {error && (
                <div className="rounded-lg px-4 py-2.5 bg-[#dc2626]/10 border border-[#dc2626]/30 text-sm text-[#fca5a5]">
                  {error}
                </div>
              )}
            </div>
          ) : (
            <div className="bg-[#161f33] border border-[#1e2a42] rounded-xl p-5 space-y-4">
              <textarea
                rows={7}
                value={pastedText}
                onChange={(e) => setPastedText(e.target.value)}
                placeholder="Paste your lecture notes, textbook excerpt, or bullet points here..."
                className="w-full bg-[#0e1526] border border-[#1e2a42] focus:border-[#3b7ef8] focus:outline-none rounded-lg px-4 py-3 text-sm text-[#eef2ff] placeholder-[#5a6c8e] leading-relaxed"
              />
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs text-[#647597] tabular-nums">
                  {pastedText.length.toLocaleString()} characters
                </span>
                <button
                  type="button"
                  disabled={!pastedText.trim() || processing}
                  onClick={() => void handleAnalyzePasted()}
                  className="px-5 py-2.5 rounded-lg bg-[#3b7ef8] hover:bg-[#2d6fe0] disabled:opacity-40 text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0"
                >
                  {processing ? 'Analyzing...' : 'Summarize & Create Flashcards'}
                </button>
              </div>
              {error && (
                <div className="rounded-lg px-4 py-2.5 bg-[#dc2626]/10 border border-[#dc2626]/30 text-sm text-[#fca5a5]">
                  {error}
                </div>
              )}
            </div>
          )}

          {/* Extracted Notes History + Active Detail */}
          {notes.length > 0 && activeNote && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 pt-2">
              <div className="lg:col-span-4 space-y-2">
                <h3 className="text-xs font-medium text-[#647597] mb-2">
                  Saved Notes ({notes.length})
                </h3>
                {notes.map((item) => (
                  <div
                    key={item.id}
                    className={`flex items-start justify-between gap-2 p-3 rounded-lg border cursor-pointer transition-colors ${
                      activeNote.id === item.id
                        ? 'bg-[#1c2842] border-[#3b7ef8]'
                        : 'bg-[#161f33] border-[#1e2a42] hover:border-[#2b3c5d]'
                    }`}
                    onClick={() => setActiveNoteId(item.id)}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-sm font-medium text-[#eef2ff]">
                        {item.source === 'ocr' ? (
                          <ImageIcon className="w-3.5 h-3.5 text-[#3b7ef8] shrink-0" />
                        ) : (
                          <FileText className="w-3.5 h-3.5 text-[#98a8c7] shrink-0" />
                        )}
                        <span className="truncate">{item.title}</span>
                      </div>
                      <p className="text-xs text-[#647597] mt-0.5">
                        {item.source === 'ocr' ? `OCR · ${item.detectedType || 'image'}` : 'Text note'}
                        {' · '}
                        {item.flashcards.length} cards
                      </p>
                    </div>
                    <button
                      type="button"
                      aria-label="Delete note"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteNote(item.id);
                      }}
                      className="text-[#647597] hover:text-[#dc2626] p-1 transition-colors shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>

              <div className="lg:col-span-8 bg-[#161f33] border border-[#1e2a42] rounded-xl p-5 space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-[#1e2a42]">
                  <div>
                    <h3 className="font-display text-lg font-semibold text-[#eef2ff]">
                      {activeNote.title}
                    </h3>
                    <p className="text-xs text-[#8d9ebd] mt-0.5">
                      {activeNote.source === 'ocr'
                        ? `Detected: ${activeNote.detectedType || 'notes'} · Extracted via OCR`
                        : 'Analyzed from pasted notes'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => copyText(activeNote.id, activeNote.extractedText)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-[#2b3c5d] text-[#c7d5f0] hover:text-[#eef2ff] transition-colors whitespace-nowrap shrink-0"
                    >
                      {copiedId === activeNote.id ? <Check className="w-3.5 h-3.5 text-[#22c55e]" /> : <Copy className="w-3.5 h-3.5" />}
                      {copiedId === activeNote.id ? 'Copied' : 'Copy text'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setTab('chat');
                        onSendChat(
                          `Based on these notes ("${activeNote.title}"), help me revise the hardest ideas:\n\n${activeNote.extractedText.slice(0, 6000)}`
                        );
                      }}
                      className="px-3 py-1.5 text-xs font-medium rounded-md bg-[#3b7ef8] hover:bg-[#2d6fe0] text-white transition-colors whitespace-nowrap shrink-0"
                    >
                      Discuss in Chat
                    </button>
                  </div>
                </div>

                {activeNote.imagePreview && (
                  <img
                    src={activeNote.imagePreview}
                    alt={activeNote.title}
                    referrerPolicy="no-referrer"
                    className="max-h-52 rounded-lg border border-[#1e2a42] object-contain bg-[#0e1526]"
                  />
                )}

                <div>
                  <h4 className="text-sm font-semibold text-[#eef2ff] mb-1.5">Summary</h4>
                  <p className="text-sm text-[#d7e0f5] leading-relaxed">{activeNote.summary}</p>
                </div>

                {activeNote.keyPoints.length > 0 && (
                  <div>
                    <h4 className="text-sm font-semibold text-[#eef2ff] mb-2">Key Revision Points</h4>
                    <ul className="list-disc pl-5 space-y-1.5 text-sm text-[#d7e0f5]">
                      {activeNote.keyPoints.map((pt, idx) => (
                        <li key={idx} className="leading-relaxed">{pt}</li>
                      ))}
                    </ul>
                  </div>
                )}

                <FlashcardDeck cards={activeNote.flashcards} />

                <div>
                  <h4 className="text-sm font-semibold text-[#eef2ff] mb-2">
                    {activeNote.source === 'ocr' ? 'OCR Transcription' : 'Original Notes'}
                  </h4>
                  <pre className="whitespace-pre-wrap font-mono text-xs text-[#b5c3df] bg-[#0e1526] border border-[#1e2a42] rounded-lg p-4 max-h-60 overflow-y-auto leading-relaxed">
                    {activeNote.extractedText}
                  </pre>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
