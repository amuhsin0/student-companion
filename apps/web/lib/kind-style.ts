// Colours for the kinds of study session, so a session's kind reads at a glance in Dashboard and My Planner.
const KIND_TONE: Record<string, string> = {
  learn: 'bg-blue-pale text-blue',
  study: 'bg-blue-pale text-blue',
  work: 'bg-blue-pale text-blue',
  practice: 'bg-success/15 text-success',
  revise: 'bg-ai/10 text-ai',
  flashcards: 'bg-ai/10 text-ai',
  'mock-test': 'bg-gold-soft text-gold-ink',
  'mock-review': 'bg-gold-soft text-gold-ink',
  mistakes: 'bg-gold-soft text-gold-ink',
  'final-review': 'bg-error/10 text-error',
  'final-check': 'bg-error/10 text-error',
  'keep-pace': 'bg-bg-subtle text-muted',
  student: 'bg-bg-subtle text-muted',
};

export const kindTone = (kind: string) => KIND_TONE[kind] ?? 'bg-bg-subtle text-muted';
