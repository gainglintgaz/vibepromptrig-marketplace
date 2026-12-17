#!/usr/bin/env node
// forge dead-end (5.6.0): a local record of approaches that failed, so a new session or another tool
// does not try them again. Justified: no MCP server or Skill gives different vendors' tools one
// vendor-neutral, offline "already tried" list; one appendable text file is what every tool can read.
//
// File:  <project>/.vibepromptrig/dead-ends.jsonl, one JSON object per line, kept out of git:
//        {"error_signature","approach","why_failed","commit_base","date"}
// Rules: append only; secrets are removed on write and again on show (a hand-written line was never
// cleaned); a bad line is skipped with a warning; what is shown is a note (data), not an instruction.
//
// CLI:  node scripts/forge/dead-end.mjs add --error <text> --approach <text> --why <text> [--base <sha>] [--root <project>]
//       node scripts/forge/dead-end.mjs list [--root <project>]
//       node scripts/forge/dead-end.mjs match --error <text> [--root <project>]
import { appendFileSync, closeSync, mkdirSync, openSync, readFileSync, readSync, realpathSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import process from 'node:process';
import { DEAD_ENDS_FILE, clean, describe, matchError, matchTask, paths, readDeadEnds, statOf, unsafe } from '../lib/dead-ends.mjs';

export { DEAD_ENDS_FILE, describe, matchError, matchTask, readDeadEnds };
const IGNORED = 'dead-ends.jsonl';

const fail = (message) => { throw Object.assign(new Error(message), { code: 'DEAD_END' }); };

// ---------------------------------------------------------------------------- write
function ensureIgnored(dir) {
  const path = join(dir, '.gitignore'), st = statOf(path);
  // A linked ignore file would make the append below land in a file outside the project.
  if (st && (st.isSymbolicLink() || !st.isFile())) fail(`${path} must be a real file`);
  let text = '';
  try { text = readFileSync(path, 'utf8'); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  if (text.split(/\r?\n/).some((line) => line.trim() === IGNORED || line.trim() === '*')) return;
  appendFileSync(path, `${text && !text.endsWith('\n') ? '\n' : ''}${IGNORED}\n`);
}
function endsWithNewline(file) {
  const size = statOf(file)?.size ?? 0;
  if (!size) return true;
  const last = Buffer.alloc(1), fd = openSync(file, 'r');
  try { readSync(fd, last, 0, 1, size - 1); } finally { closeSync(fd); }
  return last[0] === 10;
}
export function addDeadEnd(root, { error, approach, why, base = null }, { now = () => new Date() } = {}) {
  const entry = { error_signature: clean(error), approach: clean(approach), why_failed: clean(why) };
  if (Object.values(entry).some((v) => !v)) fail('error, approach and why are all required');
  const problem = unsafe(root);
  if (problem) fail(problem);
  const git = (args) => spawnSync('git', args, { cwd: resolve(root), encoding: 'utf8', windowsHide: true });
  const head = base ?? (git(['rev-parse', 'HEAD']).stdout || '').trim();
  entry.commit_base = clean(head) || null;
  entry.date = now().toISOString().slice(0, 10);
  const { dir, file } = paths(root);
  mkdirSync(dir, { recursive: true });
  ensureIgnored(dir);
  appendFileSync(file, `${endsWithNewline(file) ? '' : '\n'}${JSON.stringify(entry)}\n`);
  const tracked = git(['ls-files', '--error-unmatch', '--', DEAD_ENDS_FILE]).status === 0;
  return { entry, warnings: tracked ? [`${DEAD_ENDS_FILE} is already tracked by git, so ignoring it has no effect; run: git rm --cached ${DEAD_ENDS_FILE}`] : [] };
}

// ---------------------------------------------------------------------------- CLI
export function main(argv, { out = (s) => process.stdout.write(`${s}\n`), err = (s) => process.stderr.write(`${s}\n`) } = {}) {
  const usage = 'usage: dead-end add --error <text> --approach <text> --why <text> [--base <sha>] | list | match --error <text>   [--root <project>]';
  const cmd = argv[0], flags = Object.create(null);
  for (let i = 1; i < argv.length; i += 2) {
    if (!argv[i].startsWith('--') || argv[i + 1] === undefined) { err(usage); return 2; }
    flags[argv[i].slice(2)] = argv[i + 1];
  }
  const root = flags.root ?? '.';
  try {
    if (cmd === 'add') {
      if (!flags.error || !flags.approach || !flags.why) { err(usage); return 2; }
      const { entry, warnings } = addDeadEnd(root, flags);
      for (const w of warnings) err(`warning: ${w}`);
      out(`recorded in ${DEAD_ENDS_FILE}: ${describe(entry)}`);
      return 0;
    }
    if (cmd !== 'list' && !(cmd === 'match' && flags.error)) { err(usage); return 2; }
    const { entries, warnings } = readDeadEnds(root);
    for (const w of warnings) err(`warning: ${w}`);
    const found = cmd === 'match' ? matchError(entries, flags.error) : entries;
    if (!found.length) out(cmd === 'match' ? 'no recorded dead end matches this error' : 'no dead ends recorded');
    for (const e of found) out(`${e.date ?? 'undated'} ${(e.commit_base ?? '').slice(0, 8) || '-'}  ${describe(e, 200)}`);
    return 0;
  } catch (e) { err(e.message); return 1; }
}

// Compare real paths: a launch through a symlinked or junctioned folder must still run the CLI.
function isMainModule() {
  try { return !!process.argv[1] && realpathSync(resolve(process.argv[1])) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
}

if (isMainModule()) process.exitCode = main(process.argv.slice(2));
