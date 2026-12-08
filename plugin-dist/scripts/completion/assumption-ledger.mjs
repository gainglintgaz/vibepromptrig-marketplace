#!/usr/bin/env node
// The assumption ledger: what was checked, what is only assumed, and which plan steps depend on
// each line. The `assume` skill works from the Markdown alone; this is the optional mechanical
// check, and the receipt generator uses it to keep unverified lines on record.
// A line that looks like an entry but cannot be read is an error: nothing is silently dropped.
import { randomUUID } from 'node:crypto';
import { readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const DEFAULT_LEDGER = '.vibepromptrig/assumptions.md';

function parseAnswer(mark, id) {
  if (mark === null || mark === 'question' || mark === 'proceeding') return { answer: 'unanswered', correction: null };
  if (mark === 'yes') return { answer: 'confirmed', correction: null };
  if (mark === 'no') return { answer: 'denied', correction: null };
  const changed = /^changed:\s*(\S.*)$/.exec(mark);
  if (changed) return { answer: 'corrected', correction: changed[1] };
  throw new Error(`${id}: after "->" write question, proceeding, yes, no or changed: <what is true>`);
}

function parseLine(line) {
  const head = /^(A\d{1,4})\s{2,}(VERIFIED|ASSUMED)\s+(\S.*)$/.exec(line);
  if (!head) throw new Error(`cannot read the assumption line "${line.slice(0, 80)}": write "A1  ASSUMED  <text>   if wrong: HIGH or low   check: <how>"`);
  const [, id, status, rest] = head;
  const arrow = /\s{2,}->\s*(.*)$/.exec(rest);
  const [text, ...fields] = (arrow ? rest.slice(0, arrow.index) : rest).split(/\s{2,}(?=(?:evidence|if wrong|check):)/);
  if (/\s(?:evidence|if wrong|check):/i.test(text)) throw new Error(`${id}: put two or more spaces before evidence:, if wrong: and check:`);
  const found = {};
  for (const field of fields) {
    const [, label, value] = /^(evidence|if wrong|check):\s*(.*)$/.exec(field.trim());
    // Keeping either copy would be a guess, and the wrong one could turn a HIGH line low.
    if (label in found) throw new Error(`${id}: ${label}: appears twice`);
    if (/(?:^|\s)(?:evidence|if wrong|check):/i.test(value)) throw new Error(`${id}: write evidence:, if wrong: and check: once each, in lower case, with two or more spaces before each`);
    found[label] = value.trim();
  }
  if (status === 'VERIFIED' && !found.evidence) throw new Error(`${id}: a VERIFIED line needs evidence:`);
  let impact = 'high';
  if (found['if wrong'] !== undefined) {
    const level = /^(high|low)\b/i.exec(found['if wrong']);
    if (!level) throw new Error(`${id}: if wrong: starts with HIGH or low`);
    impact = level[1].toLowerCase();
  }
  return {
    id, status, text: text.trim(), impact,
    consequence: /\((.*)\)/.exec(found['if wrong'] || '')?.[1] || null,
    evidence: found.evidence || null,
    how_to_check: found.check || null,
    ...parseAnswer(arrow ? arrow[1].trim() : null, id),
  };
}

export function parseLedger(source) {
  const lines = [], steps = [];
  let task = null;
  for (const raw of String(source).split('\n')) {
    const line = raw.trim();
    const named = /^Task:\s*(.*)$/i.exec(line);
    // Anything that starts like an entry, in any case or behind list or table marks, must parse.
    const entry = /^(?:[-*+>|#`_]+\s*|\d+[.)]\s+)*([as])\d+\b/i.exec(line)?.[1].toUpperCase();
    if (named) {
      if (task !== null) throw new Error('the ledger has two Task: lines; start a fresh table for a new task');
      task = named[1].trim();
    } else if (entry === 'A') lines.push(parseLine(line));
    else if (entry === 'S') {
      const step = /^(S\d+)\s{2,}(\S.*?)\s{2,}needs:\s*(.+)$/.exec(line);
      if (!step) throw new Error(`cannot read the step line "${line.slice(0, 80)}": write "S1  <step>   needs: A1, S2" or "needs: -"`);
      steps.push({ id: step[1], text: step[2], needs: step[3].trim() === '-' ? [] : step[3].split(',').map((n) => n.trim()) });
    }
  }
  if (!lines.length) throw new Error('the ledger has no assumption lines');
  const ids = [...lines, ...steps].map((entry) => entry.id);
  const repeated = ids.find((id, i) => ids.indexOf(id) !== i);
  if (repeated) throw new Error(`${repeated} appears twice`);
  for (const step of steps) for (const need of step.needs) if (!ids.includes(need)) throw new Error(`${step.id} needs ${need}, which is not in the ledger`);
  return { lines, steps, task: task || null };
}

// A ledger belongs to a scope only when its Task: line is that scope's id or description.
export function taskMatches(task, ...scopes) {
  const plain = (text) => String(text).replace(/\s+/g, ' ').trim().toLowerCase();
  return task !== null && scopes.some((scope) => plain(scope) === plain(task));
}

// Steps that name one of these lines, plus the steps that build on those steps.
function dependents(steps, ids) {
  const hit = new Set(ids);
  for (let grew = true; grew;) {
    grew = false;
    for (const step of steps) if (!hit.has(step.id) && step.needs.some((n) => hit.has(n))) { hit.add(step.id); grew = true; }
  }
  return steps.filter((step) => hit.has(step.id)).map((step) => step.id);
}

const open = (line) => line.status === 'ASSUMED' && line.answer === 'unanswered';
const overturned = (line) => line.answer === 'denied' || line.answer === 'corrected';
// A high-impact line that no step names could affect any of them.
const unplaced = (steps, lines) => lines.some((l) => l.impact === 'high' && !steps.some((s) => s.needs.includes(l.id)));

export function gate({ lines, steps }) {
  const asking = lines.filter((l) => open(l) && l.impact === 'high');
  const replan = lines.filter(overturned).map((l) => l.id);
  const holding = [...asking, ...lines.filter(overturned)];
  const blockedSteps = unplaced(steps, holding) ? steps.map((s) => s.id) : dependents(steps, holding.map((l) => l.id));
  const question = asking.length ? [
    'Before I build, please check these. Each one would change the result if it is wrong.',
    ...asking.map((l) => `${l.id}  ${l.text}${l.consequence ? ` (if wrong: ${l.consequence})` : ''}`),
    `Reply in one message: "${asking[0].id} yes", "${asking[0].id} no", or "${asking[0].id}: <what is true>".`,
  ].join('\n') : null;
  return {
    blocked: asking.length > 0 || blockedSteps.length > 0 || (!steps.length && replan.length > 0),
    question,
    ask: asking.map((l) => l.id),
    proceeding: lines.filter((l) => open(l) && l.impact === 'low').map((l) => l.id),
    replan,
    blockedSteps,
    readySteps: steps.map((s) => s.id).filter((id) => !blockedSteps.includes(id)),
  };
}

function readReply(part) {
  const m = /^(A\d+)\b\s*(:?)\s*(.*)$/i.exec(part);
  if (!m) throw new Error(`could not read "${part.slice(0, 60)}": answer like "A2 yes", "A2 no" or "A2: <what is true>"`);
  const id = m[1].toUpperCase(), colon = m[2], rest = m[3].trim();
  if (/^yes[.!]?$/i.test(rest)) return [id, 'yes'];
  if (/^no[.!]?$/i.test(rest)) return [id, 'no'];
  if (/^yes\b/i.test(rest)) throw new Error(`${id}: "yes" takes nothing after it; to change the line write "${id}: <what is true>"`);
  const no = /^no(?:\s*[:,-]\s*|\s+)(\S.*)$/i.exec(rest);
  const correction = no ? no[1] : colon && rest;
  if (!correction) throw new Error(`${id}: could not read the answer; write "${id} yes", "${id} no" or "${id}: <what is true>"`);
  return [id, `changed: ${correction.replace(/\s+/g, ' ')}`];
}

// One reply may answer several lines. Either every part is applied or nothing is.
export function applyReply(source, reply) {
  const { lines, steps } = parseLedger(source);
  const parts = String(reply).split(/[\r\n;]+|,(?=\s*A\d+(?:\s*:|\s+(?:yes|no)\b))/i).map((p) => p.trim()).filter(Boolean);
  if (!parts.length) throw new Error('the reply is empty');
  const answers = new Map();
  for (const part of parts) {
    const [id, mark] = readReply(part);
    if (!lines.some((l) => l.id === id)) throw new Error(`${id} is not in the ledger`);
    if (answers.has(id)) throw new Error(`${id} is answered twice`);
    answers.set(id, mark);
  }
  const text = String(source).split('\n').map((raw) => {
    const id = /^\s*(A\d+)\s{2,}/.exec(raw)?.[1];
    if (!answers.has(id)) return raw;
    const eol = raw.endsWith('\r') ? '\r' : '';
    // Take the carriage return off first: "." does not match it, so the old answer would stay.
    return `${raw.slice(0, raw.length - eol.length).replace(/\s{2,}->.*$/, '').trimEnd()}   -> ${answers.get(id)}${eol}`;
  }).join('\n');
  const changed = [...answers].filter(([, mark]) => mark !== 'yes').map(([id]) => id);
  const after = parseLedger(text); // never hand back, or write, a ledger that cannot be read
  const replanSteps = unplaced(steps, after.lines.filter((l) => changed.includes(l.id))) ? steps.map((s) => s.id) : dependents(steps, changed);
  return { text, answered: [...answers.keys()], replanSteps };
}

// Everything that was never checked against evidence, whatever the owner answered.
export function unverified({ lines }) {
  return lines.filter((l) => l.status === 'ASSUMED' || overturned(l))
    .map(({ id, text, impact, answer, correction, how_to_check }) => ({ id, text, impact, answer, correction, how_to_check }));
}

// Write beside the ledger, then rename over it, so a failed write leaves the old one whole.
function replaceFile(file, text) {
  const target = realpathSync(file);
  const temp = `${target}.${process.pid}.${randomUUID()}.tmp`;
  try {
    writeFileSync(temp, text, { encoding: 'utf8', flag: 'wx', mode: statSync(target).mode });
    renameSync(temp, target);
  } finally { rmSync(temp, { force: true }); }
}

function main([command, file, reply]) {
  if (!['gate', 'reply'].includes(command) || !file || (command === 'reply') !== (reply !== undefined)) throw new Error('usage: assumption-ledger.mjs gate <ledger> | reply <ledger> "A2 no: use Neon Auth"');
  const source = readFileSync(file, 'utf8');
  if (command === 'reply') {
    const result = applyReply(source, reply);
    replaceFile(file, result.text);
    console.log(`Recorded: ${result.answered.join(', ')}. Re-plan: ${result.replanSteps.join(', ') || 'no steps'}.`);
    return;
  }
  const result = gate(parseLedger(source));
  if (result.question) console.log(result.question);
  if (result.replan.length) console.log(`Re-plan for ${result.replan.join(', ')}, then rewrite those lines.`);
  console.log(`Proceeding on: ${result.proceeding.join(', ') || 'none'}`);
  console.log(`Held steps: ${result.blockedSteps.join(', ') || 'none'}; ready steps: ${result.readySteps.join(', ') || 'none'}`);
  process.exitCode = result.blocked ? 1 : 0;
}

// Resolved paths on both sides: a symlinked launch path must not exit 0 without checking.
const isMain = () => { try { return realpathSync(resolve(process.argv[1])) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } };
if (process.argv[1] && isMain()) {
  try { main(process.argv.slice(2)); }
  catch (error) { console.error(`ERROR: ${error instanceof Error ? error.message : String(error)}`); process.exitCode = 2; }
}
