// Mama's hour. She reads, plans, checks and reports. She never posts (the clock does) and never changes her own rules.
//
// No fake greens: a run only counts as good when it can show what it did. Anything else throws, with the reason,
// so the job turns red, the heartbeat stays old and the watchdog notices.
import { runGates } from './gates.mjs';
import { learnSlots, report, shareWins, watchReach } from './learn.mjs';
import { bankDays, plan } from './planner.mjs';
import { alert } from './poster.mjs';
import { babies } from './registry.mjs';
import { BANK } from './rules.mjs';
import { takeInbox } from './stories.mjs';
import { addDays, dayIn, mondayOf, resting, weekday } from './time.mjs';

export const HOME = 'America/Chicago'; // the owner's clock, for Sundays and Mondays
export const TOKEN_WARN_DAYS = 7;

export async function tick(db, { now = new Date(), inbox = null, refill = null, home = HOME } = {}) {
  const [run] = await db.q(`insert into runs (job, started_at) values ('mama', $1) returning id`, [now]);
  try {
    const work = await hour(db, { now, inbox, refill, home });
    prove(work);
    await db.q(`update runs set finished_at = $2, ok = true, work = $3::text::jsonb where id = $1`, [run.id, now, JSON.stringify(work)]);
    return work;
  } catch (e) {
    await db.q(`update runs set finished_at = $2, ok = false, reason = $3 where id = $1`, [run.id, now, String(e.message).slice(0, 400)]).catch(() => {});
    throw e;
  }
}

/** What an honest run must be able to show. */
export function prove(w) {
  if (w.stopped) return; // the owner pulled the global switch: doing nothing is the job
  if (!w.babies) throw new Error('no baby is awake: there was nothing to work on');
  if (w.checked !== w.babies) throw new Error(`only ${w.checked} of ${w.babies} babies were looked after`);
  for (const b of w.each) if (!b.paused && !b.next && !b.why) throw new Error(`${b.slug} has nothing planned and nobody knows why`);
}

async function hour(db, { now, inbox, refill, home }) {
  const [s] = await db.q('select stop_all from settings');
  if (s.stop_all) return { stopped: true, babies: 0 };
  const list = await babies(db), out = { babies: list.length, checked: 0, each: [] };

  if (inbox) { try { out.inbox = await takeInbox(db, await inbox()); } catch (e) { out.inbox = { error: e.message }; await alert(db, 'warning', 'inbox', `Mama can't read the story inbox: ${e.message}`); } }
  out.gates = await runGates(db);

  for (const b of list) {
    const row = { slug: b.slug, paused: b.paused };
    if (!b.paused && b.status === 'live' && await watchReach(db, b, now)) { b.paused = true; row.paused = true; }
    if (!b.paused) {
      await learnSlots(db, b, now);
      row.planned = await plan(db, b, list, now);
      const bank = await bankDays(db, b, list);
      row.bank = +bank.days.toFixed(1);
      if (bank.days < BANK.speedUpDays && b.config.targets.shortsPerDay > 0) {
        // First she tries to fill it herself. The owner hears about it only when that didn't work.
        let filled = false;
        if (refill) { try { filled = await refill(b, Math.ceil((BANK.wantDays - bank.days) * b.config.targets.shortsPerDay)); } catch (e) { row.refill = e.message; } }
        if (!filled) await alert(db, bank.left ? 'warning' : 'critical', 'bank_low', bank.left ? `Only ${bank.days.toFixed(1)} days of videos left, and Mama can't make more by herself yet.` : 'The video bank is empty. Posting stops until there are new videos.', b.slug);
      } else if (bank.days >= BANK.wantDays) await db.q(`update alerts set closed_at = $2 where kind = 'bank_low' and baby = $1 and closed_at is null`, [b.slug, now]);
      const [n] = await db.q(`select count(*)::int as n from posts where baby = $1 and status in ('planned','approved') and due_at > $2`, [b.slug, now]);
      row.next = n.n;
      if (!n.n) row.why = bank.left === 0 ? 'the bank is empty' : b.config.targets.shortsPerDay === 0 ? 'no daily target yet' : row.planned.rest && !row.planned.empty ? 'rest days only' : null;
    }
    out.checked++; out.each.push(row);
  }

  out.week = await sunday(db, list, now, home);
  await tokenWatch(db, now);
  await answerBack(db, now);
  const yesterday = addDays(dayIn(now, home), -1);
  if (!(await db.q(`select 1 from reports where day = $1 and baby = ''`, [yesterday])).length) { out.report = await report(db, yesterday, list); out.ideas = await shareWins(db, list); }
  await db.q(`delete from runs where started_at < $1`, [new Date(now - 60 * 864e5)]).catch(() => {}); // not allowed in the cloud role: harmless
  return out;
}

/** Sunday: show next week and two samples per baby. Monday without an answer: babies whose style was approved before carry on. */
export async function sunday(db, list, now, home = HOME) {
  const today = dayIn(now, home), monday = weekday(today) === 0 ? addDays(today, 1) : mondayOf(today);
  const [have] = await db.q('select status from weeks where monday = $1', [monday]);
  if (!have && !resting(now)) {
    const samples = [];
    for (const b of list.filter((x) => !x.paused)) {
      for (const v of await db.q(`select v.code, v.title, v.seconds, min(p.due_at) as at from posts p join videos v on v.id = p.video where p.baby = $1 and p.status = 'planned' and p.due_at >= $2 and v.kind = 'short' group by v.id order by v.quality desc, at limit 2`, [b.slug, new Date(`${monday}T00:00:00Z`)])) samples.push({ baby: b.slug, name: b.name, ...v });
    }
    if (samples.length) {
      await db.q(`insert into weeks (monday, samples) values ($1, $2::text::jsonb) on conflict do nothing`, [monday, JSON.stringify(samples)]);
      await alert(db, 'info', 'sunday', 'Next week is ready for your Sunday tap.');
    }
    return 'asked';
  }
  if (have?.status === 'asked' && weekday(today) !== 0) {
    await db.q(`update weeks set status = 'auto', answered_at = $2 where monday = $1 and status = 'asked'`, [monday, now]);
    have.status = 'auto';
  }
  if (have && ['approved', 'auto'].includes(have.status)) {
    // Posts planned after the tap belong to the same week. A baby that was never approved stays quiet.
    await db.q(`update posts p set status = 'approved' from babies b where b.slug = p.baby and b.taste_ok and p.status = 'planned' and p.due_at < $1`, [new Date(Date.parse(`${monday}T00:00:00Z`) + 8 * 864e5)]);
    await db.q(`update alerts set closed_at = $1 where kind = 'sunday' and closed_at is null`, [now]);
  }
  return have?.status ?? 'none';
}

export async function tokenWatch(db, now) {
  for (const a of await db.q(`select baby, platform, token_expires_at from accounts where status = 'connected' and token_expires_at < $1`, [new Date(+now + TOKEN_WARN_DAYS * 864e5)])) {
    const days = Math.floor((new Date(a.token_expires_at) - now) / 864e5);
    await alert(db, days < 1 ? 'critical' : 'warning', `login_${a.platform}`, days < 0 ? `The ${a.platform} login has run out. Connect it again.` : `The ${a.platform} login runs out in ${days} days. Connect it again before then.`, a.baby);
  }
}

/** Planned comment answers stay plans while a baby is in dry run. Really sending them needs a stronger login, decided by the owner. */
const answerBack = (db) => db.q(`update comments c set status = 'dry' from babies b where b.slug = c.baby and b.status = 'dry_run' and c.status = 'open' and c.plan in ('reply','hide')`);
