// lesson-cards.mjs -- lesson cards, outcome records and retirement proposals (the lessons loop).
// The `lesson` skill describes the same formats for tools that cannot run scripts. Nothing here
// runs a card's check; it only reads files, and proposeRetirements() adds cards to the decision
// queue when asked to. Dependency-free.
//
// Files, relative to a project:
//   .vibepromptrig/lessons.md          one "## [L<n>] title" section per lesson
//   .vibepromptrig/lesson-outcomes.md  one "OUTCOME | ..." line per recorded catch or miss

import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { listCards } from './pending-summary.mjs';
import { review, writeText } from '../forge/decide.mjs';

export const STALE_DAYS = 90;
const DAY_MS = 86400000;
const FIELD = /^\s*[-*]\s+(?:\*\*)?(Status|Added|Applies to|Went wrong|Rule|Check|Loaded|Last loaded|Kept):(?:\*\*)?\s*(.*?)\s*$/i;
const STATUS = /^(proposed|approved|retired)(?:\s+\d{4}-\d{2}-\d{2})?(?:\s+\(D\d+\))?$/i;
// A check is mechanical only in one of these exact shapes. Prose never counts.
const CHECK = /^(?:(test|command|hook)\s+`([^`]*\S[^`]*)`|(search)\s+`([^`]*\S[^`]*)`\s+in\s+`([^`]*\S[^`]*)`)$/i;
const RECORD = /^\s*(?:[-*]\s+)?OUTCOME\s*\|/;

