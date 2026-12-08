// session-preflight.mjs -- the one-screen start of a session: goal, acceptance, scope, open
// decisions (S1 queue) and assumptions (S2 ledger). Read-only: it never writes. At most MAX_LINES lines.
// Goal, acceptance and scope come from .vibepromptrig/session.md ("Goal:", "Acceptance:", "Scope:").

import { closeSync, existsSync, openSync, readSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { listCards } from './pending-summary.mjs';
import { parseLedger } from '../completion/assumption-ledger.mjs';
import { spawnSync } from 'node:child_process';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const MAX_LINES = 12;
export const SESSION_FILE = '.vibepromptrig/session.md';
const WIDTH = 120;
const SHOWN = 3;

export const MAX_BYTES = 256 * 1024;
// Reads at most MAX_BYTES from the start of the file; `cut` says the rest was left unread.
function read(file) {
  try {
    if (!existsSync(file)) return null;
    const size = statSync(file).size;
    const buf = Buffer.alloc(Math.min(size, MAX_BYTES));
    const fd = openSync(file, 'r');
    try { readSync(fd, buf, 0, buf.length, 0); } finally { closeSync(fd); }
    return { text: buf.toString('utf8'), cut: size > MAX_BYTES };
  } catch { return null; }
}
const fit = (s, n) => (s.length > n ? `${s.slice(0, n - 3)}...` : s); // length only: keeps indent and alignment
const clip = (s, n = WIDTH) => { const t = String(s).replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 3)}...` : t; };

function fields(text) {
  const out = {};
  for (const line of String(text).split(/\r?\n/)) {
    const m = /^\s*(?:[-*]\s*)?(goal|acceptance|scope)\s*:\s*(.*)$/i.exec(line);
    if (m && !(m[1].toLowerCase() in out) && m[2].trim()) out[m[1].toLowerCase()] = m[2].trim();
  }
  return out;
}

// The top three things to do next, from the board (STATE.json). Titles can be written by a worker, so they
// are shown flattened to one line and in quotes, never as a bare sentence. [] when there is no STATE.json.
// Below this many lines the top three cannot show, so the board code is not even started (a lock warning took the room).
const MIN_NEXT_ROOM = 5;
function nextBlock(projectDir, cap) {
  if (cap < MIN_NEXT_ROOM || !existsSync(join(projectDir, 'STATE.json'))) return [];
  try {
    // The board code runs in its own short process (4 s limit) so this screen stays light and never blocks.
    const script = join(dirname(fileURLToPath(import.meta.url)), '..', 'forge', 'board.mjs');
    if (!existsSync(script)) return [];
    const r = spawnSync(process.execPath, [script, '--top', String(SHOWN), '--root', projectDir], { encoding: 'utf8', timeout: 4000, windowsHide: true });
    if (r.status !== 0) return [];
    const items = JSON.parse(r.stdout).filter((i) => i && typeof i.id === 'string' && typeof i.title === 'string').slice(0, SHOWN);
    if (!items.length) return [];
    return ['  Next:       (forge board)', ...items.map((i) => {
      const title = clip(String(i.title).replace(/"/g, "'"), 60);
      const owner = clip(String(i.toolName).replace(/"/g, "'"), 30);
      return `    ${clip(i.id, 30)}  "${title}"  "${owner}"  ${clip(i.due, 12)}${i.overdue ? ' OVERDUE' : ''}`;
    })];
  } catch { return []; }
}

// Keep each block's summary line and trim detail lines from the end of the lowest-priority block first.
function fitBlocks(head, blocks, max) {
  const size = () => head.length + blocks.reduce((n, b) => n + b.length, 0);
  for (const b of [...blocks].reverse()) while (size() > max && b.length > 1) b.pop();
  return [...head, ...blocks.flat()].slice(0, max);
}

export function preflightLines(projectDir, max = MAX_LINES) {
  const session = read(join(projectDir, SESSION_FILE));
  const queue = read(join(projectDir, 'PENDING_APPROVALS.md'));
  const ledger = read(join(projectDir, '.vibepromptrig', 'assumptions.md'));
  const cap = Math.max(0, Math.min(max, MAX_LINES));
  const next = nextBlock(projectDir, cap);
  if (session === null && queue === null && ledger === null && !next.length) return [];

  const head = ['[PREFLIGHT] This session'];
  const f = session === null ? {} : fields(session.text);
  const row = (label, key) => head.push(`  ${label.padEnd(12)}${f[key] ? clip(f[key]) : 'not set (/start)'}`);
  row('Goal:', 'goal'); row('Acceptance:', 'acceptance'); row('Scope:', 'scope');

  const decisions = [];
  let open = [];
  try { open = queue === null ? [] : listCards(queue.text).filter((c) => c.open); } catch { /* unreadable queue: show none */ }
  if (open.length) {
    decisions.push(`  Decisions:  ${open.length} open${queue.cut ? ' (truncated)' : ''} (/decide)`);
    for (const c of open.slice(0, SHOWN)) decisions.push(`    ${c.id}  ${clip(c.question, 100)}`);
    if (open.length > SHOWN) decisions.push(`    +${open.length - SHOWN} more`);
  } else decisions.push('  Decisions:  none open');

  const assumptions = [];
  if (ledger !== null) {
    try {
      const l = parseLedger(ledger.text).lines;
      const asking = l.filter((x) => x.status === 'ASSUMED' && x.answer === 'unanswered' && x.impact === 'high');
      const unchecked = l.filter((x) => x.status === 'ASSUMED').length;
      assumptions.push(`  Assumptions: ${asking.length} high unanswered, ${unchecked} unverified${ledger.cut ? ' (truncated)' : ''} (/assume)`);
      for (const x of asking.slice(0, 2)) assumptions.push(`    ${x.id}  ${clip(x.text, 100)}`);
    } catch { assumptions.push('  Assumptions: ledger unreadable (/assume)'); }
  }
  // Without a board the screen is exactly what it was. With one, Next sits after the three fields and the
  // blocks below it give up detail lines (never their summary line) so everything fits inside the cap.
  const all = next.length ? fitBlocks(head, [next, decisions, assumptions].filter((b) => b.length), cap) : [...head, ...decisions, ...assumptions].slice(0, cap);
  return all.map((x) => fit(x, 140));
}
