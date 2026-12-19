// What the numbers say. Mama may move posting times (inside fixed borders) and pause a baby. Everything else is an idea for the owner.
import { allowance, bankDays } from './planner.mjs';
import { alert } from './poster.mjs';
import { json } from './gates.mjs';

const min = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3)), hm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const FIRST = min('07:00'), LAST = min('21:00'), GAP = 45;

/** Moves the weakest slot next to the strongest one. At most one move a week, needs 14 days of numbers and 5 posts per slot. */
export function betterSlots(slots, stats) {
  const s = slots.map((t) => ({ t, ...(stats[t] ?? { n: 0, views: 0 }) }));
  if (s.some((x) => x.n < 5)) return null;
  const by = [...s].sort((a, b) => b.views - a.views), best = by[0], worst = by.at(-1);
  if (best.views < worst.views * 1.5) return null; // no clear winner: leave it alone
  const rest = slots.filter((t) => t !== worst.t);
  for (const d of [GAP, -GAP, 60, -60, 75, -75]) { const m = min(best.t) + d; if (m >= FIRST && m <= LAST && rest.every((t) => Math.abs(min(t) - m) >= GAP)) return { slots: [...rest, hm(m)].sort(), from: worst.t, to: hm(m) }; }
  return null;
}
export async function learnSlots(db, baby, now) {
  const slots = json(baby.slots_now) ?? baby.config.slots;
  const [age] = await db.q(`select count(distinct day)::int as days from numbers where baby = $1`, [baby.slug]);
  if (age.days < 14) return null;
  const [last] = await db.q(`select 1 from runs where job = $1 and started_at > $2`, [`slots:${baby.slug}`, new Date(now - 7 * 864e5)]);
  if (last) return null;
  const rows = await db.q(`select to_char(p.due_at at time zone $2 - make_interval(mins => $3), 'HH24:MI') as slot, count(*)::int as n, avg(x.v)::float as views from (select video, sum(views) as v from numbers where baby = $1 group by video) x
      join posts p on p.video = x.video and p.status = 'posted' and p.platform = 'tiktok' group by 1`, [baby.slug, baby.config.timezone, baby.config.offsetMin]);
  const move = betterSlots(slots, Object.fromEntries(rows.map((r) => [r.slot, r])));
  if (move) { await db.q(`update babies set slots_now = $2::text::jsonb where slug = $1`, [baby.slug, JSON.stringify(move.slots)]); await db.q(`insert into runs (job, finished_at, ok, work) values ($1, now(), true, $2::text::jsonb)`, [`slots:${baby.slug}`, JSON.stringify({ from: move.from, to: move.to })]); }
  return move;
}

/** Reach collapse: the last 3 days under a quarter of the 14 before, with enough posts to mean something. */
export async function watchReach(db, baby, now) {
  const [r] = await db.q(`with d as (select day, sum(views) as v from numbers where baby = $1 and day >= $2::date - 17 and day < $2::date group by day)
    select (select avg(v) from d where day >= $2::date - 3)::float as fresh, (select avg(v) from d where day < $2::date - 3)::float as before, (select count(*) from d)::int as days`, [baby.slug, now]);
  if (r.days < 14 || !(r.before >= 1000) || r.fresh >= r.before / 4) return false;
  await db.q(`update babies set paused = true, pause_reason = 'views fell suddenly' where slug = $1`, [baby.slug]);
  await alert(db, 'critical', 'reach_collapse', `Views fell from about ${Math.round(r.before)} to ${Math.round(r.fresh)} a day, so this baby is paused. Check the account for a warning.`, baby.slug);
  return true;
}

/** Topics that win clearly in one baby become an idea for each sister on the same niche, inside her own style. Never applied alone. */
export async function shareWins(db, list) {
  const rows = await db.q(`select v.baby, v.topic, count(distinct v.id)::int as n, (sum(x.views) / count(distinct v.id))::float as mean from numbers x join videos v on v.id = x.video group by 1, 2`);
  let made = 0;
  for (const b of list) {
    const mine = rows.filter((r) => r.baby === b.slug && r.n >= 5).sort((x, y) => y.mean - x.mean);
    if (mine.length < 3 || mine[0].mean < 1.5 * (mine.reduce((s, r) => s + r.mean, 0) / mine.length)) continue;
    for (const sister of list.filter((s) => s.slug !== b.slug && s.config.niche === b.config.niche)) {
      const idea = `Make more "${mine[0].topic}" stories for ${sister.name}, told her own way. They win for ${b.name}.`;
      if ((await db.q(`select 1 from ideas where idea = $1`, [idea])).length) continue;
      await db.q(`insert into ideas (baby, idea, evidence) values ($1, $2, $3::text::jsonb)`, [sister.slug, idea, JSON.stringify({ from: b.slug, topic: mine[0].topic, videos: mine[0].n, average: Math.round(mine[0].mean) })]); made++;
    }
  }
  return made;
}

export async function report(db, day, list) {
  const each = [];
  for (const b of list) {
    const [p] = await db.q(`select count(*) filter (where status = 'posted')::int as posted, count(*) filter (where status = 'dry')::int as dry, count(*) filter (where status in ('failed','unsure'))::int as trouble from posts where baby = $1 and (due_at at time zone $2)::date = $3::date`, [b.slug, b.config.timezone, day]);
    const nums = await db.q(`select platform, sum(views)::int as views, sum(watch_seconds)::int as watch, sum(likes)::int as likes, sum(shares)::int as shares from numbers where baby = $1 and day = $2::date group by platform`, [b.slug, day]);
    const bank = await bankDays(db, b, list), body = { name: b.name, ...p, bankDays: +bank.days.toFixed(1), perDay: allowance(b, list), paused: b.paused, numbers: nums };
    await db.q(`insert into reports (day, baby, body) values ($1, $2, $3::text::jsonb) on conflict (day, baby) do update set body = excluded.body`, [day, b.slug, JSON.stringify(body)]);
    each.push(body);
  }
  const sum = (k) => each.reduce((t, b) => t + b[k], 0);
  const family = { babies: each.length, posted: sum('posted'), dry: sum('dry'), trouble: sum('trouble'), views: each.reduce((t, b) => t + b.numbers.reduce((s, n) => s + n.views, 0), 0), lowestBank: each.length ? Math.min(...each.map((b) => b.bankDays)) : null };
  await db.q(`insert into reports (day, baby, body) values ($1, '', $2::text::jsonb) on conflict (day, baby) do update set body = excluded.body`, [day, JSON.stringify(family)]);
  return family;
}
