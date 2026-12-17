#!/usr/bin/env node
// mobile-bridge.mjs -- answer decision cards from a phone, with no server: the open cards and the
// board's Now list go into one issue of a PRIVATE GitHub repository, and replies written in the GitHub
// mobile app come back through `forge decide apply`'s own code. Talks to GitHub only through `gh`.
//
//   node scripts/forge/mobile-bridge.mjs render [--root <project>]            print the issue; no GitHub call
//   node scripts/forge/mobile-bridge.mjs render --repo owner/name --apply     create or update the issue
//   node scripts/forge/mobile-bridge.mjs pull --repo owner/name [--apply]     read replies; --apply records them
//
// Rules: nothing is written (GitHub or local) without --apply; only a PRIVATE repository; only replies
// from the repository owner's login; money, production, deletion, publishing and security are listed
// for confirmation on the computer, never applied from a reply; secret-shaped text is never sent.
// Exit 0 ok, 1 refused or failed, 2 usage. Dependency-free.

import { createHash } from 'node:crypto';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import process from 'node:process';
import { applyAnswers, parseAnswers } from './decide.mjs';
import { buildBoard, clean } from './board.mjs';
import { containsSecret, readState } from './state-lib.mjs';
import { hasSecret } from './relay.mjs';
import { listCards, protectedReasons } from '../lib/pending-summary.mjs';

const USAGE = `usage: mobile-bridge render [--root <project>]               print the issue body; no GitHub call
       mobile-bridge render --repo owner/name --apply        create or update the one issue (private repo only)
       mobile-bridge pull --repo owner/name [--apply]        read the owner's replies; --apply records them`;

const REPO = /^[A-Za-z0-9][A-Za-z0-9-]*\/[A-Za-z0-9._-]+$/;
const REMOVED = '[removed: secret-shaped text]';
const MAX_BODY = 60000; // GitHub refuses an issue body over 65536 characters
const MAX_NOW = 20;
// On top of the state and relay detectors: payment and database keys, and a password inside a URL.
const MORE_SECRETS = [
  /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{10,}/, /\bsb_secret_[A-Za-z0-9_-]{10,}/, /\bwhsec_[A-Za-z0-9]{10,}/,
  /\b[a-z][a-z0-9+.-]*:\/\/[^\s/:@]*:[^\s/@]+@/i,
];

const ZERO_WIDTH = String.fromCharCode(0x200b); // after "@", so GitHub notifies nobody

class Refused extends Error {}

// For this terminal only: file paths stay readable (a refusal may name the file to delete).
const local = (message) => (secretShaped(String(message)) ? REMOVED : String(message));

const secretShaped = (text) => containsSecret(text) || hasSecret(text) || MORE_SECRETS.some((re) => re.test(text));

/** Text that may leave the computer. The secret check runs on the whole value, before any shortening. */
function safe(value, max = 300) {
  if (secretShaped(String(value ?? ''))) return REMOVED;
  // No bridge marker and no @mention can be written by project text.
  return clean(value, max).replace(/<!--/g, '&lt;!--').replace(/@(?=\w)/g, `@${ZERO_WIDTH}`);
}

const redactDeep = (value) => {
  if (typeof value === 'string') return secretShaped(value) ? REMOVED : value;
  if (Array.isArray(value)) return value.map(redactDeep);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, redactDeep(v)]));
  return value;
};

const localDate = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const queueOf = (root) => { const f = join(root, 'PENDING_APPROVALS.md'); return existsSync(f) ? readFileSync(f, 'utf8') : ''; };
const openCards = (root) => listCards(queueOf(root)).filter((c) => c.open);

// ---------------------------------------------------------------------------- the issue text
/** STATE.json (already redacted, so shortening cannot leave half a secret behind), or why there is none. */
function projectState(root) {
  try { return { state: redactDeep(readState(root)) }; } catch (e) {
    return { why: e.code === 'NO_STATE' ? 'No STATE.json in this project.' : `Board summary unavailable (${safe(e.code ?? 'error', 40)}).` };
  }
}

function projectName(root, state) {
  const name = typeof state?.project === 'string' && state.project ? state.project : basename(root);
  return safe(name, 60).replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '') || 'project';
}

