'use client';

import { Monitor, Moon, Sun } from 'lucide-react';
import { useTheme, type ThemeChoice } from '@/lib/theme';
import { useI18n } from './i18n-provider';

const OPTIONS: { id: ThemeChoice; key: 'light' | 'dark' | 'device'; icon: typeof Sun }[] = [
  { id: 'light', key: 'light', icon: Sun },
  { id: 'dark', key: 'dark', icon: Moon },
  { id: 'system', key: 'device', icon: Monitor },
];

/** Light, dark, or follow the device: a small three-way switch with a pill that slides to the choice. */
export function ThemeToggle({ wide = false }: { wide?: boolean }) {
  const { t, dir } = useI18n();
  const { choice, set } = useTheme();
  const at = OPTIONS.findIndex((o) => o.id === choice);
  return (
    <div role="radiogroup" aria-label={t.theme.label} className={`relative grid grid-cols-3 rounded-xl border border-line bg-bg-subtle p-1 ${wide ? 'max-w-sm' : ''}`}>
      <span
        aria-hidden
        className="app-indicator absolute inset-y-1 start-1 rounded-lg bg-surface shadow-sm ring-1 ring-line"
        style={{ width: 'calc((100% - 0.5rem) / 3)', transform: `translateX(${at * 100 * (dir === 'rtl' ? -1 : 1)}%)` }}
      />
      {OPTIONS.map((o) => {
        const on = o.id === choice;
        return (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => set(o.id)}
            className={`relative z-10 flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-medium transition-colors ${on ? 'text-ink' : 'text-muted hover:text-ink'}`}
          >
            <span key={on ? 'on' : 'off'} className={on ? 'app-pop' : ''}><o.icon size={14} aria-hidden /></span>
            {t.theme[o.key]}
          </button>
        );
      })}
    </div>
  );
}
