import { normalizeSession } from '../parse/markFile.js';

const REG_WIDTH = 9;

/**
 * Registration numbers are nine digits with leading zeros ("000016698").
 * Excel drops those zeros when the cell is a number, so a NUMBER is padded
 * back. TEXT is kept exactly as typed -- if someone typed ten digits, that is
 * reported, not silently "corrected".
 */
export function formatReg(raw) {
  if (raw === null || raw === undefined) return '';
  if (typeof raw === 'number') {
    return Number.isInteger(raw) && raw > 0 ? String(raw).padStart(REG_WIDTH, '0') : '';
  }
  return String(raw).replace(/\s+/g, '').trim();
}

/**
 * Who is on the sheet, and in what order.
 *
 * With a student list, the list IS the roster, in its own order -- the
 * department keeps re-admitted students at the bottom and that order is
 * preserved. Without one, the roster is everyone found in the mark files, in
 * the order of the largest file.
 *
 * Names, registration numbers and sessions are filled from the student list
 * first, then from any mark file that happens to carry them.
 */
export function buildRoster({ studentList, markFiles, defaultSession = '', edits = {} }) {
  const known = new Map(); // id -> { name, reg, session }
  const remember = (id, patch) => {
    const entry = known.get(id) ?? { name: '', reg: '', session: '' };
    if (!entry.name && patch.name) entry.name = patch.name;
    if (!entry.reg && patch.reg) entry.reg = patch.reg;
    if (!entry.session && patch.session) entry.session = patch.session;
    known.set(id, entry);
  };
  const absorb = (file) => {
    if (!file.hasName && !file.hasReg && !file.hasSession) return;
    for (const row of file.rows) {
      remember(row.id, {
        name: row.name,
        reg: formatReg(row.reg),
        session: row.session ? normalizeSession(row.session) : '',
      });
    }
  };

  if (studentList) absorb(studentList);
  markFiles.forEach(absorb);

  let order;
  const extras = [];
  if (studentList) {
    order = studentList.rows.map((row) => row.id);
    const listed = new Set(order);
    const seenIn = new Map();
    for (const file of markFiles) {
      for (const row of file.rows) {
        if (listed.has(row.id)) continue;
        if (!seenIn.has(row.id)) seenIn.set(row.id, []);
        seenIn.get(row.id).push(file.fileName);
      }
    }
    for (const [id, fileNames] of seenIn) extras.push({ id, fileNames });
  } else {
    const bySize = [...markFiles].sort((a, b) => b.rows.length - a.rows.length);
    const seen = new Set();
    order = [];
    for (const file of bySize) {
      for (const row of file.rows) {
        if (seen.has(row.id)) continue;
        seen.add(row.id);
        order.push(row.id);
      }
    }
  }

  const students = order.map((id) => {
    const base = known.get(id) ?? { name: '', reg: '', session: '' };
    const edit = edits[id] ?? {};
    return {
      id,
      name: edit.name ?? base.name,
      reg: edit.reg ?? base.reg,
      session: edit.session ?? (base.session || defaultSession),
    };
  });

  return { students, extras, fromList: Boolean(studentList) };
}
