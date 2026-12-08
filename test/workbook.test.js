import fs from 'node:fs';
import path from 'node:path';

import * as formulajs from '@formulajs/formulajs';
import calc from 'xlsx-calc';
import { beforeAll, describe, expect, it } from 'vitest';

import { roundMark } from '../src/core/numbers.js';
import { valueAt } from '../src/merge/build.js';
import { CHECK_SHEET, colLetter, writeWorkbook } from '../src/write/workbook.js';
import { XLSX, fixture, merge, referenceMain, rowsOf, takeApart } from './helpers.js';

/**
 * The downloaded workbook.
 *
 * The first version of this app passed its tests and still produced nonsense in
 * Excel, because its tests read the values the app had cached next to each
 * formula -- and Excel throws those away and recalculates. So here every
 * formula is recalculated by an independent spreadsheet engine and must come
 * out equal to the value the app wrote.
 */
const DEPARTMENT = fixture('golden', '4,2 Result-2024 (2020-2021).xlsx');

calc.import_functions(formulajs);

/**
 * Open the workbook, optionally change some cells the way a teacher would in
 * Excel, and recalculate every formula with xlsx-calc -- a spreadsheet engine
 * that shares no code with this app.
 *
 * Returns the values the app had saved beside each formula (`cached`) and a
 * reader for the freshly calculated ones.
 */
function recalculate(buffer, edits = {}) {
  const workbook = XLSX.read(buffer, { type: 'array', cellFormula: true });
  const cached = [];
  for (const name of workbook.SheetNames) {
    for (const [address, cell] of Object.entries(workbook.Sheets[name])) {
      if (address.startsWith('!') || !cell.f) continue;
      cached.push({ name, address, value: cell.v, formula: cell.f });
      delete cell.v; // make sure nothing below can be answered from the saved value
    }
  }
  for (const [address, value] of Object.entries(edits)) {
    workbook.Sheets.Main[address] = { t: 'n', v: value };
  }
  calc(workbook);
  return { cached, get: (name, address) => workbook.Sheets[name][address]?.v };
}

