#!/usr/bin/env node
// The clock at home: the same beat() as the Cloudflare Worker, for a Mac mini, a Spark or any computer that stays on.
//   node --env-file=.env.local tools/clock.mjs          Run ONE clock, here or at Cloudflare. (Two would not post twice, only waste hours.)
import { awake, beat } from '../clock/index.mjs';
import { connect } from '../src/db-url.mjs';
import { tick } from '../src/mama.mjs';

const STEP = 5 * 60000;
let next = null;
for (;;) {
  await new Promise((r) => setTimeout(r, STEP - (Date.now() % STEP)));
  const now = new Date(Math.round(Date.now() / STEP) * STEP);
  if (!awake(now, next)) continue;
  const db = connect(process.env.CLOCK_DATABASE_URL);
  // At home she is started directly instead of through GitHub.
  const start = async () => { const m = connect(process.env.MAMA_DATABASE_URL); try { await tick(m, { now }); } finally { await m.end(); } };
  try { next = (await beat(db, process.env, now, fetch, process.env.ENGINE_TOKEN ? null : start)).next ?? +now + 864e5; console.log(now.toISOString(), 'ok'); } catch (e) { console.error(now.toISOString(), e.message); } finally { await db.end().catch(() => {}); }
}
