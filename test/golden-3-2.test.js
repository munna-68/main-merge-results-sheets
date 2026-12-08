import fs from 'node:fs';

import { beforeAll, describe, expect, it } from 'vitest';

import { grade } from '../src/core/grades.js';
import { round, roundMark } from '../src/core/numbers.js';
import { valueAt } from '../src/merge/build.js';
import { fileFromPath, fixture, merge, referenceMain, writeAndRead } from './helpers.js';

/**
 * The department's own 3rd Year 2nd Semester result workbook, rebuilt from the
 * 18 mark files its teachers actually submitted.
 *
 * These files are the real thing, defects included: a file whose name says MIS
 * 3103 but is MIS 3203, two files with another course's code in the title, a
 * total column that is double the real total, a sheet with its header repeated
 * half-way down, Bengali and mojibake headings, and header rows anywhere from
 * row 1 to row 10.
 */
const INPUTS = fixture('inputs');
const GOLDEN = fixture('golden', '3,2 Result-2025 (2022-2023) Detailed sheet.xls');

const excelFiles = () =>
  fs
    .readdirSync(INPUTS)
    .filter((name) => /\.xlsx?$/.test(name))
    .map((name) => fileFromPath(`${INPUTS}/${name}`));

/** Our header uses the real course code (CA_3201); the reference numbers them 01..06. */
const referenceName = (name) => name.replace(/_32(\d\d)$/, '_$1');

