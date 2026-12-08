// bounded-retry.mjs -- retry an idempotent, already time-bounded tool call a fixed number of times.
//
// Why: on 2026-12-04 a single `rclone cat` against Cloudflare R2 stalled past its 120 s idle limit
// while an immediate retry returned identical bytes. A photo custody run makes ~140 rclone calls
// per provider, so one transient stall failed the whole run. Every rclone call the custody runner
// makes is idempotent (copyto of the same bytes, cat, lsf), so a bounded retry is safe. Each
// attempt keeps its own timeout; the worst case is attempts x per-call timeout, never unbounded.

export async function withBoundedRetries(call, { attempts = 2, isOk = (r) => !r?.error && r?.status === 0, onRetry } = {}) {
  const max = Number.isInteger(attempts) && attempts >= 1 ? Math.min(attempts, 5) : 1;
  let last;
  for (let attempt = 1; attempt <= max; attempt += 1) {
    last = await call(attempt);
    if (isOk(last)) return { ...last, attempts: attempt };
    if (attempt < max && typeof onRetry === 'function') onRetry(attempt, last);
  }
  return { ...last, attempts: max };
}
