// redact.mjs -- the one place that knows what a secret looks like, and the one place that scrubs text
// before it leaves for an agent. relay.mjs refuses a message that matches (hasSecret); the dead-ends
// cache removes the match before it writes or shows (redactSecrets); the MCP server replaces a whole
// value that matches and also hides email addresses, machine paths and URL passwords (redactText).
// state-lib's containsSecret uses STATE_SECRET_PATTERNS from here and hasSecret checks both lists, so the
// write paths and this file agree on every shape before any text is cut. It imports no project module,
// so a hook that loads it starts no other code. Best effort, not a confidentiality guarantee.

import { homedir } from 'node:os';

export const SECRET_PATTERNS = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/, /\bsk-[A-Za-z0-9_-]{20,}/, /\bxai-[A-Za-z0-9]{20,}/, /\bgh[pousr]_[A-Za-z0-9]{30,}/, /\bgithub_pat_[A-Za-z0-9_]{20,}/,
  /\bAKIA[0-9A-Z]{16}\b/, /\bAIza[0-9A-Za-z_-]{30,}/, /\beyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{10,}/,
  /(?:password|passwd|secret|api[_-]?key|access[_-]?token)\s*[:=]\s*\\?['"]?[A-Za-z0-9+/_-]{12,}/i,
  // Environment-style names such as AWS_SECRET_ACCESS_KEY=..., STRIPE_API_KEY="...", DB_PASSWORD: ...
  /\b[A-Z0-9_]*(?:SECRET|PASSWORD|PASSWD|TOKEN|API_KEY|ACCESS_KEY|PRIVATE_KEY)[A-Z0-9_]*\s*[:=]\s*\\?['"]?[A-Za-z0-9+/_=.-]{16,}/,
];

// The shapes STATE.json and the decision queue refuse (state-lib containsSecret).
export const STATE_SECRET_PATTERNS = [
  /sbp_[A-Za-z0-9]{20,}/, /sk-ant-[A-Za-z0-9_-]{10,}/, /sk-proj-[A-Za-z0-9_-]{10,}/, /\bsk-[A-Za-z0-9]{32,}/,
  /AKIA[A-Z0-9]{16}/, /eyJhbGciOiJ[A-Za-z0-9_-]{10,}/, /gh[pousr]_[A-Za-z0-9]{30,}/, /xox[baprs]-[A-Za-z0-9-]{10,}/,
  /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}/, /\bwhsec_[A-Za-z0-9]{16,}/, /\bsb_secret_[A-Za-z0-9_-]{16,}/, /\bnpg_[A-Za-z0-9]{8,}/,
];

export const hasSecret = (value) => {
  const text = typeof value === 'string' ? value : JSON.stringify(value ?? '');
  return STATE_SECRET_PATTERNS.some((p) => p.test(text)) || SECRET_PATTERNS.some((p) => p.test(text));
};

// A machine path: a drive letter, a UNC share, an absolute POSIX path or a home-relative one.
export const ABS_PATH = /(?:(?<![A-Za-z0-9])[A-Za-z]:[\\/](?![\\/])[^\s"'`)]*|\\\\[^\s"'`)]+|(?<![\w:/.-])\/[\w.-]+(?:\/[\w.-]*)+[^\s"'`)]*|(?<![\w:/.-])\/(?:home|Users|root|var|etc|tmp|opt|mnt|private|Volumes)\b[^\s"'`)]*|(?<![\w:/.-])~[\\/][^\s"'`)]*)/g;

const MARK = '[REDACTED]';
// Removing needs to reach further than detecting: the whole key block, and the tail of a value that
// holds punctuation the detector stops at.
const REMOVE = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g, MARK],
  [/\b([a-z][a-z0-9+.-]*:\/\/)[^\s/@]+:[^\s/]+@/gi, `$1${MARK}@`],
  [/\bBearer\s+[A-Za-z0-9._~+/=-]{20,}/gi, MARK],
  [/\b(?:sbp_|sb_secret_|xox[baprs]-|(?:sk|rk)_(?:live|test)_)[A-Za-z0-9_-]{10,}/g, MARK],
  // Short assignments the detector lets through (password=abc123), and the same in JSON.
  [/((?:password|passwd|pwd|secret|token|api[_-]?key)=)(?!\[REDACTED\])[^\s'",;&]{4,}/gi, `$1${MARK}`],
  [/((?:password|passwd|pwd|secret|token|api[_-]?key)["']\s*:\s*["'])[^"']+/gi, `$1${MARK}`],
  ...SECRET_PATTERNS.map((p) => [new RegExp(`${p.source}[^\\s'",;]*`, `${p.flags}g`), MARK]),
];

export const redactSecrets = (value) => REMOVE.reduce((text, [pattern, by]) => text.replace(pattern, by), String(value ?? ''));

// ---------------------------------------------------------------------------- whole-value scrub (MCP)
export const REMOVED = '[removed: secret-shaped text]';
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
const URL_USERINFO = /\b([a-z][a-z0-9+.-]*:\/\/)[^\s/@"']+@/gi;
// A JSON parser quotes the file it could not read, in pieces too short for any detector: drop the quote.
const PARSER_QUOTE = [/not valid JSON\s*[:(][\s\S]*/, /Unexpected (?:token|non-whitespace|end)[\s\S]*?JSON[\s\S]*/];

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// A known folder is matched whole, so a space inside it cannot leave its tail behind.
function folderPattern(folder) {
  const parts = String(folder).split(/[\\/]+/).filter(Boolean).map(escape);
  const lead = /^[\\/]/.test(folder) ? '(?<![\\w.-])[\\\\/]+' : '';
  return parts.length ? new RegExp(`${lead}${parts.join('[\\\\/]+')}[^\\s"'\`)]*`, 'gi') : null;
}

export function redactText(value, { folders = [] } = {}) {
  let text = String(value);
  if (hasSecret(text)) return REMOVED;
  text = text.replace(PARSER_QUOTE[0], 'not valid JSON').replace(PARSER_QUOTE[1], 'not valid JSON');
  text = text.replace(URL_USERINFO, '$1***@');
  for (const folder of [...folders, homedir()]) {
    const pattern = folder && folderPattern(folder);
    if (pattern) text = text.replace(pattern, '[path]');
  }
  return text.replace(ABS_PATH, '[path]').replace(EMAIL, '[email]');
}

/** A copy of any JSON value with every string, including object keys, scrubbed. */
export function redact(value, options) {
  if (typeof value === 'string') return redactText(value, options);
  if (Array.isArray(value)) return value.map((item) => redact(item, options));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [redactText(k, options), redact(v, options)]));
  return value;
}
