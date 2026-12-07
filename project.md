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
| warning | look before publishing | blank marks, Total disagrees with the parts, duplicate ID, odd registration number |
| info | for the record | columns ignored, examiners far apart, examiner guessed |

## Rules taken from the department's workbooks

Read out of the formulas in the real 4th Year 2nd Semester result:

- `GT = ROUNDUP(SUM(ST, AVG), 0)` for theory, `ROUNDUP(SUM(V1:V4), 0)` for the
  viva, `ROUNDUP(SUM(IR:IRD), 0)` for the internship.
- Grade scale: 80 A+ 4.00, 75 A 3.75, 70 A- 3.50, 65 B+ 3.25, 60 B 3.00, 55 B- 2.75,
  50 C+ 2.50, 45 C 2.25, 40 D 2.00, below 40 F 0.
- `SGPA = ROUND(sum(GP x credit) / total credit, 2)`.
- A blank mark behaves as zero.

## Still to be confirmed

1. **Absent students.** Blank cell, counted as zero, grade F, listed as a warning.
   The department may want "Absent" or "I" (incomplete) printed instead.
2. **Third examiner.** The department's workbook has a "3RD EXAM CHEECK" sheet. The
   threshold (20% of the paper is assumed, 12 marks for BBA) and what happens to the
   mark afterwards are not known. Nothing is recalculated; the pairs are listed.
3. **Viva parts.** The teacher's trial sheet has one column per year (1st to 4th
   year), which are written to V1 to V4. Whether each is out of 25 is assumed.
4. **Row order.** The student list's order is kept, re-admitted students included.
5. **Course lists and credits** for 1-1, 1-2, 2-1, 2-2, 3-1 and both MBA semesters,
   and whether a lab course uses the same three files as a theory course.
6. **Where the names come from.** The app wants a student list, or falls back to
   mark files that carry names.
