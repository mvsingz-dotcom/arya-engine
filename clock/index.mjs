// The clock: a Cloudflare Worker that wakes every 5 minutes, posts what is due, and watches over Mama.
// It has no address of its own: nobody can call it.
//
// Secrets (names only): CLOCK_DATABASE_URL (role mama_clock), ENGINE_REPO, ENGINE_TOKEN (may start one workflow),
// BANK_REPO, BANK_TOKEN (may read one private repo), TOKEN_KEY (opens the platform logins).
import { connect } from '../src/db-url.mjs';
import { alert, postDue } from '../src/poster.mjs';
import { githubBank } from '../src/storage.mjs';
import { startOnGitHub, watch } from '../src/watch.mjs';

export async function beat(db, env, now, fetchFn = fetch, start = null) {
  const [run] = await db.q(`insert into runs (job, started_at) values ('clock', $1) returning id`, [now]);
  const work = {}, wrong = [];
  // Posting and watching don't depend on each other: one failing never stops the other.
  try { work.posts = await postDue(db, { now, tokenKey: env.TOKEN_KEY, media: githubBank({ repo: env.BANK_REPO, token: env.BANK_TOKEN, fetchFn }), fetchFn }); } catch (e) { wrong.push(`posting: ${e.message}`); }
  try { work.mama = await watch(db, now, start ?? startOnGitHub({ repo: env.ENGINE_REPO, token: env.ENGINE_TOKEN, fetchFn })); } catch (e) { wrong.push(`watching: ${e.message}`); }
  // When is the next post? Kept outside the database, so the database can sleep until then (its free hours are limited).
  const [n] = await db.q(`select min(p.due_at) as next, (select count(*)::int from babies where status in ('dry_run','live')) as babies from posts p join babies b on b.slug = p.baby
      where p.status in ('planned','approved') and not b.paused and b.status in ('dry_run','live')`);
  work.next = n.next ? nextWake(+new Date(n.next), n.babies) : null;
  const reason = wrong.join('; ').slice(0, 400) || null;
  if (reason) await alert(db, 'critical', 'clock', `The clock had trouble: ${reason}`);
  await db.q(`update runs set finished_at = $2, ok = $3, work = $4::text::jsonb, reason = $5 where id = $1`, [run.id, now, !reason, JSON.stringify(work), reason]);
  if (reason) throw new Error(reason);
  return work;
}

/** Up to 3 babies: the exact 5 minute steps. More: quarter hours, otherwise the free database hours run out. */
export const nextWake = (due, babies) => { const step = (babies > 3 ? 15 : 5) * 60000; return Math.ceil(due / step) * step; };
/** Always at :00 and :30 (the watchdog), in between only when a post is due. */
export const awake = (now, next) => now.getUTCMinutes() % 30 === 0 || !next || Number(next) <= +now;

export default {
  async scheduled(event, env, ctx) {
    const now = new Date(event.scheduledTime);
    if (!awake(now, await env.STATE?.get('next'))) return;
    const db = connect(env.CLOCK_DATABASE_URL);
    try { const w = await beat(db, env, now); await env.STATE?.put('next', String(w.next ?? +now + 864e5)); } finally { ctx.waitUntil(db.end()); }
  },
};
