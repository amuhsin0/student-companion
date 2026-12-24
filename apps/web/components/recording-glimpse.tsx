import { Mic } from '@/components/icons';
import type { CSSProperties } from 'react';

const BARS = [5, 9, 14, 8, 17, 12, 20, 10, 15, 7, 18, 13, 9, 16, 11, 19, 8, 13, 6, 10];

/** A lecture recording as it plays, for the public pages: its course and a moving sound wave. Decoration only. */
export function RecordingGlimpse({ title, of }: { title: string; of: string }) {
  return (
    <>
      <p className="flex items-center gap-1.5 font-semibold text-[#7c3aed]"><Mic size={16} /> {title}</p>
      <p className="mt-1 text-[#334155]">{of}</p>
      <p dir="ltr" className="mt-2 flex items-center gap-2">
        <span className="flex h-5 flex-1 items-center gap-[3px]">
          {BARS.map((h, i) => <span key={i} className="sound-bar w-[3px] rounded-full bg-gradient-to-t from-[#7c3aed] to-[#2563eb]" style={{ height: h, '--d': `${-(i * 137) % 1100}ms` } as CSSProperties} />)}
        </span>
        <span className="font-mono text-3xs font-semibold tabular-nums text-[#64748b]">24:10</span>
      </p>
    </>
  );
}
