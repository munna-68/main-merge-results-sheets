import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { plural } from './core/numbers.js';
import { defaultCourses, makeCourse, termById } from './core/scheme.js';
import { buildResult, sessionFromFiles } from './merge/build.js';
import { detectTerm } from './merge/detect.js';
import { parseFile } from './parse/markFile.js';
import { FileError } from './parse/readFile.js';
import Files from './ui/Files.jsx';
import Issues from './ui/Issues.jsx';
import Preview from './ui/Preview.jsx';
import Semester from './ui/Semester.jsx';
import { Down } from './ui/icons.jsx';
import { writeWorkbook } from './write/workbook.js';

const EMPTY = { files: [], manual: {} };
let failureCount = 0;

function Step({ number, title, aside, children }) {
  return (
    <section className="grid gap-x-6 gap-y-3 md:grid-cols-[2.5rem_minmax(0,1fr)]">
      <div
        className="flex h-9 w-9 items-center justify-center rounded-full border border-ink text-base font-semibold"
        aria-hidden
      >
        {number}
      </div>
      <div className="min-w-0">
        <div className="mb-4 flex min-h-9 flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 className="text-xl font-semibold leading-9">{title}</h2>
          {aside && <p className="text-sm text-muted">{aside}</p>}
        </div>
        {children}
      </div>
    </section>
  );
}

