// Number and date text for the PDF report, in id-ID style (decimal comma), shared by the model's tests and the renderer.
import { LOCALE } from "../i18n";

const round1 = (x: number) => Math.round(x * 10) / 10;

/** One decimal with a comma: 3.45 -> "3,5". */
export const num1 = (x: number) => round1(x).toFixed(1).replace(".", ",");

/** A difference with its sign: "+0,7", "−0,4" (U+2212), "0,0". */
export const signed1 = (x: number) => {
  const r = round1(x);
  return r > 0 ? `+${num1(r)}` : r < 0 ? `−${num1(-r)}` : num1(0);
};

/** Whole percent of a in b; 0 when b is 0. */
export const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : 0);

/** The local noon of a day key, so formatting never slips a day across a DST change. */
export const keyDate = (k: string) => { const [y, m, d] = k.split("-").map(Number); return new Date(y, m - 1, d, 12); };

/** "3 Nov 2026". */
export const dateLong = (k: string) => keyDate(k).toLocaleDateString(LOCALE, { day: "numeric", month: "short", year: "numeric" });

/** "Sab", "Sen", ... */
export const weekdayShort = (d: Date) => d.toLocaleDateString(LOCALE, { weekday: "short" });

/** "Nov". */
export const monthShort = (d: Date) => d.toLocaleDateString(LOCALE, { month: "short" });

/** "Sab 1 Nov", or "Sab 1 Nov 2026" with the year. */
export const dayLabel = (k: string, withYear = false) => {
  const d = keyDate(k);
  return `${weekdayShort(d)} ${d.getDate()} ${monthShort(d)}${withYear ? ` ${d.getFullYear()}` : ""}`;
};

/** "08.10" (24 hours, id-ID separator). */
export const timeOf = (ts: number, timeZone?: string) =>
  new Date(ts).toLocaleTimeString(LOCALE, { hour: "2-digit", minute: "2-digit", hourCycle: "h23", ...(timeZone ? { timeZone } : {}) });
