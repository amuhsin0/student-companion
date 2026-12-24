import type { NotificationKind } from '@/lib/notifications';
import { BookOpen, Bot, ClipboardList, GraduationCap, Megaphone, type IconType } from './icons';
import type { Tone } from './ui';

/** Each kind's icon and colour. The pictures on phone notifications (public/notify) are the same. */
export const NOTIFICATION_LOOK: Record<NotificationKind, { icon: IconType; tone: Tone }> = {
  study: { icon: BookOpen, tone: 'blue' },
  exam: { icon: GraduationCap, tone: 'rose' },
  assignment: { icon: ClipboardList, tone: 'sun' },
  course: { icon: Megaphone, tone: 'emerald' },
  ai_budget: { icon: Bot, tone: 'violet' },
};
