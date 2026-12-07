import { asciiDigits, isStudentId, normalizeId, sum, toNumber } from '../core/numbers.js';

/**
 * Understand one table of marks.
 *
 * Columns are identified by what their HEADER says, never by position. The
 * earlier version of this app took "every numeric column between the ID and the
 * Total" as a mark, which read a Registration column (000016698) as 16,698
 * marks. Here Serial, ID, Registration, Name and Session are recognised and set
 * aside first; only what is left can be a mark, and a column of
 * registration-sized numbers is refused even when its header is unhelpful.
 */

const clean = (value) =>
  value === null || value === undefined ? '' : String(value).replace(/\s+/g, ' ').trim();

const squash = (value) => clean(value).toLowerCase().replace(/[^a-z0-9]/g, '');

const ID_HEADERS = new Set([
  'id',
  'ids',
  'idno',
  'idnos',
  'idnumber',
  'idnum',
  'studentid',
  'studentsid',
  'studentidno',
  'studentidnumber',
  'roll',
  'rollno',
  'rollnumber',
  'classroll',
  'examroll',
  'studentroll',
]);
const BENGALI_ID = /আইডি|রোল/;

export function isIdHeader(cell) {
  const text = clean(cell);
  if (!text) return false;
  if (BENGALI_ID.test(text)) return true;
  return ID_HEADERS.has(squash(text));
}

/** "Total", "মোট", and the mojibake form of "মোট" found in recovered files. */
const TOTAL_RE = /total|মোট|†gvU|\bgrand\b|\bsum\b|সর্বমোট/i;
const REG_RE = /\breg|registration|রেজি/i;
const NAME_RE = /\bname\b|names\b|নাম/i;
const SESSION_RE = /session|সেশন|শিক্ষাবর্ষ/i;
const SERIAL_RE = /^(?:sl|s\.l|s\/l|serial|sr|sn)(?![a-z])|^ক্রমিক|^s\.?\s*(?:no|num|#)|^no\.?$|^#$/i;
const NOT_A_MARK_RE = /remark|comment|signature|\bsign\b|grade|letter|status|result|মন্তব্য|স্বাক্ষর/i;
/** Headers of an already-merged result sheet (CA_01, GT_4207, SGPA...). */
const MAIN_SHEET_RE = /^(CA|AP|M1|M2|ST|TC|F1|F2|AVG|GT|GP|EC|LG|MS|CT)_\w+$|^SGPA$|^CGPA$/i;

const isBlank = (cell) => cell === null || cell === undefined || clean(cell) === '';

/**
 * Find the header row: the first row, near the top, with an ID heading.
 * Falls back to the column that actually holds student IDs when a file has no
 * usable headings at all.
 */
export function findHeader(rows, maxScan = 40) {
  const limit = Math.min(maxScan, rows.length);
  for (let r = 0; r < limit; r++) {
    const row = rows[r];
    if (!row) continue;
    for (let c = 0; c < row.length; c++) {
      if (isIdHeader(row[c])) return { index: r, idCol: c, labelled: true };
    }
  }

  const counts = new Map();
  const first = new Map();
  rows.forEach((row, r) => {
    row?.forEach((cell, c) => {
      const id = normalizeId(cell);
      if (id && id.length >= 7) {
        counts.set(c, (counts.get(c) ?? 0) + 1);
        if (!first.has(c)) first.set(c, r);
      }
    });
  });
  let best = null;
  for (const [c, n] of counts) {
    if (n >= 3 && (!best || n > best.n)) best = { c, n };
  }
  if (!best) return null;
  return { index: first.get(best.c) - 1, idCol: best.c, labelled: false };
}

/**
 * The largest mark a column allows, read from its heading:
 * "(5%)", "(Out of 15)", "Total (60%)", "মোট (৬০%)", "Report 70".
 */
export function maxFromLabel(label) {
  const text = asciiDigits(label);
  let m = /\(\s*(?:out\s*of|marks?)?\s*(\d{1,3}(?:\.\d+)?)\s*%?\s*(?:marks?)?\s*\)/i.exec(text);
  if (!m) m = /out\s*of\s*(\d{1,3})/i.exec(text);
  if (!m) m = /(\d{1,3})\s*%/.exec(text);
  if (m) return Number(m[1]);
  // A bare trailing figure, "Report 70" -- but not the 1 in "Mid Term-1".
  m = /\s(\d{2,3})\s*$/.exec(text);
  if (m && Number(m[1]) >= 5 && Number(m[1]) <= 100) return Number(m[1]);
  return null;
}

function columnStats(dataRows, c) {
  const numbers = [];
  let texts = 0;
  for (const row of dataRows) {
    const cell = row[c];
    if (isBlank(cell)) continue;
    const n = toNumber(cell);
    if (n === null) texts += 1;
    else numbers.push(n);
  }
  return { numbers, texts };
}

const looksLikeSerial = (numbers, rowCount) =>
  numbers.length >= 3 &&
  numbers.length >= rowCount * 0.8 &&
  numbers.every((n, i) => n === i + 1);

const looksLikeIdentifier = (numbers) =>
  numbers.length > 0 && numbers.every((n) => Number.isInteger(n) && n >= 1000);

function classify({ c, idCol, head, sub, label, stats, rowCount }) {
  if (c === idCol) return 'id';

  const question = asciiDigits(sub || head);
  if (/^q?\s*[-.]?\s*\d{1,2}\s*[.)]?$/i.test(question) && c > idCol) {
    return stats.numbers.length ? 'mark' : 'other';
  }

  if (REG_RE.test(label)) return 'reg';
  if (SESSION_RE.test(label)) return 'session';
  if (SERIAL_RE.test(head) || SERIAL_RE.test(label)) return 'serial';
  if (TOTAL_RE.test(label)) return 'total';
  if (NAME_RE.test(label) && !/course|file|sheet/i.test(label)) return 'name';
  if (NOT_A_MARK_RE.test(label)) return 'other';
  if (c < idCol) return 'other';
  if (stats.numbers.length === 0) {
    // An unlabelled column of text right after the ID is the student's name.
    return stats.texts >= rowCount * 0.6 && !label ? 'name-guess' : 'other';
  }
  if (looksLikeIdentifier(stats.numbers)) return 'identifier';
  if (!label && looksLikeSerial(stats.numbers, rowCount)) return 'serial';
  return 'mark';
}

