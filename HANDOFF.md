# Handoff: result sheet merger

Written 2026-12-07 for a fresh session. Read this, then `README.md` (user guide) and
`project.md` (how it works). The next message from the user will most likely be the
teacher's answers to `teacher-questions-bn.md`, pasted or dictated.

## What this is

- **This repo** (`/Users/munna8/repos/main-merge-results-sheets`): takes the mark
  files teachers submit for one semester and writes one Excel workbook, sheet `Main`.
- **The PDF app** (`/Users/munna8/repos/result-sheet-gen`): prints result sheets from
  that workbook. **Do not edit it.** Use it only to check the output.
- Dept. of Management Information Systems, Begum Rokeya University, Rangpur. These
  are official results. The user's standing instruction: **ask, don't guess**, and
  write questions for the teacher in simplified Bangla.

## Where things stand

The old app was deleted and rebuilt in one session. Done and verified:

- New engine: `src/parse`, `src/merge`, `src/core`, `src/write`.
- New one-page screen: `src/App.jsx`, `src/ui/`.
- `npm test`: 91 tests pass. `npm run build`: builds.
- 18 real 3-2 teacher files reproduce the department's published result, all 53
  students, every column.
- The department's real 4-2 result, split into 20 teacher-style files, is rebuilt
  cell for cell (61 students, 92 columns).
- The teacher's two trial files (`test/fixtures/4-2/`) read correctly: student
  12122001 gets viva 14+16+14+15 = 59 B-, internship 20+22 = 42 D.
- Every formula in the output recalculates (xlsx-calc) to its saved value.
- The PDF app's own parser reads the output with no warnings, and a rendered PDF
  showed the viva and internship rows correctly.
- Checked in the browser: auto-detecting the semester, the file checklist, missing
  files blocking the download, the "I have looked" tick, the download itself, a
  phone-width layout.

**Nothing is committed.** Branch `main`, all changes are in the working tree. The
old files show as deleted and are recoverable from git.

## What is not done

1. **The real 4-2 theory files have never been tried.** The teacher's actual
   continuous / 1st examiner / 2nd examiner files for 4-2 are the case that failed
   originally. The user was asked for them. When they arrive: put them in
   `test/fixtures/4-2/`, run them through the app, and add a test like
   `test/golden-3-2.test.js`.
2. **Teacher's answers**, see the next section.
3. **Commit and deploy.** `.gitignore` lists `.vercel`, so the teacher probably uses
   a deployed copy and still sees the old app. Commit only when the user asks.
   Before committing, ask whether the fixtures should go in: `test/fixtures/` and the
   untracked `reference/` folder hold real students' names, registration numbers
   and marks.

## Answers received 7 December 2026 (all applied)

Absent students read `Absent`; MBA viva is one mark out of 100; internship and
thesis are 70 + 30; rows in ID order with re-admitted students at the bottom; a
separate student list file; credits set by hand; no third examiner for now
(`docs/third-examiner.md`). Details are in `project.md`. `test/rules.test.js`
covers them. What is still open is in `teacher-questions-bn.md`: absent with
passing continuous marks, BBA viva parts out of 25, lab courses, and the real 4-2
files.

The table below is the state **before** those answers, kept for the file pointers.

## The questions as first asked, and where each answer landed

