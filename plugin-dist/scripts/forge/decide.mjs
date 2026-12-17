#!/usr/bin/env node
// decide.mjs -- `forge decide`: the decision queue. Cards live in PENDING_APPROVALS.md (parsed by
// scripts/lib/pending-summary.mjs), answers move to DECISIONS.md with a date, and standing
// preferences live in .vibepromptrig/preferences.md. The `decide` skill describes the same steps
// for tools that cannot run scripts. Dependency-free. Exit 0 ok, 1 refused or failed, 2 usage.

import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import process from 'node:process';
import { parseBlocks, classifyBlock, parseCard, listCards, splitCard, protectedReasons, defaultBlockers } from '../lib/pending-summary.mjs';
import { containsSecret, isRealDate } from './state-lib.mjs';
import { hasSecret } from './relay.mjs';

const USAGE = `usage: forge decide list [--json] [--root <project>]
       forge decide apply "D7a" ["D8: your own answer"] [--root <project>]
       forge decide apply --auto    apply standing preferences and defaults that are due
Add "always" to an answer to make it a standing preference.`;

class Refused extends Error {
  constructor(message, code = 'REFUSED') { super(message); this.code = code; }
}

const readText = (file) => (existsSync(file) ? readFileSync(file, 'utf8') : '');
const eolOf = (text) => (text.includes('\r\n') ? '\r\n' : '\n');
// Only case, spacing and closing punctuation are ignored: "C++" and "C#" must stay different.
const same = (s) => String(s).trim().replace(/\s+/g, ' ').toLowerCase();
const asked = (s) => same(s).replace(/[\s?.!:]+$/, '');
const keyOf = (card) => asked(card.topic || card.question).replace(/ /g, '-');
const sameQuestion = (pref, card) => asked(pref.question) === asked(card.question);
const localDate = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function writeText(file, text, rename = renameSync) {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    writeFileSync(tmp, text, 'utf8');
    rename(tmp, file);
  } catch (e) {
    rmSync(tmp, { force: true });
    throw e;
  }
}

/** One apply at a time per project: the queue, log and preferences are read, changed and rewritten. */
function locked(root, run) {
  const file = `${paths(root).queue}.lock`;
  try {
    writeFileSync(file, `${process.pid}\n`, { flag: 'wx' });
  } catch (e) {
    if (e.code !== 'EEXIST') throw e;
    throw new Refused(`another apply holds ${file}; try again, or delete that file if no other run is active`);
  }
  try { return run(); } finally { rmSync(file, { force: true }); }
}

const paths = (root) => ({
  queue: join(root, 'PENDING_APPROVALS.md'),
  log: join(root, 'DECISIONS.md'),
  prefs: join(root, '.vibepromptrig', 'preferences.md'),
});

