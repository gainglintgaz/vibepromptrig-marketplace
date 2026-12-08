// run-lock.mjs -- one backup run at a time (2026-12-06: the 02:00 database backup run took 89 min and
// overlapped the 03:00 task). The lock is a small JSON file created with O_EXCL ('wx'), so exactly one
// process can create it. A lock is stale when its owner pid is gone, when it is older than staleMs
// (callers pass the run deadline plus a margin, so a live run has always ended by then; this also
// covers pid reuse), or when it cannot be read. A stale lock is replaced; a live one is refused.
// release() only removes the file while it still carries this run's token. Node stdlib only.
import { randomUUID } from 'node:crypto';
import { mkdirSync, openSync, readFileSync, unlinkSync, writeSync, closeSync } from 'node:fs';
import { dirname } from 'node:path';
import process from 'node:process';

function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e?.code === 'EPERM'; }
}

function readHolder(lockPath) {
  try { return JSON.parse(readFileSync(lockPath, 'utf8')); } catch { return null; }
}

function tryCreate(lockPath, record) {
  try {
    const fd = openSync(lockPath, 'wx');
    try { writeSync(fd, JSON.stringify(record)); } finally { closeSync(fd); }
    return true;
  } catch (e) {
    if (e?.code === 'EEXIST') return false;
    throw e;
  }
}

export function acquireRunLock(lockPath, { staleMs, now = () => Date.now(), _testHooks = {} } = {}) {
  if (!Number.isFinite(staleMs) || staleMs <= 0) throw new Error('acquireRunLock needs a positive staleMs');
  mkdirSync(dirname(lockPath), { recursive: true });
  const record = { pid: process.pid, token: randomUUID(), started_at: new Date(now()).toISOString() };
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    const current = readHolder(lockPath);
    if (current && current.token === record.token) {
      try { unlinkSync(lockPath); } catch { /* already gone */ }
    }
  };

  if (tryCreate(lockPath, record)) return { acquired: true, tookOverStale: false, release };

  const holder = readHolder(lockPath);
  const startedAt = Date.parse(String(holder?.started_at || ''));
  const stale = !holder || !Number.isFinite(startedAt) || now() - startedAt > staleMs || !pidAlive(Number(holder.pid));
  if (!stale) return { acquired: false, holder: { pid: Number(holder.pid), started_at: holder.started_at }, release: () => {} };

  const refuse = () => {
    const current = readHolder(lockPath);
    return { acquired: false, holder: { pid: Number(current?.pid), started_at: current?.started_at }, release: () => {} };
  };

  // Stale takeover is serialised by a short-lived O_EXCL guard file (PR #172 review): only the run
  // that creates `<lock>.takeover` may replace the lock, and it re-reads the lock first, so a second
  // reclaimer that judged the same stale record can never remove a lock another run just took.
  const guardPath = `${lockPath}.takeover`;
  if (!takeGuard(guardPath, record, now)) return refuse();
  try {
    if (typeof _testHooks.beforeReplace === 'function') _testHooks.beforeReplace();
    const again = readHolder(lockPath);
    if (JSON.stringify(again) === JSON.stringify(holder)) {
      try { unlinkSync(lockPath); } catch { /* already gone */ }
    }
    // O_EXCL again: if another run already holds a fresh lock (or one appeared meanwhile), we lose.
    if (tryCreate(lockPath, record)) {
      return { acquired: true, tookOverStale: true, stale: holder ? { pid: Number(holder.pid), started_at: holder.started_at } : null, release };
    }
    return refuse();
  } finally {
    const guard = readHolder(guardPath);
    if (guard && guard.token === record.token) {
      try { unlinkSync(guardPath); } catch { /* already gone */ }
    }
  }
}

// The guard only exists for the few milliseconds of a takeover. One left behind by a crash inside
// that window (owner pid gone, or older than GUARD_STALE_MS) is cleared once and retried.
const GUARD_STALE_MS = 60_000;
function takeGuard(guardPath, record, now) {
  if (tryCreate(guardPath, record)) return true;
  const guard = readHolder(guardPath);
  const at = Date.parse(String(guard?.started_at || ''));
  const dead = !guard || !Number.isFinite(at) || now() - at > GUARD_STALE_MS || !pidAlive(Number(guard.pid));
  if (!dead) return false;
  try { unlinkSync(guardPath); } catch { /* already gone */ }
  return tryCreate(guardPath, record);
}
