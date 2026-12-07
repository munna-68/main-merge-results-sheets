import { useRef } from 'react';

import { plural } from '../core/numbers.js';
import { SLOTS, isCourseCode, slotKey, slotsFor, typeLabel } from '../core/scheme.js';
import { describeFile } from '../parse/markFile.js';
import { ACCEPT_ATTRIBUTE } from '../parse/readFile.js';
import { Check, Cross, Swap } from './icons.jsx';

/** Step 2: add the files, and see at a glance which ones are still owed. */
export default function Files({
  term,
  courses,
  files,
  result,
  studentList,
  spareLists,
  failures,
  reading,
  onAdd,
  onMove,
  onSwap,
  onRemove,
  onDismissFailure,
  onAddCourse,
  onRemoveCourse,
}) {
  const picker = useRef(null);
  const target = useRef(null);
  const choose = (slot = null) => {
    target.current = slot;
    picker.current?.click();
  };

  // Offer to drop an empty course only once nearly every other course has files.
  const started = result
    ? courses.filter((c) => slotsFor(c.type).some((slot) => result.routing.filled.has(slotKey(c.code, slot)))).length
    : 0;
  const total = result ? result.routing.slots.length : 0;
  const have = result ? total - result.routing.missing.length : 0;

  return (
    <div className="space-y-5">
      <input
        ref={picker}
        type="file"
        multiple
        accept={ACCEPT_ATTRIBUTE}
        className="sr-only"
        tabIndex={-1}
        data-testid="file-input"
        onChange={(e) => {
          onAdd(e.target.files, target.current);
          e.target.value = '';
        }}
      />

      <button
        type="button"
        onClick={() => choose()}
        className="sheet slot-empty flex w-full flex-col items-center gap-1 border-dashed border-muted/50 px-6 py-7 text-center hover:border-pen"
      >
        <span className="text-base font-semibold">
          {files.length ? 'Add more files' : 'Drop every file for this semester here'}
        </span>
        <span className="max-w-[62ch] text-sm text-muted">
          All the teachers' mark files together, plus the student list. Excel or Word. Each file is sorted into
          its place by its name and its contents — or click to choose them.
        </span>
        {reading > 0 && <span className="mt-1 text-sm font-medium text-pen">Reading {plural(reading, 'file')}…</span>}
      </button>

      {failures.length > 0 && (
        <ul className="space-y-1.5">
          {failures.map((failure) => (
            <li key={failure.key} className="flex items-start gap-3 rounded-slip bg-dangerbg px-3 py-2 text-sm">
              <p className="min-w-0 flex-1">
                <span className="font-semibold text-danger">{failure.message}</span>{' '}
                {failure.hint && <span>{failure.hint}</span>}
              </p>
              <button type="button" className="rounded p-1 text-danger hover:bg-paper" aria-label="Dismiss" onClick={() => onDismissFailure(failure.key)}>
                <Cross />
              </button>
            </li>
          ))}
        </ul>
      )}

      {result && (
        <>
          <div className="sheet overflow-hidden" role="table" aria-label="Files for each course">
            <div className="hidden grid-cols-[12.5rem_repeat(3,minmax(0,1fr))] border-b border-line bg-desk/60 text-sm text-muted md:grid" role="row">
              <span className="px-3 py-2" role="columnheader">
                {have} of {total} files in place
              </span>
              {['continuous', 'first', 'second'].map((slot) => (
                <span key={slot} className="border-l border-rule px-3 py-2" role="columnheader">
                  {SLOTS[slot].label}
                </span>
              ))}
            </div>

            <StudentListRow
              list={studentList}
              result={result}
              onChoose={() => choose()}
              onRemove={onRemove}
            />

            {courses.map((course) => {
              const slots = slotsFor(course.type);
              const filled = slots.map((slot) => result.routing.filled.get(slotKey(course.code, slot)) ?? null);
              const idle = filled.every((f) => !f) && started >= courses.length - 2 && started > 0;
              const first = result.routing.filled.get(slotKey(course.code, 'first'));
              const second = result.routing.filled.get(slotKey(course.code, 'second'));
              return (
                <div key={course.code} className="grid border-t border-line md:grid-cols-[12.5rem_repeat(3,minmax(0,1fr))]" role="row">
                  <div className="px-3 py-2.5" role="rowheader">
                    <p className="font-semibold">MIS {course.code}</p>
                    <p className="text-sm leading-snug text-muted">{describeCourse(course, term.programme)}</p>
                    {idle && (
                      <button type="button" className="link mt-1 text-sm" onClick={() => onRemoveCourse(course.code)}>
                        Not a course this semester? Remove it
                      </button>
                    )}
                    {first && second && [first, second].some((f) => result.routing.placement.get(f.id)?.guessed) && (
                      <button
                        type="button"
                        className="mt-1 inline-flex items-center gap-1 text-sm text-muted hover:text-pen"
                        onClick={() => onSwap(first, second, course.code)}
                      >
                        <Swap /> Swap the examiners
                      </button>
                    )}
                  </div>
                  {slots.map((slot, i) => (
                    <div
                      key={slot}
                      className={`border-t border-rule p-1.5 md:border-l md:border-t-0 ${slots.length === 1 ? 'md:col-span-3' : ''}`}
                      role="cell"
                    >
                      <Slot
                        label={course.type === 'regular' ? SLOTS[slot].label : `${typeLabel(course.type, term.programme)} marks`}
                        file={filled[i]}
                        placement={filled[i] ? result.routing.placement.get(filled[i].id) : null}
                        result={result}
                        slots={result.routing.slots}
                        onChoose={() => choose(slotKey(course.code, slot))}
                        onMove={onMove}
                        onRemove={onRemove}
                      />
                    </div>
                  ))}
                </div>
              );
            })}
          </div>

          <Unused
            term={term}
            courses={courses}
            entries={result.routing.unplaced}
            spareLists={spareLists}
            slots={result.routing.slots}
            onMove={onMove}
            onRemove={onRemove}
            onAddCourse={onAddCourse}
          />
        </>
      )}
    </div>
  );
}

