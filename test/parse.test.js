import { describe, expect, it } from 'vitest';

import { normalizeId, roundMark, toNumber } from '../src/core/numbers.js';
import { defaultCourses, isCourseCode } from '../src/core/scheme.js';
import { valueAt } from '../src/merge/build.js';
import { mapComponents } from '../src/merge/compute.js';
import { examinerRole, normalizeSession, parseFile } from '../src/parse/markFile.js';
import { FileError } from '../src/parse/readFile.js';
import { maxFromLabel } from '../src/parse/table.js';
import { fileFromRows, merge } from './helpers.js';

const ids = [12122001, 12122002, 12122003, 12122004];
const parse = (name, rows) => parseFile(fileFromRows(name, rows));

describe('numbers', () => {
  it('reads marks typed as text, in Bengali digits, or with stray spaces', () => {
    expect(toNumber(' 12.5 ')).toBe(12.5);
    expect(toNumber('১২.৫')).toBe(12.5);
    expect(toNumber('Absent')).toBeNull();
    expect(toNumber('-')).toBeNull();
    expect(toNumber('')).toBeNull();
  });

  it('rounds half-up like Excel\'s ROUND(x, 0), without being fooled by float dust', () => {
    expect(roundMark(64.5)).toBe(65);
    expect(roundMark(64.75)).toBe(65);
    expect(roundMark(64.25)).toBe(64);
    expect(roundMark(64.49)).toBe(64);
    expect(roundMark(64)).toBe(64);
    expect(roundMark(64.49999999999999)).toBe(65);
    expect(roundMark(46.000000000000007)).toBe(46);
    expect(Object.is(roundMark(0), 0)).toBe(true);
  });

  it('accepts student IDs as numbers or text, and nothing else', () => {
    expect(normalizeId(12122001)).toBe('12122001');
    expect(normalizeId(' 12122001 ')).toBe('12122001');
    expect(normalizeId('১২১২২০০১')).toBe('12122001');
    expect(normalizeId(7)).toBeNull(); // a serial number
    expect(normalizeId(46.5)).toBeNull(); // a mark
    expect(normalizeId('Submitted on 30/07/2026')).toBeNull();
    expect(normalizeId(null)).toBeNull();
  });
});

describe('what a file says about itself', () => {
  it('finds course codes but never mistakes a year for one', () => {
    expect(isCourseCode('4207')).toBe(true);
    expect(isCourseCode('5206')).toBe(true);
    expect(isCourseCode('2025')).toBe(false);
    expect(isCourseCode('2022')).toBe(false);
  });

  it('reads the course, session and title from the block above the table', async () => {
    const file = await parse('marks.xlsx', [
      ['Begum Rokeya University, Rangpur'],
      ['BBA 4th Year 2nd Semester Final Examination-2025'],
      ['Academic Session: 2021-22'],
      ['Course Code: MIS 4203'],
      ['Course Title: Web Design Development'],
      ['Detailed Marksheet'],
      ['SL NO', 'ID', 1, 2, 3, 'Total (60%)'],
      [1, ids[0], 12, 13, 14, 39],
    ]);
    expect(file.codes).toEqual({ name: [], content: ['4203'] });
    expect(file.session).toBe('2021-2022');
    expect(file.courseTitle).toBe('Web Design Development');
    expect(file.kind).toBe('final');
    expect(file.total.max).toBe(60);
  });

  it('normalises the ways a session gets typed', () => {
    expect(normalizeSession('2022--2023')).toBe('2022-2023');
    expect(normalizeSession('2021-22')).toBe('2021-2022');
    expect(normalizeSession(' 2020 – 2021 ')).toBe('2020-2021');
  });

  it('tells the 1st examiner from the 2nd by title line or file name', () => {
    expect(examinerRole(['2nd Examiner', 'BBA 3rd Year 2nd Semester'], 'x.xls').role).toBe('second');
    expect(examinerRole(['1st Examiner'], 'x.xls').role).toBe('first');
    expect(examinerRole([], 'MIS 3202 1st setter (1).xls').role).toBe('first');
    expect(examinerRole([], 'MIS 3204 2nd Examiner.xls').role).toBe('second');
    expect(examinerRole([], 'MIS 4201 external examiner.xlsx').role).toBe('second');
    expect(examinerRole([], 'MIS 4201 Examiner-2.xlsx').role).toBe('second');
  });

  it('is not fooled by "2nd Semester" or "1st Mid" in a name', () => {
    expect(examinerRole(['BBA 3rd Year 2nd Semester Final Examination-2025'], 'MIS 3201 Final.xlsx').role).toBeNull();
    expect(examinerRole([], 'BBA 4th year 2nd semester MIS 4201.xlsx').role).toBeNull();
    expect(examinerRole([], '4th Year 2nd Semester MIS 4201 1st examiner.xlsx').role).toBe('first');
  });

  it('reads the maximum mark out of a heading', () => {
    expect(maxFromLabel('Class Attendence (5%)')).toBe(5);
    expect(maxFromLabel('Attendance (Out of 05)')).toBe(5);
    expect(maxFromLabel('Mid semester1(15)')).toBe(15);
    expect(maxFromLabel('Total (60%)')).toBe(60);
    expect(maxFromLabel('মোট (৬০%)')).toBe(60);
    expect(maxFromLabel('Report 70')).toBe(70);
    expect(maxFromLabel('Mid Term-1')).toBeNull();
    expect(maxFromLabel('1st year')).toBeNull();
  });
});

