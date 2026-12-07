# Third examiner: notes for later

Not built. The department said (7 December 2026) that a third examiner is needed
for almost no paper, so the app does not handle one yet. This file records what
was said and what the change would touch, for whoever builds it.

## What the app does today

- The final mark is the plain average of the 1st and 2nd examiner.
- When the two differ by 20% of the paper or more (12 of 60 for BBA, 8 of 40 for
  MBA) the pair is listed on screen as a note, and highlighted on the
  `3rd Examiner Check` sheet of the download. Nothing is recalculated.
- If a paper did go to a third examiner, the result has to be corrected by hand in
  the downloaded Excel file. The formulas there recalculate the total, grade and
  SGPA.

## What the department said

- The third examiner's marks would come in **the same file**, not a separate one.
- The final mark would be the **average of all three** examiners.

Both were given as "most likely", not as a written rule. Confirm before building.

## Still unknown

1. Which file is "the same file": the 1st examiner's sheet, the 2nd examiner's, or
   one combined sheet, and what the third examiner's column is headed.
2. The gap that sends a paper to a third examiner. 20% of the paper is assumed.
3. Whether the average of three is rounded differently from the average of two.
4. Whether the result sheet must show the third mark. The PDF app
   (`result-sheet-gen`) has columns for two examiners and their average only, and
   it reads the average from `AVG_`, so a three-way average can be printed without
   changing it, but the third mark itself cannot.

## Where the change would go

| What | Where |
|---|---|
| Read a third-examiner column from an examiner file | `src/parse/table.js` (column roles), `src/parse/markFile.js` |
| Carry the third mark per student | `cellsFor` in `src/merge/compute.js` |
| Average of three when a third mark exists, else of two | the `AVG_` value and its formula in `planCourse`, `src/merge/compute.js` |
| An output column for the third mark | `tokensFor` in `src/core/scheme.js`. Check first that `result-sheet-gen` ignores an unknown column such as `F3_` without a warning |
| The gap threshold | `EXAMINER_GAP_SHARE` in `src/merge/build.js` |
| The check sheet | `writeCheckSheet` in `src/write/workbook.js` |
| Absent | `absentTest` in `src/merge/compute.js` counts `F1:F2`; a third column must be included |

The Excel formula for the average would become `AVERAGE(F1:F3)`, which ignores a
blank third cell and so also covers the usual two-examiner case. Today's formula
is `SUM(F1:F2)/2`, which counts a blank as zero; keep that behaviour for a paper
with only one of the two marks, or decide it with the department.

The department's own "3RD EXAM CHEECK" sheets are in `test/fixtures/golden/` and in
the PDF repo's `4,1  Result-2024 (2020-2021).xls`.