const issueMarker = (project) => `<!-- vpr-mobile-bridge:v1 project=${project} -->`;
const digestOf = (card) => createHash('sha256').update(JSON.stringify([card.id, card.question, card.options.map((o) => [o.letter, o.text]), card.touches])).digest('hex').slice(0, 12);

/** What an issue body says it showed: card id -> the card's digest and when that version first appeared. */
function shownCards(body) {
  return new Map([...String(body ?? '').matchAll(/^<!-- vpr-card (D\d+) ([0-9a-f]{12}) (\S+) -->\r?$/gm)].map((m) => [m[1], { digest: m[2], since: m[3] }]));
}

function cardSection(card, shown, now) {
  const digest = digestOf(card);
  const before = shown.get(card.id);
  const since = before?.digest === digest ? before.since : now.toISOString();
  const facts = [card.priority, card.due ? `due ${safe(card.due, 40)}` : null].filter(Boolean).join(', ');
  const blocked = protectedReasons(card);
  return [
    `### ${card.id} -- ${safe(card.question)}${facts ? ` (${facts})` : ''}`,
    `<!-- vpr-card ${card.id} ${digest} ${since} -->`,
    ...card.options.map((o) => `- ${o.letter}) ${safe(o.text)}`),
    ...(card.recommendation ? [`- Recommendation: ${safe(card.recommendation.text)}`] : []),
    ...(blocked.length ? [`- A reply here is not applied by itself; you confirm it on the computer (${safe(blocked.join(', '), 120)}).`] : []),
    '',
  ].join('\n');
}

function nowSection(root, { state, why }, today) {
  if (!state) return ['## Now', '', why, ''];
  let items;
  try { items = buildBoard(root, { today, state, decisions: [], base: 'default' }).lanes.now; } catch { return ['## Now', '', 'Board summary unavailable (STATE.json could not be read).', '']; }
  const lines = items.slice(0, MAX_NOW).map((i) => `- ${i.id} -- ${safe(i.title, 160)} (${safe(i.toolName, 40)}, due ${i.due}${i.overdue ? ', OVERDUE' : ''})`);
  if (items.length > MAX_NOW) lines.push(`- and ${items.length - MAX_NOW} more`);
  return ['## Now', '', ...(lines.length ? lines : ['Nothing here.']), ''];
}

/** The whole issue: title and body. `previousBody` keeps the date of cards that have not changed. */
export function renderIssue(root, { now = new Date(), previousBody = '', read = projectState(root) } = {}) {
  const project = projectName(root, read.state);
  const cards = openCards(root);
  const shown = shownCards(previousBody);
  const head = [
    issueMarker(project),
    `Open decisions for **${project}** as of ${localDate(now)}.`,
    '',
    cards.length ? `Reply in a comment with \`${cards[0].id}${cards[0].recommendation?.letter ?? 'a'}\`, or \`${cards[0].id}: your own answer\`. Only the repository owner's replies count, and they are recorded when \`pull --apply\` runs on the computer.` : 'No open decision cards.',
    '',
    ...nowSection(root, read, localDate(now)),
    '## Decisions',
    '',
  ].join('\n');
  let body = head;
  let left = cards.length;
  for (const card of cards) {
    const section = cardSection(card, shown, now);
    if (body.length + section.length > MAX_BODY) break;
    body += `\n${section}`;
    left -= 1;
  }
  if (left) body += `\n${left} more card(s) do not fit here; see PENDING_APPROVALS.md.\n`;
  return { project, title: `VibePromptRig decisions: ${project}`, body };
}

// ---------------------------------------------------------------------------- GitHub
function runGh(args, { input } = {}) {
  const r = spawnSync('gh', args, { input, encoding: 'utf8', windowsHide: true, timeout: 60000, maxBuffer: 32 * 1024 * 1024, env: { ...process.env, GH_PROMPT_DISABLED: '1' } });
  return r.error ? { status: 1, stdout: '', stderr: `cannot run gh (${r.error.code ?? r.error.message}); install the GitHub CLI and run: gh auth login` } : r;
}

function call(gh, args, options) {
  const r = gh(args, options);
  if (r.status !== 0) throw new Refused(`gh ${args[0]} ${args[1]} failed: ${safe(r.stderr, 300)}`);
  return r.stdout;
}
function callJson(gh, args) {
  const text = call(gh, args);
  try { return JSON.parse(text); } catch { throw new Refused(`gh ${args[0]} ${args[1]} did not return JSON`); }
}

