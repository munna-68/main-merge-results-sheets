import { grade } from '../core/grades.js';
import { round, roundMark, sum } from '../core/numbers.js';
import {
  REPORT_PARTS,
  VIVA_PARTS,
  VIVA_PART_MAX,
  columnName,
  programmeOf,
  tokensFor,
} from '../core/scheme.js';

/**
 * The arithmetic, exactly as the department's own result workbook does it:
 *
 *   Theory course   ST  = sum of the continuous-assessment parts
 *                   AVG = (1st examiner + 2nd examiner) / 2
 *                   GT  = ROUND(ST + AVG, 0)
 *   Viva            GT  = ROUND(V1 + V2 + V3 + V4, 0)
 *   Internship      GT  = ROUND(report + defence, 0)
 *   Every course    GP, LG from the grade scale;  EC = GP x credit
 *   SGPA            ROUND( sum(GP x credit) / sum(credit), 2 )
 *
 * A blank mark is written as a blank cell and counts as zero in the sums, which
 * is what the workbook's formulas do.
 *
 * Absent (confirmed by the department, December 2026): a student with no final
 * exam mark from either examiner -- or no mark at all in a viva or internship
 * file -- gets the word "Absent" in the letter-grade column, with grade point
 * and earned credit 0. A typed 0 is a mark, not an absence. Every such student
 * is listed on screen so nobody is marked absent by a mistyped ID.
 */

export const ABSENT = 'Absent';

const MID_ORDINAL = (n) =>
  new RegExp(
    n === 1
      ? '(?:1\\s*st|first|১ম)\\s*mid|mid[a-z\\s-]*?(?:1|one|i)(?![0-9a-z])'
      : '(?:2\\s*nd|second|২য়)\\s*mid|mid[a-z\\s-]*?(?:2|two|ii)(?![0-9a-z])',
    'i',
  );

/**
 * Match a continuous-assessment file's columns to the programme's parts.
 * Headings decide when they are clear; otherwise the usual left-to-right order
 * is assumed, but only when the number of columns is exactly right.
 */
export function mapComponents(file, programmeId) {
  const parts = programmeOf(programmeId).components;
  const labels = file.marks.map((m) => m.label);
  const count = labels.length;
  const find = (re) => labels.map((l, i) => (re.test(l) ? i : -1)).filter((i) => i >= 0);

  let byLabel = null;
  if (programmeId === 'MBA') {
    const picks = {
      CA: find(/attend|উপস্থিত/i),
      A: find(/assign/i),
      CT: find(/class\s*test|quiz|in-?course|\bct\b|tutorial/i),
      P: find(/present/i),
      MS: find(/mid/i),
    };
    const flat = parts.map((p) => picks[p.prefix]);
    if (flat.every((list) => list.length === 1) && new Set(flat.map((l) => l[0])).size === parts.length) {
      byLabel = flat.map((l) => l[0]);
    }
  } else {
    const ca = find(/attend|উপস্থিত/i);
    const mids = find(/mid/i).filter((i) => !ca.includes(i));
    const rest = labels.map((_, i) => i).filter((i) => !ca.includes(i) && !mids.includes(i));
    if (ca.length === 1 && mids.length === 2 && rest.length === 1) {
      let [m1, m2] = mids;
      if (MID_ORDINAL(2).test(labels[m1]) && MID_ORDINAL(1).test(labels[m2])) [m1, m2] = [m2, m1];
      byLabel = [ca[0], rest[0], m1, m2];
    }
  }

  if (byLabel) return { indexes: byLabel, how: 'headings' };
  if (count === parts.length) return { indexes: parts.map((_, i) => i), how: 'order' };
  return {
    indexes: null,
    problem: `It has ${count} mark column${count === 1 ? '' : 's'} (${labels.join(', ') || 'none'}), but ${
      programmeOf(programmeId).label
    } continuous assessment needs ${parts.length}: ${parts.map((p) => p.label).join(', ')}.`,
  };
}