describe('the downloaded workbook, 4th Year 2nd Semester', () => {
  let result;
  let buffer;

  beforeAll(async () => {
    ({ result } = await merge({ files: takeApart(referenceMain(DEPARTMENT)), termId: '4-2' }));
    ({ buffer } = await writeWorkbook(result));
  });

  it('has the Main sheet first, with the header result-sheet-gen expects', () => {
    const { workbook, rows } = rowsOf(buffer);
    expect(workbook.SheetNames).toEqual(['Main', CHECK_SHEET]);
    expect(rows[0].slice(0, 5)).toEqual(['SL No', 'Student Id', 'Name', 'Reg', 'Session']);
    expect(rows[0].slice(-15)).toEqual([
      'V1', 'V2', 'V3', 'V4', 'GT_4207', 'GP_4207', 'EC_4207', 'LG_4207',
      'IR', 'IRD', 'GT_4208', 'GP_4208', 'EC_4208', 'LG_4208',
      'SGPA',
    ]);
    expect(rows[0].length).toBe(92);
    // students start on row 2 with no gap
    expect(rows.slice(1, 62).every((row) => Number(row[1]) > 0)).toBe(true);
  });

  it('gives the same numbers when every formula is recalculated from scratch', () => {
    const book = recalculate(buffer);
    expect(book.cached.length).toBeGreaterThan(61 * 40);
    const wrong = [];
    for (const cell of book.cached) {
      const fresh = book.get(cell.name, cell.address);
      const same =
        typeof cell.value === 'number'
          ? typeof fresh === 'number' && Math.abs(fresh - cell.value) < 1e-9
          : fresh === cell.value;
      if (!same) wrong.push(`${cell.name}!${cell.address} =${cell.formula}: wrote ${cell.value}, recalculates to ${JSON.stringify(fresh)}`);
    }
    expect(wrong).toEqual([]);
  });

  it('every calculated cell is a formula with its value saved beside it', () => {
    const { sheet, rows } = rowsOf(buffer);
    const header = rows[0];
    const calculated = header.filter((name) => /^(ST|AVG|GT|GP|EC|LG)_|^SGPA$/.test(name));
    expect(calculated.length).toBe(6 * 6 + 2 * 4 + 1);
    for (let r = 2; r <= 62; r++) {
      for (const name of calculated) {
        const cell = sheet[`${colLetter(header.indexOf(name))}${r}`];
        expect(cell?.f, `${name} row ${r}`).toBeTruthy();
        expect(cell.v, `${name} row ${r}`).not.toBeUndefined();
      }
    }
  });

  it('recalculates the whole chain when a mark is corrected in the sheet', () => {
    const { rows } = rowsOf(buffer);
    const header = rows[0];
    const cellOf = (name) => `${colLetter(header.indexOf(name))}2`; // the first student
    const before = recalculate(buffer);
    const st = before.get('Main', cellOf('ST_4201'));
    const f1 = before.get('Main', cellOf('F1_4201'));

    const after = recalculate(buffer, {
      [cellOf('F2_4201')]: 60, // raise the 2nd examiner's mark
      [cellOf('V1')]: 0, // zero every part of the viva
      [cellOf('V2')]: 0,
      [cellOf('V3')]: 0,
      [cellOf('V4')]: 0,
      [cellOf('IR')]: 70, // a perfect internship
      [cellOf('IRD')]: 30,
    });
    const read = (name) => after.get('Main', cellOf(name));

    expect(read('AVG_4201')).toBe((f1 + 60) / 2);
    expect(read('GT_4201')).toBe(roundMark(st + (f1 + 60) / 2));
    expect(read('GT_4207')).toBe(0);
    expect(read('GP_4207')).toBe(0);
    expect(read('LG_4207')).toBe('F');
    expect(read('GT_4208')).toBe(100);
    expect(read('LG_4208')).toBe('A+');

    // and the SGPA follows all three
    const gps = ['4201', '4202', '4203', '4204', '4205', '4206', '4207', '4208'].map((c) => read(`GP_${c}`));
    expect(gps[6]).toBe(0);
    expect(gps[7]).toBe(4);
    expect(read('SGPA')).toBeCloseTo(Math.round((gps.reduce((a, b) => a + b, 0) * 3 * 100) / 24) / 100, 9);
    expect(read('SGPA')).not.toBe(before.get('Main', cellOf('SGPA')));
  });

  it('can also be written as plain numbers, with identical values', async () => {
    const plain = await writeWorkbook(result, { formulas: false });
    const a = rowsOf(buffer);
    const b = rowsOf(plain.buffer);
    expect(b.rows).toEqual(a.rows);
    expect(Object.values(b.sheet).some((cell) => cell && cell.f)).toBe(false);
  });

  it('adds the grade table under the students, where the department keeps it', () => {
    const { rows } = rowsOf(buffer);
    const legend = rows.findIndex((row) => row.includes('Marks') && row.includes('LG'));
    expect(legend).toBe(61 + 7);
    const at = rows[legend].indexOf('Marks');
    expect(rows[0][at]).toBe('AVG_4201');
    expect(rows.slice(legend + 1, legend + 11).map((row) => [row[at], row[at + 1], row[at + 4]])).toEqual([
      [0, 0, 'F'], [40, 2, 'D'], [45, 2.25, 'C'], [50, 2.5, 'C+'], [55, 2.75, 'B-'],
      [60, 3, 'B'], [65, 3.25, 'B+'], [70, 3.5, 'A-'], [75, 3.75, 'A'], [80, 4, 'A+'],
    ]);
  });

  it('lists both examiners\' marks and their difference on the check sheet', () => {
    const { rows } = rowsOf(buffer, CHECK_SHEET);
    expect(rows[0].filter(Boolean)).toEqual(['MIS 4201', 'MIS 4202', 'MIS 4203', 'MIS 4204', 'MIS 4205', 'MIS 4206']);
    expect(rows[1].slice(0, 5)).toEqual(['Student Id', 'Name', '1st', '2nd', 'Difference']);
    const first = result.rows[0];
    const cells = first.results[0].cells;
    expect(rows[2].slice(0, 5)).toEqual([
      Number(first.id), first.name, cells.F1_4201, cells.F2_4201, cells.F1_4201 - cells.F2_4201,
    ]);
    expect(rows.length).toBe(61 + 2);
  });
});

