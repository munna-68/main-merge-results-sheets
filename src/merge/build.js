import { PASS_MARK } from '../core/grades.js';
import { fmtShort, listSome, plural } from '../core/numbers.js';
import {
  IDENTITY_COLUMNS,
  SGPA_COLUMN,
  SLOTS,
  programmeOf,
  slotKey,
  slotsFor,
  totalCredits,
  typeLabel,
} from '../core/scheme.js';
import { planCourse, sgpaOf } from './compute.js';
import { buildRoster } from './roster.js';
import { routeFiles } from './route.js';

/**
 * Issue levels, in order of severity:
 *   block    the sheet cannot be produced at all (a file is missing)
 *   error    almost certainly wrong; download only after the user confirms
 *   warning  worth a look before publishing
 *   info     for the record
 */
export const LEVELS = ['block', 'error', 'warning', 'info'];

const issue = (level, code, title, detail = null, items = null) => ({ level, code, title, detail, items });

/** Examiners' marks further apart than this share of the paper usually go to a third examiner. */
export const EXAMINER_GAP_SHARE = 0.2;

/**
 * Everything the screen and the Excel writer need, from the current inputs.
 *
 *   files        parsed files (see parse/markFile.js)
 *   studentList  the parsed student-list file, or null
 *   manual       { fileId: slotKey | 'none' | 'students' } set by the user
 */
