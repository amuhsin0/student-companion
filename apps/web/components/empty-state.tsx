import { Inbox } from 'lucide-react';

export function EmptyState({ title, body }: { title: string; body: string }) {
  return (
    <div className="flex flex-col items-center rounded-2xl border border-dashed border-line bg-surface px-6 py-16 text-center">
      <span className="app-float mb-4 grid h-12 w-12 place-items-center rounded-full bg-blue-pale text-blue"><Inbox size={22} aria-hidden /></span>
      <h2 className="text-base font-semibold text-ink">{title}</h2>
      <p className="mt-1 max-w-md text-sm text-muted">{body}</p>
    </div>
  );
}