const readText = (file) => (existsSync(file) ? readFileSync(file, 'utf8') : '');
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && new Date(`${s}T00:00:00Z`).toJSON()?.startsWith(s) === true;
const dateOr = (s) => (isDate(s) ? s : null);
const daysBetween = (from, to) => Math.floor((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
const localDate = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/**
 * Lines outside fenced blocks: an example in a fence is documentation, not data. A fence closes only
 * on its own character, at least as long and with nothing after it, so a nested example stays inside.
 */
function unfenced(text) {
  let open = null;
  return String(text).replace(/^﻿/, '').split(/\r?\n/).filter((line) => {
    const m = /^\s*(`{3,}|~{3,})(.*)$/.exec(line);
    if (!m) return open === null;
    if (open === null) open = m[1];
    else if (m[1][0] === open[0] && m[1].length >= open.length && !m[2].trim()) open = null;
    return false;
  });
}

function toCard({ id, title, fields, problems }) {
  const value = (name) => fields.get(name) ?? '';
  const status = STATUS.exec(value('status'))?.[1].toLowerCase();
  if (fields.has('status') && !status) problems.push('"Status:" is not proposed, approved or retired');
  if (!value('went wrong')) problems.push('no "Went wrong:" line');
  if (!value('rule')) problems.push('no "Rule:" line');
  const check = CHECK.exec(value('check'));
  return {
    id,
    title,
    status: status ?? 'proposed',
    added: dateOr(value('added')),
    kept: dateOr(value('kept')),
    appliesTo: value('applies to').split(',').map((s) => s.trim()).filter(Boolean),
    wentWrong: value('went wrong'),
    rule: value('rule'),
    check: check ? { kind: (check[1] || check[3]).toLowerCase(), value: check[2] || check[4], scope: check[5] || null } : null,
    loaded: /^\d+$/.test(value('loaded')) ? Number(value('loaded')) : null,
    lastLoaded: dateOr(value('last loaded')),
    problems,
  };
}

/** Parse lessons.md text into cards. A card with problems says why in `problems`. */
export function parseLessons(text) {
  const raw = [];
  let current = null;
  for (const line of unfenced(text)) {
    if (/^##(?!#)/.test(line)) {
      const head = /^##\s+\[(L\d+)\]\s*(.*?)\s*$/i.exec(line);
      current = head ? { id: head[1].toUpperCase(), title: head[2], fields: new Map(), problems: [] } : null;
      if (current) raw.push(current);
      continue;
    }
    const field = current && FIELD.exec(line);
    if (!field) continue;
    const name = field[1].toLowerCase();
    if (current.fields.has(name)) current.problems.push(`two "${field[1]}" lines`);
    current.fields.set(name, field[2]);
  }
  for (const card of raw) if (raw.filter((c) => c.id === card.id).length > 1) card.problems.push(`more than one card is numbered ${card.id}`);
  return raw.map(toCard);
}

/** The only cards a session may load by itself: complete, not retired, and approved or checkable. */
export const autoLoadable = (cards) => cards.filter((c) => !c.problems.length && c.status !== 'retired' && (c.status === 'approved' || c.check !== null));

/** Parse outcome lines. A line that is not a complete record is returned in `rejected`, never counted. */
export function parseOutcomes(text) {
  const records = [];
  const rejected = [];
  const seen = new Set();
  for (const line of unfenced(text).filter((l) => RECORD.test(l))) {
    const [, outcome = '', rule = '', date = '', by = '', ...rest] = line.split('|').map((s) => s.trim());
    const evidence = rest.join(' | ').trim();
    if (!/^(PREVENTED|MISSED)$/.test(outcome) || !/^[A-Za-z0-9][A-Za-z0-9._:-]*$/.test(rule) || !isDate(date)
      || !/^[a-z][a-z0-9 _.-]*$/i.test(by) || !evidence || evidence.startsWith('<')) {
      rejected.push(line.trim());
      continue;
    }
    const record = { outcome, rule: /^l\d+$/i.test(rule) ? rule.toUpperCase() : rule.toLowerCase(), date, by, evidence };
    const key = Object.values(record).join('\n');
    if (!seen.has(key)) records.push(record);
    seen.add(key);
  }
  return { records, rejected };
}

/** Read one project's cards and records. */
export function readLessons(root) {
  return {
    cards: parseLessons(readText(join(root, '.vibepromptrig', 'lessons.md'))),
    ...parseOutcomes(readText(join(root, '.vibepromptrig', 'lesson-outcomes.md'))),
  };
}

/**
 * Cards that have not fired for more than `staleDays`: no catch or miss since the card was added,
 * last kept or last fired. Loading a card is not firing. A card with no "Added:" date is skipped.
 */
export function retirementCandidates(cards, records, { today = localDate(), staleDays = STALE_DAYS } = {}) {
  return cards.flatMap((card) => {
    if (card.status === 'retired' || card.problems.length || !card.added) return [];
    const lastFired = records.filter((r) => r.rule === card.id).map((r) => r.date).sort().at(-1) ?? null;
    const since = [card.added, card.kept, lastFired].filter(Boolean).sort().at(-1);
    return daysBetween(since, today) > staleDays ? [{ card, lastFired, since }] : [];
  });
}

const topicOf = (lesson) => `retire-lesson-${lesson.toLowerCase()}`;

/** Already waiting in the queue, or asked or answered less than `staleDays` ago. */
function alreadyAsked(root, lesson, today, staleDays) {
  const topic = topicOf(lesson);
  const recent = (date) => daysBetween(date, today) <= staleDays;
  if (listCards(readText(join(root, 'PENDING_APPROVALS.md'))).some((c) => c.topic === topic && (c.open || recent(c.opened)))) return true;
  return ['DECISIONS.md', 'PENDING_APPROVALS_ARCHIVE.md'].some((file) => readText(join(root, file)).split(/^(?=## )/m).some((section) => {
    const date = /^## .*?(\d{4}-\d{2}-\d{2})/.exec(section)?.[1];
    return date && recent(date) && new RegExp(`Topic:\\s*${topic}\\s*$`, 'm').test(section);
  }));
}

function retirementCard({ card, lastFired, since }, { decision, today, staleDays, measured }) {
  const due = new Date(Date.parse(`${today}T00:00:00Z`) + 7 * DAY_MS).toISOString().slice(0, 10);
  const loaded = card.loaded === null ? 'load count not recorded' : `loaded ${card.loaded} time${card.loaded === 1 ? '' : 's'}`;
  const fired = lastFired ? `last catch or miss ${lastFired}` : 'no catch or miss recorded';
  return [
    `## ${today} -- [${decision}] Retire the unused lesson ${card.id}? (LOW)`,
    '',
    '**Status:** PENDING',
    `- Due: ${due}`,
    '- Reversible: yes',
    '- Impact: low',
    '- Touches: none',
    `- Topic: ${topicOf(card.id)}`,
    `- Lesson: ${card.title} (${loaded}; ${fired}; quiet since ${since}, more than ${staleDays} days)`,
    '- a) retire it: the card stays in the file with "Status: retired" and is no longer loaded',
    `- b) keep it and look again after ${staleDays} days`,
    '- c) keep it and add or tighten its mechanical check',
    '- Norm: rules nobody uses are reviewed and retired, because every loaded rule costs attention.',
    '- AI-native: the agent counts the outcome records and drafts this card; you only approve.',
    measured
      ? '- Recommendation: a) because it has not caught or missed anything while other outcomes were recorded.'
      : '- Recommendation: b) because no outcome has been recorded at all, so there is no evidence either way.',
    '- Default if no answer by the due date: none',
  ];
}

/** Add one decision card per quiet lesson to PENDING_APPROVALS.md. Existing text is not changed. */
export function proposeRetirements(root, { today = localDate(), staleDays = STALE_DAYS } = {}) {
  const { cards, records } = readLessons(root);
  const found = retirementCandidates(cards, records, { today, staleDays });
  if (!found.length) return { added: [] };
  const queue = join(root, 'PENDING_APPROVALS.md');
  const lock = `${queue}.lock`; // the same lock `forge decide apply` holds while it rewrites the queue
  try {
    writeFileSync(lock, `${process.pid}\n`, { flag: 'wx' });
  } catch (e) {
    if (e.code !== 'EEXIST') throw e;
    throw new Error(`another run holds the queue lock ${lock}; try again, or delete that file if no other run is active`);
  }
  try {
    const open = found.filter((f) => !alreadyAsked(root, f.card.id, today, staleDays));
    if (!open.length) return { added: [] };
    const first = Number(review(root, today).nextId.slice(1));
    const added = open.map((f, i) => ({ decision: `D${first + i}`, lesson: f.card.id, found: f }));
    const before = readText(queue) || '# PENDING APPROVALS\n';
    const eol = before.includes('\r\n') ? '\r\n' : '\n';
    const sections = added.map((a) => retirementCard(a.found, { decision: a.decision, today, staleDays, measured: records.length > 0 }).join(eol));
    const gap = before.endsWith(eol + eol) ? '' : before.endsWith(eol) ? eol : eol + eol;
    writeText(queue, `${before}${gap}${sections.join(eol + eol)}${eol}`);
    return { added: added.map(({ decision, lesson }) => ({ decision, lesson })) };
  } finally {
    rmSync(lock, { force: true });
  }
}
