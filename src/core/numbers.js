/** Bengali (U+09E6…) and Devanagari (U+0966…) digits -> ASCII. */
const LOCAL_DIGITS = /[০-৯०-९]/g;

export function asciiDigits(value) {
  return String(value).replace(LOCAL_DIGITS, (ch) => {
    const code = ch.charCodeAt(0);
    return String(code - (code >= 0x09e6 ? 0x09e6 : 0x0966));
  });
}

/** Float guard. Marks are sums of two-decimal numbers, so 1e-9 is far below real noise. */
export const EPSILON = 1e-9;

/**
 * Coerce a spreadsheet cell to a number.
 * Anything that is not unambiguously numeric ("Absent", "", "N/A", "-") is null.
 */
export function toNumber(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string') return null;
  const cleaned = asciiDigits(value)
    .replace(/[,\s ]/g, '')
    .replace(/[−–—]/g, '-');
  if (!/^-?\d*\.?\d+$/.test(cleaned)) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

/** Half-up rounding (away from zero) to `places`, matching Excel's ROUND. */
export function round(value, places = 2) {
  const factor = 10 ** places;
  const sign = value < 0 ? -1 : 1;
  return (sign * Math.floor(Math.abs(value) * factor + 0.5 + EPSILON)) / factor + 0;
}

/**
 * Excel's ROUND(x, 0) for marks: >= 0.5 rounds up, < 0.5 rounds down.
 * The epsilon guards against float dust like 64.49999999999999.
 */
export function roundMark(value) {
  return round(value, 0);
}

/** Sum that treats blanks as zero and cleans float dust. */
export function sum(values) {
  let total = 0;
  for (const v of values) {
    const n = toNumber(v);
    if (n !== null) total += n;
  }
  return round(total, 6);
}

/**
 * Canonical student ID, or null when the cell is not an ID.
 *
 * University IDs are 8 digits; anything shorter than 5 digits is a serial
 * number, a mark, or a stray figure and must never be read as a student.
 * Text containing letters ("Submitted on 30/07/2026") is refused outright.
 */
export function normalizeId(value) {
  let digits = null;
  if (typeof value === 'number') {
    if (!Number.isInteger(value) || value <= 0) return null;
    digits = String(value);
  } else if (typeof value === 'string') {
    const cleaned = asciiDigits(value).trim();
    if (!/^\d[\d\s.\-]*$/.test(cleaned)) return null;
    // "12122001.0" exported from another tool
    digits = cleaned.replace(/\.0+$/, '').replace(/\D/g, '');
    digits = digits.replace(/^0+/, '');
  }
  if (!digits || digits.length < 5 || digits.length > 12) return null;
  return digits;
}

export const isStudentId = (value) => normalizeId(value) !== null;

/** Two-decimal display. Blank stays blank: a gap is never shown as zero. */
export function fmt(value, places = 2) {
  const n = toNumber(value);
  return n === null ? '' : n.toFixed(places);
}

/** Display without trailing zeros: 12 -> "12", 12.5 -> "12.5". */
export function fmtShort(value) {
  const n = toNumber(value);
  if (n === null) return '';
  return String(round(n, 2));
}

export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "a, b, c and 4 more" */
export function listSome(items, max = 6) {
  const shown = items.slice(0, max).join(', ');
  return items.length > max ? `${shown} and ${items.length - max} more` : shown;
}