/** The owner's login, after proving the repository is private. Checked before anything else. */
function privateRepoOwner(gh, repo) {
  const info = callJson(gh, ['repo', 'view', repo, '--json', 'visibility,owner']);
  if (info?.visibility !== 'PRIVATE') throw new Refused(`${repo} is not private (visibility: ${safe(info?.visibility || 'unknown', 20)}); the bridge only uses a private repository`);
  if (!info.owner?.login) throw new Refused(`cannot tell who owns ${repo}`);
  return info.owner.login;
}

function findIssue(gh, repo, project) {
  const marker = issueMarker(project);
  const mine = callJson(gh, ['issue', 'list', '--repo', repo, '--state', 'open', '--limit', '1000', '--json', 'number,body'])
    .filter((i) => String(i.body ?? '').split(/\r?\n/, 1)[0] === marker);
  if (mine.length > 1) throw new Refused(`more than one open bridge issue for ${project} (#${mine.map((i) => i.number).join(', #')}); close all but one`);
  return mine[0] ?? null;
}

function publish(root, repo, { gh, now, out }) {
  privateRepoOwner(gh, repo);
  const read = projectState(root); // once: reading STATE.json safely is slow on Windows
  const existing = findIssue(gh, repo, projectName(root, read.state));
  const { title, body } = renderIssue(root, { now, previousBody: existing?.body, read });
  // Last gate: every value was redacted already; a line that still looks secret stops the send.
  if ([title, ...body.split('\n')].some(secretShaped)) throw new Refused('the issue text still looks like it holds a secret; nothing was sent');
  if (existing) {
    call(gh, ['issue', 'edit', String(existing.number), '--repo', repo, '--body-file', '-'], { input: body });
    out(`updated issue #${existing.number} in ${repo}\n`);
  } else {
    const url = call(gh, ['issue', 'create', '--repo', repo, '--title', title, '--body-file', '-'], { input: body });
    out(`created ${url.trim()}\n`);
  }
}

// ---------------------------------------------------------------------------- replies
const ANSWER_START = /^D\d+/i;
const NEXT_ANSWER = /^(?=[ \t]*D\d+[ \t]*(?:[a-h]\b|:))/im;

/** The owner's latest word on each card. A later reply that cannot be read cancels an earlier one. */
function readReplies(comments) {
  const latest = new Map();
  const unread = new Map();
  for (const comment of comments) {
    const text = String(comment.body ?? '').split(/\r?\n/).filter((l) => !/^\s*>/.test(l)).join('\n').trim();
    if (!ANSWER_START.test(text)) continue; // ordinary chat
    for (const segment of text.split(NEXT_ANSWER).filter((s) => s.trim())) {
      try {
        for (const answer of parseAnswers([segment.trim()])) {
          latest.set(answer.id, { answer, comment });
          unread.delete(answer.id);
        }
      } catch {
        for (const [id] of segment.matchAll(/\bD\d+/gi)) {
          latest.delete(id.toUpperCase());
          unread.set(id.toUpperCase(), segment.trim());
        }
      }
    }
  }
  return { latest, unread };
}

const replyText = ({ id, letter, text, always }) => `${letter ? `${id}${letter}` : `${id}: ${text}`}${always ? ' always' : ''}`;

/** Hold reasons for this terminal. The queue lowercases "Touches:", which can hide a key's shape, so that line is checked as written. */
function printable(reasons, cards) {
  const rawTouches = cards.some((c) => (c.block?.raw ?? []).filter((l) => /\btouches\b/i.test(l)).some(secretShaped));
  return reasons.map((r) => (rawTouches && r.startsWith('touches ') ? REMOVED : local(r)));
}

/** Why this reply must be confirmed on the computer instead of being applied. */
function holds(answer, comment, cards, shown) {
  const reasons = [];
  if (comment.includesCreatedEdit) reasons.push('the comment was edited, and GitHub does not say by whom');
  if (answer.text && secretShaped(answer.text)) reasons.push('the reply looks like it holds a secret');
  // The same protected-topic rule the decision queue uses, over the card and the reply's own words.
  reasons.push(...new Set(cards.flatMap((c) => protectedReasons({ ...c, loose: [...c.loose, answer.text ?? ''] }))));
  if (cards.length === 1) {
    const seen = shown.get(answer.id);
    if (!seen) reasons.push('the issue does not show this card yet');
    else if (seen.digest !== digestOf(cards[0])) reasons.push('the card changed after the issue was last updated');
    else if (!(Date.parse(comment.createdAt) >= Date.parse(seen.since))) reasons.push('the reply is older than this version of the card');
  }
  return reasons;
}

