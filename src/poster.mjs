// Posts what is due, once. Web standard code only: the same file runs in Node and in the Cloudflare clock.
//
// Really posting needs ALL of: live_allowed, no global stop, the baby is live and not paused, the week was approved,
// the account is connected, the platform has room, and it isn't the owner's rest day. Otherwise: a dry run or a wait.
import { adapters } from './adapters/index.mjs';
import { LIMITS, UNITS } from './rules.mjs';
import { resting } from './time.mjs';
import { lock, unlock } from './vault.mjs';

const json = (v) => (typeof v === 'string' ? JSON.parse(v) : v);
const TROUBLE = /strike|suspend|banned|terminated|spam_risk(?!_too_many)|account.*(closed|disabled)|policy violation/i;
// 4 at a time: the free clock may make 50 web calls per wake up, and one post needs up to 13.
export const LATE_MIN = 90, TRIES = 3;

export async function alert(db, level, kind, message, baby = null) {
  await db.q(`insert into alerts (level, baby, kind, message) values ($1, $2, $3, $4) on conflict do nothing`, [level, baby, kind, String(message).slice(0, 400)]);
}
export const spend = (db, day, what, who, amount) => db.q(`insert into used (day, what, who, amount) values ($1, $2, $3, $4)
  on conflict (day, what, who) do update set amount = used.amount + excluded.amount`, [day, what, who, amount]);
const spent = async (db, day, what, who = null) => Number((await db.q(`select coalesce(sum(amount), 0) as n from used where day = $1 and what = $2 and ($3::text is null or who = $3::text)`, [day, what, who]))[0].n);
// YouTube's day turns over at midnight Pacific. One clock for all platforms keeps the count simple and strict.
export const quotaDay = (now) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(now);