describe('reading a table', () => {
  it('finds the header wherever it is and uses the row under it as part of the heading', async () => {
    const file = await parse('MIS 4201 continuous.xlsx', [
      ['Department of MIS'],
      [],
      ['Course Code:MIS 4201 ,Course Title: Knowledge Management'],
      ['ID', 'Attendance', 'Assignment', 'Mid Term-1', 'Mid Term-2', 'Total'],
      [null, '(Out of 05)', '(Out of 05)', '(Out of 15)', '(Out of 15)', '(Out of 40)'],
      [ids[0], 5, 4, 14, 13, 36],
      [ids[1], 4, 3, 12, 11, 30],
    ]);
    expect(file.kind).toBe('continuous');
    expect(file.marks.map((m) => m.max)).toEqual([5, 5, 15, 15]);
    expect(file.count).toBe(2);
    expect(file.byId.get(String(ids[0])).mark).toBe(36);
  });

  it('keeps reading past a header repeated half-way down the sheet', async () => {
    const head = ['ID', 1, 2, 'Total'];
    const file = await parse('MIS 4201 1st.xlsx', [
      head,
      [ids[0], 10, 20, 30],
      [ids[1], 11, 21, 32],
      ['Signature of examiner'],
      ['Submitted on 30/07/2026'],
      head,
      [ids[2], 12, 22, 34],
      [ids[3], 13, 23, 36],
    ]);
    expect(file.rows.map((r) => r.id)).toEqual(ids.map(String));
  });

  it('reads Bengali headings', async () => {
    const file = await parse('MIS 4204 1st.xlsx', [
      ['কোর্স কোড: MIS 4204'],
      ['ক্রমিক নং', 'আইডি নম্বর', 'প্রত্যেক প্রশ্নের জন্য প্রদত্ত নম্বর'],
      [null, null, 1, 2, 3, 'মোট (৬০%)'],
      [1, ids[0], 11, 10, 12, 33],
      [2, ids[1], 13, null, 14, 27],
    ]);
    expect(file.codes.content).toEqual(['4204']);
    expect(file.marks.length).toBe(3);
    expect(file.total.max).toBe(60);
    expect(file.rows.map((r) => r.mark)).toEqual([33, 27]);
  });

  it('adds the question marks itself and reports a Total that disagrees', async () => {
    const file = await parse('MIS 4201 1st.xlsx', [
      ['ID', 1, 2, 3, 'Total'],
      [ids[0], 10, 20, 15, 45],
      [ids[1], 10, 20, 15, 54], // typed 54 for 45
    ]);
    expect(file.byId.get(String(ids[1])).mark).toBe(45);
    expect(file.mismatches).toEqual([{ id: String(ids[1]), stated: 54, sum: 45 }]);
  });

  it('uses the Total when a file gives no breakdown', async () => {
    const file = await parse('MIS 4201 1st examiner.xlsx', [
      ['SL NO', 'ID', 'Total (60%)'],
      [1, ids[0], 47.5],
      [2, ids[1], 51],
    ]);
    expect(file.kind).toBe('final');
    expect(file.totalOnly).toBe(true);
    expect(file.rows.map((r) => r.mark)).toEqual([47.5, 51]);
  });

  it('treats "Absent" as a blank and remembers it was written', async () => {
    const file = await parse('MIS 4201 1st.xlsx', [
      ['ID', 1, 2, 'Total'],
      [ids[0], 10, 20, 30],
      [ids[1], 'Absent', 'Absent', null],
    ]);
    expect(file.byId.get(String(ids[1])).mark).toBeNull();
    expect(file.byId.get(String(ids[1])).words).toEqual(['Absent', 'Absent']);
  });

  it('keeps the first row of a repeated ID and says so', async () => {
    const file = await parse('MIS 4201 1st.xlsx', [
      ['ID', 1, 'Total'],
      [ids[0], 40, 40],
      [ids[0], 50, 50],
      [ids[1], 45, 45],
    ]);
    expect(file.count).toBe(2);
    expect(file.duplicates).toEqual([String(ids[0])]);
    expect(file.byId.get(String(ids[0])).mark).toBe(40);
  });

  it('explains itself when a file has no student IDs', async () => {
    await expect(parse('credits.xlsx', [['Course Code', 'Credit'], ['MIS 1101', 3]])).rejects.toBeInstanceOf(FileError);
    await expect(parse('credits.xlsx', [['Course Code', 'Credit'], ['MIS 1101', 3]])).rejects.toThrow(/no student IDs/);
  });

  it('recognises a student list, and last semester\'s result sheet as one', async () => {
    const list = await parse('students.xlsx', [
      ['SL', 'ID', 'Name', 'Reg', 'Session'],
      [1, ids[0], 'A', '000016698', '2021-2022'],
    ]);
    expect(list.kind).toBe('students');

    const old = await parse('4,1 Result.xlsx', [
      ['SL No', 'Student Id', 'Name', 'Reg', 'Session', 'CA_01', 'AP_01', 'M1_01', 'M2_01', 'ST_01', 'GT_01', 'SGPA'],
      [1, ids[0], 'A', '000016698', '2021-2022', 5, 5, 14, 13, 37, 80, 4],
    ]);
    expect(old.kind).toBe('students');
    expect(old.rows[0].name).toBe('A');
  });
});

