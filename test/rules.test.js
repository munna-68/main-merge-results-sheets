import * as formulajs from '@formulajs/formulajs';
import calc from 'xlsx-calc';
import { describe, expect, it } from 'vitest';

import { valueAt } from '../src/merge/build.js';
import { sheetOrder } from '../src/merge/roster.js';
import { colLetter, writeWorkbook } from '../src/write/workbook.js';
import { XLSX, fileFromRows, merge, rowsOf } from './helpers.js';

/**
 * The rules the department confirmed in December 2026: absent students, the
 * MBA viva, the row order, and the student list file. Every student here is
 * made up.
 */

calc.import_functions(formulajs);

const LIST_HEADER = ['Student ID', 'Name of Student', 'Registration', 'Session'];
const person = (id, n, session = '2021-2022') => [id, `Student ${n}`, String(16697 + n).padStart(9, '0'), session];
const studentList = (ids) => fileFromRows('Student List.xlsx', [LIST_HEADER, ...ids.map((id, i) => person(id, i + 1))]);

const continuous = (code, rows) =>
  fileFromRows(`MIS ${code} Continuous.xlsx`, [
    ['ID NO.', 'Class Attendence (5%)', 'Assignment (5%)', '1st Mid-Semester (15%)', '2nd Mid-Semester (15%)'],
    ...rows,
  ]);
const examiner = (code, which, rows) =>
  fileFromRows(`MIS ${code} ${which} examiner.xlsx`, [['ID', 1, 2, 'Total (60%)'], ...rows]);
const theory = [{ code: '4201', type: 'regular', title: '', credit: 3 }];

/** Recalculate every formula with an independent engine and compare with the saved values. */
function recalculated(buffer) {
  const workbook = XLSX.read(buffer, { type: 'array', cellFormula: true });
  const saved = [];
  for (const [address, cell] of Object.entries(workbook.Sheets.Main)) {
    if (address.startsWith('!') || !cell.f) continue;
    saved.push({ address, value: cell.v });
    delete cell.v;
  }
  calc(workbook);
  return saved.filter(({ address, value }) => {
    const fresh = workbook.Sheets.Main[address]?.v;
    return typeof value === 'number' ? Math.abs(fresh - value) > 1e-9 : fresh !== value;
  });
}

