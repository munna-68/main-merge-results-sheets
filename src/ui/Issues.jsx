import { useState } from 'react';

import { plural } from '../core/numbers.js';

const GROUPS = [
  { level: 'block', title: 'The sheet cannot be made yet', bar: 'bg-danger', tone: 'text-danger' },
  { level: 'error', title: 'Check these before you download', bar: 'bg-danger', tone: 'text-danger' },
  { level: 'warning', title: 'Worth a look', bar: 'bg-warn', tone: 'text-warn' },
  { level: 'info', title: 'Notes', bar: 'bg-line', tone: 'text-muted' },
];

const SHOWN = 8;

function Issue({ issue, bar }) {
  const [all, setAll] = useState(false);
  const items = issue.items ?? [];
  const shown = all ? items : items.slice(0, SHOWN);
  return (
    <li className="relative py-2.5 pl-4 pr-3">
      <span className={`absolute inset-y-2.5 left-0 w-[3px] rounded-full ${bar}`} aria-hidden />
      <p className="text-sm font-semibold">{issue.title}</p>
      {issue.detail && <p className="mt-0.5 max-w-[78ch] text-sm text-muted">{issue.detail}</p>}
      {items.length > 0 && (
        <ul className="mt-1 flex max-w-[96ch] flex-wrap gap-x-5 gap-y-0.5 text-sm">
          {shown.map((item, i) => (
            <li key={i}>{item}</li>
          ))}
          {items.length > SHOWN && (
            <li>
              <button type="button" className="link" onClick={() => setAll(!all)}>
                {all ? 'Show fewer' : `and ${items.length - SHOWN} more`}
              </button>
            </li>
          )}
        </ul>
      )}
    </li>
  );
}

export default function Issues({ issues }) {
  if (issues.length === 0) {
    return <p className="rounded-slip bg-okbg px-3 py-2 text-sm font-medium text-ok">Nothing to report. Every file was read cleanly.</p>;
  }
  return (
    <div className="space-y-4">
      {GROUPS.map((group) => {
        const list = issues.filter((i) => i.level === group.level);
        if (list.length === 0) return null;
        const body = (
          <ul className="sheet divide-y divide-rule px-3">
            {list.map((issue, i) => (
              <Issue key={`${issue.code}-${issue.title}-${i}`} issue={issue} bar={group.bar} />
            ))}
          </ul>
        );
        if (group.level === 'info') {
          return (
            <details key={group.level}>
              <summary className="cursor-pointer text-sm font-semibold text-muted hover:text-ink">
                {plural(list.length, 'note')} about how the files were read
              </summary>
              <div className="mt-2">{body}</div>
            </details>
          );
        }
        return (
          <section key={group.level}>
            <h3 className={`mb-1.5 text-sm font-semibold ${group.tone}`}>
              {group.title} ({list.length})
            </h3>
            {body}
          </section>
        );
      })}
    </div>
  );
}
