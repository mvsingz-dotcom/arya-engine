// One small door to the database: q(text, params) -> rows. Values always travel as parameters.
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
export { connect } from './db-url.mjs';

const DIR = new URL('../migrations/', import.meta.url);
export const migrations = () => readdirSync(fileURLToPath(DIR)).filter((f) => f.endsWith('.sql')).sort().map((f) => ({ name: f, sql: readFileSync(new URL(f, DIR), 'utf8') }));

/** A real Postgres in memory, for tests and dry runs. */
export async function memory() {
  const { PGlite } = await import('@electric-sql/pglite');
  const pg = new PGlite();
  for (const m of migrations()) await pg.exec(m.sql);
  await pg.exec('set search_path = mama, pg_catalog');
  const wrap = (s) => ({ q: async (t, p = []) => (await s.query(t, p)).rows, tx: (f) => (s === pg ? pg.transaction((x) => f(wrap(x))) : f(wrap(s))) });
  return { ...wrap(pg), end: () => pg.close(), as: (role) => pg.exec(`set session authorization ${role ?? 'postgres'}; set search_path = mama, pg_catalog`) };
}