describe('absent students', () => {
  const ids = [12122001, 12122002, 12122003, 12122004, 12122005];
  const run = () =>
    merge({
      termId: '4-2',
      courses: theory,
      files: [
        studentList(ids),
        continuous('4201', [
          [ids[0], 5, 5, 13, 12],
          [ids[1], 4, 4, 10, 10], // absent from the final
          [ids[2], 5, 5, 15, 15], // absent, but continuous alone is 40
          [ids[3], 3, 3, 8, 8], // sat the exam and scored nothing
          [ids[4], 4, 4, 10, 10], // one examiner's mark is missing
        ]),
        examiner('4201', '1st', [[ids[0], 25, 20, 45], [ids[3], 0, 0, 0], [ids[4], 20, 20, 40]]),
        examiner('4201', '2nd', [[ids[0], 24, 21, 45], [ids[3], 0, 0, 0]]),
      ],
    });

  it('writes "Absent" as the letter grade, with grade point and earned credit 0', async () => {
    const { result } = await run();
    const absent = result.rows[1];
    expect(valueAt(absent, 'F1_4201')).toBeNull();
    expect(valueAt(absent, 'F2_4201')).toBeNull();
    expect(valueAt(absent, 'ST_4201')).toBe(28);
    expect(valueAt(absent, 'LG_4201')).toBe('Absent');
    expect(valueAt(absent, 'GP_4201')).toBe(0);
    expect(valueAt(absent, 'EC_4201')).toBe(0);
    expect(absent.sgpa).toBe(0);
    expect(absent.failed).toBe(1);
    expect(valueAt(result.rows[0], 'LG_4201')).toBe('A+');
  });

  it('treats a typed zero as a mark: that student gets F, not Absent', async () => {
    const { result } = await run();
    expect(valueAt(result.rows[3], 'F1_4201')).toBe(0);
    expect(valueAt(result.rows[3], 'LG_4201')).toBe('F');
  });

  it('does not call it absent when only one examiner\'s mark is missing', async () => {
    const { result } = await run();
    expect(valueAt(result.rows[4], 'LG_4201')).toBe('C'); // 28 + (40 + blank) / 2 = 48
    const gap = result.issues.filter((i) => i.code === 'no-marks');
    expect(gap.length).toBe(1);
    expect(gap[0].title).toContain('2nd examiner');
    expect(gap[0].items).toEqual([String(ids[4])]);
  });

  it('lists who was marked absent; continuous marks of 40 alone still do not pass', async () => {
    const { result } = await run();
    const absent = result.issues.find((i) => i.code === 'absent');
    expect(absent.level).toBe('warning');
    expect(absent.items).toEqual([String(ids[1]), String(ids[2])]);
    expect(result.counts.error).toBe(0);
    expect(valueAt(result.rows[2], 'GT_4201')).toBe(40);
    expect(valueAt(result.rows[2], 'GP_4201')).toBe(0);
    expect(valueAt(result.rows[2], 'LG_4201')).toBe('Absent');
  });

  it('keeps "Absent" in the Excel formulas, so recalculating does not turn it into a grade', async () => {
    const { result } = await run();
    const { buffer } = await writeWorkbook(result);
    const { sheet, rows } = rowsOf(buffer);
    const at = (name, r) => sheet[`${colLetter(rows[0].indexOf(name))}${r}`];
    expect(at('LG_4201', 3).v).toBe('Absent');
    expect(at('LG_4201', 3).f).toContain('COUNT(');
    expect(at('LG_4201', 4).v).toBe('Absent'); // continuous 40 would otherwise be a D
    expect(at('GP_4201', 4).v).toBe(0);
    expect(at('F1_4201', 3)).toBeUndefined(); // the mark cells stay blank
    expect(recalculated(buffer)).toEqual([]);
  });

  it('reads an empty row whose Total formula shows 0 as absent, but a 0 in a totals-only file as a mark', async () => {
    const two = [12122001, 12122002];
    const withQuestions = (which) =>
      examiner('4201', which, [[two[0], 25, 20, 45], [two[1], null, null, 0]]); // SUM of nothing
    const { result } = await merge({
      termId: '4-2',
      courses: theory,
      files: [studentList(two), continuous('4201', two.map((id) => [id, 4, 4, 10, 10])), withQuestions('1st'), withQuestions('2nd')],
    });
    expect(valueAt(result.rows[1], 'F1_4201')).toBeNull();
    expect(valueAt(result.rows[1], 'LG_4201')).toBe('Absent');
    expect(result.issues.find((i) => i.code === 'absent').items).toEqual([String(two[1])]);

    const totalsOnly = (which) => fileFromRows(`MIS 4201 ${which} examiner.xlsx`, [['ID', 'Total (60%)'], [two[0], 45], [two[1], 0]]);
    const typed = await merge({
      termId: '4-2',
      courses: theory,
      files: [studentList(two), continuous('4201', two.map((id) => [id, 4, 4, 10, 10])), totalsOnly('1st'), totalsOnly('2nd')],
    });
    expect(valueAt(typed.result.rows[1], 'F1_4201')).toBe(0);
    expect(valueAt(typed.result.rows[1], 'LG_4201')).toBe('F');
  });

  it('does the same for a viva and an internship, with part-marks or only a total', async () => {
    const vivaIds = [12122001, 12122002];
    const courses = [
      { code: '4207', type: 'viva', title: 'Viva-Voce', credit: 3 },
      { code: '4208', type: 'report', title: 'Internship', credit: 3 },
    ];
    const { result } = await merge({
      termId: '4-2',
      courses,
      files: [
        studentList(vivaIds),
        fileFromRows('MIS 4207 Viva.xlsx', [
          ['Student ID', '1st year', '2nd year', '3rd year', '4th year', 'Total'],
          [vivaIds[0], 20, 20, 20, 20, 80],
          [vivaIds[1], null, null, null, null, null],
        ]),
        fileFromRows('MIS 4208 Internship.xlsx', [['Student ID', 'Report 70', 'Viva 30', 'Total'], [vivaIds[0], 60, 25, 85]]),
      ],
    });
    const absent = result.rows[1];
    expect(['GT_4207', 'LG_4207', 'GT_4208', 'LG_4208'].map((c) => valueAt(absent, c))).toEqual([null, 'Absent', null, 'Absent']);
    // absent everywhere is reported once, as a student with no marks at all
    expect(result.issues.some((i) => i.code === 'no-marks-anywhere')).toBe(true);
    const { buffer } = await writeWorkbook(result);
    expect(recalculated(buffer)).toEqual([]);
  });
});