describe('continuous assessment columns', () => {
  const file = (labels) => ({ marks: labels.map((label) => ({ label })) });

  it('follows the headings even when the columns are in another order', () => {
    const mapped = mapComponents(file(['Mid Term-2 (15)', 'Attendance (5)', 'Mid Term-1 (15)', 'Assignment (5)']), 'BBA');
    expect(mapped).toEqual({ indexes: [1, 3, 2, 0], how: 'headings' });
  });

  it('handles every real template in the department\'s files', () => {
    for (const labels of [
      ['Class Attendence (5%)', 'Quiz/ In-course/ Class Test/Assignment/Presentation (5%)', '1st Mid-Semester (15%)', '2nd Mid-Semester (15%)'],
      ['Attendance(5)', 'Presentation /Class performance(05)', 'Mid semester1(15)', 'Mid semester2(15)'],
      ['Attendance (Out of 05)', 'Assignment (Out of 05)', 'Mid Term-1 (Out of 15)', 'Mid Term-2 (Out of 15)'],
    ]) {
      expect(mapComponents(file(labels), 'BBA').indexes, labels[0]).toEqual([0, 1, 2, 3]);
    }
  });

  it('falls back to the usual order when headings are unhelpful but the count is right', () => {
    expect(mapComponents(file(['A', 'B', 'C', 'D']), 'BBA')).toEqual({ indexes: [0, 1, 2, 3], how: 'order' });
  });

  it('refuses to guess when a column is missing', () => {
    const mapped = mapComponents(file(['Attendance', 'Mid 1', 'Mid 2']), 'BBA');
    expect(mapped.indexes).toBeNull();
    expect(mapped.problem).toContain('3 mark columns');
  });

  it('maps the five MBA parts', () => {
    const mapped = mapComponents(
      file(['Class Attendance (5%)', 'Assignment (10%)', 'Class Test (10%)', 'Presentation (5%)', 'Mid-Semester (30%)']),
      'MBA',
    );
    expect(mapped.indexes).toEqual([0, 1, 2, 3, 4]);
    const shuffled = mapComponents(file(['Mid-Semester (30%)', 'Presentation (5%)', 'Class Test (10%)', 'Assignment (10%)', 'Attendance (5%)']), 'MBA');
    expect(shuffled.indexes).toEqual([4, 3, 2, 1, 0]);
  });
});