const plain = (text) => text.toLowerCase().replace(/[^a-z]/g, '');

/** "Knowledge Management", or "Viva-Voce", or "Research Paper — thesis". */
function describeCourse(course, programmeId) {
  const kind = typeLabel(course.type, programmeId);
  if (!course.title) return kind;
  if (course.type === 'regular' || plain(course.title).includes(plain(kind))) return course.title;
  return `${course.title} — ${kind.toLowerCase()}`;
}

function StudentListRow({ list, result, onChoose, onRemove }) {
  const named = result.rows.filter((row) => row.name).length;
  return (
    <div className="grid md:grid-cols-[12.5rem_minmax(0,1fr)]" role="row">
      <div className="px-3 py-2.5" role="rowheader">
        <p className="font-semibold">Student list</p>
        <p className="text-sm leading-snug text-muted">A separate Excel file: who is on the sheet, with name, registration number and session</p>
      </div>
      <div className="border-t border-rule p-1.5 md:border-l md:border-t-0" role="cell">
        {list ? (
          <div className="flex items-center gap-2.5 rounded-slip bg-okbg/60 px-2.5 py-2">
            <Check className="shrink-0 text-ok" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium" title={list.fileName}>
                {list.fileName}
              </p>
              <p className="text-sm text-muted">
                {plural(list.count, 'student')}
                {result.roster.reordered ? ' — put in ID order, re-admitted students at the bottom' : ' — in ID order, re-admitted students at the bottom'}
                {list.isMainSheet ? ' (taken from an earlier result sheet)' : ''}
              </p>
            </div>
            <button type="button" className="rounded p-1.5 text-muted hover:bg-paper hover:text-danger" aria-label={`Remove ${list.fileName}`} onClick={() => onRemove(list)}>
              <Cross />
            </button>
          </div>
        ) : (
          <div className="space-y-2">
            <button type="button" onClick={onChoose} className="slot-empty flex w-full items-center gap-2 rounded-slip border border-dashed border-muted/50 px-2.5 py-2 text-left text-sm hover:border-pen">
              {result.rows.length > 0 && named === result.rows.length ? (
                <span className="text-muted">
                  No separate list — names and registration numbers are taken from the mark files that have them.
                </span>
              ) : (
                <span>
                  <span className="font-medium text-warn">Not added.</span>{' '}
                  <span className="text-muted">Choose the student list file. It should look like the example below.</span>
                </span>
              )}
            </button>
            <ListExample />
          </div>
        )}
      </div>
    </div>
  );
}

/** What the student list file should look like. The rows are made up. */
const LIST_EXAMPLE = {
  head: ['Student ID', 'Name of Student', 'Registration', 'Session'],
  rows: [
    ['12122001', 'FIRST STUDENT', '000016698', '2021-2022'],
    ['12122002', 'SECOND STUDENT', '000016699', '2021-2022'],
    ['12022057', 'RE-ADMITTED STUDENT', '000015217', '2020-2021'],
  ],
};

