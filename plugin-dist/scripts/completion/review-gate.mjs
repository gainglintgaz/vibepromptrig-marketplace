#!/usr/bin/env node
// Second-model review gate. W2 and W3 work needs a verdict from a different model, or an explicit
// owner waiver, before its completion manifest is accepted. When the two models disagree, this
// drafts a Decision Card for PENDING_APPROVALS.md. The `second-look` skill describes the same
// records in plain words. Nothing here calls a model or runs a command.
// Both records are operator-recorded: they cannot prove who the reviewer or the owner was.
// This folder is copied into projects on its own, so it imports only from itself.
// Justified: no MCP server or skill gates this repository's own completion manifest.
import { readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const RISK_CLASSES = ['W0', 'W1', 'W2', 'W3'];
const NEEDS_SECOND_MODEL = new Set(['W2', 'W3']);

export const GATE_MESSAGES = {
  SECOND_REVIEW_MISSING: 'W2 and W3 work needs a second-model verdict or an owner waiver before it is done.',
  SECOND_REVIEW_HELD: 'The second model held this change; repair it, or record an owner waiver after the owner decides.',
  SAME_MODEL: 'The reviewer must be a different model from the one that did the work.',
  REVIEW_STALE: 'The verdict is for another scope or commit; review this one.',
  REVIEW_RECORD_INVALID: 'The second-model verdict record cannot be read.',
  WAIVER_INVALID: 'The owner waiver must name this scope and commit, quote the owner waiving it, and say where.',
};

const filled = (v) => typeof v === 'string' && v.trim().length > 0 && v.length <= 4096;
const when = (v) => typeof v === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(v) && Number.isFinite(Date.parse(v));
function shaped(v, required, optional = []) {
  return !!v && typeof v === 'object' && !Array.isArray(v) && required.every((k) => Object.hasOwn(v, k))
    && Object.keys(v).every((k) => required.includes(k) || optional.includes(k));
}
// "Model Alpha" and "model-alpha" are the same model.
const plainName = (v) => String(v).toLowerCase().replace(/[^a-z0-9]/g, '');
const COMPARISON = ['author_hypothesis', 'reviewer_hypothesis', 'reproduce'];

const validVerdict = (r) => shaped(r, ['kind', 'scope_id', 'reviewed_commit_sha', 'author_model', 'reviewer_model', 'verdict', 'reviewed_at'], COMPARISON)
  && r.kind === 'second-model-review' && ['pass', 'hold'].includes(r.verdict) && when(r.reviewed_at)
  && [r.scope_id, r.reviewed_commit_sha, r.author_model, r.reviewer_model].every(filled)
  && plainName(r.author_model) && plainName(r.reviewer_model)
  && COMPARISON.every((k) => (r.verdict === 'hold' || Object.hasOwn(r, k) ? filled(r[k]) : true));

// A waiver must be affirmative: "I do not waive it" or "waiver declined" mentions a waiver but refuses
// one, so any negation or refusal word makes the statement unusable as a waiver.
const REFUSAL = /\b(?:not|no|never|nor|cannot|cant|dont|wont|isnt|refus\w*|declin\w*|reject\w*|withdr[ae]w\w*|revok\w*|without)\b|n['’]t\b/i;
const affirmativeWaiver = (v) => /\bwaiv/i.test(v) && !REFUSAL.test(v);

const validWaiver = (w) => shaped(w, ['kind', 'scope_id', 'waived_commit_sha', 'owner_statement', 'source', 'recorded_at'])
  && w.kind === 'owner-waiver' && when(w.recorded_at)
  && [w.scope_id, w.waived_commit_sha, w.owner_statement, w.source].every(filled)
  && affirmativeWaiver(w.owner_statement);

/** May work of this risk class be recorded as done? Leave `verdict` or `waiver` undefined when there is none. */
export function reviewGate({ riskClass, sha, scope, workAuthor, verdict, waiver }) {
  const no = (reason) => ({ ok: false, reason });
  // A bad record is reported, never skipped over in favour of the other one.
  const waived = waiver !== undefined;
  if (waived && !(validWaiver(waiver) && waiver.waived_commit_sha === sha && waiver.scope_id === scope)) return no('WAIVER_INVALID');
  if (verdict !== undefined) {
    if (!validVerdict(verdict)) return no('REVIEW_RECORD_INVALID');
    if (verdict.reviewed_commit_sha !== sha || verdict.scope_id !== scope) return no('REVIEW_STALE');
  }
  if (waived) return { ok: true, reason: 'WAIVED' };
  if (verdict === undefined) return NEEDS_SECOND_MODEL.has(riskClass) ? no('SECOND_REVIEW_MISSING') : { ok: true, reason: 'NOT_REQUIRED' };
  const reviewer = plainName(verdict.reviewer_model);
  if (reviewer === plainName(verdict.author_model) || reviewer === plainName(workAuthor ?? '')) return no('SAME_MODEL');
  return verdict.verdict === 'pass' ? { ok: true, reason: 'REVIEWED' } : no('SECOND_REVIEW_HELD');
}

// Model text goes into a file other tools parse, so it stays on one line: it cannot start a heading,
// a field or a status line of its own.
const oneLine = (v) => String(v).replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029\s]+/g, ' ').trim().slice(0, 400);
const topicOf = (record) => `review-disagreement-${oneLine(record.scope_id)}-${oneLine(record.reviewed_commit_sha).slice(0, 12)}`;