export function buildResult({ programmeId, courses, files, studentList = null, manual = {}, defaultSession = '', edits = {} }) {
  const programme = programmeOf(programmeId);
  const issues = [];
  const routing = routeFiles(files, courses, manual);
  issues.push(...routing.notes.map((n) => issue(n.level, n.code, n.title, n.detail)));

  const assigned = routing.slots.map((s) => routing.filled.get(s.key)).filter(Boolean);
  const roster = buildRoster({ studentList, markFiles: assigned, defaultSession, edits });

  const plans = courses.map((course) => {
    const fileFor = Object.fromEntries(
      slotsFor(course.type).map((slot) => [slot, routing.filled.get(slotKey(course.code, slot)) ?? null]),
    );
    return { ...planCourse({ course, programmeId, files: fileFor }), files: fileFor };
  });

  const header = [...IDENTITY_COLUMNS, ...plans.flatMap((p) => p.header), SGPA_COLUMN];

  const rows = roster.students.map((student, index) => {
    const results = plans.map((plan) => plan.cellsFor(student.id));
    return {
      sl: index + 1,
      ...student,
      results,
      sgpa: sgpaOf(results, plans),
      failed: results.filter((r) => r.absent || r.gt === null || r.gt < PASS_MARK).length,
    };
  });

  /* ---------------- what is missing ---------------- */

  if (routing.missing.length) {
    issues.push(
      issue(
        'block',
        'missing-files',
        `${plural(routing.missing.length, 'file')} still needed`,
        'Every course needs all of its files before the sheet can be made. A missing file would show up as zeros that look like real marks.',
        courses
          .map((course) => ({ course, slots: routing.missing.filter((s) => s.course === course) }))
          .filter((entry) => entry.slots.length > 0)
          .map(({ course, slots }) =>
            course.type === 'regular'
              ? `MIS ${course.code}: ${slots.map((s) => SLOTS[s.slot].label.toLowerCase()).join(', ')}`
              : `MIS ${course.code}: ${typeLabel(course.type, programmeId).toLowerCase()} marks`,
          ),
      ),
    );
  }

  if (assigned.length > 0 && rows.length === 0) {
    issues.push(issue('block', 'no-students', 'No students were found in these files'));
  }

  for (const entry of routing.unplaced) {
    issues.push(
      issue('warning', 'unplaced', `${entry.file.fileName} is not being used`, entry.reason),
    );
  }

  // Students on the list with no mark in any file at all: almost always a list
  // that is out of date, not a student who failed everything.
  const ghosts = new Set(
    rows
      .filter((row) =>
        plans.every((plan, i) => slotsFor(plan.course.type).every((slot) => !plan.files[slot] || row.results[i].missing[slot])),
      )
      .map((row) => row.id),
  );
  if (assigned.length === 0) ghosts.clear();
  if (ghosts.size > 0 && ghosts.size < rows.length) {
    issues.push(
      issue(
        'error',
        'no-marks-anywhere',
        `${plural(ghosts.size, 'student')} on the list ${ghosts.size === 1 ? 'has' : 'have'} no marks in any file`,
        'As it stands they are marked Absent in every course. If they are not part of this exam, take them off the student list; if they sat it, their ID is probably typed differently in the mark files.',
        [...ghosts],
      ),
    );
  }

  /* ---------------- per-course findings ---------------- */

  for (const plan of plans) {
    const code = plan.course.code;
    plan.problems.forEach((p) => issues.push(issue('error', p.code, p.title, p.detail)));
    plan.notes.forEach((n) => issues.push(issue('info', n.code, n.title, n.detail)));

    // Impossible values. These are what a mis-read column looks like.
    const over = [];
    rows.forEach((row) => {
      row.results[plans.indexOf(plan)].over.forEach((o) => over.push({ id: row.id, ...o }));
    });
    if (over.length) {
      const byColumn = new Map();
      over.forEach((o) => byColumn.set(o.column, [...(byColumn.get(o.column) ?? []), o]));
      for (const [column, list] of byColumn) {
        const max = list[0].max;
        issues.push(
          issue(
            'error',
            'out-of-range',
            `MIS ${code}: ${plural(list.length, 'student')} ${list.length === 1 ? 'has' : 'have'} ${column} ${
              max === null ? 'below zero' : `outside 0–${max}`
            }`,
            list.length > rows.length / 2
              ? 'Almost every student is affected, so a column in the source file was probably read as the wrong thing. Open the file and check its headings.'
              : 'A mark cannot be more than the maximum. Check these in the source file.',
            list.slice(0, 12).map((o) => `${o.id}: ${fmtShort(o.value)}`),
          ),
        );
      }
    }

    // Students marked Absent: no final exam mark from either examiner, or no
    // mark in the viva / internship file.
    const index = plans.indexOf(plan);
    const isTheory = plan.course.type === 'regular';
    const allFilesIn = slotsFor(plan.course.type).every((slot) => plan.files[slot]);
    const absentRows = allFilesIn ? rows.filter((row) => row.results[index].absent && !ghosts.has(row.id)) : [];
    const absentIds = new Set(absentRows.map((row) => row.id));
    if (absentRows.length) {
      issues.push(
        issue(
          'warning',
          'absent',
          `MIS ${code}: ${plural(absentRows.length, 'student')} marked Absent`,
          isTheory
            ? 'Neither examiner has a mark for them, so the letter grade reads "Absent" with grade point 0. If they did sit the exam, their ID is probably mistyped in the examiners\' files.'
            : `No mark for them in ${plan.files.marks.fileName}, so the letter grade reads "Absent" with grade point 0. If that is wrong, fix the file.`,
          absentRows.map((row) => row.id),
        ),
      );
      // Not confirmed: an absent student whose continuous marks alone reach the pass mark.
      const wouldPass = absentRows.filter((row) => row.results[index].gt !== null && row.results[index].gt >= PASS_MARK);
      if (wouldPass.length) {
        issues.push(
          issue(
            'error',
            'absent-would-pass',
            `MIS ${code}: ${plural(wouldPass.length, 'absent student')} would pass on continuous marks alone`,
            'They are given "Absent" and grade point 0 anyway. The department has not confirmed this case, so check it before publishing.',
            wouldPass.map((row) => `${row.id}: continuous ${fmtShort(row.results[index].gt)}`),
          ),
        );
      }
    }

    // A gap in one file only: not an absence, but the blank still counts as zero.
    for (const slot of slotsFor(plan.course.type)) {
      const file = plan.files[slot];
      if (!file) continue;
      const blank = rows
        .filter((row) => row.results[index].missing[slot] && !ghosts.has(row.id) && !(absentIds.has(row.id) && slot !== 'continuous'))
        .map((row) => row.id);
      if (blank.length === 0) continue;
      const what = isTheory ? SLOTS[slot].label.toLowerCase() : 'marks';
      issues.push(
        issue(
          'warning',
          'no-marks',
          `MIS ${code}: ${plural(blank.length, 'student')} ${blank.length === 1 ? 'has' : 'have'} no ${what}`,
          slot === 'continuous'
            ? `Not in ${file.fileName}, or the marks are blank there. Blank counts as zero. Check the file.`
            : `Not in ${file.fileName}, or the mark is blank there, while the other examiner has a mark. The blank counts as zero, which halves the average. Check the file.`,
          blank,
        ),
      );
    }

    // Examiners far apart.
    if (plan.course.type === 'regular') {
      const limit = programme.finalOutOf * EXAMINER_GAP_SHARE;
      const far = rows
        .filter((row) => row.results[index].gap !== null && row.results[index].gap >= limit)
        .map((row) => `${row.id}: ${fmtShort(row.results[index].cells[`F1_${code}`])} and ${fmtShort(row.results[index].cells[`F2_${code}`])}`);
      if (far.length) {
        issues.push(
          issue(
            'info',
            'examiner-gap',
            `MIS ${code}: the two examiners differ by ${fmtShort(limit)} marks or more for ${plural(far.length, 'student')}`,
            'These may need a third examiner. The sheet uses the plain average of the two.',
            far,
          ),
        );
      }
    }
  }

  /* ---------------- per-file findings ---------------- */

  for (const file of assigned) {
    if (file.mismatches.length) {
      const sample = file.mismatches[0];
      issues.push(
        issue(
          'warning',
          'total-mismatch',
          `${file.fileName}: the Total column disagrees with the marks for ${plural(file.mismatches.length, 'student')}`,
          `Example ${sample.id}: the file's total says ${fmtShort(sample.stated)}, but its marks add up to ${fmtShort(sample.sum)}. The sum of the marks is used.`,
          file.mismatches.map((m) => `${m.id}: total ${fmtShort(m.stated)}, marks add up to ${fmtShort(m.sum)}`),
        ),
      );
    }
    if (file.shadowTotal) {
      issues.push(
        issue(
          'info',
          'total-doubled',
          `${file.fileName}: a second total column is exactly double the real one`,
          `"${file.shadowTotal.label}" reads ${fmtShort(file.shadowTotal.other)} where the total is ${fmtShort(file.shadowTotal.total)} — a SUM that counts the total twice. It is ignored.`,
        ),
      );
    }
    if (file.duplicates.length) {
      issues.push(
        issue(
          'warning',
          'duplicate-id',
          `${file.fileName}: ${plural(file.duplicates.length, 'student ID')} appear${file.duplicates.length === 1 ? 's' : ''} more than once`,
          'Only the first row for each is used. Check that the second row is not another student with a mistyped ID.',
          file.duplicates,
        ),
      );
    }
    if (file.ignored.length) {
      issues.push(
        issue(
          'info',
          'ignored-columns',
          `${file.fileName}: ${plural(file.ignored.length, 'column')} not read as marks`,
          `Ignored: ${file.ignored.join(', ')}.`,
        ),
      );
    }
    const words = [...new Set(file.rows.flatMap((row) => row.words))];
    if (words.length) {
      issues.push(
        issue(
          'info',
          'text-in-marks',
          `${file.fileName}: some mark cells hold text instead of a number`,
          `Found: ${listSome(words.map((w) => `"${w}"`), 5)}. These count as blank.`,
        ),
      );
    }
  }

  /* ---------------- the roster ---------------- */

  if (roster.reordered) {
    issues.push(
      issue(
        'info',
        'reordered',
        'The student list was put in ID order',
        'The sheet runs in ID order, with re-admitted students (IDs from another batch) at the bottom. The list was in a different order.',
      ),
    );
  }

  if (roster.extras.length) {
    issues.push(
      issue(
        'error',
        'not-in-list',
        `${plural(roster.extras.length, 'student ID')} in the mark files ${roster.extras.length === 1 ? 'is' : 'are'} not in the student list`,
        'They are left out of the sheet. Either the ID is mistyped in the mark file, or the student list is out of date.',
        roster.extras.map((e) =>
          e.fileNames.length <= 2 ? `${e.id} (in ${e.fileNames.join(' and ')})` : `${e.id} (in ${e.fileNames.length} files)`,
        ),
      ),
    );
  }

  const nameless = rows.filter((row) => !row.name).map((row) => row.id);
  if (nameless.length) {
    issues.push(
      issue(
        'error',
        'no-names',
        nameless.length === rows.length
          ? 'No student names yet'
          : `${plural(nameless.length, 'student')} ${nameless.length === 1 ? 'has' : 'have'} no name`,
        nameless.length === rows.length
          ? 'These mark files only have ID numbers. Add the student list: an Excel file with the columns Student ID, Name of Student, Registration and Session.'
          : 'Add them to the student list, or type the names in the table below.',
        nameless.length === rows.length ? null : nameless,
      ),
    );
  }
  const noReg = rows.filter((row) => row.name && !row.reg).map((row) => row.id);
  if (noReg.length) {
    issues.push(issue('warning', 'no-reg', `${plural(noReg.length, 'student')} ${noReg.length === 1 ? 'has' : 'have'} no registration number`, null, noReg));
  }
  const regLengths = new Map();
  rows.forEach((row) => row.reg && regLengths.set(row.reg.length, (regLengths.get(row.reg.length) ?? 0) + 1));
  if (regLengths.size > 1) {
    const usual = [...regLengths].sort((a, b) => b[1] - a[1])[0][0];
    const odd = rows.filter((row) => row.reg && row.reg.length !== usual);
    issues.push(
      issue(
        'warning',
        'reg-length',
        `${plural(odd.length, 'registration number')} ${odd.length === 1 ? 'has' : 'have'} an unusual length`,
        `Most have ${usual} digits. These are kept exactly as typed — check them.`,
        odd.map((row) => `${row.id}: ${row.reg}`),
      ),
    );
  }
  const noSession = rows.filter((row) => !row.session).map((row) => row.id);
  if (noSession.length) {
    issues.push(
      issue(
        'warning',
        'no-session',
        noSession.length === rows.length ? 'No session yet' : `${plural(noSession.length, 'student')} ${noSession.length === 1 ? 'has' : 'have'} no session`,
        'Type the session (for example 2021-2022) in step 1, or include a Session column in the student list.',
        noSession.length === rows.length ? null : noSession,
      ),
    );
  }

  issues.sort((a, b) => LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level));

  const count = (level) => issues.filter((i) => i.level === level).length;
  return {
    programmeId,
    courses,
    routing,
    roster,
    plans,
    header,
    rows,
    issues,
    credits: totalCredits(courses),
    counts: { block: count('block'), error: count('error'), warning: count('warning'), info: count('info') },
    hasFiles: assigned.length > 0,
    canBuild: count('block') === 0 && rows.length > 0,
  };
}

/** The session most of the files state in their title block, to pre-fill the session box. */
export function sessionFromFiles(files) {
  const tally = new Map();
  for (const file of files) {
    if (file.session) tally.set(file.session, (tally.get(file.session) ?? 0) + 1);
  }
  return [...tally].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
}

/** Value of one header cell for one row. */
export function valueAt(row, headerName) {
  switch (headerName) {
    case 'SL No':
      return row.sl;
    case 'Student Id':
      return row.id;
    case 'Name':
      return row.name;
    case 'Reg':
      return row.reg;
    case 'Session':
      return row.session;
    case SGPA_COLUMN:
      return row.sgpa;
    default:
      for (const result of row.results) {
        if (headerName in result.cells) return result.cells[headerName];
      }
      return null;
  }
}