function ListExample() {
  return (
    <div className="px-1 pb-1 text-sm" data-testid="list-example">
      <p className="text-muted">
        One Excel sheet, headings on the first row, one student per row. Put re-admitted students at the bottom.
      </p>
      <div className="scroll-thin mt-1.5 overflow-x-auto">
        <table className="border-collapse font-narrow text-[13px]">
          <thead>
            <tr>
              {LIST_EXAMPLE.head.map((text) => (
                <th key={text} className="border border-line bg-desk/60 px-2 py-1 text-left font-semibold">
                  {text}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {LIST_EXAMPLE.rows.map((row) => (
              <tr key={row[0]}>
                {row.map((text, i) => (
                  <td key={i} className="border border-line px-2 py-1 text-muted">
                    {text}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function MoveMenu({ file, slots, current, onMove, onRemove }) {
  const byCourse = new Map();
  slots.forEach((s) => byCourse.set(s.course.code, [...(byCourse.get(s.course.code) ?? []), s]));
  return (
    <select
      className="w-[4.25rem] shrink-0 cursor-pointer rounded-sm bg-transparent text-sm font-medium text-pen hover:underline"
      value=""
      aria-label={`Move ${file.fileName}`}
      onChange={(e) => {
        const value = e.target.value;
        if (value === 'remove') onRemove(file);
        else if (value) onMove(file, value);
      }}
    >
      <option value="">Change</option>
      {[...byCourse].map(([code, list]) => (
        <optgroup key={code} label={`MIS ${code}`}>
          {list.map((s) => (
            <option key={s.key} value={s.key} disabled={s.key === current}>
              {s.course.type === 'regular' ? SLOTS[s.slot].label : 'Marks'}
            </option>
          ))}
        </optgroup>
      ))}
      <optgroup label="Or">
        {current && <option value="none">Do not use this file</option>}
        <option value="remove">Remove it</option>
      </optgroup>
    </select>
  );
}

function Slot({ label, file, placement, result, slots, onChoose, onMove, onRemove }) {
  if (!file) {
    return (
      <button
        type="button"
        onClick={onChoose}
        className="slot-empty flex h-full min-h-[3.25rem] w-full flex-col justify-center rounded-slip border border-dashed border-muted/50 px-2.5 py-1.5 text-left hover:border-pen"
      >
        <span className="text-sm text-muted md:sr-only">{label}</span>
        <span className="text-sm font-medium text-danger">Missing</span>
        <span className="text-sm text-muted">Choose the file</span>
      </button>
    );
  }

  const onRoll = result.rows.filter((row) => file.byId.has(row.id)).length;
  const short = onRoll < result.rows.length;
  return (
    <div className="flex h-full min-h-[3.25rem] items-start gap-2 rounded-slip bg-okbg/60 px-2.5 py-1.5">
      <Check className="mt-0.5 shrink-0 text-ok" />
      <div className="min-w-0 flex-1">
        <p className="text-sm text-muted md:sr-only">{label}</p>
        <p className="truncate text-sm font-medium" title={`${file.fileName} — ${describeFile(file)}`}>
          {file.fileName}
        </p>
        <div className="flex items-center justify-between gap-2">
          <p className={`min-w-0 truncate text-sm ${short ? 'font-medium text-warn' : 'text-muted'}`}>
            {short ? `${onRoll} of ${result.rows.length} students` : plural(file.count, 'student')}
            {placement?.guessed && <span className="font-normal text-warn">, 1st or 2nd not stated</span>}
            {placement?.by === 'manual' && <span className="font-normal text-muted">, placed by you</span>}
          </p>
          <MoveMenu file={file} slots={slots} current={placement?.key} onMove={onMove} onRemove={onRemove} />
        </div>
      </div>
    </div>
  );
}

function Unused({ term, courses, entries, spareLists, slots, onMove, onRemove, onAddCourse }) {
  if (entries.length === 0 && spareLists.length === 0) return null;
  const codes = new Set(courses.map((c) => c.code));
  return (
    <div>
      <h3 className="mb-2 text-sm font-semibold">
        Not used ({entries.length + spareLists.length})
      </h3>
      <ul className="sheet divide-y divide-rule">
        {entries.map(({ file, reason }) => {
          const addable = [...file.codes.name, ...file.codes.content].find(
            (code) => isCourseCode(code) && code.startsWith(term.prefix) && !codes.has(code),
          );
          return (
            <li key={file.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2">
              <div className="min-w-0 flex-1 basis-72">
                <p className="truncate text-sm font-medium" title={file.fileName}>
                  {file.fileName}
                </p>
                <p className="text-sm text-muted">
                  {reason}{' '}
                  {addable && (
                    <button type="button" className="link" onClick={() => onAddCourse(addable, file)}>
                      Add MIS {addable} to the courses
                    </button>
                  )}
                </p>
              </div>
              <MoveMenu file={file} slots={slots} current={null} onMove={onMove} onRemove={onRemove} />
            </li>
          );
        })}
        {spareLists.map((file) => (
          <li key={file.id} className="flex items-center gap-3 px-3 py-2">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{file.fileName}</p>
              <p className="text-sm text-muted">A second student list. Only the newest one is used.</p>
            </div>
            <button type="button" className="rounded p-1.5 text-muted hover:text-danger" aria-label={`Remove ${file.fileName}`} onClick={() => onRemove(file)}>
              <Cross />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
