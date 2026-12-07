import { TERMS } from '../core/scheme.js';

/**
 * Which semester a pile of files belongs to, from their course codes
 * ("MIS 4203" -> 4th year 2nd semester). Returns a term id, or null when the
 * files do not agree clearly enough to act on.
 */
export function detectTerm(files) {
  const tally = new Map();
  let voters = 0;
  for (const file of files) {
    if (file.kind === 'students') continue;
    const code = file.codes.name[0] ?? file.codes.content[0];
    const term = code ? TERMS.find((t) => t.prefix === code.slice(0, 2)) : null;
    if (!term) continue;
    voters += 1;
    tally.set(term.id, (tally.get(term.id) ?? 0) + 1);
  }
  const best = [...tally].sort((a, b) => b[1] - a[1])[0];
  if (!best || best[1] / voters < 0.6) return null;
  return best[0];
}
