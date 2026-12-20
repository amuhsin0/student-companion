import type { Lang } from '../config';
import { withoutMarks } from '../marks';
import { ar } from './ar';
import { ckb } from './ckb';
import { en, type Messages } from './en';
import { kmr } from './kmr';

/** Every language's messages, for the server, which sends the browser only the page's own. */
export const MESSAGES: Record<Lang, Messages> = { en, ar: withoutMarks(ar), ckb, kmr };
