import { GRADE_BANDS, legendRows } from '../core/grades.js';
import { SGPA_COLUMN, columnName, programmeOf } from '../core/scheme.js';
import { EXAMINER_GAP_SHARE, valueAt } from '../merge/build.js';
import { ABSENT } from '../merge/compute.js';

/**
 * Write the merged workbook.
 *
 * Sheet "Main" is the contract with result-sheet-gen: header on row 1, one
 * student per row, found by column name. It is laid out like the department's
 * own result workbook, and by default it carries the same live formulas, so a
 * mark corrected in Excel recalculates the total, grade and SGPA.
 *
 * Every formula is written together with its computed value. result-sheet-gen
 * reads values, not formulas; a formula saved without its value would arrive
 * there as a blank cell.
 */

export const LEGEND_GAP = 7;
export const CHECK_SHEET = '3rd Examiner Check';

export function colLetter(index) {
  let letter = '';
  let n = index;
  do {
    letter = String.fromCharCode(65 + (n % 26)) + letter;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return letter;
}

const HEADER_FONT = { name: 'Times New Roman', size: 10, bold: true };
const BODY_FONT = { name: 'Arial', size: 10 };
const STRONG_FONT = { name: 'Times New Roman', size: 10, bold: true };
const WIDTHS = { 'SL No': 7, 'Student Id': 11.5, Name: 30, Reg: 13.5, Session: 11 };
const TEXT_COLUMNS = new Set(['Name', 'Reg', 'Session']);

/** IF(x>=80,4,IF(x>=75,3.75,...)) -- self-contained, no named ranges to break. */
function gradeFormula(cell, pick) {
  let expr = pick(GRADE_BANDS[GRADE_BANDS.length - 1]);
  for (let i = GRADE_BANDS.length - 2; i >= 0; i--) {
    expr = `IF(${cell}>=${GRADE_BANDS[i].min},${pick(GRADE_BANDS[i])},${expr})`;
  }
  return expr;
}

/** header name -> (row number) => formula text, for every calculated column. */
export function formulaPlan(result) {
  const { header, plans, credits } = result;
  const letterOf = new Map(header.map((name, i) => [name, colLetter(i)]));
  const plan = new Map();

  for (const course of plans) {
    const code = course.course.code;
    const at = (name) => (row) => `${letterOf.get(name)}${row}`;
    for (const [name, build] of Object.entries(course.formulas)) {
      plan.set(name, (row) => build((other) => at(other)(row)));
    }
    const gt = at(columnName('GT_', code));
    const gp = at(columnName('GP_', code));
    // An absent student is "Absent" with no grade point, whatever the total says.
    const absent = (row) => course.absentTest((other) => at(other)(row));
    plan.set(columnName('GP_', code), (row) => `IF(${absent(row)},0,${gradeFormula(gt(row), (b) => b.gp)})`);
    plan.set(columnName('LG_', code), (row) => `IF(${absent(row)},"${ABSENT}",${gradeFormula(gt(row), (b) => `"${b.lg}"`)})`);
    plan.set(columnName('EC_', code), (row) => `${gp(row)}*${course.credit}`);
  }

  if (credits > 0) {
    plan.set(SGPA_COLUMN, (row) => {
      const terms = plans.map((c) => `${letterOf.get(columnName('GP_', c.course.code))}${row}*${c.credit}`);
      return `ROUND((${terms.join('+')})/${credits},2)`;
    });
  }
  return plan;
}

function cellValue(name, value) {
  if (value === null || value === undefined || value === '') return null;
  if (name === 'Student Id') return Number(value);
  return value;
}

function styleBody(cell, name) {
  cell.font = name === 'Name' || name === SGPA_COLUMN ? STRONG_FONT : BODY_FONT;
  if (TEXT_COLUMNS.has(name)) {
    cell.numFmt = '@';
    cell.alignment = { horizontal: name === 'Name' ? 'left' : 'center' };
  } else if (name === 'SL No' || name === 'Student Id' || name.startsWith('LG_')) {
    cell.alignment = { horizontal: 'center' };
  } else {
    cell.numFmt = '0.00';
    cell.alignment = { horizontal: 'right' };
  }
}

export async function writeWorkbook(result, { formulas = true } = {}) {
  const { default: ExcelJS } = await import('exceljs');
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Result Sheet Merger';
  workbook.created = new Date();

  const { header, rows, plans } = result;
  const sheet = workbook.addWorksheet('Main', {
    views: [{ state: 'frozen', xSplit: 3, ySplit: 1, showGridLines: false }],
  });
  sheet.columns = header.map((name) => ({ width: WIDTHS[name] ?? 9.3 }));

  const head = sheet.getRow(1);
  header.forEach((name, i) => {
    const cell = head.getCell(i + 1);
    cell.value = name;
    cell.font = HEADER_FONT;
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
  });

  const plan = formulas ? formulaPlan(result) : new Map();
  rows.forEach((row, r) => {
    const excelRow = r + 2;
    const line = sheet.getRow(excelRow);
    header.forEach((name, i) => {
      const cell = line.getCell(i + 1);
      const value = cellValue(name, valueAt(row, name));
      const formula = plan.get(name);
      cell.value = formula && value !== null ? { formula: formula(excelRow), result: value } : value;
      styleBody(cell, name);
    });
  });

  const last = rows.length + 1;
  if (rows.length) {
    header.forEach((name, i) => {
      const range = `${colLetter(i)}2:${colLetter(i)}${last}`;
      if (name.startsWith('LG_')) {
        sheet.addConditionalFormatting({
          ref: range,
          rules: [
            {
              type: 'cellIs',
              operator: 'equal',
              formulae: ['"F"'],
              priority: 1,
              style: { font: { color: { argb: 'FFC00000' }, bold: true } },
            },
            {
              type: 'cellIs',
              operator: 'equal',
              formulae: [`"${ABSENT}"`],
              priority: 2,
              style: { font: { color: { argb: 'FFC00000' }, bold: true } },
            },
          ],
        });
      }
    });
  }

  writeLegend(sheet, header, last);
  writeCheckSheet(workbook, result, formulas);

  const buffer = await workbook.xlsx.writeBuffer();
  return { buffer, lastDataRow: last, legendRow: last + LEGEND_GAP };
}

/** The Marks / GP / LG table under the students, where the department keeps it. */
function writeLegend(sheet, header, lastDataRow) {
  const startRow = lastDataRow + LEGEND_GAP;
  const anchor = header.findIndex((name) => name.startsWith('AVG_'));
  const firstCol = (anchor >= 0 ? anchor : 12) + 1;
  const block = [['Marks', 'GP', null, null, 'LG'], ...legendRows().map((r) => [r.marks, r.gp, null, null, r.lg])];
  block.forEach((values, r) => {
    values.forEach((value, c) => {
      if (value === null) return;
      const cell = sheet.getRow(startRow + r).getCell(firstCol + c);
      cell.value = value;
      cell.font = { name: 'Times New Roman', size: 10, bold: r === 0 };
      cell.alignment = { horizontal: 'center' };
      if (c === 1 && r > 0) cell.numFmt = '0.00';
    });
  });
}

/**
 * A second sheet comparing the two examiners, as the department's workbook has.
 * result-sheet-gen only ever reads "Main", so this is for the committee.
 */
function writeCheckSheet(workbook, result, formulas) {
  const theory = result.plans.filter((p) => p.course.type === 'regular');
  if (theory.length === 0 || result.rows.length === 0) return;

  const limit = programmeOf(result.programmeId).finalOutOf * EXAMINER_GAP_SHARE;
  const letterOf = new Map(result.header.map((name, i) => [name, colLetter(i)]));
  const sheet = workbook.addWorksheet(CHECK_SHEET, {
    views: [{ state: 'frozen', xSplit: 2, ySplit: 2 }],
  });
  sheet.getColumn(1).width = 11.5;
  sheet.getColumn(2).width = 30;

  const top = sheet.getRow(1);
  const sub = sheet.getRow(2);
  ['Student Id', 'Name'].forEach((text, i) => {
    sub.getCell(i + 1).value = text;
    sub.getCell(i + 1).font = HEADER_FONT;
  });
  theory.forEach((plan, k) => {
    const c = 3 + k * 3;
    sheet.mergeCells(1, c, 1, c + 2);
    top.getCell(c).value = `MIS ${plan.course.code}`;
    top.getCell(c).font = HEADER_FONT;
    top.getCell(c).alignment = { horizontal: 'center' };
    ['1st', '2nd', 'Difference'].forEach((text, j) => {
      const cell = sub.getCell(c + j);
      cell.value = text;
      cell.font = HEADER_FONT;
      cell.alignment = { horizontal: 'center' };
      sheet.getColumn(c + j).width = j === 2 ? 11 : 8;
    });
  });

  result.rows.forEach((row, r) => {
    const excelRow = r + 3;
    const mainRow = r + 2;
    const line = sheet.getRow(excelRow);
    line.getCell(1).value = Number(row.id);
    line.getCell(2).value = row.name || null;
    line.getCell(1).font = BODY_FONT;
    line.getCell(2).font = BODY_FONT;
    theory.forEach((plan, k) => {
      const c = 3 + k * 3;
      const code = plan.course.code;
      const cells = row.results[result.plans.indexOf(plan)].cells;
      const f1 = cells[`F1_${code}`];
      const f2 = cells[`F2_${code}`];
      const diff = (f1 ?? 0) - (f2 ?? 0);
      const put = (offset, value, formula) => {
        const cell = line.getCell(c + offset);
        cell.value = formulas && formula ? { formula, result: value ?? 0 } : value;
        cell.font = BODY_FONT;
        cell.numFmt = '0.00';
      };
      put(0, f1, `Main!${letterOf.get(`F1_${code}`)}${mainRow}`);
      put(1, f2, `Main!${letterOf.get(`F2_${code}`)}${mainRow}`);
      put(2, diff, `${colLetter(c - 1)}${excelRow}-${colLetter(c)}${excelRow}`);
    });
  });

  const lastRow = result.rows.length + 2;
  theory.forEach((_, k) => {
    const col = colLetter(3 + k * 3 + 2 - 1);
    sheet.addConditionalFormatting({
      ref: `${col}3:${col}${lastRow}`,
      rules: [
        {
          type: 'expression',
          formulae: [`ABS(${col}3)>=${limit}`],
          priority: 1,
          style: { fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: 'FFFFD966' } } },
        },
      ],
    });
  });
}
