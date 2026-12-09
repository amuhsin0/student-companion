import { z } from 'zod';

// Course materials (upload is multipart, so only its form fields are here) and the AI Tutor.

export const DocumentFields = z.object({ title: z.string().trim().min(1).max(200).optional() });
export type DocumentFields = z.infer<typeof DocumentFields>;
export const DocumentPatch = z.object({ title: z.string().trim().min(1).max(200), aiEnabled: z.boolean() }).partial();
export type DocumentPatch = z.infer<typeof DocumentPatch>;
export const DocumentSearch = z.object({ q: z.string().trim().min(2).max(200), courseId: z.uuid().optional() });
export type DocumentSearch = z.infer<typeof DocumentSearch>;

export const TUTOR_MODES = ['explain', 'simple', 'steps', 'hints'] as const;
export const TutorMode = z.enum(TUTOR_MODES);
export type TutorMode = z.infer<typeof TutorMode>;

/** A question. Without threadId it starts a new conversation; courseId limits it to one course. */
export const TutorAsk = z.object({
  threadId: z.uuid().optional(),
  courseId: z.uuid().nullish(),
  question: z.string().trim().min(1).max(4000),
  mode: TutorMode.default('explain'),
});
export type TutorAsk = z.infer<typeof TutorAsk>;

/** A University Admin's monthly AI allowance, in model tokens; null removes the limit. */
export const AiBudgetInput = z.object({ monthlyTokens: z.number().int().min(10_000).max(100_000_000_000).nullable() });
export type AiBudgetInput = z.infer<typeof AiBudgetInput>;
