import React, { useEffect, useRef, useState } from 'react';
import { Archive, Send, Trash2, Volume2, VolumeX } from 'lucide-react';
import type { ChatMessage } from '../types';
import { FormattedText } from './FormattedText';

interface ChatPanelProps {
  title: string;
  subtitle: string;
  placeholder: string;
  messages: ChatMessage[];
  suggestions: Array<{ label: string; prompt: string }>;
  followups?: Array<{ label: string; prompt: string }>;
  isLoading: boolean;
  error?: string | null;
  onSend: (text: string) => void;
  onClear: () => void;
  onArchive?: () => void;
  archiveHint?: string;
  headerExtra?: React.ReactNode;
  compact?: boolean;
}

export function ChatPanel({
  title,
  subtitle,
  placeholder,
  messages,
  suggestions,
  followups = [],
  isLoading,
  error,
  onSend,
  onClear,
  onArchive,
  archiveHint,
  headerExtra,
  compact = false,
}: ChatPanelProps) {
  const [input, setInput] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, isLoading]);

  useEffect(() => {
    return () => {
      if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    };
  }, []);

  const submit = (textToSend?: string) => {
    const clean = (textToSend ?? input).trim();
    if (!clean || isLoading) return;
    if (!textToSend) {
      setInput('');
      if (textareaRef.current) textareaRef.current.style.height = 'auto';
    }
    onSend(clean);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submit();
    }
  };

  const handleReadAloud = (msg: ChatMessage) => {
    if (!('speechSynthesis' in window)) return;
    if (speakingId === msg.id) {
      window.speechSynthesis.cancel();
      setSpeakingId(null);
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(msg.content);
    utterance.rate = 0.96;
    utterance.lang = 'en-US';
    utterance.onend = () => setSpeakingId(null);
    utterance.onerror = () => setSpeakingId(null);
    setSpeakingId(msg.id);
    window.speechSynthesis.speak(utterance);
  };

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-[#1e2a42]">
        <div className="min-w-0">
          <h2 className="font-display text-xl font-semibold tracking-tight text-[#eef2ff]">{title}</h2>
          <p className="text-sm text-[#8d9ebd] mt-0.5">{subtitle}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {headerExtra}
          {messages.length > 0 && archiveHint && (
            <span className="text-[11px] font-mono text-[#647597] tabular-nums mr-1">
              {archiveHint}
            </span>
          )}
          {messages.length > 0 && onArchive && (
            <button
              type="button"
              onClick={onArchive}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-[#1e2a42] text-[#98a8c7] hover:text-[#eef2ff] hover:border-[#3b7ef8] transition-colors whitespace-nowrap shrink-0"
            >
              <Archive className="w-3.5 h-3.5" />
              Save to History
            </button>
          )}
          {messages.length > 0 && (
            confirmClear ? (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    onClear();
                    setConfirmClear(false);
                  }}
                  className="px-3 py-1.5 text-xs font-medium rounded-md bg-[#dc2626] text-white hover:bg-[#b91c1c] transition-colors whitespace-nowrap shrink-0"
                >
                  Confirm clear
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="px-2.5 py-1.5 text-xs font-medium rounded-md border border-[#2b3c5d] text-[#98a8c7] hover:text-[#eef2ff] transition-colors whitespace-nowrap shrink-0"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-[#1e2a42] text-[#8d9ebd] hover:text-[#eef2ff] hover:border-[#2b3c5d] transition-colors whitespace-nowrap shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Clear
              </button>
            )
          )}
        </div>
      </div>

      {/* Message area */}
      <div
        className={`flex-1 overflow-y-auto py-4 space-y-4 ${
          compact ? 'min-h-[240px] max-h-[380px]' : 'min-h-[320px] max-h-[540px]'
        }`}
      >
        {messages.length === 0 && (
          <div className="py-6">
            <p className="text-xs font-medium text-[#647597] mb-3">Suggested prompts</p>
            <div className="flex flex-wrap gap-2">
              {suggestions.map((item) => (
                <button
                  key={item.label}
                  type="button"
                  onClick={() => submit(item.prompt)}
                  className="px-3.5 py-2 text-xs font-medium rounded-lg bg-[#161f33] border border-[#1e2a42] text-[#c7d5f0] hover:border-[#3b7ef8] hover:text-[#eef2ff] transition-colors whitespace-nowrap shrink-0"
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((msg) => {
          const isUser = msg.role === 'user';
          return (
            <div
              key={msg.id}
              className={`flex gap-3 ${isUser ? 'justify-end' : 'justify-start'}`}
            >
              {!isUser && (
                <div className="w-7 h-7 rounded-md bg-[#1c2842] border border-[#2b3c5d] text-[#98a8c7] flex items-center justify-center text-[11px] font-mono font-semibold shrink-0 mt-0.5">
                  AI
                </div>
              )}
              <div
                className={`max-w-[85%] rounded-lg px-4 py-3 ${
                  isUser
                    ? 'bg-[#3b7ef8] text-white text-[14.5px] leading-relaxed whitespace-pre-wrap'
                    : 'bg-[#161f33] border border-[#1e2a42] text-[#e2e8f7]'
                }`}
              >
                {isUser ? msg.content : <FormattedText text={msg.content} />}
                {!isUser && 'speechSynthesis' in window && (
                  <div className="mt-2.5 pt-2 border-t border-[#1e2a42] flex items-center justify-between gap-4">
                    <button
                      type="button"
                      onClick={() => handleReadAloud(msg)}
                      className="inline-flex items-center gap-1.5 text-xs text-[#7e91b5] hover:text-[#eef2ff] transition-colors whitespace-nowrap shrink-0"
                    >
                      {speakingId === msg.id ? (
                        <>
                          <VolumeX className="w-3.5 h-3.5" />
                          Stop audio
                        </>
                      ) : (
                        <>
                          <Volume2 className="w-3.5 h-3.5" />
                          Read aloud
                        </>
                      )}
                    </button>
                  </div>
                )}
              </div>
              {isUser && (
                <div className="w-7 h-7 rounded-md bg-[#255bc4] text-white flex items-center justify-center text-[11px] font-mono font-semibold shrink-0 mt-0.5">
                  You
                </div>
              )}
            </div>
          );
        })}

        {isLoading && messages[messages.length - 1]?.role !== 'assistant' && (
          <div className="flex gap-3 justify-start">
            <div className="w-7 h-7 rounded-md bg-[#1c2842] border border-[#2b3c5d] text-[#98a8c7] flex items-center justify-center text-[11px] font-mono font-semibold shrink-0 mt-0.5">
              AI
            </div>
            <div className="rounded-lg px-4 py-3 bg-[#161f33] border border-[#1e2a42] text-sm text-[#8d9ebd]">
              Thinking...
            </div>
          </div>
        )}

        {error && (
          <div className="rounded-lg px-4 py-3 bg-[#dc2626]/10 border border-[#dc2626]/30 text-sm text-[#fca5a5]">
            {error}
          </div>
        )}

        <div ref={endRef} />
      </div>

      {/* Follow-up actions */}
      {messages.length > 0 && followups.length > 0 && (
        <div className="flex flex-wrap gap-2 py-3 border-t border-[#1e2a42]">
          {followups.map((item) => (
            <button
              key={item.label}
              type="button"
              disabled={isLoading}
              onClick={() => submit(item.prompt)}
              className="px-3 py-1.5 text-xs font-medium rounded-md bg-[#161f33] border border-[#1e2a42] text-[#98a8c7] hover:text-[#eef2ff] hover:border-[#3b7ef8] disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
            >
              {item.label}
            </button>
          ))}
        </div>
      )}

      {/* Composer */}
      <div className="pt-3 border-t border-[#1e2a42] flex items-end gap-2.5">
        <textarea
          ref={textareaRef}
          rows={1}
          value={input}
          disabled={isLoading}
          placeholder={placeholder}
          onKeyDown={handleKeyDown}
          onChange={(e) => {
            setInput(e.target.value);
            e.target.style.height = 'auto';
            e.target.style.height = `${Math.min(e.target.scrollHeight, 140)}px`;
          }}
          className="flex-1 bg-[#0e1526] border border-[#1e2a42] focus:border-[#3b7ef8] focus:outline-none rounded-lg px-3.5 py-2.5 text-[14.5px] text-[#eef2ff] placeholder-[#5a6c8e] resize-none min-h-[44px] max-h-[140px] leading-relaxed"
        />
        <button
          type="button"
          disabled={isLoading || !input.trim()}
          onClick={() => submit()}
          className="inline-flex items-center justify-center gap-1.5 h-[44px] px-4 rounded-lg bg-[#3b7ef8] hover:bg-[#2d6fe0] disabled:opacity-40 disabled:cursor-not-allowed text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0"
        >
          <Send className="w-4 h-4" />
          <span>Send</span>
        </button>
      </div>
    </div>
  );
}
