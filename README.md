# Result sheet merger

Department of Management Information Systems, Begum Rokeya University, Rangpur.

Takes the mark files the teachers submit for one semester and produces the single
Excel workbook (sheet `Main`) that the result sheet app (`result-sheet-gen`) prints
PDFs from. Everything runs in the browser on this computer; no file is uploaded
anywhere.

## Using it

```bash
npm install
npm run dev
```

1. **Add the files.** Drop every file for the semester at once: for each theory
   course the continuous-assessment sheet, the 1st examiner's sheet and the 2nd
   examiner's sheet; one sheet for the viva; one for the internship or thesis; and
   the student list. Excel (`.xlsx`, `.xls`), CSV and Word (`.docx`) tables are read.
2. **Look at the checklist.** The semester is worked out from the course codes in
   the file names, and each file is put in its place. Anything still owed shows as
   *Missing*. A file that landed in the wrong place can be moved with *Change*.
3. **Read what the app reports**, check the preview, and download.
4. **In the result sheet app**, upload the downloaded file and type the first course
   code (for example 4201) as the starting course number. Credits are read from
   the file.

The download is blocked while a file is missing. If something looks wrong (a mark
above its maximum, a student who is not on the list, no names) the download needs
a tick to confirm you have looked.

### Naming the files

Put the course code in the file name, and say which examiner it is:

```
MIS 4203 Continuous.xlsx
MIS 4203 1st examiner.xlsx
MIS 4203 2nd examiner.xlsx
MIS 4207 Viva Voce.xlsx
MIS 4208 Internship.xlsx
```

The code is also looked for inside the file (`Course Code: MIS 4203`), so a badly
named file usually still finds its place, and the app says so when it had to guess.

### The student list

A separate Excel file with one student per row and these headings on the first row:

| Student ID | Name of Student | Registration | Session |
|---|---|---|---|
| 12122001 | FIRST STUDENT | 000016698 | 2021-2022 |
| 12022057 | RE-ADMITTED STUDENT | 000015217 | 2020-2021 |

The app shows the same example next to the upload. Last semester's result workbook
also works as it is. Without a list, names are taken from any mark file that
carries them.

Rows run in ID order, with re-admitted students (IDs from another batch) at the
bottom, in the order the list gives them.

## What it calculates

Exactly what the department's own result workbook does:

| | |
|---|---|
| Theory course | `ST` = sum of continuous assessment; `AVG` = (1st + 2nd examiner) / 2; `GT` = `ROUND(ST + AVG, 0)` (half-up: ≥ 0.5 up, < 0.5 down) |
| Viva, BBA | `GT` = `ROUND(V1 + V2 + V3 + V4, 0)`, one mark per year, each out of 25 |
| Viva, MBA | one mark out of 100 (`ROUND(..., 0)`); `V1` to `V4` stay blank |
| Internship / thesis | `GT` = `ROUND(report + defence, 0)`, report out of 70, defence out of 30 |
| Every course | `GP` and `LG` from the grade scale; `EC` = `GP` x credit |
| SGPA | `ROUND(sum of GP x credit / total credit, 2)` |
| Absent | no mark from either examiner (or none in a viva / internship file): letter grade `Absent`, `GP` and `EC` 0 |

BBA continuous assessment is attendance 5, assignment/presentation 5, two
mid-semesters of 15 (40), final out of 60. MBA is attendance 5, assignment 10, class
test 10, presentation 5, mid-semester 30 (60), final out of 40.

The workbook keeps live formulas by default, each saved with its value, plus a
second sheet comparing the two examiners.

## How it was checked

```bash
npm test
```

- The 18 real mark files for 3rd Year 2nd Semester reproduce the department's
  published result for all 53 students, every column.
- The department's real 4th Year 2nd Semester result (61 students, 92 columns) is
  taken apart into 20 teacher-style files and rebuilt cell for cell. The real 4-2
  continuous and examiner files the teachers submitted cannot be shared (they are
  confidential), so that case is covered only by this rebuilt set.
- The teacher's own trial viva and internship files give the totals typed in them.
- Every formula in the downloaded file is recalculated by an independent engine and
  must equal the saved value.
- The output is read by `result-sheet-gen`'s own parser (when that repo sits next
  to this one) and must come through with no warnings.

## Not yet confirmed with the department

These follow the department's existing workbooks, but nobody has confirmed them as
the rule. See `project.md`.

- Course lists and credits for semesters other than 3-2, 4-1 and 4-2 are
  the usual pattern (six 3-credit theory courses). The department's answer is to
  set them by hand on screen in step 1.

Confirmed on 7 December 2026: absent students read `Absent` with grade point 0,
even when their continuous marks alone reach 40; the four BBA viva marks are out
of 25 each; the MBA viva is one mark out of 100; internship and MBA thesis are 70 report + 30 viva; rows are in ID
order with re-admitted students at the bottom; names, registration numbers and
sessions come from a separate student list file. A third examiner is not handled
(it almost never happens); `docs/third-examiner.md` has the notes for adding it.