// The user edits this file by hand. It is split into chunks that join back to the exact same text.
const prefChunks = (text) => text.split(/^(?=##[ \t])/m);
const PREF_FIELD = /^- (Question|Answer|Kind|Since):/;

function parsePreference(chunk) {
  if (!/^##[ \t]/.test(chunk)) return null;
  const lines = chunk.split(/\r?\n/);
  const field = (name) => lines.map((l) => new RegExp(`^- ${name}:\\s*(.*?)\\s*$`).exec(l)).find(Boolean)?.[1] ?? '';
  const pref = { key: lines[0].slice(2).trim(), question: field('Question'), answer: field('Answer'), kind: field('Kind'), since: field('Since') };
  return pref.key && pref.answer ? pref : null;
}

const readPreferences = (root) => prefChunks(readText(paths(root).prefs)).map(parsePreference).filter(Boolean);

/** What a stored preference says about this card, or null. A listed option must still be on offer. */
function preferenceFor(card, prefs) {
  let found = prefs.filter((p) => p.key === keyOf(card));
  if (!found.length) found = prefs.filter((p) => sameQuestion(p, card));
  if (found.length !== 1) return null; // none, or two stored answers that could both apply: ask
  const [pref] = found;
  if (pref.kind !== 'option') return { pref, letter: null, text: pref.answer };
  const offered = card.options.filter((o) => same(o.text) === same(pref.answer));
  return offered.length === 1 ? { pref, letter: offered[0].letter, text: offered[0].text } : null;
}

const silencingBlockers = (card) => [
  ...protectedReasons(card),
  ...(card.problems.length ? ['incomplete card'] : []),
  ...(card.reversible === true ? [] : ['not marked reversible']),
  ...(card.impact === 'high' ? ['impact is high'] : []),
];

/** Sort the open cards into questions to ask and questions a standing preference already answers. */
export function review(root, today = localDate()) {
  const p = paths(root);
  const queue = readText(p.queue);
  const cards = listCards(queue).filter((c) => c.open);
  const prefs = readPreferences(root);
  const ask = [];
  const answered = [];
  for (const card of cards) {
    const match = preferenceFor(card, prefs);
    if (match && !silencingBlockers(card).length) answered.push({ card, match });
    else ask.push({ card, match, blockers: defaultBlockers(card, today) });
  }
  const used = [queue, readText(join(root, 'PENDING_APPROVALS_ARCHIVE.md')), readText(p.log), readText(p.prefs)]
    .flatMap((t) => [...t.matchAll(/(?:\[|\*\*|from )D(\d+)(?=[\]:)])/g)].map((m) => Number(m[1])));
  const others = parseBlocks(queue).blocks.filter((b) => !parseCard(b) && classifyBlock(b)?.open).length;
  return { ask, answered, others, nextId: `D${Math.max(0, ...used) + 1}` };
}

export function parseAnswers(args) {
  const answers = [];
  for (const arg of args) {
    const own = /^\s*(D\d+)\s*:\s*([\s\S]*?)\s*$/i.exec(arg);
    if (own) {
      let text = own[2].replace(/\s+/g, ' ');
      const always = /(?:^|\s)always[.!]?$/i.test(text);
      if (always) text = text.replace(/\s*always[.!]?$/i, '').trim();
      if (!text) throw new Refused(`${own[1]}: the answer is empty`);
      const letter = /^([a-h])\)?$/i.exec(text)?.[1]?.toLowerCase() ?? null;
      answers.push({ id: own[1].toUpperCase(), letter, text: letter ? null : text, always });
      continue;
    }
    const one = /\s*\b(D\d+)\s*([a-h])\b(\s+always\b)?[\s,;.]*/giy;
    let m; let end = 0;
    while ((m = one.exec(arg))) { answers.push({ id: m[1].toUpperCase(), letter: m[2].toLowerCase(), text: null, always: !!m[3] }); end = one.lastIndex; }
    if (!end || end !== arg.length) throw new Refused(`cannot read the answer "${arg}"; reply like D7a, or "D7: your own answer"`);
  }
  const ids = answers.map((a) => a.id);
  const twice = ids.find((id, i) => ids.indexOf(id) !== i);
  if (twice) throw new Refused(`${twice} is answered more than once`);
  return answers;
}

/** Turn one typed answer into a resolution against the open cards, refusing anything unclear. */
function resolveAnswer(answer, cards) {
  const matches = cards.filter((c) => c.id === answer.id);
  if (!matches.length) throw new Refused(`${answer.id} is not an open card in PENDING_APPROVALS.md`);
  if (matches.length > 1) throw new Refused(`more than one open card is numbered ${answer.id}; renumber one first`);
  const card = matches[0];
  if (!answer.letter) return { card, letter: null, text: answer.text, always: answer.always, how: 'answered' };
  const [option, second] = card.options.filter((o) => o.letter === answer.letter);
  if (second) throw new Refused(`${card.id} has more than one option ${answer.letter}); fix the card first`);
  if (!option) throw new Refused(`${card.id} has no option ${answer.letter}); it offers ${card.options.map((o) => `${o.letter})`).join(' ')}`);
  return { card, letter: option.letter, text: option.text, always: answer.always, how: 'answered' };
}

const answerLabel = (r) => (r.letter ? `${r.letter}) ${r.text}` : r.text);

function logEntry(r, today, project) {
  const { card } = r;
  const body = splitCard(card.block.raw).body.slice(1).filter((l) => l.trim() && !/\*\*Status:\*\*/i.test(l));
  return [
    `## ${today} (decision ${card.id})`,
    '',
    `- [APPROVE] [${project}] **${card.id}: ${card.question}** -> ${answerLabel(r)}`,
    `  - Context: card opened ${card.opened}; ${r.how}`,
    `  - Status: ${r.how.startsWith('default') ? 'TEMPORARY (reversible default; answer again to change it)' : 'PERMANENT'}`,
    '  - Card:',
    ...body.map((l) => `    > ${l.trim()}`),
    '',
  ];
}

