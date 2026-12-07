import { asciiDigits, plural } from '../core/numbers.js';
import { isCourseCode } from '../core/scheme.js';
import { FileError, readTables } from './readFile.js';
import { analyseTable } from './table.js';

/**
 * Read one dropped file and describe it: what kind of sheet it is, which course
 * and examiner it says it belongs to, and every student row in it.
 *
 * Nothing here decides where the file goes -- that is routing's job, because it
 * depends on the other files and on the course list.
 */

/* ---------------- what the file says about itself ---------------- */

const stem = (name) => String(name ?? '').replace(/\.[^.]+$/, '');

/** Every plausible course code in a piece of text, in order, without repeats. */
function codesIn(text) {
  const out = [];
  const re = /(?<![0-9])(\d{4})(?![0-9])/g;
  let m;
  while ((m = re.exec(asciiDigits(text)))) {
    if (isCourseCode(m[1]) && !out.includes(m[1])) out.push(m[1]);
  }
  return out;
}

/** Codes named in the title block. Only lines that talk about a course count. */
function codesInTitle(title) {
  const out = [];
  for (const line of title) {
    if (!/MIS|course|code|কোর্স|†Kvm©/i.test(line)) continue;
    for (const code of codesIn(line)) if (!out.includes(code)) out.push(code);
  }
  return out;
}

const SESSION_RE = /(?:session|সেশন|†mkb)[^0-9০-৯]{0,12}((?:19|20)\d{2})\s*[-–—/]+\s*((?:19|20)?\d{2})(?!\d)/i;

export function normalizeSession(text) {
  const m = /((?:19|20)\d{2})\s*[-–—/]+\s*((?:19|20)?\d{2})(?!\d)/.exec(asciiDigits(String(text ?? '')));
  if (!m) return String(text ?? '').replace(/\s+/g, ' ').trim();
  const end = m[2].length === 2 ? `${m[1].slice(0, 2)}${m[2]}` : m[2];
  return `${m[1]}-${end}`;
}

function sessionIn(title) {
  for (const line of title) {
    const m = SESSION_RE.exec(asciiDigits(line));
    if (m) return normalizeSession(`${m[1]}-${m[2]}`);
  }
  return null;
}

function courseTitleIn(title) {
  for (const line of title) {
    const m = /course\s*title\s*[:\-–]?\s*([^|]+)/i.exec(line);
    if (!m) continue;
    const text = m[1].replace(/\s+/g, ' ').trim();
    if (text && /^[\x20-\x7e]+$/.test(text)) return text;
  }
  return null;
}

const WHO = '(?:examiner|examinar|examinor|setter|marker|script)';
const FIRST_IN_TITLE = new RegExp(`(?:1\\s*st|first)\\s*${WHO}|internal\\s*${WHO}|${WHO}\\s*[-–:]?\\s*(?:1|one|i)\\b|১ম\\s*পরীক্ষক|প্রথম\\s*পরীক্ষক`, 'i');
const SECOND_IN_TITLE = new RegExp(`(?:2\\s*nd|second)\\s*${WHO}|external\\s*${WHO}|${WHO}\\s*[-–:]?\\s*(?:2|two|ii)\\b|২য়\\s*পরীক্ষক|দ্বিতীয়\\s*পরীক্ষক`, 'i');

/**
 * 1st or 2nd examiner?
 *
 * The two examiners' sheets are identical in layout, so the only evidence is a
 * line such as "2nd Examiner" in the title block, or the words in the file
 * name. "3rd Year 2nd Semester" is stripped first so it cannot be mistaken for
 * "2nd examiner".
 */
export function examinerRole(title, fileName) {
  const inTitle = { first: false, second: false };
  for (const line of title) {
    if (FIRST_IN_TITLE.test(line)) inTitle.first = true;
    if (SECOND_IN_TITLE.test(line)) inTitle.second = true;
  }
  if (inTitle.first !== inTitle.second) {
    return { role: inTitle.first ? 'first' : 'second', source: 'title' };
  }

  const name = stem(fileName)
    .toLowerCase()
    .replace(/\d\s*(?:st|nd|rd|th)\s*(?:year|yr|semester|sem|batch|mid|term)/g, ' ')
    .replace(/(?:mid|term)[\s-]*\d/g, ' ');
  const first = /(?<![a-z0-9])(?:1\s*st|first|internal)(?![a-z0-9])/.test(name) || FIRST_IN_TITLE.test(name);
  const second = /(?<![a-z0-9])(?:2\s*nd|second|external)(?![a-z0-9])/.test(name) || SECOND_IN_TITLE.test(name);
  if (first !== second) return { role: first ? 'first' : 'second', source: 'name' };
  return { role: null, source: null };
}

const CONTINUOUS_RE = /attend|উপস্থিত|mid[\s-]*(?:sem|term)|\bmid\b|class\s*test|quiz|in-?course|tutorial/i;
const REPORT_RE = /report|thesis|research|internship|dissertation|project|defen[cs]e/i;
const VIVA_RE = /viva|ভাইভা|মৌখিক/i;
const VIVA_PART_RE = /year|board|member|examiner|viva|part|বর্ষ/i;

