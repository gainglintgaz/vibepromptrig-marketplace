#!/usr/bin/env node

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';

import { DEFAULT_LEDGER, parseLedger, taskMatches, unverified } from './assumption-ledger.mjs';
import { GATE_MESSAGES, RISK_CLASSES, draftDisagreementCard, reviewGate } from './review-gate.mjs';

function parse(argv) {
  const allowed = new Set(['--scope', '--desc', '--env', '--source-sha', '--work-author', '--criteria-file', '--commands-file', '--gaps-file', '--production-file', '--assumptions-file', '--risk', '--review-file', '--waiver-file', '--output', '--root']);
  const result = {};
  for (let i = 0; i < argv.length; i += 2) {
    const key = argv[i], value = argv[i + 1];
    if (!allowed.has(key) || !value || value.startsWith('--')) throw new Error(`unsupported or incomplete argument: ${key ?? '(missing)'}`);
    result[key.slice(2)] = value;
  }
  for (const key of ['scope', 'desc', 'env', 'source-sha', 'work-author', 'risk', 'criteria-file', 'commands-file', 'gaps-file', 'output']) {
    if (!result[key]) throw new Error(`--${key} is required; the generator never invents release evidence`);
  }
  if (!['local', 'ci', 'staging', 'production'].includes(result.env)) throw new Error('--env must be exactly local, ci, staging, or production');
  if (!RISK_CLASSES.includes(result.risk)) throw new Error('--risk must be exactly W0, W1, W2, or W3');
  if (result.env === 'production' && !result['production-file']) throw new Error('--production-file is required for production evidence manifests');
  return result;
}

function git(root, args) { return execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim(); }
function safePath(root, value, label) {
  if (isAbsolute(value) || value.split(/[\\/]/).includes('..')) throw new Error(`${label} must be a repository-relative path`);
  const absolute = resolve(root, value), rel = relative(root, absolute);
  if (rel === '..' || rel.startsWith(`..${sep}`)) throw new Error(`${label} must stay inside the repository`);
  const realRoot = realpathSync(root);
  let probe = absolute;
  while (!existsSync(probe) && dirname(probe) !== probe) probe = dirname(probe);
  if (existsSync(probe)) {
    if (probe === absolute && lstatSync(probe).isSymbolicLink()) throw new Error(`${label} must not be a symbolic link`);
    const realProbe = realpathSync(probe), realRel = relative(realRoot, realProbe);
    if (realRel === '..' || realRel.startsWith(`..${sep}`)) throw new Error(`${label} resolves outside the repository`);
  }
  return absolute;
}

try {
  const args = parse(process.argv.slice(2));
  const root = resolve(args.root || process.cwd());
  const destination = safePath(root, args.output, '--output');
  if (!/^[0-9a-f]{40}$/.test(args['source-sha'])) throw new Error('--source-sha must be a full 40-character lowercase SHA');
  git(root, ['cat-file', '-e', `${args['source-sha']}^{commit}`]);
  const head = git(root, ['rev-parse', 'HEAD']);
  if (args['source-sha'] !== head) throw new Error('--source-sha must equal current HEAD; ancestor receipts are stale');
  const readJson = (file, label) => JSON.parse(readFileSync(safePath(root, file, label), 'utf8'));
  // Unverified assumptions travel with the manifest. A named ledger must exist; the default one is
  // picked up when present so it cannot be left off by forgetting a flag.
  const ledger = args['assumptions-file'] || (existsSync(resolve(root, DEFAULT_LEDGER)) ? DEFAULT_LEDGER : null);
  const parsed = ledger ? parseLedger(readFileSync(safePath(root, ledger, '--assumptions-file'), 'utf8')) : null;
  // A ledger left over from another task is still listed, but the manifest says it did not match.
  const matched = parsed ? taskMatches(parsed.task, args.scope, args.desc) : false;
  // The second-model verdict and the owner waiver stay separate files, bound here by digest.
  const bound = (file, label) => {
    if (!file) return null;
    const full = safePath(root, file, label), bytes = readFileSync(full);
    return { record: JSON.parse(bytes.toString('utf8')), ref: { path: relative(root, full).split(sep).join('/'), sha256: createHash('sha256').update(bytes).digest('hex') } };
  };
  const review = bound(args['review-file'], '--review-file');
  const waiver = bound(args['waiver-file'], '--waiver-file');
  const gate = reviewGate({ riskClass: args.risk, sha: args['source-sha'], scope: args.scope, workAuthor: args['work-author'], verdict: review?.record, waiver: waiver?.record });
  if (!gate.ok) {
    if (gate.reason === 'SECOND_REVIEW_HELD') {
      console.log(draftDisagreementCard({ id: 'D?', date: new Date().toISOString().slice(0, 10), record: review.record }));
      console.log(`Draft only. Number it and add it to PENDING_APPROVALS.md: review-gate.mjs card ${args['review-file']} --write`);
    }
    throw new Error(GATE_MESSAGES[gate.reason]);
  }
  const created = new Date();
  const receipt = {
    schema_version: 3,
    scope_id: args.scope,
    scope_description: args.desc,
    source_commit_sha: args['source-sha'],
    environment: args.env,
    risk_class: args.risk,
    work_author_id: args['work-author'],
    created_at: created.toISOString(),
    expires_at: new Date(created.getTime() + 7 * 24 * 60 * 60_000).toISOString(),
    acceptance_criteria: readJson(args['criteria-file'], '--criteria-file'),
    verification_records: readJson(args['commands-file'], '--commands-file'),
    known_gaps: readJson(args['gaps-file'], '--gaps-file'),
    ...(parsed ? { unverified_assumptions: unverified(parsed), assumption_ledger: { task: parsed.task, task_matched: matched } } : {}),
    ...(review ? { second_model_review: review.ref } : {}),
    ...(waiver ? { owner_waiver: waiver.ref } : {}),
    ...(args['production-file'] ? { production_verification: readJson(args['production-file'], '--production-file') } : {}),
  };
  mkdirSync(dirname(destination), { recursive: true });
  writeFileSync(destination, `${JSON.stringify(receipt, null, 2)}\n`, 'utf8');
  console.log(`Evidence manifest generated: ${destination}`);
  if (parsed && !matched) console.log('Assumption ledger: its Task: line could not be matched to --scope or --desc; check the listed lines belong to this work.');
  console.log('This records internal evidence integrity only; it does not prove execution, independent review, approval, or completion.');
} catch (error) {
  console.error(`ERROR: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}
