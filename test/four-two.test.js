import fs from 'node:fs';

import { beforeAll, describe, expect, it } from 'vitest';

import { grade } from '../src/core/grades.js';
import { round, roundMark } from '../src/core/numbers.js';
import { valueAt } from '../src/merge/build.js';
import { fileFromPath, fileFromRows, fixture, merge, referenceMain, takeApart, writeAndRead } from './helpers.js';

/**
 * 4th Year 2nd Semester: six theory courses, the viva (MIS 4207) and the
 * internship (MIS 4208).
 *
 * This is the semester the first version of the app got wrong. It read the
 * Registration column of the teacher's files as a mark and wrote a total of
 * ROUNDUP(5+5) -- the row number added to itself -- for every student.
 */
const VIVA = fixture('4-2', 'Trial_of_MIS_4207_Viva_Voce.xlsx');
const INTERNSHIP = fixture('4-2', 'Trial of MIS 4208 Internship.xlsx');
const DEPARTMENT = fixture('golden', '4,2 Result-2024 (2020-2021).xlsx');

const onlyVivaAndInternship = [
  { code: '4207', type: 'viva', title: 'Viva-Voce', credit: 3 },
  { code: '4208', type: 'report', title: 'Internship', credit: 3 },
];

describe('the teacher\'s own viva and internship files', () => {
  let run;
  const row = (id) => run.result.rows.find((r) => r.id === id);
  const cell = (id, name) => valueAt(row(id), name);

  beforeAll(async () => {
    run = await merge({
      files: [fileFromPath(VIVA), fileFromPath(INTERNSHIP)],
      termId: '4-2',
      courses: onlyVivaAndInternship,
      defaultSession: '2021-2022',
    });
  });

  it('recognises each file and sends it to its course', () => {
    const [viva, internship] = run.parsed;
    expect(viva.kind).toBe('viva');
    expect(internship.kind).toBe('report');
    expect(run.result.routing.filled.get('4207:marks').fileName).toBe('Trial_of_MIS_4207_Viva_Voce.xlsx');
    expect(run.result.routing.filled.get('4208:marks').fileName).toBe('Trial of MIS 4208 Internship.xlsx');
  });

  it('never reads Serial, Registration or Name as a mark', () => {
    const [viva, internship] = run.parsed;
    expect(viva.marks.map((m) => m.label)).toEqual(['1st year', '2nd year', '3rd year', '4th year']);
    expect(internship.marks.map((m) => m.label)).toEqual(['Report 70', 'Viva-Voca']);
    expect(viva.hasName && viva.hasReg).toBe(true);
  });

  it('fills V1–V4 and adds them up: 12122001 gets 14+16+14+15 = 59, B-', () => {
    expect(['V1', 'V2', 'V3', 'V4'].map((c) => cell('12122001', c))).toEqual([14, 16, 14, 15]);
    expect(cell('12122001', 'GT_4207')).toBe(59);
    expect(cell('12122001', 'GP_4207')).toBe(2.75);
    expect(cell('12122001', 'EC_4207')).toBe(8.25);
    expect(cell('12122001', 'LG_4207')).toBe('B-');
  });

  it('rounds a half mark up: 12122003 gets 13.5+16+13+14 = 56.5 -> 57', () => {
    expect(cell('12122003', 'GT_4207')).toBe(57);
  });

  it('puts the report in IR and the defence in IRD: 12122001 gets 20 + 22 = 42, D', () => {
    expect(cell('12122001', 'IR')).toBe(20);
    expect(cell('12122001', 'IRD')).toBe(22);
    expect(cell('12122001', 'GT_4208')).toBe(42);
    expect(cell('12122001', 'GP_4208')).toBe(2);
    expect(cell('12122001', 'LG_4208')).toBe('D');
  });

  it('agrees with the Total column the teacher typed, for all 59 students', () => {
    const [viva, internship] = run.parsed;
    expect(viva.mismatches).toEqual([]);
    expect(internship.mismatches).toEqual([]);
    expect(run.result.rows.length).toBe(59);
    for (const r of run.result.rows) {
      expect(valueAt(r, 'GT_4207')).toBe(roundMark(viva.byId.get(r.id).stated));
      expect(valueAt(r, 'GT_4208')).toBe(roundMark(internship.byId.get(r.id).stated));
      expect(valueAt(r, 'GT_4207')).toBeLessThanOrEqual(100);
      expect(valueAt(r, 'GT_4208')).toBeLessThanOrEqual(100);
    }
  });

  it('takes names and registration numbers from the files and keeps the file order', () => {
    expect(row('12122001').name).toBe('FARHATUL HASAN');
    expect(row('12122001').reg).toBe('000016698');
    expect(row('12122001').session).toBe('2021-2022');
    // re-admitted students stay at the bottom, where the teacher put them
    expect(run.result.rows.slice(-3).map((r) => r.id)).toEqual(['12022057', '12022065', '12022062']);
    expect(run.result.rows.map((r) => r.sl)).toEqual(run.result.rows.map((_, i) => i + 1));
  });

  it('keeps an odd registration number as typed and points it out', () => {
    expect(row('12022065').reg).toBe('0000152225');
    const odd = run.result.issues.find((i) => i.code === 'reg-length');
    expect(odd.items).toEqual(['12022065: 0000152225']);
  });

  it('writes working formulas for the viva and internship totals', async () => {
    const { sheet, rows } = await writeAndRead(run.result);
    const header = rows[0];
    const at = (name, r) => sheet[`${colOf(header, name)}${r}`];
    expect(header).toEqual([
      'SL No', 'Student Id', 'Name', 'Reg', 'Session',
      'V1', 'V2', 'V3', 'V4', 'GT_4207', 'GP_4207', 'EC_4207', 'LG_4207',
      'IR', 'IRD', 'GT_4208', 'GP_4208', 'EC_4208', 'LG_4208',
      'SGPA',
    ]);
    expect(at('GT_4207', 2).f).toBe('ROUND(SUM(F2:I2),0)');
    expect(at('GT_4207', 2).v).toBe(59);
    expect(at('GT_4208', 2).f).toBe('ROUND(SUM(N2:O2),0)');
    expect(at('GT_4208', 2).v).toBe(42);
    expect(at('EC_4207', 2).f).toBe('K2*3');
    expect(at('SGPA', 2).f).toBe('ROUND((K2*3+Q2*3)/6,2)');
    expect(at('SGPA', 2).v).toBe(2.38);
    expect(at('Reg', 2).v).toBe('000016698');
    expect(at('Student Id', 2).v).toBe(12122001);
  });
});