/**
 * What kind of sheet is this?
 *   continuous  attendance / assignment / mid-semester marks
 *   report      internship or thesis: a report mark and a defence mark
 *   viva        viva-voce marks, as parts or as one total
 *   final       a final-exam script sheet: marks per question, or just a total
 *   students    a list of students with no marks at all
 */
function detectKind(table, fileName) {
  const labels = table.marks.map((col) => col.label).join(' | ');
  const context = `${table.title.join(' | ')} | ${stem(fileName)}`;

  if (table.isMainSheet) return 'students';
  if (table.marks.length === 0 && !table.totalCol) return table.hasName ? 'students' : null;

  if (CONTINUOUS_RE.test(labels)) return 'continuous';
  if (REPORT_RE.test(labels)) return 'report';
  if (table.marks.length <= 2 && /internship|thesis|research\s*paper|dissertation/i.test(context)) {
    return 'report';
  }
  if (VIVA_RE.test(context) && !/continuous|contineous/i.test(context)) return 'viva';
  if (table.marks.length >= 2 && table.marks.every((col) => VIVA_PART_RE.test(col.label))) return 'viva';
  if (/continuous|contineous|continous/i.test(context) && table.marks.length >= 3) return 'continuous';
  return 'final';
}

/* ---------------- parsing ---------------- */

function score(table) {
  // More recognised mark columns wins; a sheet with only a total still beats nothing.
  return table.marks.length * 100000 + (table.totalCol ? 50000 : 0) + table.rows.length;
}

let counter = 0;

export async function parseFile(file) {
  const fileName = file?.name ?? 'file';
  const sheets = await readTables(file);

  const candidates = [];
  for (const sheet of sheets) {
    const table = analyseTable(sheet.rows);
    if (table) candidates.push({ sheet, table });
  }
  if (candidates.length === 0) {
    throw new FileError(
      `${fileName}: no student IDs were found.`,
      'The sheet needs a column headed "ID" (or "Student ID") with the students\' ID numbers under it.',
    );
  }

  candidates.sort((a, b) => score(b.table) - score(a.table));
  const { sheet, table } = candidates[0];
  const kind = detectKind(table, fileName);
  if (!kind) {
    throw new FileError(
      `${fileName}: it has student IDs but no marks.`,
      `Looked at sheet "${sheet.name}". If the marks are there, check that their column has a heading.`,
    );
  }

  // First row wins for a repeated ID; the repeats are reported, never merged.
  const seen = new Map();
  const duplicates = [];
  const rows = [];
  for (const row of table.rows) {
    if (seen.has(row.id)) {
      if (!duplicates.includes(row.id)) duplicates.push(row.id);
      continue;
    }
    seen.set(row.id, row);
    rows.push(row);
  }

  const mismatches = [];
  if (table.totalCol && table.marks.length > 0) {
    for (const row of rows) {
      if (row.stated === null || row.sum === null) continue;
      if (Math.abs(row.stated - row.sum) > 0.011) {
        mismatches.push({ id: row.id, stated: row.stated, sum: row.sum });
      }
    }
  }

  const role = kind === 'final' ? examinerRole(table.title, fileName) : { role: null, source: null };
  const session = sessionIn(table.title);

  counter += 1;
  return {
    id: `f${counter}-${fileName}`,
    fileName,
    sheetName: sheet.name,
    otherSheets: candidates.slice(1).map((c) => c.sheet.name),
    kind,
    totalOnly: table.marks.length === 0,
    codes: { name: codesIn(stem(fileName)), content: codesInTitle(table.title) },
    role: role.role,
    roleSource: role.source,
    session,
    courseTitle: courseTitleIn(table.title),
    marks: table.marks.map((col) => ({ label: col.label, head: col.head, sub: col.sub, max: col.max })),
    total: table.totalCol ? { label: table.totalCol.label, max: table.totalCol.max } : null,
    ignored: table.ignored.map((col) => col.label),
    shadowTotal: table.shadowTotal,
    rows,
    byId: seen,
    count: rows.length,
    duplicates,
    mismatches,
    hasName: table.hasName,
    hasReg: table.hasReg,
    hasSession: table.hasSession,
    isMainSheet: table.isMainSheet,
  };
}

/** One-line description of what was read, for the file list. */
export function describeFile(file) {
  if (file.kind === 'students') return `${plural(file.count, 'student')}, no marks`;
  const what = {
    continuous: 'continuous assessment',
    final: file.totalOnly ? 'final exam, totals only' : 'final exam script',
    viva: 'viva',
    report: 'report + defence',
  }[file.kind];
  const columns = file.totalOnly ? '' : ` · ${plural(file.marks.length, 'mark column')}`;
  return `${what} · ${plural(file.count, 'student')}${columns}`;
}
