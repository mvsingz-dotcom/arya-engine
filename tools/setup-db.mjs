#!/usr/bin/env node
// Prepares an empty Postgres (Neon) once: tables, rules and three small logins. Safe to run again: it only adds what is missing.
//   put ADMIN_DATABASE_URL in .env.local, then:  node --env-file=.env.local tools/setup-db.mjs
// The three logins are written into .env.local (git never sees that file) and never shown on the screen.
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import postgres from 'postgres';
import { migrations } from '../src/db.mjs';

export const ROLES = { mama_engine: 'MAMA_DATABASE_URL', mama_clock: 'CLOCK_DATABASE_URL', arya_page: 'ARYA_DATABASE_URL' };
/** The same address with another login. */
export function loginUrl(admin, role, password) { const u = new URL(admin); u.username = role; u.password = password; return u.href; }
export function putEnv(text, values) {
  const lines = text.split('\n').filter((l) => l.trim() && !Object.keys(values).some((k) => l.startsWith(`${k}=`)));
  return `${[...lines, ...Object.entries(values).map(([k, v]) => `${k}=${v}`)].join('\n')}\n`;
}

if (process.argv[1]?.endsWith('setup-db.mjs')) {
  const admin = process.env.ADMIN_DATABASE_URL, file = '.env.local';
  if (!admin) { console.error('ADMIN_DATABASE_URL is not set in .env.local'); process.exit(1); }
  const sql = postgres(admin, { max: 1, onnotice: () => {} });
  try {
    const [{ other }] = await sql`select count(*)::int as other from information_schema.tables where table_schema = 'public' and table_name <> 'mama_migrations'`;
    if (other > 0) throw new Error('this database already holds other tables. Mama needs her own new Neon project.');
    await sql`create table if not exists public.mama_migrations (name text primary key, at timestamptz not null default now())`;
    for (const m of migrations()) {
      if ((await sql`select 1 from public.mama_migrations where name = ${m.name}`).length) { console.log(`${m.name}: already there`); continue; }
      await sql.begin(async (t) => { await t.unsafe(m.sql); await t`insert into public.mama_migrations (name) values (${m.name})`; });
      console.log(`${m.name}: done`);
    }
    const urls = {};
    for (const [role, key] of Object.entries(ROLES)) {
      if (process.env[key]) continue;
      const password = randomBytes(24).toString('hex'); // hex only, so it is safe inside the statement
      await sql.unsafe(`alter role ${role} login password '${password}'`);
      urls[key] = loginUrl(admin, role, password);
    }
    if (!process.env.TOKEN_KEY) urls.TOKEN_KEY = randomBytes(32).toString('base64');
    if (Object.keys(urls).length) writeFileSync(file, putEnv(existsSync(file) ? readFileSync(file, 'utf8') : '', urls), { mode: 0o600 });
    console.log(`ready. Written to ${file}: ${Object.keys(urls).join(', ') || 'nothing new'}`);
  } catch (e) { console.error(e.message); process.exitCode = 1; } finally { await sql.end(); }
}
