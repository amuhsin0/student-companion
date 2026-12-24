// Just enough of the PDF format for a document whose pages are photos: one JPEG on each A4 page, as it is, so nothing is lost and
// nothing is loaded for it. Any PDF reader can open what this writes.

export interface PdfPage { jpeg: Blob; width: number; height: number }

/** A4 in points, and the white border around a photo, which printers cannot reach anyway. */
const SHORT = 595.28;
const LONG = 841.89;
const BORDER = 14;

/** Text as PDF keeps it in any script: UTF-16, written in hexadecimal. */
const words = (s: string) => `<FEFF${[...Array(s.length).keys()].map((i) => s.charCodeAt(i).toString(16).padStart(4, '0')).join('')}>`;
const num = (n: number) => String(Math.round(n * 100) / 100);

/** Joins photos into one PDF, a page each. A wide photo gets a page on its side. */
export function photosPdf(pages: PdfPage[], title: string, made = new Date()): Blob {
  const text = new TextEncoder();
  const parts: BlobPart[] = [];
  const at: number[] = [];
  let length = 0;
  const put = (part: string | Blob) => {
    const piece = typeof part === 'string' ? text.encode(part) : part;
    parts.push(piece);
    length += piece instanceof Blob ? piece.size : piece.length;
  };
  /** Objects are numbered from 1, in the order they are written. */
  const object = (dict: string, stream?: string | Blob) => {
    at.push(length);
    put(`${at.length} 0 obj\n`);
    if (stream === undefined) put(`${dict}\n`);
    else {
      const size = typeof stream === 'string' ? stream.length : stream.size;
      put(`<<${dict} /Length ${size}>>\nstream\n`);
      put(stream);
      put('\nendstream\n');
    }
    put('endobj\n');
  };
  const first = 4;
  put('%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n');
  object('<</Type /Catalog /Pages 2 0 R /ViewerPreferences <</DisplayDocTitle true>>>>');
  object(`<</Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${first + i * 3} 0 R`).join(' ')}]>>`);
  object(`<</Title ${words(title)} /Producer (ZANORA) /CreationDate (D:${made.toISOString().slice(0, 19).replace(/[-:T]/g, '')}Z)>>`);
  pages.forEach((p, i) => {
    const [w, h] = p.width > p.height ? [LONG, SHORT] : [SHORT, LONG];
    const scale = Math.min((w - 2 * BORDER) / p.width, (h - 2 * BORDER) / p.height);
    const [pw, ph] = [p.width * scale, p.height * scale];
    const n = first + i * 3;
    object(`<</Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(w)} ${num(h)}] /Contents ${n + 1} 0 R /Resources <</XObject <</P ${n + 2} 0 R>>>>>>`);
    object('', `q ${num(pw)} 0 0 ${num(ph)} ${num((w - pw) / 2)} ${num((h - ph) / 2)} cm /P Do Q`);
    object(`/Type /XObject /Subtype /Image /Width ${p.width} /Height ${p.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode`, p.jpeg);
  });
  const table = length;
  put(`xref\n0 ${at.length + 1}\n0000000000 65535 f \n${at.map((x) => `${String(x).padStart(10, '0')} 00000 n \n`).join('')}`);
  put(`trailer\n<</Size ${at.length + 1} /Root 1 0 R /Info 3 0 R>>\nstartxref\n${table}\n%%EOF\n`);
  return new Blob(parts, { type: 'application/pdf' });
}