/**
 * Analyse a table. Returns null when it holds no student rows.
 *
 * Result:
 *   columns   every column with its role and heading
 *   marks     the mark columns, left to right
 *   totalCol  the column the file itself calls its total, or null
 *   rows      one entry per student row, in file order (duplicates included)
 *   title     the lines above the header (course code, session, examiner...)
 */
export function analyseTable(rows) {
  const header = findHeader(rows);
  if (!header) return null;
  const { index: h, idCol, labelled } = header;

  const headRow = h >= 0 ? rows[h] ?? [] : [];
  const nextRow = rows[h + 1];
  const hasSub =
    labelled &&
    Boolean(nextRow) &&
    !isStudentId(nextRow[idCol]) &&
    nextRow.some((cell, c) => {
      if (isBlank(cell)) return false;
      // Either it is text ("(Out of 05)", "মোট"), or it labels a column the row above left blank.
      return toNumber(cell) === null || isBlank(headRow[c]);
    });
  const subRow = hasSub ? nextRow : [];

  const dataRows = [];
  for (let r = h + 1 + (hasSub ? 1 : 0); r < rows.length; r++) {
    const row = rows[r];
    if (row && isStudentId(row[idCol])) dataRows.push(row);
  }
  if (dataRows.length === 0) return null;

  let width = Math.max(headRow.length, subRow.length);
  for (const row of dataRows) width = Math.max(width, row.length);

  const columns = [];
  for (let c = 0; c < width; c++) {
    const head = clean(headRow[c]);
    const sub = clean(subRow[c]);
    const label = [head, sub].filter(Boolean).join(' ');
    const stats = columnStats(dataRows, c);
    const role = classify({ c, idCol, head, sub, label, stats, rowCount: dataRows.length });
    if (role === 'other' && !label && stats.numbers.length === 0 && stats.texts === 0) continue;
    columns.push({
      index: c,
      head,
      sub,
      label: label || `Column ${c + 1}`,
      role,
      max: role === 'mark' || role === 'total' ? maxFromLabel(label) : null,
      filled: stats.numbers.length,
    });
  }

  // Only one name column: prefer a labelled one over a guessed one.
  if (columns.some((col) => col.role === 'name')) {
    columns.forEach((col) => {
      if (col.role === 'name-guess') col.role = 'other';
    });
  } else {
    const guess = columns.find((col) => col.role === 'name-guess');
    columns.forEach((col) => {
      if (col.role === 'name-guess') col.role = col === guess ? 'name' : 'other';
    });
  }

  const allMarks = columns.filter((col) => col.role === 'mark');
  const totals = columns.filter((col) => col.role === 'total' && col.filled > 0);
  const totalCol = chooseTotal(dataRows, allMarks, totals);
  const marks = totalCol ? allMarks.filter((col) => col.index < totalCol.index) : allMarks;
  const afterTotal = totalCol ? allMarks.filter((col) => col.index > totalCol.index) : [];

  const firstOf = (role) => columns.find((col) => col.role === role) ?? null;
  const nameCol = firstOf('name');
  const regCol = firstOf('reg');
  const sessionCol = firstOf('session');

  const outRows = dataRows.map((row) => {
    const values = marks.map((col) => toNumber(row[col.index]));
    const words = marks
      .map((col) => row[col.index])
      .filter((cell) => !isBlank(cell) && toNumber(cell) === null)
      .map(clean);
    const stated = totalCol ? toNumber(row[totalCol.index]) : null;
    const hasMark = values.some((v) => v !== null);
    const added = sum(values);
    return {
      id: normalizeId(row[idCol]),
      values,
      stated,
      sum: hasMark ? added : null,
      // The figure this file gives for the student: its question marks added
      // up, or the stated total when the file has no breakdown for them.
      // A total of 0 beside question cells that are all blank is an empty row
      // whose SUM formula shows 0 -- an absent student, not a mark of zero.
      mark: hasMark ? added : marks.length > 0 && stated === 0 ? null : stated,
      words,
      name: nameCol ? clean(row[nameCol.index]) : '',
      reg: regCol ? row[regCol.index] : null,
      session: sessionCol ? clean(row[sessionCol.index]) : '',
    };
  });

  const title = [];
  for (let r = 0; r < Math.max(0, h); r++) {
    const line = (rows[r] ?? []).map(clean).filter(Boolean).join(' | ');
    if (line) title.push(line);
  }

  return {
    headerIndex: h,
    labelled,
    idCol,
    columns,
    marks,
    totalCol,
    shadowTotal: findShadowTotal(dataRows, totalCol, totals),
    ignored: [
      ...columns.filter((col) => col.role === 'identifier'),
      ...afterTotal,
    ],
    rows: outRows,
    title,
    hasName: Boolean(nameCol),
    hasReg: Boolean(regCol),
    hasSession: Boolean(sessionCol),
    isMainSheet: headRow.filter((cell) => MAIN_SHEET_RE.test(clean(cell))).length >= 4,
  };
}