describe('MBA viva: one mark out of 100', () => {
  const courses = [{ code: '5206', type: 'viva', title: 'Viva-Voce', credit: 3 }];
  const list = fileFromRows('Student List.xlsx', [LIST_HEADER, person(22422001, 1, '2024-2025'), person(22422002, 2, '2024-2025')]);

  it('writes the single mark as the total and leaves V1 to V4 blank', async () => {
    const { result } = await merge({
      programmeId: 'MBA',
      termId: 'MBA-2',
      courses,
      files: [list, fileFromRows('MIS 5206 Viva Voce.xlsx', [['Student ID', 'Viva (100)'], [22422001, 72.5], [22422002, 40]])],
    });
    const [first, second] = result.rows;
    expect(['V1', 'V2', 'V3', 'V4'].map((c) => valueAt(first, c))).toEqual([null, null, null, null]);
    expect([valueAt(first, 'GT_5206'), valueAt(first, 'LG_5206')]).toEqual([73, 'A-']);
    expect([valueAt(second, 'GT_5206'), valueAt(second, 'LG_5206')]).toEqual([40, 'D']);
    expect(result.issues.filter((i) => i.level === 'error').map((i) => i.code)).toEqual([]);
    const { buffer } = await writeWorkbook(result);
    const { sheet, rows } = rowsOf(buffer);
    expect(rows[0].slice(5, 9)).toEqual(['V1', 'V2', 'V3', 'V4']); // result-sheet-gen knows a viva by these
    expect(sheet.J2.f).toBeUndefined(); // a plain number, not a SUM over blank parts
    expect(recalculated(buffer)).toEqual([]);
  });

  it('objects to four part-marks in an MBA viva file, and uses their sum', async () => {
    const { result } = await merge({
      programmeId: 'MBA',
      termId: 'MBA-2',
      courses,
      files: [
        list,
        fileFromRows('MIS 5206 Viva Voce.xlsx', [
          ['Student ID', '1st year', '2nd year', '3rd year', '4th year', 'Total'],
          [22422001, 20, 20, 15, 15, 70],
          [22422002, 10, 10, 10, 10, 40],
        ]),
      ],
    });
    const problem = result.issues.find((i) => i.code === 'viva-one-mark');
    expect(problem.level).toBe('error');
    expect(valueAt(result.rows[0], 'V1')).toBeNull();
    expect(valueAt(result.rows[0], 'GT_5206')).toBe(70);
  });

  it('still fills V1 to V4 from the four yearly marks for BBA', async () => {
    const { result } = await merge({
      termId: '4-2',
      courses: [{ code: '4207', type: 'viva', title: 'Viva-Voce', credit: 3 }],
      files: [
        studentList([12122001]),
        fileFromRows('MIS 4207 Viva.xlsx', [['Student ID', '1st year', '2nd year', '3rd year', '4th year', 'Total'], [12122001, 14, 16, 14, 15, 59]]),
      ],
    });
    expect(['V1', 'V2', 'V3', 'V4', 'GT_4207'].map((c) => valueAt(result.rows[0], c))).toEqual([14, 16, 14, 15, 59]);
    expect(result.counts.error).toBe(0);
  });

  it('objects to a BBA viva part above 25', async () => {
    const { result } = await merge({
      termId: '4-2',
      courses: [{ code: '4207', type: 'viva', title: 'Viva-Voce', credit: 3 }],
      files: [
        studentList([12122001]),
        fileFromRows('MIS 4207 Viva.xlsx', [['Student ID', '1st year', '2nd year', '3rd year', '4th year', 'Total'], [12122001, 14, 26, 14, 15, 69]]),
      ],
    });
    const problem = result.issues.find((i) => i.code === 'out-of-range');
    expect(problem.level).toBe('error');
    expect(problem.title).toContain('V2 outside 0–25');
  });
});

