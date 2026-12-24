// The email that says something went wrong. For whoever runs ZANORA, who may not write code: what happened in plain words
// first, then the details to pass on.
import type { Source } from './clean.js';

export interface AlertRow {
  key: string;
  source: Source;
  name: string;
  message: string;
  place: string;
  detail: string;
  /** How often since the last email about it, and in all. */
  times: number;
  total: number;
  first_at: Date;
  last_at: Date;
  was: Date | null;
}

const WHAT: Record<Source, string> = {
  server: 'The server could not finish something a person asked for',
  background: 'A background job failed (such as plans, reminders, emails or files)',
  website: 'Something broke on a person’s screen',
};
/** More than this would hide the important ones. */
const SHOWN = 10;

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
/** In the time of whoever runs ZANORA. The host's logs are in UTC, three hours behind. */
const when = (d: Date) => `${d.toLocaleString('en-GB', { timeZone: 'Asia/Baghdad', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} Baghdad time`;
const often = (r: AlertRow) => `${r.times === 1 ? 'Once' : `${r.times} times`}${r.total > r.times ? ` since the last email, ${r.total} in all` : ''}, last at ${when(new Date(r.last_at))}`;

export function alertMail(rows: AlertRow[]) {
  const shown = rows.slice(0, SHOWN);
  const rest = rows.length - shown.length;
  // Nothing from the errors themselves: a crash report can be sent by anyone.
  const subject = `ZANORA: ${rows.length === 1 ? 'a problem' : `${rows.length} problems`} to look at`;
  const intro = rows.length === 1 ? 'Something went wrong in ZANORA.' : `${rows.length} things went wrong in ZANORA.`;
  const next = 'What to do: open ZANORA and see if it works for you. To get it fixed, send this email to whoever looks after the code (or paste it to Claude).';
  const why = 'You get at most one of these emails an hour, and one a day about the same problem. Names, email addresses and what people wrote are left out.';
  const more = rest ? `…and ${rest} more.` : '';

  const text = [
    intro, next, '',
    ...shown.flatMap((r, i) => [`${i + 1}. ${WHAT[r.source]}`, `   Where: ${r.place}`, `   How often: ${often(r)}`, `   Error: ${r.name}: ${r.message}`, ...r.detail.split('\n').filter(Boolean).map((l) => `     ${l}`), '']),
    ...(more ? [more, ''] : []),
    '—', why,
  ].join('\n');

  const items = shown
    .map(
      (r) => `
        <tr><td style="padding:14px 0;border-top:1px solid #e5e7eb">
          <div style="color:#111827;font-weight:600;font-size:15px">${escape(WHAT[r.source])}</div>
          <div style="color:#4b5563;font-size:14px;margin-top:4px;line-height:1.5">Where: ${escape(r.place)}<br>${escape(often(r))}</div>
          <pre style="margin:8px 0 0;padding:10px;background:#f3f4f6;border-radius:8px;color:#374151;font-size:12px;line-height:1.5;white-space:pre-wrap;word-break:break-word">${escape(`${r.name}: ${r.message}${r.detail ? `\n${r.detail}` : ''}`)}</pre>
        </td></tr>`,
    )
    .join('');
  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(subject)}</title></head>
<body style="margin:0;padding:0;background:#f3f4f6;font-family:-apple-system,'Segoe UI',Roboto,Arial,sans-serif">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f4f6;padding:24px 12px"><tr><td align="center">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:12px;padding:24px">
      <tr><td style="padding-bottom:12px"><span style="font-size:20px;font-weight:800;letter-spacing:1px;color:#2563eb">ZANORA</span></td></tr>
      <tr><td style="color:#111827;font-size:15px;line-height:1.6;padding-bottom:12px"><b>${escape(intro)}</b><br>${escape(next)}</td></tr>${items}
      ${more ? `<tr><td style="padding:12px 0;border-top:1px solid #e5e7eb;color:#4b5563;font-size:14px">${escape(more)}</td></tr>` : ''}
    </table>
    <p style="max-width:600px;color:#6b7280;font-size:12px;line-height:1.6;text-align:left">${escape(why)}</p>
  </td></tr></table>
</body></html>`;
  return { subject, text, html };
}