/* ------------------------------------------------------------------ */

const continuous = (code, rows) =>
  fileFromRows(`MIS ${code} Continuous.xlsx`, [
    ['ID NO.', 'Class Attendence (5%)', 'Assignment (5%)', '1st Mid-Semester (15%)', '2nd Mid-Semester (15%)', 'Total Mark (40%)'],
    ...rows.map(([id, ...m]) => [id, ...m, m.reduce((a, b) => a + (b ?? 0), 0)]),
  ]);
const examiner = (name, rows) => fileFromRows(name, [['ID', 1, 2, 'Total (60%)'], ...rows.map(([id, a, b]) => [id, a, b, (a ?? 0) + (b ?? 0)])]);
const oneCourse = [{ code: '4201', type: 'regular', title: '', credit: 3 }];
const students = fileFromRows('students.xlsx', [
  ['ID', 'Name', 'Reg', 'Session'],
  [ids[0], 'Student One', '000016698', '2021-2022'],
  [ids[1], 'Student Two', 16699, '2021-2022'],
]);

describe('one theory course, end to end', () => {
  const files = () => [
    students,
    continuous('4201', [[ids[0], 5, 4.5, 13, 12.5], [ids[1], 3, 3, 9, 8]]),
    examiner('MIS 4201 1st examiner.xlsx', [[ids[0], 25, 24], [ids[1], 15, 10]]),
    examiner('MIS 4201 2nd examiner.xlsx', [[ids[0], 24, 22.5], [ids[1], 12, 10]]),
  ];

  it('computes ST, AVG, GT, grade and SGPA', async () => {
    const { result } = await merge({ files: files(), termId: '4-2', courses: oneCourse });
    const [a, b] = result.rows;
    const get = (row, name) => valueAt(row, `${name}_4201`);
    expect([get(a, 'CA'), get(a, 'AP'), get(a, 'M1'), get(a, 'M2'), get(a, 'ST')]).toEqual([5, 4.5, 13, 12.5, 35]);
    expect([get(a, 'F1'), get(a, 'F2'), get(a, 'AVG')]).toEqual([49, 46.5, 47.75]);
    expect([get(a, 'GT'), get(a, 'GP'), get(a, 'EC'), get(a, 'LG')]).toEqual([83, 4, 12, 'A+']); // 82.75 rounds up
    expect([get(b, 'ST'), get(b, 'AVG'), get(b, 'GT'), get(b, 'LG')]).toEqual([23, 23.5, 47, 'C']);
    expect(a.sgpa).toBe(4);
    expect(b.sgpa).toBe(2.25);
    expect(result.counts.error).toBe(0);
  });

  it('rounds fractional grand totals half-up: < 0.5 down, >= 0.5 up', async () => {
    const three = fileFromRows('students.xlsx', [
      ['ID', 'Name', 'Reg', 'Session'],
      [ids[0], 'Below Half', '000016698', '2021-2022'],
      [ids[1], 'At Half', '000016699', '2021-2022'],
      [ids[2], 'Above Half', '000016700', '2021-2022'],
    ]);
    const { result } = await merge({
      files: [
        three,
        continuous('4201', [
          [ids[0], 5, 5, 10, 10], // ST = 30
          [ids[1], 5, 5, 10, 10], // ST = 30
          [ids[2], 5, 5, 10, 10], // ST = 30
        ]),
        examiner('MIS 4201 1st examiner.xlsx', [
          [ids[0], 20, 14], // 34
          [ids[1], 20, 14], // 34
          [ids[2], 20, 15], // 35
        ]),
        examiner('MIS 4201 2nd examiner.xlsx', [
          [ids[0], 20, 14.5], // 34.5 -> AVG = 34.25 -> 64.25 -> 64 (B)
          [ids[1], 20, 15], // 35 -> AVG = 34.5 -> 64.5 -> 65 (B+)
          [ids[2], 20, 14.5], // 34.5 -> AVG = 34.75 -> 64.75 -> 65 (B+)
        ]),
      ],
      termId: '4-2',
      courses: oneCourse,
    });
    const [below, at, above] = result.rows;
    expect([valueAt(below, 'AVG_4201'), valueAt(below, 'GT_4201'), valueAt(below, 'LG_4201')]).toEqual([34.25, 64, 'B']);
    expect([valueAt(at, 'AVG_4201'), valueAt(at, 'GT_4201'), valueAt(at, 'LG_4201')]).toEqual([34.5, 65, 'B+']);
    expect([valueAt(above, 'AVG_4201'), valueAt(above, 'GT_4201'), valueAt(above, 'LG_4201')]).toEqual([34.75, 65, 'B+']);
  });

  it('pads a registration number that Excel stored as a number', async () => {
    const { result } = await merge({ files: files(), termId: '4-2', courses: oneCourse });
    expect(result.rows.map((r) => r.reg)).toEqual(['000016698', '000016699']);
  });

  it('weights the SGPA by each course\'s credit', async () => {
    const two = [
      { code: '1104', type: 'regular', title: '', credit: 2 },
      { code: '1106', type: 'regular', title: '', credit: 3 },
    ];
    const set = (code, f) => [
      continuous(code, [[ids[0], 5, 5, 15, 15]]),
      examiner(`MIS ${code} 1st examiner.xlsx`, [[ids[0], f, 0]]),
      examiner(`MIS ${code} 2nd examiner.xlsx`, [[ids[0], f, 0]]),
    ];
    const { result } = await merge({ files: [students, ...set('1104', 40), ...set('1106', 10)], termId: '1-1', courses: two });
    const row = result.rows[0];
    expect(valueAt(row, 'GT_1104')).toBe(80);
    expect(valueAt(row, 'EC_1104')).toBe(8); // 4.00 x 2 credits
    expect(valueAt(row, 'GT_1106')).toBe(50);
    expect(valueAt(row, 'EC_1106')).toBe(7.5); // 2.50 x 3 credits
    expect(row.sgpa).toBe(3.1); // (8 + 7.5) / 5
  });

  it('says when a student in the mark files is not in the student list', async () => {
    const extra = [...files()];
    extra[1] = continuous('4201', [[ids[0], 5, 4.5, 13, 12.5], [ids[1], 3, 3, 9, 8], [12122999, 5, 5, 10, 10]]);
    const { result } = await merge({ files: extra, termId: '4-2', courses: oneCourse });
    const problem = result.issues.find((i) => i.code === 'not-in-list');
    expect(problem.level).toBe('error');
    expect(problem.items[0]).toContain('12122999');
    expect(result.rows.length).toBe(2);
  });

  it('singles out a listed student who has no marks anywhere', async () => {
    const longer = fileFromRows('students.xlsx', [
      ['ID', 'Name', 'Reg', 'Session'],
      [ids[0], 'Student One', '000016698', '2021-2022'],
      [ids[1], 'Student Two', '000016699', '2021-2022'],
      [ids[2], 'Left Last Year', '000016700', '2021-2022'],
    ]);
    const { result } = await merge({ files: [longer, ...files().slice(1)], termId: '4-2', courses: oneCourse });
    const ghost = result.issues.find((i) => i.code === 'no-marks-anywhere');
    expect(ghost.level).toBe('error');
    expect(ghost.items).toEqual([String(ids[2])]);
    // ...and is not repeated once per file
    expect(result.issues.filter((i) => i.code === 'no-marks')).toEqual([]);
    expect(valueAt(result.rows[2], 'LG_4201')).toBe('Absent');
    expect(result.issues.filter((i) => i.code === 'absent')).toEqual([]);
  });

  it('asks for a student list when the mark files carry no names', async () => {
    const { result } = await merge({ files: files().slice(1), termId: '4-2', courses: oneCourse });
    expect(result.rows.length).toBe(2);
    expect(result.issues.find((i) => i.code === 'no-names').level).toBe('error');
  });

  it('flags a mark above its maximum', async () => {
    const bad = files();
    bad[1] = continuous('4201', [[ids[0], 50, 4.5, 13, 12.5], [ids[1], 3, 3, 9, 8]]); // 50 typed for 5.0
    const { result } = await merge({ files: bad, termId: '4-2', courses: oneCourse });
    const problem = result.issues.find((i) => i.code === 'out-of-range' && i.title.includes('CA_4201'));
    expect(problem.items).toEqual([`${ids[0]}: 50`]);
  });

  it('points out examiners who are far apart', async () => {
    const far = files();
    far[3] = examiner('MIS 4201 2nd examiner.xlsx', [[ids[0], 20, 15], [ids[1], 12, 10]]); // 49 vs 35
    const { result } = await merge({ files: far, termId: '4-2', courses: oneCourse });
    const gap = result.issues.find((i) => i.code === 'examiner-gap');
    expect(gap.level).toBe('info');
    expect(gap.items).toEqual([`${ids[0]}: 49 and 35`]);
  });

  it('places two unlabelled examiner files and says it could not tell them apart', async () => {
    const unnamed = files();
    unnamed[2] = examiner('MIS 4201 final A.xlsx', [[ids[0], 25, 24], [ids[1], 15, 10]]);
    unnamed[3] = examiner('MIS 4201 final B.xlsx', [[ids[0], 24, 22.5], [ids[1], 12, 10]]);
    const { result } = await merge({ files: unnamed, termId: '4-2', courses: oneCourse });
    expect(result.routing.missing).toEqual([]);
    expect(result.issues.filter((i) => i.code === 'examiner-guessed').length).toBe(2);
    expect(valueAt(result.rows[0], 'GT_4201')).toBe(83); // the total does not depend on the order
  });

  it('lets the user move a file by hand', async () => {
    const { parsed, result } = await merge({ files: files(), termId: '4-2', courses: oneCourse });
    const first = parsed.find((f) => f.fileName.includes('1st'));
    const second = parsed.find((f) => f.fileName.includes('2nd'));
    expect(result.routing.filled.get('4201:first')).toBe(first);
    const { buildResult } = await import('../src/merge/build.js');
    const swapped = buildResult({
      programmeId: 'BBA',
      courses: oneCourse,
      files: parsed,
      studentList: parsed[0],
      manual: { [first.id]: '4201:second', [second.id]: '4201:first' },
    });
    expect(swapped.routing.filled.get('4201:first')).toBe(second);
    expect(valueAt(swapped.rows[0], 'F1_4201')).toBe(46.5);
    expect(valueAt(swapped.rows[0], 'GT_4201')).toBe(83);
  });

  it('sets aside a file whose course is not in this semester', async () => {
    const { result } = await merge({
      files: [...files(), examiner('MIS 3105 1st examiner.xlsx', [[ids[0], 1, 1]])],
      termId: '4-2',
      courses: oneCourse,
    });
    expect(result.routing.unplaced.length).toBe(1);
    expect(result.routing.unplaced[0].reason).toContain('MIS 3105');
    expect(result.canBuild).toBe(true);
  });
});

