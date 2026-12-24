// ---- Dates as YYYY-MM-DD, worked out at UTC midnight so they never shift a day ----

export const addDays = (d: string, n: number) => {
  const t = new Date(`${d}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
};
export const weekday = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay();
/** Monday of the week that d falls in. */
export const weekStart = (d: string) => addDays(d, -((weekday(d) + 6) % 7));
/** Days from a to b. */
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

export const toMin = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
export const fromMin = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
