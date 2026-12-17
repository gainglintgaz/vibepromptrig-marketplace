#!/usr/bin/env node
// lesson-replay.mjs -- replay mechanical lesson checks against their own examples. A check must
// still catch every recorded mistake and leave every clean example alone. Checks are text matching
// only: this file reads JSON and nothing else, so replay needs no model and no network, and a card
// cannot make CI run anything.
//
// Card (one JSON file each; a stand-in until the lesson cards of slice S8 define their format --
// adapting means mapping a card to these five fields):
//   { "id": "L1", "lesson": "<one sentence>",
//     "check": { "forbid": "<regex>" } or { "require": "<regex>" }, plus optional "when" and "flags",
//     "mistake_examples": ["<text that must be flagged>"], "clean_examples": ["<text that must not>"] }
//
// Usage: node scripts/lib/lesson-replay.mjs <folder of cards>   exit 0 pass, 1 fail, 2 cannot run

import { readdirSync, readFileSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const filled = (v) => typeof v === 'string' && v.trim().length > 0;
const examples = (v) => Array.isArray(v) && v.length > 0 && v.every(filled);

/** Turn a card's check into "does this text show the mistake?". Throws when the check is unusable. */
export function compileCheck(check) {
  if (!check || typeof check !== 'object' || Object.keys(check).some((k) => !['forbid', 'require', 'when', 'flags'].includes(k))) throw new Error('check takes forbid or require, plus optional when and flags');
  if (filled(check.forbid) === filled(check.require)) throw new Error('check needs exactly one of forbid or require');
  const flags = check.flags ?? '';
  // g and y make a pattern remember its last match, so the same text could pass then fail.
  if (!/^[imsu]*$/.test(flags)) throw new Error('flags may only be i, m, s or u');
  const compile = (source) => (source === undefined ? null : new RegExp(source, flags));
  const forbid = compile(check.forbid), require = compile(check.require), when = compile(check.when);
  return (text) => (when === null || when.test(text)) && (forbid ? forbid.test(text) : !require.test(text));
}

function replayCard(card, label) {
  if (!card || !filled(card.id) || !filled(card.lesson)) return [`${label}: a card needs id and lesson`];
  if (!examples(card.mistake_examples) || !examples(card.clean_examples)) return [`${card.id}: needs at least one mistake example and one clean example`];
  let flags;
  try { flags = compileCheck(card.check); } catch (error) { return [`${card.id}: ${error.message}`]; }
  return [
    ...card.mistake_examples.flatMap((text, i) => (flags(text) ? [] : [`${card.id}: missed mistake example ${i + 1}`])),
    ...card.clean_examples.flatMap((text, i) => (flags(text) ? [`${card.id}: flagged clean example ${i + 1}`] : [])),
  ];
}

export function replayCards(cards) {
  const failures = [], seen = new Set();
  let passed = 0;
  cards.forEach((card, i) => {
    const problems = replayCard(card, card?.file ?? `card ${i + 1}`);
    if (filled(card?.id) && seen.has(card.id)) problems.push(`${card.id}: id used twice`);
    seen.add(card?.id);
    if (problems.length) failures.push(...problems); else passed += 1;
  });
  // A run with nothing to replay would look green while checking nothing.
  if (!cards.length) failures.push('no lesson cards found');
  return { ok: failures.length === 0, total: cards.length, passed, failures };
}

export function replayDirectory(dir) {
  const cards = readdirSync(dir).filter((name) => name.endsWith('.json')).sort().map((name) => {
    try { return { ...JSON.parse(readFileSync(join(dir, name), 'utf8')), file: name }; } catch { return { file: name }; }
  });
  return replayCards(cards);
}

// Resolved paths on both sides: a symlinked launch path must not exit 0 without checking.
const isMain = () => { try { return realpathSync(resolve(process.argv[1])) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } };
if (process.argv[1] && isMain()) {
  try {
    if (process.argv.length !== 3) throw new Error('usage: lesson-replay.mjs <folder of cards>');
    const result = replayDirectory(process.argv[2]);
    for (const failure of result.failures) console.log(`FAIL ${failure}`);
    console.log(`Lesson checks: ${result.passed}/${result.total} passed`);
    process.exitCode = result.ok ? 0 : 1;
  } catch (error) {
    console.error(`ERROR: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 2;
  }
}