describe('MBA', () => {
  it('uses the five-part continuous assessment and a 40-mark final', async () => {
    const course = [{ code: '5101', type: 'regular', title: '', credit: 3 }];
    const { result } = await merge({
      programmeId: 'MBA',
      termId: 'MBA-1',
      courses: course,
      files: [
        fileFromRows('students.xlsx', [['ID', 'Name', 'Reg', 'Session'], [22422001, 'Student', '000020001', '2024-2025']]),
        fileFromRows('MIS 5101 Continuous.xlsx', [
          ['ID', 'Class Attendance (5%)', 'Assignment (10%)', 'Class Test (10%)', 'Presentation (5%)', 'Mid-Semester (30%)', 'Total (60%)'],
          [22422001, 4.5, 8.5, 8, 4, 22, 47],
        ]),
        fileFromRows('MIS 5101 1st examiner.xlsx', [['ID', 1, 2, 'Total (40%)'], [22422001, 15, 14, 29]]),
        fileFromRows('MIS 5101 2nd examiner.xlsx', [['ID', 1, 2, 'Total (40%)'], [22422001, 15, 14.5, 29.5]]),
      ],
    });
    expect(result.header.slice(5, 18)).toEqual([
      'CA_5101', 'A_5101', 'CT_5101', 'P_5101', 'MS_5101', 'ST_5101', 'F1_5101', 'F2_5101', 'AVG_5101', 'GT_5101', 'GP_5101', 'EC_5101', 'LG_5101',
    ]);
    const row = result.rows[0];
    expect(valueAt(row, 'ST_5101')).toBe(47);
    expect(valueAt(row, 'AVG_5101')).toBe(29.25);
    expect(valueAt(row, 'GT_5101')).toBe(76);
    expect(valueAt(row, 'LG_5101')).toBe('A');
    expect(result.counts.error).toBe(0);
  });
});

