/**
 * How the department's exams are structured: programmes, mark components,
 * course types, and the default course list for each semester.
 *
 * The output column names are a contract with result-sheet-gen (the app that
 * prints the result sheets). It recognises the programme from the prefixes
 * (AP/M1/M2 = BBA, A/CT/P/MS = MBA) and the course type from the bare marker
 * columns (V1..V4 = viva, IR/IRD = internship or thesis).
 */

export const PROGRAMMES = {
  BBA: {
    id: 'BBA',
    label: 'BBA',
    continuousOutOf: 40,
    finalOutOf: 60,
    reportLabel: 'Internship',
    components: [
      { prefix: 'CA', label: 'Class attendance', max: 5 },
      { prefix: 'AP', label: 'Assignment / presentation', max: 5 },
      { prefix: 'M1', label: 'Mid-semester 1', max: 15 },
      { prefix: 'M2', label: 'Mid-semester 2', max: 15 },
    ],
  },
  MBA: {
    id: 'MBA',
    label: 'MBA',
    continuousOutOf: 60,
    finalOutOf: 40,
    reportLabel: 'Thesis',
    components: [
      { prefix: 'CA', label: 'Class attendance', max: 5 },
      { prefix: 'A', label: 'Assignment', max: 10 },
      { prefix: 'CT', label: 'Class test', max: 10 },
      { prefix: 'P', label: 'Presentation', max: 5 },
      { prefix: 'MS', label: 'Mid-semester', max: 30 },
    ],
  },
};

export const programmeOf = (id) => PROGRAMMES[id] ?? PROGRAMMES.BBA;

/** Internship / thesis: report out of 70, defence (viva or presentation) out of 30. */
export const REPORT_PARTS = [
  { column: 'IR', label: 'Report', max: 70 },
  { column: 'IRD', label: 'Defence / viva', max: 30 },
];

/** The BBA viva is four part-marks, one per year, each out of 25 (confirmed). MBA is one mark out of 100. */
export const VIVA_PARTS = ['V1', 'V2', 'V3', 'V4'];
export const VIVA_PART_MAX = 25;

export const COURSE_TYPES = {
  regular: { id: 'regular', label: 'Theory course' },
  viva: { id: 'viva', label: 'Viva-voce' },
  report: { id: 'report', label: 'Internship / thesis' },
};

export const SLOTS = {
  continuous: { id: 'continuous', label: 'Continuous assessment', short: 'Continuous' },
  first: { id: 'first', label: '1st examiner', short: '1st examiner' },
  second: { id: 'second', label: '2nd examiner', short: '2nd examiner' },
  marks: { id: 'marks', label: 'Marks file', short: 'Marks' },
};

export function slotsFor(type) {
  return type === 'regular' ? ['continuous', 'first', 'second'] : ['marks'];
}

export const slotKey = (code, slot) => `${code}:${slot}`;

/** Every file the batch needs, in display order. */
export function allSlots(courses) {
  return courses.flatMap((course) =>
    slotsFor(course.type).map((slot) => ({ course, slot, key: slotKey(course.code, slot) })),
  );
}

export function typeLabel(type, programmeId) {
  if (type === 'report') return programmeOf(programmeId).reportLabel;
  return COURSE_TYPES[type]?.label ?? type;
}

/* ------------------------------------------------------------------ */
/* Output columns                                                      */
/* ------------------------------------------------------------------ */

/** A token ending in `_` gets the course code appended; bare tokens stay bare. */
export const columnName = (token, code) => (token.endsWith('_') ? `${token}${code}` : token);

export const RESULT_TOKENS = ['GT_', 'GP_', 'EC_', 'LG_'];

export function tokensFor(type, programmeId) {
  if (type === 'viva') return [...VIVA_PARTS, ...RESULT_TOKENS];
  if (type === 'report') return [...REPORT_PARTS.map((p) => p.column), ...RESULT_TOKENS];
  return [
    ...programmeOf(programmeId).components.map((c) => `${c.prefix}_`),
    'ST_',
    'F1_',
    'F2_',
    'AVG_',
    ...RESULT_TOKENS,
  ];
}

export const IDENTITY_COLUMNS = ['SL No', 'Student Id', 'Name', 'Reg', 'Session'];
export const SGPA_COLUMN = 'SGPA';

