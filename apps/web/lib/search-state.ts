'use client';

// Whether the search is open, and what the person searched for last (kept on this device only, and forgotten on signing out).
import { useSyncExternalStore } from 'react';

let open = false;
const listeners = new Set<() => void>();
const set = (to: boolean) => {
  if (open === to) return;
  open = to;
  listeners.forEach((l) => l());
};
export const openSearch = () => set(true);
export const closeSearch = () => set(false);
export const useSearchOpen = () => useSyncExternalStore((l) => { listeners.add(l); return () => void listeners.delete(l); }, () => open, () => false);

const KEY = 'zanora-searches';
interface Kept { user: string; list: string[] }
export function searchesOf(user: string): string[] {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Kept | null;
    return kept?.user === user && Array.isArray(kept.list) ? kept.list.filter((x) => typeof x === 'string').slice(0, 6) : [];
  } catch {
    return [];
  }
}
export function rememberSearch(user: string, q: string) {
  const text = q.trim().replace(/\s+/g, ' ').slice(0, 60);
  try {
    const list = [text, ...searchesOf(user).filter((x) => x.toLowerCase() !== text.toLowerCase())].slice(0, 6);
    localStorage.setItem(KEY, JSON.stringify({ user, list } satisfies Kept));
  } catch { /* Not remembered. */ }
}
export function forgetSearches() {
  try { localStorage.removeItem(KEY); } catch { /* Nothing was kept. */ }
}