export async function postDue(db, { now = new Date(), tokenKey, media, fetchFn = fetch, max = 4 } = {}) {
  const out = { posted: 0, dry: 0, waited: 0, failed: 0, late: 0, unsure: 0 };
  const [s] = await db.q('select stop_all, live_allowed from settings');
  if (s.stop_all) return { ...out, stopped: true };
  if (resting(now)) return { ...out, resting: true };

  // Somebody claimed it and never came back: it may or may not be online. Never guess, never post twice.
  const lost = await db.q(`update posts set status = 'unsure', error = 'the run stopped in the middle' where status = 'claimed' and claimed_at < $1 returning id, baby`, [new Date(now - 30 * 60000)]);
  for (const p of lost) { out.unsure++; await alert(db, 'warning', 'unsure_post', `Post ${p.id} stopped in the middle. Look on the platform before posting it again.`, p.baby); }
  // Too late for its slot: the video goes back to the planner instead of being dumped in a row with others.
  out.late = (await db.q(`update posts set status = 'cancelled', error = 'missed its time' where status in ('planned','approved') and due_at < $1 returning id`, [new Date(now - LATE_MIN * 60000)])).length;

  // "for update skip locked": two clocks at the same moment can never take the same post.
  const mine = await db.q(`update posts set status = 'claimed', claimed_at = $1, tries = tries + 1 where id in (
      select p.id from posts p join babies b on b.slug = p.baby join videos v on v.id = p.video
      where p.due_at <= $1 and not b.paused and v.status = 'ready'
        and ((b.status = 'dry_run' and p.status in ('planned','approved')) or (b.status = 'live' and p.status = 'approved'))
      order by p.due_at, p.id limit $2 for update of p skip locked) returning *`, [now, max]);
  const day = quotaDay(now);
  for (const p of mine.sort((a, b) => a.due_at - b.due_at || Number(a.id) - Number(b.id))) {
    const [b] = await db.q(`select b.status, b.paused, b.made_for_kids, b.config, v.title, v.kind, v.seconds, v.asset, v.bytes, v.meta
      from babies b join videos v on v.baby = b.slug where b.slug = $1 and v.id = $2`, [p.baby, p.video]);
    const back = async (why, min = 15) => { await db.q(`update posts set status = $2, error = $3, due_at = $4 where id = $1`, [p.id, b.status === 'live' ? 'approved' : 'planned', why, new Date(+now + min * 60000)]); };
    const later = async (why, min) => { out.waited++; await back(why, min); };
    try {
      if (b.paused) { await later('paused'); continue; } // paused between the claim and now
      const a = adapters[p.platform];
      const payload = a.build({ baby: { madeForKids: b.made_for_kids, language: json(b.config).language }, video: { title: b.title, kind: b.kind, seconds: b.seconds, meta: json(b.meta) } });
      if (await spent(db, day, `posts_${p.platform}`, p.baby) >= LIMITS[p.platform].perAccountDay) { await later('daily limit of the account'); continue; }
      if (p.platform === 'youtube' && (await spent(db, day, 'posts_youtube') >= LIMITS.youtube.uploadsPerProjectDay || await spent(db, day, 'youtube_units') + UNITS.thumbnail > LIMITS.youtube.unitsPerProjectDay)) { await later('daily limit of the Google project', 60); continue; }

      if (b.status !== 'live' || !s.live_allowed) {
        await db.q(`update posts set status = 'dry', done_at = $2, payload = $3::text::jsonb where id = $1`, [p.id, now, JSON.stringify(payload)]);
        await spend(db, day, `posts_${p.platform}`, p.baby, 1);
        out.dry++;
        continue;
      }
      const [acc] = await db.q(`select baby, platform, external_id, token_enc from accounts where baby = $1 and platform = $2 and status = 'connected'`, [p.baby, p.platform]);
      if (!acc) { await later('account not connected', 24 * 60); continue; }
      let token = await unlock(acc.token_enc, acc, tokenKey);
      if (a.refresh && token.expires_at < +now + 10 * 60000) {
        token = await a.refresh(token, fetchFn, now); // some platforms change the refresh token every time: keep it BEFORE using it
        await db.q(`update accounts set token_enc = $3, token_expires_at = $4 where baby = $1 and platform = $2`, [p.baby, p.platform, await lock(token, acc, tokenKey), new Date(token.refresh_expires_at ?? token.expires_at)]);
      }
      const r = await a.send({ payload, token, account: acc, media: await media(b.asset, Number(b.bytes)), fetchFn });
      if (!r?.id) throw Object.assign(new Error('the platform gave no id back'), { maybeSent: true }); // no id, no success
      await db.q(`update posts set status = 'posted', done_at = $2, remote_id = $3, payload = $4::text::jsonb, error = $5 where id = $1`, [p.id, now, String(r.id), JSON.stringify(payload), r.note ?? null]);
      await spend(db, day, `posts_${p.platform}`, p.baby, 1);
      if (p.platform === 'youtube') await spend(db, day, 'youtube_units', p.baby, r.units ?? 1);
      out.posted++;
    } catch (e) {
      const why = String(e?.message ?? e).slice(0, 300);
      out.failed++;
      if (TROUBLE.test(why)) {
        await db.q(`update babies set paused = true, pause_reason = $2 where slug = $1`, [p.baby, `${p.platform} warned us`]);
        await alert(db, 'critical', 'platform_warning', `${p.platform} warned us, so this baby is paused: ${why}`, p.baby);
      }
      if (e?.maybeSent) {
        await db.q(`update posts set status = 'unsure', error = $2 where id = $1`, [p.id, why]);
        await alert(db, 'warning', 'unsure_post', `Post ${p.id} on ${p.platform} may be online. Look before posting it again.`, p.baby);
      } else if (p.tries >= TRIES) {
        await db.q(`update posts set status = 'failed', error = $2 where id = $1`, [p.id, why]);
        await alert(db, 'warning', 'post_failed', `${p.platform} refused a post ${TRIES} times: ${why}`, p.baby);
      } else await back(why);
    }
  }
  return out;
}
