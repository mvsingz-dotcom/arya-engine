// Plays a whole week against a real (in memory) Postgres: the same Mama, clock, watchdog and gates, with a pretend clock on the wall.
import { tick } from './mama.mjs';
import { postDue } from './poster.mjs';
import { watch } from './watch.mjs';

/**
 * mamaWorks(t) false = her computer is off at that moment. The clock wakes every 5 minutes, like the real one.
 * Returns what happened, with the facts checked from the database afterwards, not from the run's own counters.
 */
export async function week(db, { from, days = 7, mamaWorks = () => true, inbox = null, refill = null } = {}) {
  const out = { mama: 0, red: 0, clock: 0, clockMs: 0, mamaMs: 0, slowestMama: 0, restarts: 0 };
  const run = async (now) => {
    if (!mamaWorks(now)) return; // the order was sent, nobody is home
    const t = performance.now();
    try { await tick(db, { now, inbox, refill }); out.mama++; } catch (e) { out.red++; out.lastRed = e.message; }
    const ms = performance.now() - t; out.mamaMs += ms; out.slowestMama = Math.max(out.slowestMama, ms);
  };
  await run(from);
  for (let m = 5; m < days * 1440; m += 5) {
    const now = new Date(+from + m * 60000), t = performance.now();
    await postDue(db, { now, media: null, fetchFn: () => { throw new Error('a rehearsal never uses the network'); } });
    out.clockMs += performance.now() - t; out.clock++;
    if (m % 30 === 0) { const w = await watch(db, now, () => run(now)); if (w.started) out.restarts++; }
  }
  out.posts = Object.fromEntries((await db.q(`select status, count(*)::int as n from posts group by 1 order by 1`)).map((r) => [r.status, r.n]));
  out.perBaby = await db.q(`select baby, count(distinct video)::int as videos, count(*)::int as posts from posts where status = 'dry' group by 1 order by 1`);
  // Laws that must hold whatever happened.
  const n = async (sql) => (await db.q(sql))[0].n;
  out.broken = [];
  if (await n(`select count(*)::int as n from (select platform, video from posts where status in ('dry','posted') group by 1, 2 having count(*) > 1) x`)) out.broken.push('a video went out twice');
  if (await n(`select count(*)::int as n from posts p join videos v on v.id = p.video where v.baby <> p.baby`)) out.broken.push('a baby used a sister\'s video');
  if (await n(`select count(*)::int as n from posts p join videos v on v.id = p.video where p.status in ('dry','posted') and v.status <> 'ready'`)) out.broken.push('something went out without passing the gates');
  if (await n(`select count(*)::int as n from (select (done_at at time zone 'America/Los_Angeles')::date, count(*) from posts where platform = 'youtube' and status in ('dry','posted') group by 1 having count(*) > 100) x`)) out.broken.push('more than 100 YouTube uploads in a day');
  return out;
}
