#!/usr/bin/env node
// One hour of Mama: node --env-file=.env.local tools/mama.mjs        (add --loop to stay and work every hour)
// This log can be public, so it shows counts only: no names, no titles, no reasons that could hold them.
import { connect } from '../src/db-url.mjs';
import { tick } from '../src/mama.mjs';
import { readInbox } from '../src/stories.mjs';

async function hour() {
  const { MAMA_DATABASE_URL: url, BANK_REPO: repo, BANK_TOKEN: token } = process.env;
  const db = connect(url);
  try {
    const w = await tick(db, { inbox: repo && token ? () => readInbox({ repo, token }) : null });
    console.log(w.stopped ? 'stopped by the owner' : `looked after ${w.checked} of ${w.babies}, ${w.each.reduce((n, b) => n + (b.next ?? 0), 0)} posts ahead, ${w.gates.ready} passed the gates, ${w.gates.blocked} stopped`);
    return true;
  } catch (e) { console.error(url ? `Mama's hour failed (${e.name}). The reason is in the table "runs".` : 'MAMA_DATABASE_URL is not set'); return false; } finally { await db.end(); }
}
if (process.argv.includes('--loop')) for (;;) { await hour().catch(() => {}); await new Promise((r) => setTimeout(r, 36e5 - (Date.now() % 36e5))); }
else process.exit((await hour().catch((e) => { console.error(e.message); return false; })) ? 0 : 1);