/**
 * Which "total" column is the real one?
 *
 * `MIS 3103 Final.xlsx` has two: a real total, and beside it a `=SUM(B:O)` that
 * counts the total twice and is exactly double. Headings cannot separate them,
 * so the column must actually equal the sum of the marks to its left.
 */
function chooseTotal(dataRows, marks, totals) {
  if (totals.length === 0) return null;
  for (const total of totals) {
    const left = marks.filter((col) => col.index < total.index);
    if (left.length === 0) continue;
    let present = 0;
    let matching = 0;
    for (const row of dataRows) {
      const stated = toNumber(row[total.index]);
      if (stated === null) continue;
      present += 1;
      if (Math.abs(stated - sum(left.map((col) => row[col.index]))) < 0.011) matching += 1;
    }
    if (present > 0 && matching / present >= 0.7) return total;
  }
  return totals[0];
}

function findShadowTotal(dataRows, totalCol, totals) {
  if (!totalCol) return null;
  for (const other of totals) {
    if (other === totalCol) continue;
    let present = 0;
    let doubled = 0;
    let example = null;
    for (const row of dataRows) {
      const a = toNumber(row[totalCol.index]);
      const b = toNumber(row[other.index]);
      if (a === null || b === null) continue;
      present += 1;
      if (a !== 0 && Math.abs(b - a * 2) < 0.011) {
        doubled += 1;
        example ??= { total: a, other: b };
      }
    }
    if (present >= 3 && doubled / present >= 0.8) return { label: other.label, ...example };
  }
  return null;
}
