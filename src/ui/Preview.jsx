import { fmt, fmtShort } from '../core/numbers.js';
import { IDENTITY_COLUMNS, SGPA_COLUMN, programmeOf, typeLabel } from '../core/scheme.js';
import { valueAt } from '../merge/build.js';

const EDITABLE = { Name: 'name', Reg: 'reg', Session: 'session' };
const STICKY = {
  'SL No': 'lg:sticky lg:left-0 lg:z-10 w-11 min-w-[2.75rem]',
  'Student Id': 'sticky left-0 z-10 w-[5.5rem] min-w-[5.5rem] lg:left-[2.75rem]',
  Name: 'lg:sticky lg:left-[8.25rem] lg:z-10 min-w-[13rem] lg:border-r lg:border-r-line',
};
const INPUT_WIDTH = { Name: 'w-full font-medium', Reg: 'w-[6rem]', Session: 'w-[5.25rem]' };

/** Which of a course's files a column comes from, so a gap can be shown as a gap. */
function slotOf(column, plan, programmeId) {
  if (plan.course.type !== 'regular') return /^(V\d|IR|IRD)$/.test(column) ? 'marks' : null;
  if (column.startsWith('F1_')) return 'first';
  if (column.startsWith('F2_')) return 'second';
  const part = programmeOf(programmeId).components.some((c) => column.startsWith(`${c.prefix}_`));
  return part ? 'continuous' : null;
}

function show(column, value) {
  if (value === null || value === undefined || value === '') return '';
  if (column === SGPA_COLUMN || column.startsWith('GP_')) return fmt(value, 2);
  return typeof value === 'number' ? fmtShort(value) : value;
}

/** Step 3: the Main sheet exactly as it will be written. */
export default function Preview({ result, onEdit }) {
  const { plans, rows, programmeId } = result;
  const groups = plans.map((plan, index) => ({ plan, index, tint: index % 2 === 0 }));

  return (
    <div className="sheet scroll-thin max-h-[70vh] overflow-auto">
      <table className="w-max min-w-full border-separate border-spacing-0 font-narrow text-[13px]">
        <thead className="sticky top-0 z-20">
          <tr>
            <th colSpan={IDENTITY_COLUMNS.length} className="border-b border-rule bg-paper" />
            {groups.map(({ plan, tint }) => (
              <th
                key={plan.course.code}
                colSpan={plan.header.length}
                className={`border-b border-l border-rule px-2 py-1.5 text-left font-semibold ${tint ? 'bg-desk' : 'bg-paper'}`}
              >
                MIS {plan.course.code}
                <span className="font-medium text-muted">
                  {' '}
                  {plan.course.title || typeLabel(plan.course.type, programmeId)} — {plan.credit} credit{plan.credit === 1 ? '' : 's'}
                </span>
              </th>
            ))}
            <th className="border-b border-l border-rule bg-paper" />
          </tr>
          <tr>
            {IDENTITY_COLUMNS.map((name) => (
              <th key={name} className={`border-b border-line bg-paper px-2 py-1.5 text-left font-semibold ${STICKY[name] ?? ''}`}>
                {name}
              </th>
            ))}
            {groups.map(({ plan, tint }) =>
              plan.header.map((name, i) => (
                <th
                  key={name + plan.course.code}
                  className={`border-b border-line px-2 py-1.5 text-right font-semibold ${i === 0 ? 'border-l border-l-rule' : ''} ${tint ? 'bg-desk' : 'bg-paper'}`}
                >
                  {name}
                </th>
              )),
            )}
            <th className="border-b border-l border-line border-l-rule bg-paper px-2 py-1.5 text-right font-semibold">SGPA</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} className="group">
              {IDENTITY_COLUMNS.map((name) => {
                const field = EDITABLE[name];
                const value = valueAt(row, name) ?? '';
                return (
                  <td key={name} className={`border-b border-rule bg-paper px-2 py-0.5 group-hover:bg-penbg/40 ${STICKY[name] ?? ''}`}>
                    {field ? (
                      <input
                        key={`${row.id}-${field}-${value}`}
                        defaultValue={value}
                        aria-label={`${name} of ${row.id}`}
                        placeholder={name === 'Name' ? 'Type the name' : ''}
                        size={1}
                        className={`rounded-sm bg-transparent px-1 py-0.5 placeholder:text-danger/70 hover:bg-desk focus:bg-paper ${INPUT_WIDTH[name]}`}
                        onBlur={(e) => {
                          const text = e.target.value.trim();
                          if (text !== value) onEdit(row.id, field, text);
                        }}
                        onKeyDown={(e) => e.key === 'Enter' && e.target.blur()}
                      />
                    ) : (
                      <span className="px-1">{value}</span>
                    )}
                  </td>
                );
              })}
              {groups.map(({ plan, index, tint }) =>
                plan.header.map((name, i) => {
                  const res = row.results[index];
                  const value = res.cells[name];
                  const slot = slotOf(name, plan, programmeId);
                  const gap = slot && res.missing[slot] && (value === null || value === undefined);
                  const bad = res.lg === 'F' || res.absent;
                  const failed = bad && (name.startsWith('LG_') || name.startsWith('GT_'));
                  return (
                    <td
                      key={name}
                      title={gap ? 'No mark in the file. Counted as zero.' : undefined}
                      className={`border-b border-rule px-2 py-1 text-right ${i === 0 ? 'border-l' : ''} ${
                        gap ? 'bg-warnbg' : tint ? 'bg-desk/50' : ''
                      } ${failed ? 'font-semibold text-danger' : ''} ${name.startsWith('GT_') && !failed ? 'font-semibold' : ''}`}
                    >
                      {show(name, value)}
                    </td>
                  );
                }),
              )}
              <td className="border-b border-l border-rule px-2 py-1 text-right font-semibold">{show(SGPA_COLUMN, row.sgpa)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