describe('semester presets', () => {
  it('sets up 4-2 with the viva and the internship already in place', () => {
    const courses = defaultCourses('4-2');
    expect(courses.map((c) => `${c.code}:${c.type}`)).toEqual([
      '4201:regular', '4202:regular', '4203:regular', '4204:regular', '4205:regular', '4206:regular', '4207:viva', '4208:report',
    ]);
  });

  it('sets up MBA 2nd semester with viva 5206 and research paper 5207', () => {
    expect(defaultCourses('MBA-2').map((c) => `${c.code}:${c.type}`)).toEqual([
      '5201:regular', '5202:regular', '5203:regular', '5204:regular', '5205:regular', '5206:viva', '5207:report',
    ]);
  });

  it('gives the other semesters plain theory courses', () => {
    expect(defaultCourses('3-2').map((c) => c.code)).toEqual(['3201', '3202', '3203', '3204', '3205', '3206']);
    expect(defaultCourses('1-1').map((c) => c.credit)).toEqual([3, 3, 3, 2, 2, 3]);
    expect(defaultCourses('MBA-1').length).toBe(5);
  });
});

describe('working out the semester from the files', () => {
  const named = (name) => ({ kind: 'final', codes: { name: [name], content: [] } });
  it('goes with what most file names say', async () => {
    const { detectTerm } = await import('../src/merge/detect.js');
    expect(detectTerm([named('4201'), named('4202'), named('4207')])).toBe('4-2');
    expect(detectTerm([named('3201'), named('3202'), named('3103'), named('3204')])).toBe('3-2');
    expect(detectTerm([named('5201'), named('5206')])).toBe('MBA-2');
  });
  it('does not guess when the files disagree or say nothing', async () => {
    const { detectTerm } = await import('../src/merge/detect.js');
    expect(detectTerm([])).toBeNull();
    expect(detectTerm([named('4201'), named('3201')])).toBeNull();
    expect(detectTerm([{ kind: 'viva', codes: { name: [], content: [] } }])).toBeNull();
    expect(detectTerm([{ kind: 'students', codes: { name: ['4201'], content: [] } }])).toBeNull();
  });
});
