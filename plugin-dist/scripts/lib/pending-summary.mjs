#!/usr/bin/env node
// pending-summary.mjs -- parse PENDING_APPROVALS.md into a triage summary + classify entries
// open vs resolved. Shared source of truth for the /dashboard + daily-status queue-summary line
// and the archive-resolved-approvals tool (audit 2026-07-08 item 3.4).
//
// Entry model: each top-level "## <YYYY-MM-DD> -- [TAG] <desc> (<PRIORITY> ...)" heading starts a
// block that runs until the next "## " heading. Meta sections (Triage log / Synthesizer Proposals /
// Recently Resolved / Archive) and any non-dated "## " heading are NOT approval entries.
//
// Open vs resolved is a HEURISTIC over the block's **Status:** line (or an inline "> RESOLVED/CLOSED"):
// resolved ONLY when a closed word is present and no open word is -- otherwise OPEN. Bias is toward
// over-surfacing (an approval wrongly hidden is worse than one wrongly shown), per the file's own
// "surface, do not decide" ethos.

import { resolve } from 'node:path';
import { readFileSync, existsSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import process from 'node:process';

const CLOSED_WORD = /\b(RESOLVED|CLOSED|APPROVED|DROPPED|DONE|SHIPPED|REJECTED|WON'?T\s*FIX)\b/i;
const OPEN_WORD = /\b(PENDING|NEEDS?\s+(?:[A-Z][A-Za-z]+\s+)?DECISION|AWAITING|OPEN|IN\s+PROGRESS|TODO)\b/i;
const PRIORITY = /\b(URGENT|HIGH|MEDIUM|LOW)\b/;
const PRIORITY_RANK = { URGENT: 3, HIGH: 2, MEDIUM: 1, LOW: 0 };
const META_HEADING = /^(Triage log|Synthesizer Proposals|Recently Resolved|Archive|Legend|How to use)/i;

/** Split the file into top-level "## " blocks, keeping each block's raw text verbatim. */
export function parseBlocks(text) {
  const lines = text.split(/\r?\n/);
  const preamble = [];
  const blocks = [];
  let cur = null;
  for (const ln of lines) {
    if (/^##\s+/.test(ln) && !/^###/.test(ln)) {
      if (cur) blocks.push(cur);
      cur = { heading: ln.replace(/^##\s+/, ''), raw: [ln] };
    } else if (cur) {
      cur.raw.push(ln);
    } else {
      preamble.push(ln);
    }
  }
  if (cur) blocks.push(cur);
  return { preamble, blocks };
}

/** Classify one block. Returns null for non-approval (meta / undated) headings. */
export function classifyBlock(block, nowMs) {
  const heading = block.heading;
  if (META_HEADING.test(heading)) return null;
  const dateM = /(\d{4})-(\d{2})-(\d{2})/.exec(heading);
  if (!dateM) return null; // approval entries are dated; undated "## " sections are not the queue

  // First status signal in DOCUMENT ORDER wins: resolved entries carry their resolution note
  // (**Status:** RESOLVED, or an inline "> RESOLVED/CLOSED/APPROVED") at the TOP of the block; a
  // stale "**Status:** PENDING" further down (a sub-note) must not override an earlier resolution.
  let signal = null;
  for (const ln of block.raw) {
    const st = /\*\*Status:\*\*\s*(.+)/i.exec(ln);
    if (st) { signal = st[1]; break; }
    if (/^>\s*(?:RESOLVED|CLOSED|APPROVED)\b/i.test(ln)) { signal = ln; break; }
  }
  let open;
  if (signal) {
    const closed = CLOSED_WORD.test(signal);
    const stillOpen = OPEN_WORD.test(signal);
    open = stillOpen || !closed; // resolved only when closed AND no open marker
  } else {
    open = true; // dated entry, no explicit status -> surface it
  }

  const pri = (PRIORITY.exec(heading) || PRIORITY.exec(block.raw.join('\n')) || [, 'LOW'])[1].toUpperCase();
  const tagM = /\[([A-Z0-9][A-Z0-9._-]*)\]/.exec(heading);
  const tag = tagM ? tagM[1] : heading.slice(0, 32).trim();
  const dateMs = Date.UTC(+dateM[1], +dateM[2] - 1, +dateM[3]);
  const ageDays = Math.max(0, Math.floor(((nowMs ?? Date.now()) - dateMs) / 86400000));
  return { open, pri, priRank: PRIORITY_RANK[pri] ?? 0, tag, ageDays, dateMs, heading };
}

/** Full summary object for PENDING_APPROVALS.md at `path`. */
export function summarizePending(path, nowMs) {
  const empty = { exists: false, open: 0, oldestDays: null, high: 0, urgent: 0, top: null, openItems: [] };
  if (!existsSync(path)) return empty;
  const now = nowMs ?? Date.now();
  const { blocks } = parseBlocks(readFileSync(path, 'utf8'));
  const openItems = [];
  for (const b of blocks) {
    const c = classifyBlock(b, now);
    if (c && c.open) openItems.push(c);
  }
  const high = openItems.filter((i) => i.pri === 'HIGH').length;
  const urgent = openItems.filter((i) => i.pri === 'URGENT').length;
  const oldestDays = openItems.reduce((m, i) => (i.ageDays > m ? i.ageDays : m), 0);
  // top = highest priority, oldest as tiebreak
  const top = openItems.slice().sort((a, b) => b.priRank - a.priRank || b.ageDays - a.ageDays)[0] || null;
  return { exists: true, open: openItems.length, oldestDays: openItems.length ? oldestDays : null, high, urgent, top, openItems };
}

/** One-line summary string for a status surface. */
export function summaryLine(path, nowMs) {
  const s = summarizePending(path, nowMs);
  if (!s.exists) return 'Approvals: (PENDING_APPROVALS.md not found)';
  if (s.open === 0) return 'Approvals: 0 open';
  const bits = [`${s.open} open`, `oldest ${s.oldestDays}d`];
  if (s.urgent) bits.push(`${s.urgent} URGENT`);
  if (s.high) bits.push(`${s.high} HIGH`);
  if (s.top) bits.push(`top: ${s.top.tag} (${s.top.ageDays}d, ${s.top.pri})`);
  return `Approvals: ${bits.join(' | ')}`;
}

// ---- Decision cards ----
// A decision card is an ordinary queue entry tagged [D<n>] that also lists options, so every reader
// of this file keeps counting it. The format is documented in the `decide` skill.

const CARD_TAG = /\[(D\d+)\]\s*(.*)$/;
const OPTION_LINE = /^\s*(?:[-*]\s+)?(?:\*\*)?([a-h])\)(?:\*\*)?\s+(.+?)\s*$/;
const FIELD_LINE = /^\s*(?:[-*]\s+)?(?:\*\*)?(Due|Reversible|Impact|Touches|Topic|Norm|AI-native|Recommendation|Default[^:*]*):(?:\*\*)?\s*(.*?)\s*$/i;
// Lazy consensus never covers these. The wording check backs up the card's own "Touches:" line, so a
// mislabelled card still gets asked. It over-matches on purpose: the cost of a false hit is one question.
const PROTECTED = {
  // any currency sign, currency code or word, and recurring-price wording ("40 USD", "/month")
  money: /\p{Sc}|\b(money|pay|pays|paid|paying|payments?|spend\w*|billing|billed|price[ds]?|pricing|costs?|purchas\w*|buy\w*|subscri\w*|invoices?|refunds?|charges?|budgets?|dollars?|euros?|cents?|usd|eur|gbp|chf|jpy|cny|cad|aud|nzd|inr|monthly|yearly|annually)\b|\bper (?:month|year|seat)\b|\/(?:mo|month|yr|year|seat)\b/iu,
  production: /\b(production|prod|deploy\w*|go[- ]live)\b/i,
  deletion: /\b(delet\w*|remov\w*|drop(?:s|ped|ping)?|purg\w*|wip(?:e|es|ed|ing)|destroy\w*|truncat\w*|eras\w*)\b/i,
  publishing: /\b(publish\w*|releas\w*|public(?:ly)?|announc\w*|send\w*)\b/i,
  security: /\b(secur\w*|secrets?|credentials?|passwords?|tokens?|api[- ]?keys?|auth(?:n|z|entication|ori[sz]\w*)?|permissions?|encrypt\w*|rls)\b/i,
};

const isRealDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s);

/** Split a block into the card itself and anything after it that is not part of the card. */
export function splitCard(raw) {
  const cut = raw.findIndex((l, i) => i > 0 && /^(---\s*$|#\s|<!--)/.test(l));
  return cut === -1 ? { body: raw, rest: [] } : { body: raw.slice(0, cut), rest: raw.slice(cut) };
}

/** Parse one queue block into a decision card, or null when it is not one. */
export function parseCard(block) {
  const tag = CARD_TAG.exec(block.heading);
  const status = classifyBlock(block);
  if (!tag || !status) return null;
  const options = [];
  const fields = {};
  const problems = [];
  const loose = []; // wrapped or free text: still checked for protected wording
  for (const line of splitCard(block.raw).body.slice(1)) {
    const f = FIELD_LINE.exec(line);
    if (f) {
      const key = f[1].toLowerCase().startsWith('default') ? 'default' : f[1].toLowerCase();
      if (key in fields) problems.push(`two "${f[1]}" lines`);
      fields[key] = f[2];
      continue;
    }
    const o = OPTION_LINE.exec(line);
    if (o) {
      if (options.some((x) => x.letter === o[1])) problems.push(`two options "${o[1]})"`);
      options.push({ letter: o[1], text: o[2] });
    } else if (!/\*\*Status:\*\*/i.test(line)) {
      loose.push(line);
    }
  }
  if (!options.length) return null;
  // Only the heading states a card's priority; the queue summary's LOW fallback is not a statement.
  const priority = /\((URGENT|HIGH|MEDIUM|LOW)\b[^()]*\)\s*$/.exec(tag[2])?.[1] ?? null;
  if (!priority) problems.push('no priority in the heading');
  const has = (letter) => options.some((o) => o.letter === letter);
  const letterOf = (v) => (/^([a-h])(?:\)|\b)/i.exec(v || '') || [])[1]?.toLowerCase() ?? null;
  const recLetter = letterOf(fields.recommendation);
  if (options.length < 2) problems.push('fewer than two options');
  if (!fields.norm) problems.push('no "Norm:" line');
  if (!fields['ai-native']) problems.push('no "AI-native:" line');
  if (!recLetter || !has(recLetter)) problems.push('no "Recommendation:" naming one of the options');
  const reversible = /^yes\b/i.test(fields.reversible || '') ? true : /^no\b/i.test(fields.reversible || '') ? false : null;
  const defaultLetter = letterOf(fields.default);
  return {
    id: tag[1],
    question: tag[2].replace(/\s*\((?:URGENT|HIGH|MEDIUM|LOW)\b[^()]*\)\s*$/, '').trim(),
    open: status.open,
    priority,
    opened: new Date(status.dateMs).toISOString().slice(0, 10),
    due: fields.due || null,
    reversible,
    impact: (fields.impact || '').toLowerCase() || null,
    touches: (fields.touches || '').toLowerCase() || null,
    topic: fields.topic || null,
    options,
    norm: fields.norm || null,
    aiNative: fields['ai-native'] || null,
    recommendation: recLetter && has(recLetter) ? { letter: recLetter, text: fields.recommendation } : null,
    defaultLetter: defaultLetter && has(defaultLetter) ? defaultLetter : null,
    problems,
    loose,
    block,
  };
}

/** All decision cards (open and closed) in a queue file's text. */
export function listCards(text) {
  return parseBlocks(text).blocks.map(parseCard).filter(Boolean);
}

/** Why a card must always be asked: money, production, deletion, publishing or security. */
export function protectedReasons(card) {
  const reasons = [];
  if (card.touches === null) reasons.push('no "Touches:" line');
  else if (card.touches !== 'none') reasons.push(`touches ${card.touches}`);
  const words = [card.question, card.topic || '', ...card.options.map((o) => o.text), ...card.loose].join(' ');
  for (const [name, re] of Object.entries(PROTECTED)) if (re.test(words)) reasons.push(`mentions ${name}`);
  return reasons;
}

/** Why the card's default may not be applied on `today` (YYYY-MM-DD). Empty means it may. Fails closed. */
export function defaultBlockers(card, today) {
  const reasons = protectedReasons(card);
  if (card.problems.length) reasons.push('incomplete card');
  if (card.reversible !== true) reasons.push('not marked reversible');
  if (card.impact !== 'low') reasons.push('impact is not low');
  if (card.priority !== 'LOW' && card.priority !== 'MEDIUM') reasons.push(`priority ${card.priority ?? 'not stated'}`);
  if (!card.defaultLetter) reasons.push('no default option');
  if (!card.due || !isRealDate(card.due)) reasons.push('no readable due date');
  else if (!(today > card.due)) reasons.push(`not past the due date ${card.due}`);
  return reasons;
}

// Compare real paths: a launch through a symlinked or junctioned folder must still run the CLI.
function isMainModule() {
  try { return !!process.argv[1] && realpathSync(resolve(process.argv[1])) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
}

// ---- CLI: `node scripts/lib/pending-summary.mjs [path]` prints the one-line summary ----
if (isMainModule()) {
  const path = process.argv[2] || new URL('../../PENDING_APPROVALS.md', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
  process.stdout.write(summaryLine(path) + '\n');
}
