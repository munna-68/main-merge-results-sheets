/**
 * Begum Rokeya University grading scale.
 *
 * The same table appears in the department's result workbooks (Main!M81:Q91),
 * in the printed result sheet's legend, and in result-sheet-gen. It is fixed on
 * purpose: this is the scale the Controller of Examinations signs against.
 */
export const GRADE_BANDS = [
  { min: 80, gp: 4.0, lg: 'A+' },
  { min: 75, gp: 3.75, lg: 'A' },
  { min: 70, gp: 3.5, lg: 'A-' },
  { min: 65, gp: 3.25, lg: 'B+' },
  { min: 60, gp: 3.0, lg: 'B' },
  { min: 55, gp: 2.75, lg: 'B-' },
  { min: 50, gp: 2.5, lg: 'C+' },
  { min: 45, gp: 2.25, lg: 'C' },
  { min: 40, gp: 2.0, lg: 'D' },
  { min: 0, gp: 0, lg: 'F' },
];

export const PASS_MARK = 40;

/** marks -> { gp, lg }. No mark at all is graded as zero, exactly as the sheet's formulas do. */
export function grade(marks) {
  const m = marks === null || marks === undefined || Number.isNaN(marks) ? 0 : marks;
  for (const band of GRADE_BANDS) {
    if (m >= band.min) return { gp: band.gp, lg: band.lg };
  }
  return { gp: 0, lg: 'F' };
}

/** The legend printed under the student rows, ascending like the department's. */
export function legendRows() {
  return [...GRADE_BANDS].reverse().map((b) => ({ marks: b.min, gp: b.gp, lg: b.lg }));
}