const squeeze = (value) => String(value ?? '').replace(/\s+/g, ' ').trim();

const colOf = (header, name) => {
  let n = header.indexOf(name);
  let letter = '';
  do {
    letter = String.fromCharCode(65 + (n % 26)) + letter;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return letter;
};

describe('a viva sheet with only a total (the department\'s blank template)', () => {
  it('writes the total as a number and leaves V1–V4 blank', async () => {
    const { parsed, result } = await merge({
      files: [fileFromPath(fixture('courses', 'Viva for 4-2 Semester & 5-2 Semester.xlsx'))],
      termId: '4-2',
      courses: [onlyVivaAndInternship[0]],
    });
    expect(parsed[0].kind).toBe('viva');
    expect(parsed[0].totalOnly).toBe(true);
    expect(parsed[0].codes.content).toEqual(['4207', '5206']);
    expect(result.routing.filled.get('4207:marks')).toBeTruthy();

    const first = result.rows[0];
    expect(valueAt(first, 'V1')).toBeNull();
    expect(valueAt(first, 'GT_4207')).toBe(54);
    expect(valueAt(first, 'LG_4207')).toBe('C+');

    const { sheet } = await writeAndRead(result);
    // no SUM over blank cells -- that would recalculate to 0 and fail everyone
    expect(sheet.J2.f).toBeUndefined();
    expect(sheet.J2.v).toBe(54);
    expect(sheet.K2.f).toContain('IF(J2>=80');
  });

  it('goes to MBA 5206 when the batch is MBA 2nd semester', async () => {
    const { result } = await merge({
      files: [
        fileFromPath(fixture('courses', 'Viva for 4-2 Semester & 5-2 Semester.xlsx')),
        fileFromPath(fixture('courses', 'MBA Year 2nd Semester Thesis or Research Paper.xlsx')),
      ],
      termId: 'MBA-2',
      programmeId: 'MBA',
    });
    expect(result.routing.filled.get('5206:marks').kind).toBe('viva');
    const thesis = result.routing.filled.get('5207:marks');
    expect(thesis.kind).toBe('report');
    expect(thesis.marks.map((m) => m.max)).toEqual([70, 30]);
    const first = result.rows[0];
    expect([valueAt(first, 'IR'), valueAt(first, 'IRD'), valueAt(first, 'GT_5207')]).toEqual([45, 22, 67]);
  });
});

/**
 * Round trip: take the department's real 4-2 result workbook apart into the 20
 * files teachers would submit, merge them, and get the same workbook back.
 */
describe('the department\'s real 4-2 result, taken apart and merged again', () => {
  let department;
  let run;

  beforeAll(async () => {
    department = referenceMain(DEPARTMENT);
    const files = takeApart(department);
    run = await merge({ files, termId: '4-2' });
  });

  it('places all 20 files and finds nothing to fix', () => {
    expect(run.result.routing.missing).toEqual([]);
    expect(run.result.routing.unplaced).toEqual([]);
    expect(run.result.counts.block).toBe(0);
    expect(run.result.counts.error).toBe(0);
    expect(run.result.rows.length).toBe(61);
  });

  it('picks the session up from the files\' title blocks', () => {
    expect(new Set(run.result.rows.map((r) => r.session))).toEqual(new Set(['2020-2021']));
  });

  it('rebuilds every cell of the department\'s Main sheet with half-up GT rounding', async () => {
    const { rows } = await writeAndRead(run.result);
    const header = rows[0];
    const referenceName = (name) => name.replace(/_42(\d\d)$/, '_$1');
    expect(header.map(referenceName)).toEqual(department.header.filter(Boolean));

    const deptCol = (name) => department.header.indexOf(name);
    const num = (expected, name) => Number(expected[deptCol(name)] ?? 0);
    const expectedGt = (expected, suffix) => {
      if (suffix === '07') return roundMark(num(expected, 'V1') + num(expected, 'V2') + num(expected, 'V3') + num(expected, 'V4'));
      if (suffix === '08') return roundMark(num(expected, 'IR') + num(expected, 'IRD'));
      return roundMark(num(expected, `ST_${suffix}`) + num(expected, `AVG_${suffix}`));
    };

    const differences = [];
    let compared = 0;
    rows.slice(1).forEach((row) => {
      if (!(Number(row[1]) > 0)) return;
      const expected = department.byId.get(String(row[1]));
      const expectedSgpa = round(
        ['01', '02', '03', '04', '05', '06', '07', '08'].reduce((acc, s) => acc + grade(expectedGt(expected, s)).gp * 3, 0) / 24,
        2,
      );
      header.forEach((name, c) => {
        const ref = referenceName(name);
        let want = expected[deptCol(ref)];
        const m = /^(GT|GP|EC|LG)_(\d\d)$/.exec(ref);
        if (m) {
          const gt = expectedGt(expected, m[2]);
          const g = grade(gt);
          want = m[1] === 'GT' ? gt : m[1] === 'GP' ? g.gp : m[1] === 'EC' ? round(g.gp * 3, 4) : g.lg;
        } else if (ref === 'SGPA') {
          want = expectedSgpa;
        }
        const got = row[c];
        compared += 1;
        const same =
          typeof want === 'number' && typeof got === 'number'
            ? Math.abs(want - got) < 1e-6
            : squeeze(want) === squeeze(got); // the department's sheet has a few double spaces in names
        if (!same) differences.push(`${row[1]} ${name}: expected ${want}, ours ${got}`);
      });
    });
    expect(differences).toEqual([]);
    expect(compared).toBe(61 * 92);
  });
});

describe('guard rails', () => {
  const header = ['Serial No.', 'Student ID', 'Registration', 'Name of Student'];
  const student = (i) => [i + 1, 12122001 + i, `00001669${i}`, `Student ${i}`];

  it('refuses a column of registration-sized numbers even under a vague heading', async () => {
    const { parsed } = await merge({
      files: [
        fileFromRows('MIS 4207 viva.xlsx', [
          ['Serial No.', 'Student ID', 'Number', 'Name of Student', 'Total'],
          ...[0, 1, 2, 3].map((i) => [i + 1, 12122001 + i, 16698 + i, `Student ${i}`, 60 + i]),
        ]),
      ],
      termId: '4-2',
      courses: [onlyVivaAndInternship[0]],
    });
    expect(parsed[0].marks).toEqual([]);
    expect(parsed[0].ignored).toEqual(['Number']);
    expect(parsed[0].byId.get('12122001').mark).toBe(60);
  });

  it('stops the download when a total cannot be real', async () => {
    const { result } = await merge({
      files: [
        fileFromRows('MIS 4207 viva.xlsx', [
          [...header, 'Board 1', 'Board 2', 'Total'],
          ...[0, 1, 2].map((i) => [...student(i), 80, 75, 155]),
        ]),
      ],
      termId: '4-2',
      courses: [onlyVivaAndInternship[0]],
    });
    const problems = result.issues.filter((i) => i.code === 'out-of-range');
    expect(problems.every((p) => p.level === 'error')).toBe(true);
    // each part is over 25, and the total is over 100
    expect(problems.map((p) => p.title).join(' | ')).toContain('GT_4207');
    expect(problems.map((p) => p.title).join(' | ')).toContain('V1 outside 0–25');
    expect(result.counts.error).toBeGreaterThan(0);
  });

  it('flags an internship report mark above 70', async () => {
    const { result } = await merge({
      files: [
        fileFromRows('MIS 4208 Internship.xlsx', [
          [...header, 'Report 70', 'Viva-Voca', 'Total'],
          [...student(0), 72, 20, 92],
          [...student(1), 60, 25, 85],
        ]),
      ],
      termId: '4-2',
      courses: [onlyVivaAndInternship[1]],
    });
    const problem = result.issues.find((i) => i.code === 'out-of-range');
    expect(problem.title).toContain('IR');
    expect(problem.items).toEqual(['12122001: 72']);
  });

  it('reads report and defence correctly when the columns are the other way round', async () => {
    const { result } = await merge({
      files: [
        fileFromRows('MIS 4208 Internship.xlsx', [
          [...header, 'Viva (30)', 'Internship Report (70)', 'Total'],
          [...student(0), 25, 60, 85],
        ]),
      ],
      termId: '4-2',
      courses: [onlyVivaAndInternship[1]],
    });
    expect(valueAt(result.rows[0], 'IR')).toBe(60);
    expect(valueAt(result.rows[0], 'IRD')).toBe(25);
  });

  it('will not build while a file is missing', async () => {
    const { result } = await merge({ files: [fileFromPath(VIVA)], termId: '4-2' });
    expect(result.canBuild).toBe(false);
    const missing = result.issues.find((i) => i.code === 'missing-files');
    expect(missing.level).toBe('block');
    expect(missing.title).toBe('19 files still needed');
    expect(result.routing.missing.length).toBe(19);
    expect(missing.items[0]).toBe('MIS 4201: continuous assessment, 1st examiner, 2nd examiner');
    expect(missing.items[missing.items.length - 1]).toBe('MIS 4208: internship marks');
  });

  it('marks a student with no internship mark Absent, with grade point 0', async () => {
    const rows = (marks) => [
      [...header, 'Report 70', 'Viva-Voca', 'Total'],
      ...marks.map(([i, a, b]) => [...student(i), a, b, a + b]),
    ];
    const { result } = await merge({
      files: [
        fileFromRows('MIS 4207 viva.xlsx', [
          [...header, '1st year', '2nd year', '3rd year', '4th year', 'Total'],
          ...[0, 1].map((i) => [...student(i), 20, 20, 20, 20, 80]),
        ]),
        fileFromRows('MIS 4208 Internship.xlsx', rows([[0, 60, 25]])),
      ],
      termId: '4-2',
      courses: onlyVivaAndInternship,
    });
    const gap = result.issues.find((i) => i.code === 'absent');
    expect(gap.title).toContain('MIS 4208');
    expect(gap.items).toEqual(['12122002']);
    expect(result.issues.filter((i) => i.code === 'no-marks')).toEqual([]);
    const second = result.rows[1];
    expect(valueAt(second, 'IR')).toBeNull();
    expect(valueAt(second, 'GT_4208')).toBeNull();
    expect(valueAt(second, 'GP_4208')).toBe(0);
    expect(valueAt(second, 'LG_4208')).toBe('Absent');
    expect(second.sgpa).toBe(2);
    expect(second.failed).toBe(1);
  });
});

describe('fixtures', () => {
  it('are the files the teacher sent', () => {
    expect(fs.existsSync(VIVA) && fs.existsSync(INTERNSHIP) && fs.existsSync(DEPARTMENT)).toBe(true);
  });
});