/** Which of an internship/thesis file's two columns is the report and which the defence. */
export function mapReportParts(file) {
  const labels = file.marks.map((m) => m.label);
  if (labels.length !== 2) return null;
  const isReport = (l) => /report|thesis|research|paper|internship|dissertation|written|70/i.test(l);
  const isDefence = (l) => /viva|defen|present|oral|30/i.test(l);
  if (isReport(labels[1]) && isDefence(labels[0]) && !isReport(labels[0])) return [1, 0];
  return [0, 1];
}

/**
 * Plan one course: its columns, and a function that produces every cell for a
 * student. `files` is { continuous, first, second } or { marks }.
 */
export function planCourse({ course, programmeId, files }) {
  const programme = programmeOf(programmeId);
  const credit = Number(course.credit) || 0;
  const code = course.code;
  const name = (token) => columnName(token, code);
  const tokens = tokensFor(course.type, programmeId);
  const problems = [];

  const finish = (cells, gt, absent) => {
    const g = absent ? { gp: 0, lg: ABSENT } : grade(gt);
    cells[name('GP_')] = g.gp;
    cells[name('EC_')] = round(g.gp * credit, 4);
    cells[name('LG_')] = g.lg;
    return { gp: g.gp, lg: g.lg, absent };
  };

  const notes = [];
  const base = { course, credit, tokens, header: tokens.map(name), problems, notes };

  /* ---------------- theory ---------------- */
  if (course.type === 'regular') {
    const parts = programme.components;
    const mapping = files.continuous ? mapComponents(files.continuous, programmeId) : null;
    if (mapping?.problem) {
      problems.push({
        code: 'continuous-columns',
        title: `MIS ${code} continuous assessment: the columns do not match`,
        detail: `${files.continuous.fileName}: ${mapping.problem}`,
      });
    }

    const formulas = {
      [name('ST_')]: (ref) => `SUM(${ref(name(`${parts[0].prefix}_`))}:${ref(name(`${parts[parts.length - 1].prefix}_`))})`,
      [name('AVG_')]: (ref) => `SUM(${ref(name('F1_'))}:${ref(name('F2_'))})/2`,
      [name('GT_')]: (ref) => `ROUND(SUM(${ref(name('ST_'))},${ref(name('AVG_'))}),0)`,
    };
    // Absent = neither examiner has a mark. COUNT ignores blank cells.
    const absentTest = (ref) => `COUNT(${ref(name('F1_'))}:${ref(name('F2_'))})=0`;

    const cellsFor = (id) => {
      const cells = Object.fromEntries(base.header.map((h) => [h, null]));
      const over = [];
      const cont = mapping?.indexes ? files.continuous.byId.get(id) : null;
      const values = parts.map((_, i) => (cont ? cont.values[mapping.indexes[i]] ?? null : null));
      parts.forEach((part, i) => {
        cells[name(`${part.prefix}_`)] = values[i];
        if (values[i] !== null && (values[i] > part.max || values[i] < 0)) {
          over.push({ column: name(`${part.prefix}_`), value: values[i], max: part.max });
        }
      });
      const st = sum(values);
      cells[name('ST_')] = st;

      const f1 = files.first?.byId.get(id)?.mark ?? null;
      const f2 = files.second?.byId.get(id)?.mark ?? null;
      cells[name('F1_')] = f1;
      cells[name('F2_')] = f2;
      [['F1_', f1], ['F2_', f2]].forEach(([token, value]) => {
        if (value !== null && (value > programme.finalOutOf || value < 0)) {
          over.push({ column: name(token), value, max: programme.finalOutOf });
        }
      });

      const avg = ((f1 ?? 0) + (f2 ?? 0)) / 2;
      cells[name('AVG_')] = avg;
      const gt = roundMark(st + avg);
      cells[name('GT_')] = gt;
      if (gt > 100) over.push({ column: name('GT_'), value: gt, max: 100 });

      return {
        cells,
        gt,
        // absent only once an examiner's file is in: a missing file is not an absence
        ...finish(cells, gt, Boolean(files.first || files.second) && f1 === null && f2 === null),
        over,
        missing: {
          continuous: values.every((v) => v === null),
          first: f1 === null,
          second: f2 === null,
        },
        gap: f1 !== null && f2 !== null ? Math.abs(f1 - f2) : null,
      };
    };

    return { ...base, formulas, absentTest, cellsFor };
  }

  /* ---------------- viva and internship / thesis ---------------- */
  const file = files.marks ?? null;
  const isViva = course.type === 'viva';
  const partColumns = isViva ? VIVA_PARTS : REPORT_PARTS.map((p) => p.column);
  const partMax = isViva ? VIVA_PARTS.map(() => VIVA_PART_MAX) : REPORT_PARTS.map((p) => p.max);

  let indexes = null; // which of the file's mark columns feed each output part
  if (file && !file.totalOnly) {
    if (isViva && programmeId === 'MBA') {
      // The MBA viva is one mark out of 100 (confirmed). V1 to V4 stay blank;
      // they are only there because result-sheet-gen knows a viva by them.
      if (file.marks.length > 1) {
        problems.push({
          code: 'viva-one-mark',
          title: `MIS ${code}: the MBA viva is one mark out of 100`,
          detail: `${file.fileName} has ${file.marks.length} mark columns: ${file.marks.map((m) => m.label).join(', ')}. Their sum is used as the viva mark. Check that this is the right file.`,
        });
      }
    } else if (isViva) {
      if (file.marks.length <= VIVA_PARTS.length) indexes = file.marks.map((_, i) => i);
      else {
        notes.push({
          code: 'viva-many-parts',
          title: `MIS ${code}: the viva file has ${file.marks.length} mark columns`,
          detail: `The sheet has room for ${VIVA_PARTS.length} (V1 to V4), so only their total is written.`,
        });
      }
    } else {
      indexes = mapReportParts(file);
      if (!indexes) {
        problems.push({
          code: 'report-columns',
          title: `MIS ${code}: expected two mark columns, report and defence`,
          detail: `${file.fileName} has ${file.marks.length}: ${file.marks.map((m) => m.label).join(', ')}. Their sum is used as the total, and the Report / Defence columns are left blank.`,
        });
      }
    }
  }
  const hasParts = Boolean(indexes);

  // With part-marks the total is a formula over them. With only a total there
  // is nothing to add up, so the total is written as a plain number -- a SUM
  // over blank part cells would recalculate to 0 and fail everyone.
  const formulas = hasParts
    ? {
        [name('GT_')]: (ref) =>
          `ROUND(SUM(${ref(partColumns[0])}:${ref(partColumns[partColumns.length - 1])}),0)`,
      }
    : {};
  // Absent = no part-mark at all, or (with only a total) no total.
  const absentTest = hasParts
    ? (ref) => `COUNT(${ref(partColumns[0])}:${ref(partColumns[partColumns.length - 1])})=0`
    : (ref) => `COUNT(${ref(name('GT_'))})=0`;

  const cellsFor = (id) => {
    const cells = Object.fromEntries(base.header.map((h) => [h, null]));
    const over = [];
    const row = file?.byId.get(id) ?? null;
    let gt = null;

    if (hasParts) {
      const values = indexes.map((i) => (row ? row.values[i] ?? null : null));
      values.forEach((value, i) => {
        cells[partColumns[i]] = value;
        const max = partMax[i] ?? file.marks[indexes[i]].max ?? null;
        if (value !== null && ((max !== null && value > max) || value < 0)) {
          over.push({ column: partColumns[i], value, max });
        }
      });
      if (values.some((v) => v !== null)) gt = roundMark(sum(values));
    } else if (row && row.mark !== null) {
      gt = roundMark(row.mark);
    }
    cells[name('GT_')] = gt;
    if (gt !== null && (gt > 100 || gt < 0)) over.push({ column: name('GT_'), value: gt, max: 100 });

    return {
      cells,
      gt,
      ...finish(cells, gt, Boolean(file) && gt === null),
      over,
      missing: { marks: !row || row.mark === null },
      gap: null,
    };
  };

  return { ...base, formulas, absentTest, cellsFor, hasParts };
}

export function sgpaOf(results, plans) {
  let earned = 0;
  let credits = 0;
  results.forEach((result, i) => {
    earned += result.gp * plans[i].credit;
    credits += plans[i].credit;
  });
  return credits > 0 ? round(earned / credits, 2) : 0;
}