describe('the downloaded workbook, 3rd Year 2nd Semester (real mark files)', () => {
  it('recalculates to the same numbers, decimals and all', async () => {
    const dir = fixture('inputs');
    const files = fs
      .readdirSync(dir)
      .filter((name) => /\.xlsx?$/.test(name))
      .map((name) => new File([fs.readFileSync(path.join(dir, name))], name));
    const { result } = await merge({ files, termId: '3-2' });
    const { buffer } = await writeWorkbook(result);
    const book = recalculate(buffer);
    const wrong = book.cached.filter((cell) => {
      const fresh = book.get(cell.name, cell.address);
      return typeof cell.value === 'number' ? Math.abs(fresh - cell.value) > 1e-9 : fresh !== cell.value;
    });
    expect(wrong.map((c) => `${c.name}!${c.address} =${c.formula}: wrote ${c.value}, recalculates to ${book.get(c.name, c.address)}`)).toEqual([]);
    expect(book.cached.length).toBeGreaterThan(53 * 37);
  });
});

/**
 * The contract with result-sheet-gen, checked against that app's real parser
 * when its repository sits next to this one.
 */
const CONSUMER = path.resolve(fixture(), '..', '..', '..', 'result-sheet-gen', 'src', 'utils', 'excelParser.js');

describe.skipIf(!fs.existsSync(CONSUMER))('read by result-sheet-gen itself', () => {
  it('sees six theory courses, the viva and the internship, with every student and mark', async () => {
    const { parseExcelWorkbook } = await import(CONSUMER);
    const department = referenceMain(DEPARTMENT);
    const { result } = await merge({ files: takeApart(department), termId: '4-2' });
    const { buffer } = await writeWorkbook(result);

    const parsed = await parseExcelWorkbook(new File([buffer], 'merged.xlsx'), '4201', 'bba');
    expect(parsed.courseTypes).toEqual(['regular', 'regular', 'regular', 'regular', 'regular', 'regular', 'viva', 'internship']);
    expect(parsed.courseCodes).toEqual(['MIS 4201', 'MIS 4202', 'MIS 4203', 'MIS 4204', 'MIS 4205', 'MIS 4206', 'MIS 4207', 'MIS 4208']);
    expect(parsed.students.length).toBe(61);
    expect(parsed.warnings).toEqual([]);
    expect(Object.values(parsed.derivedCredits)).toEqual([3, 3, 3, 3, 3, 3, 3, 3]);
    expect(parsed.structure.inferredProgramType).toBe('bba');
    expect(parsed.structure.usedSgpaFallback).toBe(false);

    const byId = new Map(result.rows.map((r) => [r.id, r]));
    const col = (name) => department.header.indexOf(name);
    for (const student of parsed.students) {
      const deptRow = department.byId.get(String(student.id));
      const mergedRow = byId.get(String(student.id));
      expect(student.name.replace(/\s+/g, ' ')).toBe(String(deptRow[col('Name')]).replace(/\s+/g, ' ').trim());
      expect(student.sgpa).toBe(mergedRow.sgpa);
      student.courses.forEach((course, i) => {
        const code = `420${i + 1}`;
        expect(course.grandTotal, `${student.id} course ${i + 1}`).toBe(valueAt(mergedRow, `GT_${code}`));
        expect(course.letterGrade).toBe(valueAt(mergedRow, `LG_${code}`));
        expect(course.gradePoint).toBe(valueAt(mergedRow, `GP_${code}`));
        expect(course.earnedCredit).toBe(valueAt(mergedRow, `EC_${code}`));
      });
    }
  });
});
