import { SLOTS, allSlots, slotKey } from '../core/scheme.js';

/**
 * Decide which file fills which slot.
 *
 * Order of evidence:
 *   1. What the user set by hand.
 *   2. The course code in the file NAME (the department's own labelling of the
 *      paper), then the code inside the file. Neither is reliable alone:
 *      "MIS 3103 Final.xlsx" is really MIS 3203, and two 2nd-examiner files
 *      carry another course's code in their title block.
 *   3. For a file that names no course: a viva sheet goes to the viva, a
 *      report sheet to the internship / thesis.
 *
 * Within a theory course a continuous-assessment sheet is recognised by its
 * columns. 1st and 2nd examiner sheets look identical, so they are told apart
 * by the "1st Examiner" / "2nd Examiner" wording; when neither file says, they
 * take the free slots in order and the user is told. Swapping the two never
 * changes a student's total -- only which column each mark is printed in.
 */
export function routeFiles(files, courses, manual = {}) {
  const slots = allSlots(courses);
  const slotByKey = new Map(slots.map((s) => [s.key, s]));
  const filled = new Map(); // slotKey -> file
  const placement = new Map(); // file.id -> { key, by, guessed }
  const unplaced = [];
  const notes = [];

  const byCode = new Map(courses.map((c) => [c.code, c]));
  const only = (type) => {
    const list = courses.filter((c) => c.type === type);
    return list.length === 1 ? list[0] : null;
  };

  const markFiles = files.filter((f) => f.kind !== 'students' && manual[f.id] !== 'students');

  const put = (file, key, by, guessed = false) => {
    filled.set(key, file);
    placement.set(file.id, { key, by, guessed });
  };

  // 1. Manual choices always win.
  const auto = [];
  for (const file of markFiles) {
    const choice = manual[file.id];
    if (choice === 'none') {
      unplaced.push({ file, reason: 'Set aside by you.' });
    } else if (choice && slotByKey.has(choice)) {
      const before = filled.get(choice);
      if (before) {
        placement.delete(before.id);
        unplaced.push({ file: before, reason: `Replaced by ${file.fileName}.` });
      }
      put(file, choice, 'manual');
    } else {
      auto.push(file);
    }
  }

  // 2. Which course?
  const pending = [];
  for (const file of auto) {
    const named = file.codes.name.find((code) => byCode.has(code));
    const inside = file.codes.content.find((code) => byCode.has(code));
    let course = null;
    let by = null;
    if (named) {
      course = byCode.get(named);
      by = 'name';
    } else if (inside) {
      course = byCode.get(inside);
      by = 'content';
    } else if (file.kind === 'viva' && only('viva')) {
      course = only('viva');
      by = 'kind';
    } else if (file.kind === 'report' && only('report')) {
      course = only('report');
      by = 'kind';
    }

    if (!course) {
      const said = [...file.codes.name, ...file.codes.content];
      unplaced.push({
        file,
        reason: said.length
          ? `It says MIS ${said.join(' / ')}, which is not in this semester's course list.`
          : 'Could not tell which course it is for. The file name should include the course code, e.g. "MIS 4203 1st examiner".',
      });
      continue;
    }

    if (by === 'content' && file.codes.name.length) {
      notes.push({
        level: 'info',
        code: 'placed-by-content',
        title: `${file.fileName}: placed in MIS ${inside} because of what is written inside it`,
        detail: `Its file name says MIS ${file.codes.name.join(' / ')}, which is not a course in this semester.`,
      });
    }

    if (named && file.codes.content.length && !file.codes.content.includes(named)) {
      notes.push({
        level: 'warning',
        code: 'course-disagreement',
        title: `${file.fileName}: the file name says MIS ${named}, but inside it says MIS ${file.codes.content.join(' / ')}`,
        detail: `Used the file name (MIS ${named}). If that is wrong, move the file to the right course.`,
      });
    }

    if (course.type !== 'regular') {
      if (file.kind === 'continuous') {
        unplaced.push({
          file,
          reason: `It is a continuous-assessment sheet, but MIS ${course.code} is a ${course.type === 'viva' ? 'viva' : 'report'} course.`,
        });
        continue;
      }
      pending.push({ file, course, slot: 'marks', by });
      continue;
    }

    if (file.kind === 'viva' || file.kind === 'report') {
      unplaced.push({
        file,
        reason: `It looks like a ${file.kind === 'viva' ? 'viva' : 'report'} sheet, but MIS ${course.code} is a theory course.`,
      });
      continue;
    }

    pending.push({
      file,
      course,
      slot: file.kind === 'continuous' ? 'continuous' : file.role,
      by,
    });
  }

  // 3. Files that know their slot go first...
  const undecided = [];
  for (const item of pending) {
    if (!item.slot) {
      undecided.push(item);
      continue;
    }
    const key = slotKey(item.course.code, item.slot);
    const holder = filled.get(key);
    if (holder) {
      unplaced.push({
        file: item.file,
        reason: `MIS ${item.course.code} ${SLOTS[item.slot].short.toLowerCase()} already has "${holder.fileName}".`,
      });
      continue;
    }
    put(item.file, key, item.by);
  }

  // 4. ...then examiner sheets that did not say which examiner take what is left.
  for (const item of undecided) {
    const free = ['first', 'second'].filter((slot) => !filled.has(slotKey(item.course.code, slot)));
    if (free.length === 0) {
      unplaced.push({
        file: item.file,
        reason: `MIS ${item.course.code} already has both examiner files.`,
      });
      continue;
    }
    const others = undecided.filter((o) => o !== item && o.course === item.course).length;
    const guessed = free.length === 2 || others > 0;
    put(item.file, slotKey(item.course.code, free[0]), item.by, guessed);
    if (guessed) {
      notes.push({
        level: 'info',
        code: 'examiner-guessed',
        title: `${item.file.fileName}: could not tell whether this is the 1st or the 2nd examiner`,
        detail: `Placed as MIS ${item.course.code} ${SLOTS[free[0]].short.toLowerCase()}. The total is the same either way; swap the two files if you want the columns the other way round.`,
      });
    }
  }

  const missing = slots.filter((s) => !filled.has(s.key));
  return { slots, filled, placement, unplaced, missing, notes };
}
