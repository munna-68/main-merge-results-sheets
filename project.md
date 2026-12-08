# How the merger works

Reference for whoever maintains this. The user guide is `README.md`.

## The contract with result-sheet-gen

`result-sheet-gen` reads the sheet named `Main`: header on row 1, one student per
row, a row counts when `Student Id` is a positive number. It finds everything by
column name and reads cached values only, never formulas. So:

- identity columns are `SL No`, `Student Id`, `Name`, `Reg`, `Session`;
- a theory course is `CA_ AP_ M1_ M2_ ST_ F1_ F2_ AVG_ GT_ GP_ EC_ LG_` (BBA) or
  `CA_ A_ CT_ P_ MS_ ST_ ...` (MBA), each followed by the course code (`GT_4203`);
- a viva is the bare columns `V1 V2 V3 V4` then `GT_ GP_ EC_ LG_`;
- an internship or thesis is `IR IRD` then `GT_ GP_ EC_ LG_`;
- the last column is `SGPA`;
- every formula is written with its computed value, or it would arrive blank.

The PDF app works out each course's credit as `EC / GP`, so the credit set here is
what gets printed. It does not read the course codes from the column names: it
numbers the courses in column order from a starting course number typed by the
user, so a semester whose codes are not consecutive needs checking there.

## Pipeline

```
src/parse/readFile.js   any file -> plain tables (SheetJS; .docx by hand)
src/parse/table.js      find the header row, decide what each column is
src/parse/markFile.js   what kind of file, which course, which examiner
src/merge/detect.js     which semester the pile belongs to
src/merge/route.js      which file fills which place
src/merge/roster.js     who is on the sheet, in what order, with what identity
src/merge/compute.js    the arithmetic and the formulas, per course type
src/merge/build.js      everything above -> rows + the list of findings
src/write/workbook.js   the Excel file
src/ui/, src/App.jsx    the screen
```

### Reading a column

Columns are identified by their heading, never by position. The broken first
version read every number between the ID and the Total as a mark, which is how a
registration number ended up as an internship mark.

- ID, Serial, Registration, Name, Session and Total headings are recognised in
  English and Bengali.
- A column of whole numbers of 1000 or more is an identifier and is refused as a
  mark whatever its heading says.
- Question-number headings (1, 2, 3...) are marks. A row under the header that
  holds "(Out of 15)" style text is treated as part of the heading.
- The total is recomputed from the parts. If the typed Total disagrees, the sum of
  the parts is used and the difference is reported.

### Placing a file

1. What the user set by hand.
2. The course code in the file name, then the one inside the file.
3. A viva or report sheet with no code goes to the only viva or report course.

1st and 2nd examiner sheets are told apart by wording ("1st Examiner", "2nd
setter", "external"). When neither says, they take the free places in order and the
user is told; the total is the same either way.

### Findings

| level | meaning | examples |
|---|---|---|
| block | cannot build | a file is missing |
| error | needs a tick before download | mark above its maximum, student not on the list, listed student with no marks anywhere, no names, continuous-assessment columns do not match |
| warning | look before publishing | students marked Absent, one examiner's mark blank, Total disagrees with the parts, duplicate ID, odd registration number |
| info | for the record | columns ignored, examiners far apart, examiner guessed, student list put in ID order |

An MBA viva file with several mark columns is also an error.

## Rules taken from the department's workbooks

Read out of the formulas in the real 4th Year 2nd Semester result:

- `GT = ROUND(SUM(ST, AVG), 0)` for theory, `ROUND(SUM(V1:V4), 0)` for the
  viva, `ROUND(SUM(IR:IRD), 0)` for the internship (half-up: `>= 0.5` rounds up, `< 0.5` rounds down).
- Grade scale: 80 A+ 4.00, 75 A 3.75, 70 A- 3.50, 65 B+ 3.25, 60 B 3.00, 55 B- 2.75,
  50 C+ 2.50, 45 C 2.25, 40 D 2.00, below 40 F 0.
- `SGPA = ROUND(sum(GP x credit) / total credit, 2)`.
- A blank mark behaves as zero in the sums.

## Rules confirmed by the department (7 December 2026)

- **Absent.** A student with no mark from either examiner, or no mark in a viva or
  internship file, gets `Absent` in `LG_`, with `GP_` and `EC_` 0. A typed 0 is a
  mark and gets F; a Total of 0 beside question cells that are all blank is an
  empty row (a SUM of nothing) and counts as no mark. Mark cells stay blank. `LG_` is the only course field the PDF app
  keeps as text, which is why the word goes there. The `GP_` and `LG_` formulas
  carry the test themselves (`IF(COUNT(F1:F2)=0, ...)`, `COUNT(V1:V4)` or
  `COUNT(IR:IRD)` for part-marks, `COUNT(GT)` for a total-only file), so Excel
  does not turn `Absent` back into a grade when it recalculates. One examiner
  blank is not an absence: the blank counts as zero and is listed as a warning.
- **Absent with passing continuous marks.** Still `Absent`, grade point 0. In MBA
  continuous assessment is out of 60, so the total can reach 40 without the final;
  it makes no difference.
- **BBA viva (4207).** Four marks, one per year, each out of 25
  (`VIVA_PART_MAX`). A part above 25 is an out-of-range error.
- **MBA viva (5206).** One mark out of 100. It is written to `GT_` as a plain
  number; `V1` to `V4` are kept as blank columns because the PDF app recognises a
  viva by them. A file with several mark columns is an error and their sum is used.
- **Internship (4208) and MBA thesis (5207).** Report 70 + viva 30.
- **Row order.** `sheetOrder` in `src/merge/roster.js`: the batch with the most
  students in ID order, then everyone else (re-admitted) in the order given. The
  batch is the ID without its last three digits. Re-admitted students are not
  sorted because the department's own sheets do not agree on how.
- **Names, registration numbers, sessions.** A separate student list file with the
  headings Student ID, Name of Student, Registration, Session.
- **Courses and credits.** Set by hand in step 1 when the default is wrong.
- **Third examiner.** Not handled, by decision. See `docs/third-examiner.md`.

## Still to be confirmed

Nothing is waiting on the department. Lab courses were left open on purpose: the
department does not think it has any, so a lab course is treated like a theory
course (three files) until that changes.
