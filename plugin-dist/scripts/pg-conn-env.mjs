// pg-conn-env.mjs -- turn a postgres:// connection URI into discrete libpq environment variables.
//
// Why: libpq expands a connection URI only when it arrives as the `dbname` *parameter* (pg_dump
// -d / psql -d). A URI placed in the PGDATABASE *environment variable* is taken literally as a
// database name, so host/port/user fall back to their defaults (localhost:5432, the OS user).
// On a PC that also runs a local PostgreSQL service this silently points the backup at the local
// server, where pg_dump then waits on a password prompt until the runner's timeout kills it
// (nightly backup, 2026-11-30 .. 2026-12-04: "pg_dump failed").
//
// Credentials still travel only through the child environment (never argv), and every inherited
// PG* variable is dropped first so a stray PGHOST/PGSERVICE on the machine cannot redirect the
// connection. Errors never include the URI or any part of it.

const QUERY_TO_ENV = Object.freeze({
  sslmode: 'PGSSLMODE',
  sslrootcert: 'PGSSLROOTCERT',
  sslnegotiation: 'PGSSLNEGOTIATION',
  channel_binding: 'PGCHANNELBINDING',
  gssencmode: 'PGGSSENCMODE',
  connect_timeout: 'PGCONNECT_TIMEOUT',
  application_name: 'PGAPPNAME',
  options: 'PGOPTIONS',
  target_session_attrs: 'PGTARGETSESSIONATTRS',
});

export const DEFAULT_PG_DATABASE = 'postgres';

export function pgEnvFromUri(uri) {
  const raw = String(uri || '').trim();
  if (!raw) throw new Error('connection URI is empty');
  if (!/^postgres(ql)?:\/\//i.test(raw)) throw new Error('connection value must be a postgres:// or postgresql:// URI');
  let parsed;
  try { parsed = new URL(raw); } catch { throw new Error('connection URI is not parseable'); }
  const host = parsed.hostname.replace(/^\[(.*)\]$/, '$1');
  if (!host) throw new Error('connection URI has no host');
  if (host.includes(',')) throw new Error('multi-host connection URIs are not supported');
  let user;
  let password;
  let database;
  try {
    user = decodeURIComponent(parsed.username);
    password = decodeURIComponent(parsed.password);
    database = decodeURIComponent(parsed.pathname.replace(/^\//, ''));
  } catch { throw new Error('connection URI has invalid percent-encoding'); }
  if (database.includes('/')) throw new Error('connection URI path must be a single database name');
  const env = {
    PGHOST: host,
    PGPORT: parsed.port || '5432',
    PGDATABASE: database || DEFAULT_PG_DATABASE,
  };
  if (user) env.PGUSER = user;
  if (password) env.PGPASSWORD = password;
  for (const [key, value] of parsed.searchParams) {
    const envName = QUERY_TO_ENV[key];
    if (!envName) throw new Error(`connection URI parameter '${key}' is not supported`);
    env[envName] = value;
  }
  return env;
}

// Child environment for a libpq tool: the parent env minus every inherited PG* variable, plus the
// discrete variables derived from `uri`, plus `extra` (only applied where the URI did not set it).
export function libpqChildEnv(uri, baseEnv = process.env, extra = {}) {
  const env = {};
  for (const [key, value] of Object.entries(baseEnv)) {
    if (!/^PG[A-Z_]*$/.test(key)) env[key] = value;
  }
  const fromUri = pgEnvFromUri(uri);
  for (const [key, value] of Object.entries(extra)) {
    if (!(key in fromUri) && value !== undefined && value !== '') env[key] = String(value);
  }
  return Object.assign(env, fromUri);
}