| # | Question | Current behaviour | Where to change it |
|---|---|---|---|
| 1 | Student absent from an exam | Blank cell, counted as 0, grade F, listed as a `no-marks` warning | `cellsFor` in `src/merge/compute.js`; warning text in `src/merge/build.js`. If the answer is "print Absent / I", check first what the PDF app can print (its legend has I = Incomplete, W = Withdrawn) because it reads values only |
| 2 | Third examiner: threshold, how the final mark is worked out, is there a file | Plain average of two examiners. A gap of 20% of the paper or more (12 of 60) is an `examiner-gap` note. No third file is accepted | `EXAMINER_GAP_SHARE` in `src/merge/build.js`; `AVG` in `src/merge/compute.js`; a third slot would touch `SLOTS` / `slotsFor` in `src/core/scheme.js`, `examinerRole` in `src/parse/markFile.js`, `src/merge/route.js`, the check sheet in `src/write/workbook.js`, and the grid in `src/ui/Files.jsx`. The department's own "3RD EXAM CHEECK" sheets are in `test/fixtures/golden/` and in the PDF repo's `4,1  Result-2024 (2020-2021).xls` |
| 3 | Viva: are the four parts 25 each; same for MBA 5206 | The four columns (1st to 4th year) go to V1 to V4. No maximum is enforced per part, only total over 100 | viva branch of `planCourse` in `src/merge/compute.js` (`partMax` is empty for viva) |
| 4 | Internship 70 + 30; same for MBA thesis 5207 | Report max 70, defence max 30, both programmes | `REPORT_PARTS` in `src/core/scheme.js` |
| 5 | Row order | Student list order as given; without a list, order of the largest file | `buildRoster` in `src/merge/roster.js` |
| 6 | Where names and registration numbers come from | A student list file, else any mark file that carries names | wording in `src/ui/Files.jsx` (`StudentListRow`) and the `no-names` issue in `src/merge/build.js` |
| 7 | Courses and credits per semester; lab courses | Only 3-2, 4-1, 4-2 are checked. Others default to six 3-credit theory courses, editable on screen with a "check this" note | `KNOWN` and `CHECKED_TERMS` in `src/core/scheme.js` |
| 8 | Request for the real 4-2 files | see "What is not done" | |

After any change to a rule: update the matching test, `README.md` ("Not yet
confirmed") and `project.md` ("Still to be confirmed"), and remove the answered
question from `teacher-questions-bn.md`.

## Facts that are easy to get wrong

- The PDF app does **not** read course codes from the column names. It numbers
  courses in column order from a starting course number the user types. The app's
  after-download note tells the teacher which number to type.
- The PDF app reads cached values, never formulas. Every formula must be written
  with its result (`{ formula, result }` in exceljs).
- It derives each course's credit as `EC / GP`.
- Columns are identified by heading, never by position. That was the original bug
  (a registration number read as a mark).
- A viva or report file that has only a total gets a plain number for GT, not a
  SUM formula over blank part cells.
- Registration numbers: a numeric cell is padded to 9 digits; text is kept exactly
  as typed and odd lengths are reported.
- Grand totals use `ROUNDUP`, taken from the department's own formulas.

## How to check things

```bash
npm test
```

```bash
npm run build
```

- **In the browser:** `.claude/launch.json` has a server named `merger` on port 5183.
  The built-in browser has no file-upload tool, so load fixtures from the dev
  server in page JavaScript: fetch `/test/fixtures/inputs/<name>`, wrap each in a
  `File`, put them in a `DataTransfer`, assign to
  `document.querySelector('[data-testid=file-input]').files`, and dispatch a
  bubbling `change` event.
- **Through the PDF app** (read-only use), from inside its folder:

```bash
npx vite-node test/tools/render-pdf.mjs "<merged.xlsx>" "<out.pdf>" 4201 bba 12022001,12022002
```

  `pdftoppm` is not installed; `qlmanage -t -s 2000 -o <dir> <file.pdf>` makes a PNG
  of page one.
- `test/helpers.js` has `takeApart()` (splits a department result into 20 teacher
  files), `merge()`, `fileFromRows()`, and `referenceMain()`.
- Keep scratch files out of the repo.

## Test files

| File | Covers |
|---|---|
| `test/golden-3-2.test.js` | real 3-2 files against the published result |
| `test/four-two.test.js` | teacher's trial files, 4-2 round trip, MBA-2 routing, guard rails |
| `test/workbook.test.js` | formulas recalculated, check sheet, the PDF app's parser (skipped if that repo is absent) |
| `test/parse.test.js` | parser traps, routing, one-course end to end, semester detection |
| `test/rules.test.js` | the confirmed rules: absent, MBA viva, row order, the student list layout |
