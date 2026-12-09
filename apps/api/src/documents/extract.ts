import { extractText, getDocumentProxy } from 'unpdf';

// Turning an uploaded file into text per page, and pages into passages for search.

export const MAX_BYTES = 15 * 1024 * 1024;
export const MAX_PAGES = 500;
/** Roughly a paragraph or two: long enough to make sense alone, short enough to quote. */
export const PASSAGE_CHARS = 1000;

export type Kind = 'pdf' | 'text';

export class ExtractError extends Error {}

/** What the file really is, from its first bytes and name (the browser's type is not trusted). */
export function kindOf(bytes: Buffer, filename: string): Kind | null {
  if (bytes.subarray(0, 5).toString('latin1') === '%PDF-') return 'pdf';
  if (/\.(txt|md|markdown)$/i.test(filename) && !bytes.includes(0)) return 'text';
  return null;
}

export const mimeOf = (k: Kind, filename: string) => (k === 'pdf' ? 'application/pdf' : /\.(md|markdown)$/i.test(filename) ? 'text/markdown' : 'text/plain');

/** The text of each page. A text file is one page. */
export async function extractPages(bytes: Buffer, kind: Kind): Promise<string[]> {
  if (kind === 'text') return [bytes.toString('utf8')];
  let pdf;
  try {
    pdf = await getDocumentProxy(new Uint8Array(bytes));
  } catch {
    throw new ExtractError('This PDF could not be read. It may be damaged or password-protected.');
  }
  if (pdf.numPages > MAX_PAGES) throw new ExtractError(`This PDF has ${pdf.numPages} pages; the limit is ${MAX_PAGES}.`);
  const { text } = await extractText(pdf, { mergePages: false });
  return text;
}

const clean = (s: string) => s.replace(/\u0000/g, '').replace(/[ \t\f\v]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();

/** Splits each page into passages of about PASSAGE_CHARS, breaking at a paragraph, sentence or space. */
export function passages(pages: string[]): { page: number; position: number; text: string }[] {
  const out: { page: number; position: number; text: string }[] = [];
  pages.forEach((raw, i) => {
    let rest = clean(raw);
    while (rest.length) {
      let cut = rest.length;
      if (rest.length > PASSAGE_CHARS * 1.3) {
        const window = rest.slice(0, PASSAGE_CHARS);
        const at = Math.max(window.lastIndexOf('\n'), window.lastIndexOf('. '), window.lastIndexOf('? '), window.lastIndexOf('! '));
        cut = at > PASSAGE_CHARS * 0.5 ? at + 1 : Math.max(window.lastIndexOf(' '), PASSAGE_CHARS * 0.5);
      }
      const text = rest.slice(0, cut).trim();
      if (text) out.push({ page: i + 1, position: out.length, text });
      rest = rest.slice(cut).trim();
    }
  });
  return out;
}
