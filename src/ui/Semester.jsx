import { useState } from 'react';

import { plural } from '../core/numbers.js';
import {
  COURSE_TYPES,
  TERMS,
  isCheckedTerm,
  nextCourse,
  termById,
  totalCredits,
  typeLabel,
} from '../core/scheme.js';
import { Chevron, Cross, Plus } from './icons.jsx';

/** Step 1: which exam, which session, which courses. */
export default function Semester({
  termId,
  termSource,
  suggestion,
  onTerm,
  session,
  detectedSession,
  onSession,
  courses,
  onCourses,
  needsTerm,
}) {
  const [open, setOpen] = useState(false);
  const term = termId ? termById(termId) : null;
  const groups = [
    { name: 'BBA', hint: 'year – semester', terms: TERMS.filter((t) => t.programme === 'BBA') },
    { name: 'MBA', hint: 'semester', terms: TERMS.filter((t) => t.programme === 'MBA') },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-x-8 gap-y-4">
        {groups.map((group) => (
          <fieldset key={group.name}>
            <legend className="mb-1.5 text-sm text-muted">
              <span className="font-semibold text-ink">{group.name}</span> {group.hint}
            </legend>
            <div className="flex flex-wrap gap-1.5">
              {group.terms.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  aria-pressed={t.id === termId}
                  title={t.label}
                  onClick={() => onTerm(t.id)}
                  className={`chip ${t.id === termId ? 'chip-on' : ''}`}
                >
                  {t.short}
                </button>
              ))}
            </div>
          </fieldset>
        ))}
      </div>

      {needsTerm && (
        <p className="rounded-slip bg-warnbg px-3 py-2 text-sm text-warn">
          The file names do not say which semester this is. Choose it above.
        </p>
      )}

      {suggestion && (
        <p className="rounded-slip bg-penbg px-3 py-2 text-sm">
          Most of these files are for {termById(suggestion).label}.{' '}
          <button type="button" className="link" onClick={() => onTerm(suggestion)}>
            Switch to it
          </button>
        </p>
      )}

      {term && (
        <>
          <p className="text-sm text-muted">
            <span className="text-base font-semibold text-ink">{term.label}</span>
            {termSource === 'files' && ' — worked out from the file names'}
          </p>

          <div className="flex flex-wrap items-end gap-x-8 gap-y-4">
            <label className="block">
              <span className="mb-1 block text-sm text-muted">Session</span>
              <input
                className="field w-36"
                value={session ?? detectedSession ?? ''}
                placeholder="2021-2022"
                inputMode="numeric"
                onChange={(e) => onSession(e.target.value)}
              />
            </label>
            <div className="min-w-0 flex-1 basis-80">
              <span className="mb-1 block text-sm text-muted">Courses</span>
              <button
                type="button"
                aria-expanded={open}
                onClick={() => setOpen(!open)}
                className="field flex w-full items-center justify-between gap-3 text-left"
              >
                <span className="truncate">
                  {plural(courses.length, 'course')}, {totalCredits(courses)} credits — MIS{' '}
                  {courses.map((c) => c.code).join(', ')}
                </span>
                <span className="flex shrink-0 items-center gap-1 text-pen">
                  {open ? 'Close' : 'Change'}
                  <Chevron className={open ? 'rotate-180' : ''} />
                </span>
              </button>
            </div>
          </div>

          {!open && !isCheckedTerm(termId) && (
            <p className="max-w-[70ch] text-sm text-muted">
              This course list is the usual pattern, not yet checked against a real result of this semester.
              Credits decide the SGPA, so{' '}
              <button type="button" className="link" onClick={() => setOpen(true)}>
                check the courses and credits
              </button>{' '}
              against the syllabus.
            </p>
          )}

          {open && <CourseEditor term={term} courses={courses} onCourses={onCourses} />}
        </>
      )}
    </div>
  );
}

function CourseEditor({ term, courses, onCourses }) {
  const patch = (index, change) => onCourses(courses.map((c, i) => (i === index ? { ...c, ...change } : c)));
  const validCode = (text, index) =>
    /^\d{4}$/.test(text) && !courses.some((c, i) => i !== index && c.code === text);

  return (
    <div className="sheet overflow-hidden">
      <div className="hidden grid-cols-[6.5rem_11rem_1fr_5rem_2.5rem] gap-2 border-b border-rule bg-desk/60 px-3 py-2 text-sm text-muted sm:grid">
        <span>Code</span>
        <span>Kind</span>
        <span>Title (optional)</span>
        <span>Credit</span>
        <span />
      </div>
      <ul className="divide-y divide-rule">
        {courses.map((course, index) => (
          <li
            key={`${index}-${course.code}`}
            className="grid grid-cols-2 items-center gap-2 px-3 py-2 sm:grid-cols-[6.5rem_11rem_1fr_5rem_2.5rem]"
          >
            <label className="flex items-center gap-1.5 text-sm">
              <span className="text-muted">MIS</span>
              <input
                className="field w-16 px-2"
                defaultValue={course.code}
                aria-label={`Course code, row ${index + 1}`}
                inputMode="numeric"
                maxLength={4}
                onBlur={(e) => {
                  const text = e.target.value.trim();
                  if (text !== course.code && validCode(text, index)) patch(index, { code: text });
                  else e.target.value = course.code;
                }}
              />
            </label>
            <select
              className="field"
              value={course.type}
              aria-label={`Kind of course MIS ${course.code}`}
              onChange={(e) => patch(index, { type: e.target.value })}
            >
              {Object.values(COURSE_TYPES).map((type) => (
                <option key={type.id} value={type.id}>
                  {type.id === 'report' ? `${typeLabel('report', term.programme)} (report 70 + defence 30)` : type.label}
                </option>
              ))}
            </select>
            <input
              className="field col-span-2 sm:col-span-1"
              value={course.title}
              placeholder="Course title"
              aria-label={`Title of MIS ${course.code}`}
              onChange={(e) => patch(index, { title: e.target.value })}
            />
            <input
              className="field"
              type="number"
              min="0"
              step="0.5"
              value={course.credit}
              aria-label={`Credit of MIS ${course.code}`}
              onChange={(e) => patch(index, { credit: e.target.value === '' ? '' : Number(e.target.value) })}
            />
            <button
              type="button"
              className="justify-self-end rounded-slip p-2 text-muted hover:bg-dangerbg hover:text-danger"
              aria-label={`Remove MIS ${course.code}`}
              onClick={() => onCourses(courses.filter((_, i) => i !== index))}
            >
              <Cross />
            </button>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-rule px-3 py-2">
        <button type="button" className="link inline-flex items-center gap-1 text-sm" onClick={() => onCourses([...courses, nextCourse(term.id, courses)])}>
          <Plus /> Add a course
        </button>
        <p className="text-sm text-muted">
          A theory course needs three files: continuous assessment, 1st examiner, 2nd examiner. A viva or{' '}
          {typeLabel('report', term.programme).toLowerCase()} needs one.
        </p>
      </div>
    </div>
  );
}