/* ------------------------------------------------------------------ */
/* Semesters and their default courses                                 */
/* ------------------------------------------------------------------ */

const ORD = ['', '1st', '2nd', '3rd', '4th', '5th'];

/**
 * Course codes are `YS0n`: year, semester, running number. MBA continues the
 * count as year 5, which is why the department's shared viva sheet is titled
 * "MIS 4207 or 5206".
 */
export const TERMS = [
  ...[1, 2, 3, 4].flatMap((year) =>
    [1, 2].map((semester) => ({
      id: `${year}-${semester}`,
      programme: 'BBA',
      prefix: `${year}${semester}`,
      short: `${year}-${semester}`,
      label: `${ORD[year]} Year ${ORD[semester]} Semester`,
    })),
  ),
  { id: 'MBA-1', programme: 'MBA', prefix: '51', short: '1st', label: 'MBA 1st Semester' },
  { id: 'MBA-2', programme: 'MBA', prefix: '52', short: '2nd', label: 'MBA 2nd Semester' },
];

export const termById = (id) => TERMS.find((t) => t.id === id) ?? TERMS[0];
export const termsFor = (programmeId) => TERMS.filter((t) => t.programme === programmeId);

/** What we know about specific semesters. Everything stays editable in the app. */
const KNOWN = {
  '1-1': {
    titles: [
      'Introduction to Business',
      'Financial Accounting',
      'Principles of Management',
      'Computer Applications in Business',
      'Computer Applications in Business Lab',
      'Bangladesh Studies',
    ],
    credits: [3, 3, 3, 2, 2, 3],
  },
  '1-2': { count: 5 },
  '4-2': {
    titles: [
      'Knowledge Management',
      'Management of Telecommunications',
      'Web Design Development',
      'Decision Support System',
      'Artificial Intelligence',
      'Strategic Management & Information Systems',
    ],
    extra: [
      { type: 'viva', title: 'Viva-Voce' },
      { type: 'report', title: 'Internship' },
    ],
  },
  'MBA-1': { count: 5 },
  'MBA-2': {
    titles: [
      'Digital Marketing',
      'Legal and Ethical Aspects of IS',
      'IT Audit and Governance',
      'Human Resource Information Systems',
      'Business Analytics',
    ],
    extra: [
      { type: 'viva', title: 'Viva-Voce' },
      { type: 'report', title: 'Research Paper' },
    ],
  },
};

/** Semesters whose course list was checked against one of the department's own result workbooks. */
const CHECKED_TERMS = new Set(['3-2', '4-1', '4-2']);
export const isCheckedTerm = (termId) => CHECKED_TERMS.has(termId);

const DEFAULT_COUNT = 6;
const pad2 = (n) => String(n).padStart(2, '0');

export function makeCourse(prefix, number, patch = {}) {
  return { code: `${prefix}${pad2(number)}`, type: 'regular', title: '', credit: 3, ...patch };
}

/** The default course list for a semester. */
export function defaultCourses(termId) {
  const term = termById(termId);
  const known = KNOWN[term.id] ?? {};
  const count = known.titles?.length ?? known.count ?? DEFAULT_COUNT;
  const courses = Array.from({ length: count }, (_, i) =>
    makeCourse(term.prefix, i + 1, {
      title: known.titles?.[i] ?? '',
      credit: known.credits?.[i] ?? 3,
    }),
  );
  (known.extra ?? []).forEach((extra, i) => {
    courses.push(makeCourse(term.prefix, count + i + 1, extra));
  });
  return courses;
}

/** Next unused code in this semester, for the "add a course" button. */
export function nextCourse(termId, courses) {
  const term = termById(termId);
  const used = new Set(courses.map((c) => c.code));
  let n = courses.length + 1;
  while (used.has(`${term.prefix}${pad2(n)}`)) n += 1;
  return makeCourse(term.prefix, n);
}

/** A real course code: year 1-9, semester 1-2, then 01-19. Rejects years such as 2025. */
export const isCourseCode = (text) => /^[1-9][12][01]\d$/.test(String(text));

export function totalCredits(courses) {
  return courses.reduce((n, c) => n + (Number(c.credit) || 0), 0);
}
