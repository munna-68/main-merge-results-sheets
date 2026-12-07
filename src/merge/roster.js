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

/** An ID without its last three digits (the roll number) names the batch: 12122 in 12122001. */
const batchOf = (id) => String(id).slice(0, -3);

/**
 * The department's row order (confirmed December 2026): the batch sitting the
 * exam in ID order, then re-admitted students -- IDs from any other batch -- at
 * the bottom. The batch with the most students is taken as the one sitting.
 *
 * Re-admitted students stay in the order they were given. The department's own
 * sheets do not sort them one way (3-2 has the newer batch first; the 4-2
 * student list has 057, 065, 062), so the teacher's order is left alone.
 */
export function sheetOrder(ids) {
  const tally = new Map();
  ids.forEach((id) => tally.set(batchOf(id), (tally.get(batchOf(id)) ?? 0) + 1));
  const main = [...tally].sort((a, b) => b[1] - a[1])[0]?.[0];
  const current = ids.filter((id) => batchOf(id) === main).sort((a, b) => Number(a) - Number(b));
  const rest = ids.filter((id) => batchOf(id) !== main);
  return [...current, ...rest];
}

/**
 * Who is on the sheet, and in what order.
 *
 * With a student list, the list IS the roster. Without one, the roster is
 * everyone found in the mark files. Either way the rows follow `sheetOrder`.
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
  let reordered = false;
  const extras = [];
  if (studentList) {
    const given = studentList.rows.map((row) => row.id);
    order = sheetOrder(given);
    reordered = order.some((id, i) => id !== given[i]);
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
    order = sheetOrder(order);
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

  return { students, extras, fromList: Boolean(studentList), reordered };
}