/** A Decision Card, in the PENDING_APPROVALS.md format, comparing the two readings. */
export function draftDisagreementCard({ id, date, record }) {
  if (!validVerdict(record) || record.verdict !== 'hold') throw new Error('a card is drafted only when the two models disagree (a readable "hold" verdict)');
  if (/[\r\n\u2028\u2029]/.test(record.reproduce.trim())) throw new Error('reproduce must be one command on one line');
  const command = record.reproduce.trim();
  const fence = command.includes('`') ? '``' : '`';
  return [
    `## ${date} -- [${id}] Two models disagree on ${oneLine(record.scope_id)}: whose reading is right? (HIGH)`,
    '',
    '**Status:** PENDING',
    `- Due: ${date}`,
    '- Reversible: no',
    '- Impact: high',
    '- Touches: none',
    `- Topic: ${topicOf(record)}`,
    `- a) the reviewer is right (${oneLine(record.reviewer_model)}): ${oneLine(record.reviewer_hypothesis)} -- repair before the work is done`,
    `- b) the author is right (${oneLine(record.author_model)}): ${oneLine(record.author_hypothesis)} -- record an owner waiver, then finish`,
    `- Reproduce: ${fence}${command}${fence}`,
    '- Norm: independent review before delivery; a disagreement is settled by a check anyone can repeat, not by which side argues better.',
    '- AI-native: each model states one testable reading; you run one command and choose.',
    '- Recommendation: a) because a hold stands until the check shows it is wrong.',
    '- Default if no answer by the due date: none',
    '',
  ].join('\n');
}

const readOr = (file, fallback) => {
  try { return readFileSync(file, 'utf8'); } catch (error) { if (error.code === 'ENOENT') return fallback; throw error; }
};
const localDate = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// Card ids are never reused, so look everywhere the `decide` skill keeps them.
function cardFor(root, record) {
  const files = ['PENDING_APPROVALS.md', 'PENDING_APPROVALS_ARCHIVE.md', 'DECISIONS.md', '.vibepromptrig/preferences.md'].map((f) => readOr(join(root, f), ''));
  const used = files.flatMap((t) => [...t.matchAll(/(?:\[|\*\*|from )D(\d+)(?=[\]:)])/g)].map((m) => Number(m[1])));
  const topic = `Topic: ${topicOf(record)}`;
  const known = files.some((t) => t.split(/\r?\n/).some((line) => line.replace(/^[\s>*-]+/, '') === topic));
  return { known, card: draftDisagreementCard({ id: `D${Math.max(0, ...used) + 1}`, date: localDate(), record }) };
}

// Same lock file as `forge decide apply`, so the two never rewrite the queue at once.
function appendCard(root, record) {
  const queue = join(root, 'PENDING_APPROVALS.md'), lock = `${queue}.lock`, temp = `${queue}.${process.pid}.tmp`;
  try { writeFileSync(lock, `${process.pid}\n`, { flag: 'wx' }); } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    throw new Error(`another write holds ${lock}; try again, or delete that file if no other run is active`);
  }
  try {
    const { known, card } = cardFor(root, record);
    if (known) return null;
    const before = readOr(queue, '# PENDING APPROVALS\n');
    const eol = before.includes('\r\n') ? '\r\n' : '\n';
    const gap = before.endsWith(`${eol}${eol}`) ? '' : before.endsWith('\n') ? eol : `${eol}${eol}`;
    writeFileSync(temp, `${before}${gap}${card.split('\n').join(eol)}`, 'utf8');
    renameSync(temp, queue);
    return card;
  } finally { rmSync(temp, { force: true }); rmSync(lock, { force: true }); }
}

const USAGE = 'usage: review-gate.mjs card <verdict.json> [--write] [--root <repository>]';
function main([command, file, ...rest]) {
  const at = rest.indexOf('--root');
  const root = resolve(at >= 0 ? rest[at + 1] ?? '' : process.cwd());
  const write = rest.includes('--write');
  const extra = rest.filter((v, i) => v !== '--write' && (at < 0 || (i !== at && i !== at + 1)));
  if (command !== 'card' || !file || extra.length || (at >= 0 && !rest[at + 1])) { console.error(USAGE); return 2; }
  let record;
  try { record = JSON.parse(readFileSync(resolve(root, file), 'utf8')); } catch { console.error(`ERROR: cannot read the verdict record ${file}`); return 2; }
  const { known, card } = cardFor(root, record);
  if (known) console.log('A card for this scope and commit is already in the queue or the decision log.');
  else if (!write) console.log(`${card}\nDraft only. Add --write to put it in PENDING_APPROVALS.md.`);
  else console.log(appendCard(root, record) ? `Added to PENDING_APPROVALS.md:\n\n${card}` : 'A card for this scope and commit is already in the queue.');
  return 0;
}

// Resolved paths on both sides: a symlinked launch path must not exit 0 without doing anything.
const isMain = () => { try { return realpathSync(resolve(process.argv[1])) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } };
if (process.argv[1] && isMain()) {
  try { process.exitCode = main(process.argv.slice(2)); }
  catch (error) { console.error(`ERROR: ${error instanceof Error ? error.message : String(error)}`); process.exitCode = 1; }
}