function insertIntoLog(text, entries) {
  const eol = eolOf(text);
  const lines = (text || '# DECISIONS\n').split(/\r?\n/);
  let fenced = false;
  let at = lines.findIndex((l) => {
    if (l.startsWith('```')) fenced = !fenced;
    return !fenced && /^## \d{4}-\d{2}-\d{2}/.test(l);
  });
  if (at === -1) {
    while (lines.length && !lines.at(-1).trim()) lines.pop();
    lines.push('');
    at = lines.length;
  }
  lines.splice(at, 0, ...entries.flat());
  return `${lines.join(eol).replace(/(\r?\n)*$/, '')}${eol}`;
}

function removeFromQueue(text, resolved) {
  const eol = eolOf(text);
  const gone = new Set(resolved.map((r) => r.card.block.heading));
  const { preamble, blocks } = parseBlocks(text);
  const kept = blocks.flatMap((b) => (gone.has(b.heading) && parseCard(b)?.open ? splitCard(b.raw).rest : b.raw));
  return `${[...preamble, ...kept].join(eol).replace(/(\r?\n)*$/, '')}${eol}`;
}

/** Replace only the matching sections; every other byte of the file stays as the user left it. */
function savePreferences(root, resolved, today) {
  let pending = resolved.filter((r) => r.always);
  if (!pending.length) return;
  const file = paths(root).prefs;
  const text = readText(file);
  const eol = eolOf(text);
  const matches = (p, r) => p.key === keyOf(r.card) || sameQuestion(p, r.card);
  const section = (r) => [
    `## ${keyOf(r.card)}`,
    `- Question: ${r.card.question}`,
    `- Answer: ${r.text}`,
    `- Kind: ${r.letter ? 'option' : 'own words'}`,
    `- Since: ${today} (from ${r.card.id})`,
  ].map((l) => l + eol).join('');
  const all = pending;
  let out = prefChunks(text).map((chunk) => {
    const pref = parsePreference(chunk);
    if (!pref || !all.some((r) => matches(pref, r))) return chunk;
    const mine = pending.filter((r) => matches(pref, r));
    pending = pending.filter((r) => !mine.includes(r));
    // Lines that are not preference fields are the user's own and stay below the new answer.
    const rest = chunk.split(/(?<=\n)/).slice(1).filter((l) => !PREF_FIELD.test(l)).join('');
    return mine.map(section).join(eol) + (rest.trim() || mine.length ? rest : '');
  }).join('');
  if (pending.length) {
    if (!out) out = ['# Standing preferences', '', 'Answers given with "always". Delete a section to be asked that question again.', ''].join(eol);
    if (!out.endsWith('\n')) out += eol;
    if (!/\n[ \t\r]*\n$/.test(out)) out += eol;
    out += pending.map(section).join(eol);
  }
  writeText(file, out);
}

/** Move resolved cards to the log. The log is written first: a crash can repeat a record, never lose one. */
function commit(root, resolved, today) {
  if (!resolved.length) return;
  const p = paths(root);
  const queue = readText(p.queue);
  writeText(p.log, insertIntoLog(readText(p.log), resolved.map((r) => logEntry(r, today, basename(root)))));
  savePreferences(root, resolved, today);
  writeText(p.queue, removeFromQueue(queue, resolved));
}

export function applyAnswers(root, args, today = localDate()) {
  const answers = parseAnswers(args);
  return locked(root, () => {
    const cards = listCards(readText(paths(root).queue)).filter((c) => c.open);
    const resolved = answers.map((a) => resolveAnswer(a, cards)); // all valid, or nothing is written
    commit(root, resolved, today);
    return resolved;
  });
}

export function applyAuto(root, today = localDate()) {
  return locked(root, () => autoApply(root, today));
}

function autoApply(root, today) {
  const { ask, answered } = review(root, today);
  const all = [...answered, ...ask].map((x) => x.card.id);
  const unique = (card) => all.filter((id) => id === card.id).length === 1;
  const resolved = [
    ...answered.map(({ card, match }) => ({ card, letter: match.letter, text: match.text, always: false, how: `standing preference ${match.pref.since}` })),
    ...ask.filter((x) => !x.match && !x.blockers.length).map(({ card }) => ({
      card, letter: card.defaultLetter, text: card.options.find((o) => o.letter === card.defaultLetter).text, always: false, how: `default, due date ${card.due} passed`,
    })),
  ].filter((r) => unique(r.card));
  commit(root, resolved, today);
  return resolved;
}

