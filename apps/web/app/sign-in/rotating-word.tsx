'use client';

import { useEffect, useState } from 'react';

/** Cycles through words every few seconds, each one fading up into place. Stays on the first for people who ask for less motion. */
export function RotatingWord({ words, every = 2600 }: { words: string[]; every?: number }) {
  const [i, setI] = useState(0);
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const t = setInterval(() => setI((n) => (n + 1) % words.length), every);
    return () => clearInterval(t);
  }, [words.length, every]);
  return (
    <span className="relative inline-block">
      {/* Screen readers hear the first word only, not every change. */}
      <span className="sr-only">{words[0]}</span>
      <span key={i} aria-hidden className="welcome-word bg-gradient-to-r from-[#bfdbfe] via-white to-[#ddd6fe] bg-clip-text text-transparent">
        {words[i]}
      </span>
    </span>
  );
}