export default function App() {
  const [termId, setTermId] = useState('');
  const [termSource, setTermSource] = useState(null); // 'you' | 'files'
  const [courses, setCourses] = useState([]);
  const [coursesEdited, setCoursesEdited] = useState(false);
  const [box, setBox] = useState(EMPTY);
  const [failures, setFailures] = useState([]);
  const [reading, setReading] = useState(0);
  const [session, setSession] = useState(null); // null = not typed, follow the files
  const [edits, setEdits] = useState({});
  const [formulas, setFormulas] = useState(true);
  const [checked, setChecked] = useState('');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(null);
  const [saveError, setSaveError] = useState(null);
  const [dragging, setDragging] = useState(false);

  const { files, manual } = box;
  const term = termId ? termById(termId) : null;

  const chooseTerm = useCallback((id, source) => {
    setTermId(id);
    setTermSource(source);
    setCourses(defaultCourses(id));
    setCoursesEdited(false);
  }, []);

  const changeCourses = (next) => {
    setCourses(next);
    setCoursesEdited(true);
  };

  /* ---------------- files ---------------- */

  const addFiles = useCallback(async (list, slot = null) => {
    const incoming = [...(list ?? [])];
    if (incoming.length === 0) return;
    setReading((n) => n + incoming.length);
    setSaved(null);
    const parsed = [];
    const failed = [];
    for (const file of incoming) {
      try {
        parsed.push(await parseFile(file));
      } catch (error) {
        failureCount += 1;
        failed.push({
          key: `x${failureCount}`,
          message: error instanceof FileError ? error.message : `${file.name} could not be read.`,
          hint: error instanceof FileError ? error.hint : String(error?.message ?? ''),
        });
      } finally {
        setReading((n) => n - 1);
      }
    }
    if (failed.length) setFailures((prev) => [...prev, ...failed]);
    if (parsed.length === 0) return;

    setBox((prev) => {
      let nextFiles = prev.files;
      const nextManual = { ...prev.manual };
      for (const file of parsed) {
        // The same file dropped again (after fixing it in Excel) replaces the old copy.
        const old = nextFiles.find((f) => f.fileName === file.fileName);
        if (old) {
          if (nextManual[old.id] !== undefined) {
            nextManual[file.id] = nextManual[old.id];
            delete nextManual[old.id];
          }
          nextFiles = nextFiles.map((f) => (f === old ? file : f));
        } else {
          nextFiles = [...nextFiles, file];
        }
      }
      if (slot && parsed.length === 1 && parsed[0].kind !== 'students') {
        for (const id of Object.keys(nextManual)) if (nextManual[id] === slot) delete nextManual[id];
        nextManual[parsed[0].id] = slot;
      }
      return { files: nextFiles, manual: nextManual };
    });
  }, []);

  // Moving a file onto an occupied place swaps the two, so nothing falls out.
  const moveFile = (file, where) => {
    const from = result?.routing.placement.get(file.id)?.key ?? null;
    const holder = where === 'none' ? null : result?.routing.filled.get(where) ?? null;
    setBox((prev) => {
      const next = { ...prev.manual };
      for (const id of Object.keys(next)) if (next[id] === where && where !== 'none') delete next[id];
      next[file.id] = where;
      if (holder && holder !== file && from) next[holder.id] = from;
      return { ...prev, manual: next };
    });
  };

  const swapExaminers = (first, second, code) =>
    setBox((prev) => ({
      ...prev,
      manual: { ...prev.manual, [first.id]: `${code}:second`, [second.id]: `${code}:first` },
    }));

  const removeFile = (file) =>
    setBox((prev) => {
      const next = { ...prev.manual };
      delete next[file.id];
      return { files: prev.files.filter((f) => f !== file), manual: next };
    });

  const addCourse = (code, file) => {
    const type = file.kind === 'viva' ? 'viva' : file.kind === 'report' ? 'report' : 'regular';
    const course = { ...makeCourse(code.slice(0, 2), Number(code.slice(2))), type };
    changeCourses([...courses, course].sort((a, b) => a.code.localeCompare(b.code)));
  };

  const startOver = () => {
    if (files.length && !window.confirm('Remove every file and start again?')) return;
    setBox(EMPTY);
    setFailures([]);
    setEdits({});
    setSession(null);
    setTermId('');
    setTermSource(null);
    setCourses([]);
    setCoursesEdited(false);
    setSaved(null);
    setSaveError(null);
  };

  /* ---------------- the semester follows the files until you say otherwise ---------------- */

  const detected = useMemo(() => detectTerm(files), [files]);
  useEffect(() => {
    if (!detected || detected === termId) return;
    if (termSource === 'you' || coursesEdited) return;
    chooseTerm(detected, 'files');
  }, [detected, termId, termSource, coursesEdited, chooseTerm]);
  const suggestion = detected && termId && detected !== termId ? detected : null;

  /* ---------------- the result ---------------- */

  const lists = files.filter((f) => f.kind === 'students');
  const studentList = lists[lists.length - 1] ?? null;
  const spareLists = lists.slice(0, -1);
  const detectedSession = useMemo(() => sessionFromFiles(files), [files]);
  const defaultSession = (session ?? detectedSession ?? '').trim();

  const result = useMemo(() => {
    if (!term) return null;
    return buildResult({
      programmeId: term.programme,
      courses,
      files,
      studentList,
      manual,
      defaultSession,
      edits,
    });
  }, [term, courses, files, studentList, manual, defaultSession, edits]);

  const errorKey = result ? result.issues.filter((i) => i.level === 'error').map((i) => i.title).join('|') : '';
  const needsCheck = Boolean(result && result.counts.error > 0);
  const ready = Boolean(result?.canBuild) && (!needsCheck || checked === errorKey);

  const consecutive = courses.every((c, i) => Number(c.code) === Number(courses[0].code) + i);

  const fileName = term
    ? `${term.programme === 'BBA' ? 'BBA ' : ''}${term.label} Result${defaultSession ? ` (${defaultSession})` : ''}.xlsx`
    : '';

  const download = async () => {
    if (!ready) return;
    setSaving(true);
    setSaveError(null);
    try {
      const { buffer } = await writeWorkbook(result, { formulas });
      const blob = new Blob([buffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = fileName;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      setSaved(fileName);
    } catch (error) {
      setSaveError(String(error?.message ?? error));
    } finally {
      setSaving(false);
    }
  };

  /* ---------------- drop anywhere ---------------- */

  const depth = useRef(0);
  useEffect(() => {
    const hasFiles = (e) => [...(e.dataTransfer?.types ?? [])].includes('Files');
    const enter = (e) => {
      if (!hasFiles(e)) return;
      depth.current += 1;
      setDragging(true);
    };
    const leave = (e) => {
      if (!hasFiles(e)) return;
      depth.current = Math.max(0, depth.current - 1);
      if (depth.current === 0) setDragging(false);
    };
    const over = (e) => hasFiles(e) && e.preventDefault();
    const drop = (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth.current = 0;
      setDragging(false);
      addFiles(e.dataTransfer.files);
    };
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragleave', leave);
    window.addEventListener('dragover', over);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragenter', enter);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('dragover', over);
      window.removeEventListener('drop', drop);
    };
  }, [addFiles]);

  /* ---------------- what the footer says ---------------- */

  const failing = result ? result.rows.filter((row) => row.failed > 0).length : 0;
  let status = 'Add the mark files to begin.';
  let tone = 'text-muted';
  if (files.length && !term) {
    status = 'Choose the semester in step 1.';
    tone = 'text-warn';
  } else if (result?.hasFiles || (result && files.length)) {
    if (result.counts.block) {
      const missing = result.routing.missing.length;
      status = missing ? `${plural(missing, 'file')} still missing.` : 'No students were found in these files.';
      tone = 'text-danger';
    } else if (needsCheck && checked !== errorKey) {
      status = `${plural(result.counts.error, 'thing')} to check before you download.`;
      tone = 'text-danger';
    } else {
      status = `Ready — ${plural(result.rows.length, 'student')}, ${plural(courses.length, 'course')}.`;
      tone = 'text-ok';
    }
  }

  return (
    <div className="min-h-screen pb-28">
      <header className="border-b border-line bg-paper">
        <div className="mx-auto flex max-w-6xl flex-wrap items-end justify-between gap-x-8 gap-y-3 px-5 py-6">
          <div>
            <h1 className="text-[1.75rem] font-semibold leading-tight tracking-tight">Result sheet merger</h1>
            <p className="mt-1 max-w-[64ch] text-muted">
              Turns the teachers' mark files for one semester into the single Excel workbook the result sheet is
              printed from. Department of Management Information Systems, Begum Rokeya University, Rangpur.
            </p>
          </div>
          <div className="flex items-center gap-4 text-sm text-muted">
            <span>Files stay on this computer.</span>
            {(files.length > 0 || term) && (
              <button type="button" className="link" onClick={startOver}>
                Start over
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-12 px-5 py-10">
        <Step number={1} title="Which exam is this?" aside={!term && 'Or just add the files — the semester is read from their names.'}>
          <Semester
            termId={termId}
            termSource={termSource}
            suggestion={suggestion}
            onTerm={(id) => chooseTerm(id, 'you')}
            session={session}
            detectedSession={detectedSession}
            onSession={setSession}
            courses={courses}
            onCourses={changeCourses}
            needsTerm={files.length > 0 && !term}
          />
        </Step>

        <Step number={2} title="Add the mark files">
          <Files
            term={term}
            courses={courses}
            files={files}
            result={result}
            studentList={studentList}
            spareLists={spareLists}
            failures={failures}
            reading={reading}
            onAdd={addFiles}
            onMove={moveFile}
            onSwap={swapExaminers}
            onRemove={removeFile}
            onDismissFailure={(key) => setFailures((prev) => prev.filter((f) => f.key !== key))}
            onAddCourse={addCourse}
            onRemoveCourse={(code) => changeCourses(courses.filter((c) => c.code !== code))}
          />
        </Step>

        {result && result.hasFiles && (
          <Step
            number={3}
            title="Check it, then download"
            aside={
              result.rows.length > 0 &&
              result.counts.block === 0 &&
              `${plural(result.rows.length, 'student')} — ${result.rows.length - failing} passed every course, ${failing} with an F`
            }
          >
            <div className="space-y-6">
              <Issues issues={result.issues} />

              {result.rows.length > 0 && (
                <div>
                  <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
                    <h3 className="text-sm font-semibold">
                      {result.canBuild ? 'The sheet as it will be saved' : 'What has been read so far'}
                    </h3>
                    <p className="text-sm text-muted">
                      Names, registration numbers and sessions can be typed over. Shaded cells have no mark in the
                      file.
                    </p>
                  </div>
                  <Preview
                    result={result}
                    onEdit={(id, field, value) => setEdits((prev) => ({ ...prev, [id]: { ...prev[id], [field]: value } }))}
                  />
                </div>
              )}

              <label className="flex max-w-[78ch] items-start gap-2.5 text-sm">
                <input type="checkbox" className="mt-0.5 h-4 w-4 accent-pen" checked={formulas} onChange={(e) => setFormulas(e.target.checked)} />
                <span>
                  <span className="font-medium">Keep the formulas in the Excel file.</span>{' '}
                  <span className="text-muted">
                    Totals, grades and SGPA recalculate if a mark is corrected in Excel later, as in the
                    department's own sheet. Untick for plain numbers.
                  </span>
                </span>
              </label>

              {needsCheck && result.canBuild && (
                <label className="flex max-w-[78ch] items-start gap-2.5 rounded-slip bg-dangerbg px-3 py-2.5 text-sm">
                  <input
                    type="checkbox"
                    className="mt-0.5 h-4 w-4 accent-danger"
                    checked={checked === errorKey}
                    onChange={(e) => setChecked(e.target.checked ? errorKey : '')}
                  />
                  <span>
                    <span className="font-semibold text-danger">
                      I have looked at the {plural(result.counts.error, 'item')} under "Check these before you download"
                    </span>{' '}
                    and the sheet is right as it is.
                  </span>
                </label>
              )}

              {saved && (
                <div className="max-w-[78ch] rounded-slip bg-okbg px-3 py-2.5 text-sm">
                  <p className="font-semibold text-ok">Downloaded {saved}</p>
                  <p className="mt-0.5">
                    Next, in the result sheet app: upload this file and type{' '}
                    <span className="font-semibold">{courses[0]?.code}</span> as the starting course number. The
                    credits are read from the file.
                  </p>
                  {!consecutive && (
                    <p className="mt-1 text-warn">
                      The course codes here are not consecutive (MIS {courses.map((c) => c.code).join(', ')}). The
                      result sheet app numbers the courses one after another from the starting number, so check the
                      codes it prints.
                    </p>
                  )}
                </div>
              )}
              {saveError && (
                <p className="max-w-[78ch] rounded-slip bg-dangerbg px-3 py-2.5 text-sm text-danger">
                  The file could not be saved: {saveError}
                </p>
              )}
            </div>
          </Step>
        )}
      </main>

      <footer className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-paper/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-6 gap-y-2 px-5 py-3">
          <p className={`text-sm font-medium ${tone}`} role="status">
            {status}
          </p>
          <button type="button" className="btn-primary" disabled={!ready || saving} onClick={download}>
            <Down />
            {saving ? 'Saving…' : 'Download the Excel file'}
          </button>
        </div>
      </footer>

      {dragging && (
        <div className="pointer-events-none fixed inset-0 z-40 flex items-center justify-center bg-ink/70 p-8">
          <p className="rounded-slip border-2 border-dashed border-white px-10 py-8 text-2xl font-semibold text-white">
            Drop the files anywhere
          </p>
        </div>
      )}
    </div>
  );
}