function pull(root, repo, { gh, now, out, apply }) {
  const owner = privateRepoOwner(gh, repo);
  const project = projectName(root, projectState(root).state);
  const issue = findIssue(gh, repo, project);
  if (!issue) throw new Refused(`no open bridge issue for ${project} in ${repo}; run: mobile-bridge render --repo ${repo} --apply`);
  const view = callJson(gh, ['issue', 'view', String(issue.number), '--repo', repo, '--json', 'body,comments']);
  const comments = view.comments ?? [];
  const mine = comments.filter((c) => String(c.author?.login ?? '').toLowerCase() === owner.toLowerCase());
  if (mine.length < comments.length) out(`ignored ${comments.length - mine.length} comment(s) not from ${owner}\n`);
  const { latest, unread } = readReplies(mine.filter((c) => !c.isMinimized));
  const shown = shownCards(view.body);

  let failed = false;
  for (const [id, segment] of unread) out(`could not read the answer for ${id}: "${safe(segment, 120)}"; reply like ${id}a, or "${id}: your own answer"\n`);
  for (const { answer, comment } of latest.values()) {
    const cards = openCards(root).filter((c) => c.id === answer.id);
    if (!cards.length) { out(`${answer.id} skipped: not an open card (already recorded, or unknown)\n`); continue; }
    const line = replyText(answer);
    const reasons = holds(answer, comment, cards, shown);
    if (reasons.length) {
      const command = answer.letter ? line : `${answer.id}: your answer`;
      out(`confirm ${answer.id} (${printable(reasons, cards).join(', ')}). Reply was "${safe(line, 200)}". To record it yourself: forge decide apply "${command}"\n`);
    } else if (!apply) {
      out(`would apply ${safe(line, 200)}\n`);
    } else {
      // One call per answer, so one refused answer does not block the others.
      try {
        applyAnswers(root, [line], localDate(now));
        out(`applied ${safe(line, 200)}; moved to DECISIONS.md\n`);
      } catch (e) {
        failed = true;
        out(`refused: ${local(e.message)}\n`);
      }
    }
  }
  if (!latest.size && !unread.size) out(`no answers from ${owner} on issue #${issue.number}\n`);
  else if (!apply) out('dry run: nothing was changed; add --apply to record the answers\n');
  return failed ? 1 : 0;
}

// ---------------------------------------------------------------------------- CLI
function parse(argv) {
  const [command, ...rest] = argv;
  const flags = { command, apply: false, repo: null, root: process.cwd() };
  for (let i = 0; i < rest.length; i += 1) {
    if (rest[i] === '--apply') flags.apply = true;
    else if ((rest[i] === '--repo' || rest[i] === '--root') && rest[i + 1]) flags[rest[i].slice(2)] = rest[++i];
    else return null;
  }
  if (command !== 'render' && command !== 'pull') return null;
  if (flags.repo !== null && !REPO.test(flags.repo)) return null;
  if (!flags.repo && (command === 'pull' || flags.apply)) return null;
  flags.root = resolve(flags.root);
  return flags;
}

export function main(argv, { gh = runGh, now = () => new Date(), out = (s) => process.stdout.write(s), err = (s) => process.stderr.write(s) } = {}) {
  const flags = parse(argv);
  if (!flags) { err(`${USAGE}\n`); return 2; }
  const { command, root, repo, apply } = flags;
  try {
    if (command === 'pull') return pull(root, repo, { gh, now: now(), out, apply });
    if (apply) publish(root, repo, { gh, now: now(), out });
    else out(`${renderIssue(root, { now: now() }).body}\n`);
    return 0;
  } catch (e) {
    err(`${e instanceof Refused ? 'REFUSED' : 'ERROR'}: ${local(e.message)}\n`);
    return 1;
  }
}

// Compare real paths: a launch through a symlinked or junctioned folder must still run the CLI.
function isMainModule() {
  try { return !!process.argv[1] && realpathSync(resolve(process.argv[1])) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
}
if (isMainModule()) process.exitCode = main(process.argv.slice(2));
