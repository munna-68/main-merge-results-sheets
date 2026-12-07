import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import * as XLSX from 'xlsx';

import { defaultCourses } from '../src/core/scheme.js';
import { buildResult, sessionFromFiles } from '../src/merge/build.js';
import { parseFile } from '../src/parse/markFile.js';
import { writeWorkbook } from '../src/write/workbook.js';

const here = path.dirname(fileURLToPath(import.meta.url));
export const FIXTURES = path.join(here, 'fixtures');
export const fixture = (...parts) => path.join(FIXTURES, ...parts);

/** A browser File from a path, so the real parser runs unchanged under node. */
export function fileFromPath(filePath, name) {
  return new File([fs.readFileSync(filePath)], name ?? path.basename(filePath));
}

/** A browser File holding a one-sheet workbook built from rows. */
export function fileFromRows(name, rows, sheetName = 'Sheet1') {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), sheetName);
  const bytes = XLSX.write(workbook, { type: 'array', bookType: name.endsWith('.xls') ? 'biff8' : 'xlsx' });
  return new File([bytes], name);
}

export async function parseAll(files) {
  const parsed = [];
  for (const file of files) parsed.push(await parseFile(file));
  return parsed;
}

/** Parse, route, compute -- the same path the app takes. */
export async function merge({ files, termId, programmeId = 'BBA', courses, manual, defaultSession }) {
  const parsed = await parseAll(files);
  const studentList = parsed.find((f) => f.kind === 'students') ?? null;
  const result = buildResult({
    programmeId,
    courses: courses ?? defaultCourses(termId),
    files: parsed,
    studentList,
    manual,
    defaultSession: defaultSession ?? sessionFromFiles(parsed),
  });
  return { parsed, result };
}

/** Read a sheet of a written workbook back as rows, the way result-sheet-gen does. */
export function rowsOf(buffer, sheetName = 'Main') {
  const workbook = XLSX.read(buffer, { type: 'array', cellFormula: true });
  const sheet = workbook.Sheets[sheetName];
  return {
    workbook,
    sheet,
    rows: sheet ? XLSX.utils.sheet_to_json(sheet, { header: 1, raw: true, defval: null, blankrows: true }) : null,
  };
}

export async function writeAndRead(result, options) {
  const { buffer } = await writeWorkbook(result, options);
  return { buffer, ...rowsOf(buffer) };
}

/** Rows of a reference workbook's Main sheet, keyed by student ID. */
export function referenceMain(filePath) {
  const workbook = XLSX.read(fs.readFileSync(filePath), { cellFormula: true });
  const rows = XLSX.utils.sheet_to_json(workbook.Sheets.Main, { header: 1, raw: true, defval: null });
  const header = rows[0].map((cell) => (cell === null ? '' : String(cell).trim()));
  const idCol = header.indexOf('Student Id');
  const students = rows.slice(1).filter((row) => Number(row[idCol]) > 0);
  return { header, idCol, students, byId: new Map(students.map((row) => [String(Number(row[idCol])), row])) };
}

/**
 * Take a department 4-2 result workbook apart into the 20 files teachers would
 * submit: continuous + two examiners for each of six theory courses, the viva
 * and the internship (both in the layout of the teacher's own trial files).
 */
export function takeApart(department, prefix = '42') {
  const col = (name) => department.header.indexOf(name);
  const id = (row) => Number(row[department.idCol]);
  const title = (code, what) => [
    ['Begum Rokeya University, Rangpur'],
    ['Department of Management Information Systems'],
    ['BBA 4th Year 2nd Semester Final Examination-2024'],
    ['Academic Session: 2020-2021'],
    [`Course Code: MIS ${code}`],
    [what],
  ];
  const files = [];

  for (let k = 1; k <= 6; k++) {
    const s = `0${k}`;
    const code = `${prefix}0${k}`;
    files.push(
      fileFromRows(`Continuous MIS ${code}.xlsx`, [
        ...title(code, 'Continuous Assessment'),
        ['SL NO.', 'ID NO.', 'Class Attendence (5%)', 'Quiz/ In-course/ Class Test/Assignment/Presentation (5%)', '1st Mid-Semester (15%)', '2nd Mid-Semester (15%)', 'Total Mark (40%)'],
        ...department.students.map((row, i) => [i + 1, id(row), row[col(`CA_${s}`)], row[col(`AP_${s}`)], row[col(`M1_${s}`)], row[col(`M2_${s}`)], row[col(`ST_${s}`)]]),
      ]),
    );
    for (const [n, word] of [[1, '1st'], [2, '2nd']]) {
      files.push(
        fileFromRows(`MIS ${code} ${word} examiner.xlsx`, [
          ...title(code, 'Detailed Marksheet'),
          ['SL NO', 'ID', 1, 2, 3, 4, 5, 6, 'Total (60%)'],
          // split the mark over two questions so the app has something to add up
          ...department.students.map((row, i) => {
            const mark = row[col(`F${n}_${s}`)];
            if (mark === null) return [i + 1, id(row)]; // absent: the row is there, the marks are not
            return [i + 1, id(row), 10, null, mark - 10, null, null, null, mark];
          }),
        ]),
      );
    }
  }

  files.push(
    fileFromRows(`MIS ${prefix}07 Viva Voce.xlsx`, [
      ['Serial No.', 'Student ID', 'Registration', 'Name of Student', '1st year', '2nd year', '3rd year', '4th year', 'Total'],
      ...department.students.map((row, i) => [
        i + 1, id(row), row[col('Reg')], row[col('Name')],
        row[col('V1')], row[col('V2')], row[col('V3')], row[col('V4')],
        row[col('V1')] + row[col('V2')] + row[col('V3')] + row[col('V4')],
      ]),
    ]),
    fileFromRows(`MIS ${prefix}08 Internship.xlsx`, [
      ['Serial No.', 'Student ID', 'Registration', 'Name of Student', 'Report 70', 'Viva-Voca', 'Total'],
      ...department.students.map((row, i) => [
        i + 1, id(row), row[col('Reg')], row[col('Name')], row[col('IR')], row[col('IRD')], row[col('IR')] + row[col('IRD')],
      ]),
    ]),
  );
  return files;
}

export { XLSX };