describe('3rd Year 2nd Semester — the department\'s published result', () => {
  let run;
  let golden;

  beforeAll(async () => {
    run = await merge({ files: excelFiles(), termId: '3-2' });
    golden = referenceMain(GOLDEN);
  });

  it('puts all 18 mark files in the right place by itself', () => {
    const placed = Object.fromEntries(
      run.result.routing.slots.map((s) => [s.key, run.result.routing.filled.get(s.key)?.fileName]),
    );
    expect(placed).toEqual({
      '3201:continuous': 'MIS 3201 Continuous.xlsx',
      '3201:first': 'MIS 3201 Final.xlsx',
      '3201:second': 'MIS 3201 2nd setter.xlsx',
      '3202:continuous': 'Continuous MIS 3202.xlsx',
      '3202:first': 'MIS 3202 1st setter.xls',
      '3202:second': 'MIS 3202 2nd Examiner.xls',
      '3203:continuous': 'MIS 3203 1st Continous.xls',
      '3203:first': 'MIS 3103 Final.xlsx',
      '3203:second': 'MIS 3203 2nd  setter.xls',
      '3204:continuous': 'MIS 3204 Continuous.xlsx',
      '3204:first': 'MIS 3204 1st Setter.xls',
      '3204:second': 'MIS 3204 2nd Examiner.xls',
      '3205:continuous': 'MIS 3205 Continuous.xlsx',
      '3205:first': 'MIS 3205 1st setter.xlsx',
      '3205:second': 'MIS 3205 2nd  setter.xls',
      '3206:continuous': 'Continuous MIS 3206.xlsx',
      '3206:first': 'MIS 3206 1st setter.xls',
      '3206:second': 'MIS 3206 2nd setter.xlsx',
    });
    expect(run.result.routing.unplaced).toEqual([]);
    expect(run.result.routing.missing).toEqual([]);
  });

  it('reads every student from every file, including the two-block sheets', () => {
    for (const file of run.parsed) expect(file.count, file.fileName).toBe(53);
  });

  it('is ready to download with nothing serious to fix', () => {
    expect(run.result.canBuild).toBe(true);
    expect(run.result.counts.block).toBe(0);
    expect(run.result.counts.error).toBe(0);
  });

  it('reports the defects in the source files instead of hiding them', () => {
    const codes = run.result.issues.map((i) => i.code);
    expect(codes).toContain('course-disagreement'); // title block names another course
    expect(codes).toContain('placed-by-content'); // "MIS 3103 Final" is really MIS 3203
    expect(codes).toContain('total-doubled'); // =SUM(B:O) beside the real total
  });

  it('matches the published workbook for every student, course and column (with half-up GT rounding)', async () => {
    const { rows } = await writeAndRead(run.result);
    const header = rows[0];
    const idCol = header.indexOf('Student Id');
    expect(header.map(referenceName)).toEqual(golden.header.filter(Boolean));

    const gCol = (name) => golden.header.indexOf(name);
    const expectedGt = (expected, suffix) =>
      roundMark(Number(expected[gCol(`ST_${suffix}`)] ?? 0) + Number(expected[gCol(`AVG_${suffix}`)] ?? 0));

    let compared = 0;
    const differences = [];
    for (const row of rows.slice(1)) {
      if (!(Number(row[idCol]) > 0)) continue;
      const id = String(row[idCol]);
      const expected = golden.byId.get(id);
      expect(expected, `student ${id} is in the published workbook`).toBeTruthy();
      const expectedSgpa = round(
        ['01', '02', '03', '04', '05', '06'].reduce((acc, s) => acc + grade(expectedGt(expected, s)).gp * 3, 0) / 18,
        2,
      );
      header.forEach((name, c) => {
        if (name === 'SL No') return; // the published file is in a different row order
        if (name === 'Session' && id === '12222062') return; // .xls says 2021-2022, the signed sheet 2022-2023
        const ref = referenceName(name);
        let want = expected[gCol(ref)];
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
            : String(want ?? '').trim() === String(got ?? '').trim();
        if (!same) differences.push(`${id} ${name}: expected ${want}, ours ${got}`);
      });
    }
    expect(differences).toEqual([]);
    expect(compared).toBeGreaterThan(53 * 75);
    expect(golden.students.length).toBe(53);
    expect(run.result.rows.length).toBe(53);
  });

  it('puts the batch in ID order with re-admitted students at the bottom, numbered 1..n', () => {
    const list = run.parsed.find((f) => f.kind === 'students');
    const ids = run.result.rows.map((r) => r.id);
    const batch = ids.filter((id) => id.startsWith('12222'));
    expect(ids.slice(0, batch.length)).toEqual([...batch].sort());
    expect(ids.slice(batch.length)).toEqual(list.rows.map((r) => r.id).filter((id) => !id.startsWith('12222')));
    expect(ids.slice(batch.length).length).toBe(4);
    expect(run.result.rows.map((r) => r.sl)).toEqual(list.rows.map((_, i) => i + 1));
    // this fixture's list has the re-admitted students first, so the user is told
    expect(run.result.issues.some((i) => i.code === 'reordered')).toBe(true);
  });

  it('reads the two Word files exactly like their Excel copies', async () => {
    const pairs = [
      ['MIS 3201 Continous.docx', 'MIS 3201 Continuous.xlsx'],
      ['MIS 3201 Final.docx', 'MIS 3201 Final.xlsx'],
    ];
    const byName = new Map(run.parsed.map((f) => [f.fileName, f]));
    const { parsed } = await merge({
      files: pairs.map(([docx]) => fileFromPath(`${INPUTS}/${docx}`)),
      termId: '3-2',
    });
    pairs.forEach(([docx, xlsx], i) => {
      const word = parsed[i];
      const excel = byName.get(xlsx);
      expect(word.kind, docx).toBe(excel.kind);
      expect(word.codes.content, docx).toContain('3201');
      expect(word.count, docx).toBe(53);
      for (const row of excel.rows) {
        expect(word.byId.get(row.id).mark, `${docx} ${row.id}`).toBeCloseTo(row.mark, 6);
      }
    });
  });

  it('gives the same answer when the Word files are used in place of the Excel copies', async () => {
    const files = [
      ...excelFiles().filter((f) => !/^MIS 3201 (Continuous|Final)\.xlsx$/.test(f.name)),
      fileFromPath(`${INPUTS}/MIS 3201 Continous.docx`),
      fileFromPath(`${INPUTS}/MIS 3201 Final.docx`),
    ];
    const word = await merge({ files, termId: '3-2' });
    expect(word.result.routing.missing).toEqual([]);
    expect(word.result.header).toEqual(run.result.header);
    word.result.rows.forEach((row, i) => {
      for (const name of word.result.header) {
        const a = valueAt(row, name);
        const b = valueAt(run.result.rows[i], name);
        if (typeof a === 'number') expect(a, `${row.id} ${name}`).toBeCloseTo(b, 6);
        else expect(a, `${row.id} ${name}`).toBe(b);
      }
    });
  });
});