/** review() without each card's raw file text: what `list --json` and other callers are shown. */
export function plainReview(result) {
  const plain = ({ block, loose, ...card }) => card;
  return { ...result, ask: result.ask.map((x) => ({ ...x, card: plain(x.card) })), answered: result.answered.map((x) => ({ ...x, card: plain(x.card) })) };
}

// One line of card text: a line break would let a proposal add its own heading, status or default.
function line(name, value, max = 300) {
  if (typeof value !== 'string' || !value.trim() || value.length > max || /[\u0000-\u001f\u007f\u0085\u2028\u2029]/.test(value)) {
    throw new Refused(`${name} must be one line of 1-${max} characters`, 'CARD_TEXT');
  }
  if (containsSecret(value) || hasSecret(value)) throw new Refused(`${name} looks like it contains a secret; secrets never go into a card`, 'CARD_SECRET');
  return value.trim();
}

/**
 * Add one open card to the queue: the write path for anyone who proposes a decision. A proposed card
 * carries no default, topic or "Touches:" line on purpose: with no Touches line neither a due date nor
 * a standing preference can answer it, so a proposer cannot label its own question as safe to skip.
 */
export function proposeCard(root, input, today = localDate()) {
  const question = line('question', input.question, 200);
  if (!['LOW', 'MEDIUM', 'HIGH', 'URGENT'].includes(input.priority)) throw new Refused('priority must be LOW, MEDIUM, HIGH or URGENT', 'CARD_FIELD');
  if (!Array.isArray(input.options) || input.options.length < 2 || input.options.length > 8) throw new Refused('a card needs 2-8 options', 'CARD_FIELD');
  const letters = [...'abcdefgh'].slice(0, input.options.length);
  const options = input.options.map((o, i) => `- ${letters[i]}) ${line(`option ${letters[i]}`, o)}`);
  if (!letters.includes(input.recommendation)) throw new Refused('recommendation must be the letter of one of the options', 'CARD_FIELD');
  if (input.due !== undefined && !isRealDate(input.due)) throw new Refused('due must be a real YYYY-MM-DD date', 'CARD_FIELD');
  if (input.impact !== undefined && !['low', 'medium', 'high'].includes(input.impact)) throw new Refused('impact must be low, medium or high', 'CARD_FIELD');
  const fields = [
    ...(input.due ? [`- Due: ${input.due}`] : []),
    ...(typeof input.reversible === 'boolean' ? [`- Reversible: ${input.reversible ? 'yes' : 'no'}`] : []),
    ...(input.impact ? [`- Impact: ${input.impact}`] : []),
    ...options,
    `- Norm: ${line('norm', input.norm)}`,
    `- AI-native: ${line('aiNative', input.aiNative)}`,
    `- Recommendation: ${input.recommendation}) because ${line('why', input.why)}`,
    '- Default if no answer by the due date: none',
  ];
  return locked(root, () => {
    const p = paths(root);
    const queue = readText(p.queue);
    const waiting = listCards(queue).find((c) => c.open && asked(c.question) === asked(question));
    if (waiting) throw new Refused(`this question is already waiting as ${waiting.id}`, 'CARD_DUPLICATE');
    const done = [...readText(p.log).matchAll(/\*\*(D\d+): (.+?)\*\*/g)].find((m) => asked(m[2]) === asked(question));
    if (done) throw new Refused(`this question was already answered as ${done[1]} in DECISIONS.md`, 'CARD_DUPLICATE');
    const id = review(root, today).nextId;
    const block = [`## ${today} -- [${id}] ${question} (${input.priority})`, '', '**Status:** PENDING', ...fields];
    const [card] = listCards(block.join('\n'));
    if (!card?.open || card.id !== id || card.problems.length) throw new Refused(`the card would not read back: ${card?.problems.join('; ') || 'not a card'}`, 'CARD_FIELD');
    const eol = eolOf(queue);
    const head = (queue || '# PENDING APPROVALS\n').replace(/(\r?\n)*$/, '');
    writeText(p.queue, `${head}${eol}${eol}${block.join(eol)}${eol}`);
    return { id, question, status: 'PENDING' };
  });
}

