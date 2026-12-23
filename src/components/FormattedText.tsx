import React from 'react';

interface InlinePart {
  type: 'text' | 'bold' | 'code';
  value: string;
}

function parseInline(text: string): InlinePart[] {
  const parts: InlinePart[] = [];
  const regex = /(\*\*[^*]+\*\*|`[^`\n]+`)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push({ type: 'text', value: text.slice(lastIndex, match.index) });
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      parts.push({ type: 'bold', value: token.slice(2, -2) });
    } else if (token.startsWith('`') && token.endsWith('`')) {
      parts.push({ type: 'code', value: token.slice(1, -1) });
    }
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < text.length) {
    parts.push({ type: 'text', value: text.slice(lastIndex) });
  }
  return parts;
}

function renderInline(text: string, keyPrefix: string) {
  return parseInline(text).map((part, idx) => {
    const key = `${keyPrefix}-${idx}`;
    if (part.type === 'bold') {
      return (
        <strong key={key} className="font-semibold text-[#eef2ff]">
          {part.value}
        </strong>
      );
    }
    if (part.type === 'code') {
      return (
        <code
          key={key}
          className="font-mono text-[12.5px] bg-[#1c2842] border border-[#2b3c5d] text-[#93c5fd] px-1.5 py-0.5 rounded"
        >
          {part.value}
        </code>
      );
    }
    return <React.Fragment key={key}>{part.value}</React.Fragment>;
  });
}

export function FormattedText({ text }: { text: string }) {
  const lines = text.split('\n');
  const blocks: React.ReactNode[] = [];
  let listType: 'ul' | 'ol' | null = null;
  let listItems: string[] = [];

  const flushList = (keyBase: number) => {
    if (!listType || listItems.length === 0) return;
    const Tag = listType;
    blocks.push(
      <Tag
        key={`list-${keyBase}`}
        className={`${listType === 'ul' ? 'list-disc' : 'list-decimal'} pl-5 my-2 space-y-1 text-[#d7e0f5]`}
      >
        {listItems.map((item, idx) => (
          <li key={`li-${keyBase}-${idx}`} className="leading-relaxed">
            {renderInline(item, `li-${keyBase}-${idx}`)}
          </li>
        ))}
      </Tag>
    );
    listType = null;
    listItems = [];
  };

  lines.forEach((rawLine, index) => {
    const line = rawLine.trimEnd();
    if (/^[-*] /.test(line)) {
      if (listType !== 'ul') {
        flushList(index);
        listType = 'ul';
      }
      listItems.push(line.replace(/^[-*] /, ''));
      return;
    }
    if (/^\d+\. /.test(line)) {
      if (listType !== 'ol') {
        flushList(index);
        listType = 'ol';
      }
      listItems.push(line.replace(/^\d+\. /, ''));
      return;
    }
    flushList(index);
    if (line.trim() === '') {
      blocks.push(<div key={`sp-${index}`} className="h-2" />);
    } else {
      blocks.push(
        <p key={`p-${index}`} className="leading-relaxed text-[#e2e8f7]">
          {renderInline(line, `p-${index}`)}
        </p>
      );
    }
  });

  flushList(lines.length);
  return <div className="space-y-1 text-[14.5px]">{blocks}</div>;
}
