// dead-ends.mjs -- read side of <project>/.vibepromptrig/dead-ends.jsonl: read, match, describe.
// Used by the session-start screen and relay packets, so it never writes and starts no process.
// Writing and the command line are in scripts/forge/dead-end.mjs.
import { closeSync, lstatSync, openSync, readSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { redactSecrets } from './redact.mjs';

export const DEAD_ENDS_FILE = '.vibepromptrig/dead-ends.jsonl';
const FIELD_MAX = 500;
const MAX_BYTES = 512 * 1024;

export const statOf = (path) => { try { return lstatSync(path); } catch (e) { if (e.code === 'ENOENT') return null; throw e; } };
export const paths = (root) => ({ dir: join(resolve(root), '.vibepromptrig'), file: join(resolve(root), DEAD_ENDS_FILE) });
// A linked folder or file would let a write land outside the project, or show another file's text.
export function unsafe(root) {
  const { dir, file } = paths(root), d = statOf(dir), f = statOf(file);
  if (d && (d.isSymbolicLink() || !d.isDirectory())) return `${dir} must be a real folder`;
  if (f && (f.isSymbolicLink() || !f.isFile())) return `${file} must be a real file`;
  return null;
}
// Redact first, then shorten, so a cut never leaves half a secret that no pattern recognises.
export const clean = (value) => redactSecrets(value).replace(/\s+/g, ' ').trim().slice(0, FIELD_MAX);

// ---------------------------------------------------------------------------- read
// Never throws: this runs at session start and while a relay packet is built.
export function readDeadEnds(root) {
  const entries = [], warnings = [];
  try {
    const problem = unsafe(root);
    if (problem) return { entries, warnings: [problem] };
    const { file } = paths(root), size = statOf(file)?.size ?? 0;
    if (!size) return { entries, warnings };
    const buf = Buffer.alloc(Math.min(size, MAX_BYTES)), fd = openSync(file, 'r');
    try { readSync(fd, buf, 0, buf.length, size - buf.length); } finally { closeSync(fd); }
    const lines = buf.toString('utf8').replace(/^﻿/, '').split('\n');
    const cut = size > MAX_BYTES; // newest records are at the end; the first line read is a fragment
    if (cut) { lines.shift(); warnings.push(`only the newest ${MAX_BYTES / 1024} KB were read`); }
    lines.forEach((line, i) => {
      if (!line.trim()) return;
      let row = null;
      try { row = JSON.parse(line); } catch { /* reported below */ }
      const ok = row && typeof row === 'object' && ['error_signature', 'approach', 'why_failed'].every((k) => typeof row[k] === 'string' && row[k].trim());
      if (!ok) { warnings.push(`${cut ? 'a line' : `line ${i + 1}`} skipped: not a dead-end record`); return; }
      entries.push({
        error_signature: clean(row.error_signature), approach: clean(row.approach), why_failed: clean(row.why_failed),
        commit_base: typeof row.commit_base === 'string' ? clean(row.commit_base) : null, date: typeof row.date === 'string' ? clean(row.date) : null,
      });
    });
  } catch (e) { warnings.push(`${DEAD_ENDS_FILE} could not be read (${e.code ?? e.message})`); }
  return { entries, warnings };
}

// ---------------------------------------------------------------------------- matching
const STOP = new Set('the and for with from this that then than when was were are not but can cannot into onto its has have had add added fix fixed make run ran use used new old get set error errors fail fails failed failure test tests file line code app src node mjs after before still again on in of to at by is it as or an be no'.split(' '));
// Folders, line numbers, hashes and counts differ between runs of the same error.
function normalize(text) {
  return String(text ?? '').toLowerCase().replace(/\x1b\[[0-9;]*m/g, '')
    .replace(/(?:[a-z]:)?[^\s'"()]*[\\/]/g, '').replace(/:\d+(?::\d+)?/g, '')
    .replace(/\b(?=[0-9a-f]*\d)[0-9a-f]{7,}\b/g, '#').replace(/\d+/g, '#').replace(/\s+/g, ' ').trim();
}
const words = (text) => new Set((normalize(text).match(/[a-z_][a-z0-9_.]*/g) ?? []).map((w) => w.replace(/\.+$/, '')).filter((w) => w.length > 2 && !STOP.has(w)));
const shared = (a, b) => [...a].filter((w) => b.has(w)).length;
// Best first; among equals the newest (last written) first.
const ranked = (entries, score) => entries.map((entry, i) => ({ entry, i, s: score(entry) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s || b.i - a.i).map((x) => x.entry);

export function matchError(entries, signature) {
  const wanted = normalize(signature), mine = words(signature);
  if (!wanted) return [];
  return ranked(entries, (e) => {
    const theirs = normalize(e.error_signature);
    if (theirs === wanted) return 3;
    if (Math.min(theirs.length, wanted.length) >= 12 && (theirs.includes(wanted) || wanted.includes(theirs))) return 2;
    const set = words(e.error_signature), n = shared(mine, set), ratio = n / (Math.min(mine.size, set.size) || 1);
    return n >= 2 && ratio >= 0.6 ? ratio : 0;
  });
}
// A task is prose, not an error text: at least two distinct words must be shared.
export function matchTask(entries, task) {
  const mine = words(task);
  return ranked(entries, (e) => { const n = shared(mine, words(`${e.error_signature} ${e.approach}`)); return n >= 2 ? n : 0; });
}

// One short line per record, quoted and flattened: recorded text can never start a line of its own.
const short = (text, n) => { const t = String(text).replace(/"/g, "'"); return t.length > n ? `${t.slice(0, n - 3)}...` : t; };
export const describe = (e, width = 60) => `tried "${short(e.approach, width)}" -> "${short(e.why_failed, width)}" (error "${short(e.error_signature, Math.min(width, 50))}")`;