function renderList({ ask, answered, others, nextId }, today) {
  const L = [`Open decisions: ${ask.length} (next free id: ${nextId})`];
  for (const { card, match, blockers } of ask) {
    L.push('', `${card.id}  ${card.question}   due ${card.due ?? 'not set'}   reversible: ${card.reversible === null ? 'not stated' : card.reversible ? 'yes' : 'no'}`);
    for (const o of card.options) L.push(`  ${o.letter}) ${o.text}`);
    if (card.norm) L.push(`  Norm: ${card.norm}`);
    if (card.aiNative) L.push(`  AI-native: ${card.aiNative}`);
    if (card.recommendation) L.push(`  Recommendation: ${card.recommendation.text}`);
    if (card.problems.length) L.push(`  Incomplete card: ${card.problems.join('; ')}`);
    if (match) L.push(`  Your earlier standing answer: ${match.letter ? `${match.letter}) ` : ''}${match.text} (asked again: ${silencingBlockers(card).join(', ')})`);
    if (!blockers.length) L.push(`  Default ${card.defaultLetter}) is due: run forge decide apply --auto`);
    else if (blockers.length === 1 && blockers[0].startsWith('not past')) L.push(`  Default if no answer: ${card.defaultLetter}) after ${card.due} (today ${today})`);
    else L.push(`  No automatic default: ${blockers.join(', ')}`);
  }
  if (answered.length) {
    L.push('', 'Answered by a standing preference (record them with: forge decide apply --auto):');
    for (const { card, match } of answered) L.push(`  ${card.id} -> ${match.letter ? `${match.letter}) ` : ''}${match.text}  [${match.pref.since}]`);
  }
  if (others) L.push('', `${others} other open approval${others === 1 ? '' : 's'} without options in PENDING_APPROVALS.md.`);
  const unambiguous = (card) => new Set(card.options.map((o) => o.letter)).size === card.options.length;
  const recommended = ask.filter((x) => x.card.recommendation && unambiguous(x.card)).map((x) => `${x.card.id}${x.card.recommendation.letter}`);
  if (recommended.length) L.push('', `Approve all recommendations: ${recommended.join(' ')}`);
  if (ask.length) L.push('Reply with an id and letter, or "D<n>: your own answer". Add "always" to make it standing.');
  return `${L.join('\n')}\n`;
}

// `today` is injectable for tests only. The command line has no flag for it: a default must wait for
// the real due date.
export function main(argv, { today = localDate(), out = (s) => process.stdout.write(s), err = (s) => process.stderr.write(s) } = {}) {
  const rest = [];
  let root = process.cwd(); let json = false; let auto = false;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--root' && argv[i + 1]) root = argv[++i];
    else if (argv[i] === '--json') json = true;
    else if (argv[i] === '--auto') auto = true;
    else if (argv[i].startsWith('--')) { err(`${USAGE}\n`); return 2; }
    else rest.push(argv[i]);
  }
  root = resolve(root);
  const [command, ...args] = rest;
  try {
    if (command === 'list' && !args.length && !auto) {
      const result = review(root, today);
      out(json ? `${JSON.stringify(plainReview(result), null, 2)}\n` : renderList(result, today));
      return 0;
    }
    if (command === 'apply' && (auto ? !args.length : args.length)) {
      const resolved = auto ? applyAuto(root, today) : applyAnswers(root, args, today);
      if (!resolved.length) out('Nothing to apply: no standing preference matches and no default is due.\n');
      for (const r of resolved) {
        out(`${r.card.id} -> ${answerLabel(r)} (${r.how}); moved to DECISIONS.md under ${today}\n`);
        if (r.always) out(silencingBlockers(r.card).length ? `  Saved, but this question is still asked each time: ${silencingBlockers(r.card).join(', ')}.\n` : '  Saved as a standing preference.\n');
      }
      return 0;
    }
    err(`${USAGE}\n`);
    return 2;
  } catch (e) {
    err(`${e instanceof Refused ? 'REFUSED' : 'ERROR'}: ${e.message}${e instanceof Refused ? ' (nothing was changed)' : ''}\n`);
    return 1;
  }
}

// Compare real paths: a launch through a symlinked or junctioned folder must still run the CLI.
function isMainModule() {
  try { return !!process.argv[1] && realpathSync(resolve(process.argv[1])) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
}

if (isMainModule()) process.exitCode = main(process.argv.slice(2));
