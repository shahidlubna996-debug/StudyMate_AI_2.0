import React, { useEffect, useState } from 'react';
import { RotateCcw } from 'lucide-react';

interface CardItem {
  id: number;
  symbol: string;
  label: string;
  flipped: boolean;
  matched: boolean;
}

const PAIRS = [
  { symbol: '∑', label: 'Sum' },
  { symbol: 'π', label: 'Pi' },
  { symbol: 'λ', label: 'Lambda' },
  { symbol: 'Δ', label: 'Delta' },
  { symbol: 'Ω', label: 'Ohm' },
  { symbol: '∞', label: 'Infinity' },
];

function createDeck(): CardItem[] {
  const doubled = [...PAIRS, ...PAIRS].map((item, idx) => ({
    id: idx,
    symbol: item.symbol,
    label: item.label,
    flipped: false,
    matched: false,
  }));
  for (let i = doubled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [doubled[i], doubled[j]] = [doubled[j], doubled[i]];
  }
  return doubled;
}

export function BrainBreakView() {
  const [cards, setCards] = useState<CardItem[]>(() => createDeck());
  const [selected, setSelected] = useState<number[]>([]);
  const [moves, setMoves] = useState(0);
  const [locked, setLocked] = useState(false);

  const matchedPairs = cards.filter((c) => c.matched).length / 2;
  const allMatched = matchedPairs === PAIRS.length;

  useEffect(() => {
    if (selected.length !== 2) return;
    const [firstIdx, secondIdx] = selected;
    const first = cards[firstIdx];
    const second = cards[secondIdx];
    setMoves((m) => m + 1);

    if (first.symbol === second.symbol) {
      setCards((prev) =>
        prev.map((c, idx) =>
          idx === firstIdx || idx === secondIdx ? { ...c, matched: true, flipped: true } : c
        )
      );
      setSelected([]);
    } else {
      setLocked(true);
      const timer = setTimeout(() => {
        setCards((prev) =>
          prev.map((c, idx) =>
            idx === firstIdx || idx === secondIdx ? { ...c, flipped: false } : c
          )
        );
        setSelected([]);
        setLocked(false);
      }, 650);
      return () => clearTimeout(timer);
    }
  }, [selected, cards]);

  const handleFlip = (index: number) => {
    if (locked || selected.length === 2) return;
    const card = cards[index];
    if (card.flipped || card.matched) return;
    setCards((prev) =>
      prev.map((c, idx) => (idx === index ? { ...c, flipped: true } : c))
    );
    setSelected((prev) => [...prev, index]);
  };

  const reset = () => {
    setCards(createDeck());
    setSelected([]);
    setMoves(0);
    setLocked(false);
  };

  return (
    <div className="space-y-6 max-w-xl">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#1e2a42]">
        <div>
          <h2 className="font-display text-xl font-semibold tracking-tight text-[#eef2ff]">
            Brain Break
          </h2>
          <p className="text-sm text-[#8d9ebd] mt-0.5">
            Match all six math symbol pairs for a quick reset between study blocks.
          </p>
        </div>
        <button
          type="button"
          onClick={reset}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#2b3c5d] text-xs font-medium text-[#c7d5f0] hover:border-[#3b7ef8] hover:text-[#eef2ff] transition-colors whitespace-nowrap shrink-0"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          New Game
        </button>
      </div>

      <div className="flex items-center gap-6 text-sm text-[#98a8c7] font-mono tabular-nums">
        <span>Matches: {matchedPairs} / {PAIRS.length}</span>
        <span>Moves: {moves}</span>
        {allMatched && <span className="text-[#4ade80]">Completed</span>}
      </div>

      <div className="grid grid-cols-4 gap-3">
        {cards.map((card, idx) => (
          <button
            key={card.id}
            type="button"
            onClick={() => handleFlip(idx)}
            aria-label={card.flipped || card.matched ? card.label : 'Hidden card'}
            className={`aspect-square rounded-xl border text-2xl font-display font-bold transition-colors flex flex-col items-center justify-center gap-1 ${
              card.matched
                ? 'bg-[#22c55e]/12 border-[#22c55e]/50 text-[#86efac]'
                : card.flipped
                  ? 'bg-[#3b7ef8]/18 border-[#3b7ef8] text-[#eef2ff]'
                  : 'bg-[#161f33] border-[#1e2a42] text-transparent hover:border-[#2b3c5d]'
            }`}
          >
            <span>{card.flipped || card.matched ? card.symbol : '·'}</span>
            {(card.flipped || card.matched) && (
              <span className="text-[10px] font-mono font-normal opacity-80">{card.label}</span>
            )}
          </button>
        ))}
      </div>
    </div>
  );
}