describe('row order', () => {
  it('sorts the batch by ID and keeps re-admitted students at the bottom, in the order given', () => {
    expect(sheetOrder(['12022057', '12122003', '12122001', '12022065', '12122004', '12122002', '12022062'])).toEqual([
      '12122001', '12122002', '12122003', '12122004', '12022057', '12022065', '12022062',
    ]);
  });

  it('leaves a list that is already in that order alone', async () => {
    const ids = [12122001, 12122002, 12122003, 12022057, 12022065, 12022062];
    const { result } = await merge({
      termId: '4-2',
      courses: theory,
      files: [
        studentList(ids),
        continuous('4201', ids.map((id) => [id, 5, 5, 10, 10])),
        examiner('4201', '1st', ids.map((id) => [id, 20, 20, 40])),
        examiner('4201', '2nd', ids.map((id) => [id, 20, 20, 40])),
      ],
    });
    expect(result.rows.map((r) => Number(r.id))).toEqual(ids);
    expect(result.rows.map((r) => r.sl)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(result.issues.some((i) => i.code === 'reordered')).toBe(false);
  });

  it('sorts by ID when there is no student list, whatever order the mark files are in', async () => {
    const ids = [12122003, 12022057, 12122001, 12122002];
    const { result } = await merge({
      termId: '4-2',
      courses: theory,
      files: [
        continuous('4201', ids.map((id) => [id, 5, 5, 10, 10])),
        examiner('4201', '1st', ids.map((id) => [id, 20, 20, 40])),
        examiner('4201', '2nd', ids.map((id) => [id, 20, 20, 40])),
      ],
    });
    expect(result.rows.map((r) => r.id)).toEqual(['12122001', '12122002', '12122003', '12022057']);
  });
});

describe('the student list file', () => {
  it('reads the department\'s layout: Student ID, Name of Student, Registration, Session', async () => {
    const ids = [12122001, 12122002];
    const { parsed, result } = await merge({
      termId: '4-2',
      courses: theory,
      files: [
        fileFromRows('Student List.xlsx', [LIST_HEADER, person(ids[0], 1), [ids[1], 'Student 2', '0000152225', '2020-2021']]),
        continuous('4201', ids.map((id) => [id, 5, 5, 10, 10])),
        examiner('4201', '1st', ids.map((id) => [id, 20, 20, 40])),
        examiner('4201', '2nd', ids.map((id) => [id, 20, 20, 40])),
      ],
    });
    const list = parsed[0];
    expect(list.kind).toBe('students');
    expect(list.marks).toEqual([]); // Registration is never read as a mark
    expect(result.rows.map((r) => [r.name, r.reg, r.session])).toEqual([
      ['Student 1', '000016698', '2021-2022'],
      ['Student 2', '0000152225', '2020-2021'], // ten digits: kept as typed, and reported
    ]);
    expect(result.issues.find((i) => i.code === 'reg-length').items).toEqual([`${ids[1]}: 0000152225`]);
  });
});
