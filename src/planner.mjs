// Fills each baby's calendar: its own videos, its own clock, platform limits, the owner's rest day.
import { addDays, at, dayIn, resting } from './time.mjs';
import { LIMITS, LONG_SLOT, PLATFORMS, STAGGER_MIN } from './rules.mjs';

/** YouTube uploads per baby and day. Two of the hundred stay free for a retry. Under three, long videos wait. */
export const share = (babiesOnYoutube) => Math.floor((LIMITS.youtube.uploadsPerProjectDay - 2) / Math.max(1, babiesOnYoutube));

/** Shorts a baby may plan per day: its own target, squeezed fairly when all babies share YouTube's daily bucket. */
export function allowance(baby, everyone) {
  const c = baby.config, onYt = everyone.filter((b) => b.config.platforms.includes('youtube') && !b.paused).length;
  let max = Math.min(c.targets.shortsPerDay, ...c.platforms.map((p) => LIMITS[p].perAccountDay));
  if (c.platforms.includes('youtube') && onYt) {
    const each = share(onYt);
    max = Math.min(max, Math.max(0, each - (each >= 3 ? c.targets.longPerDay : 0)));
  }
  return max;
}

/** Best first, but never the same topic as the two before it when there is a choice. */
export function order(videos, recent = []) {
  const left = [...videos].sort((a, b) => b.quality - a.quality || Number(a.id) - Number(b.id)), out = [], last = [...recent];
  while (left.length) {
    let i = left.slice(0, 40).findIndex((v) => !last.slice(-2).includes(v.topic));
    if (i < 0) i = 0;
    const [v] = left.splice(i, 1);
    out.push(v); last.push(v.topic);
  }
  return out;
}

const fits = (platform, v) => !(LIMITS[platform].maxSec && v.seconds > LIMITS[platform].maxSec);
/** Fewer videos than slots: spread them over the day, and let each baby (`turn`) start at another slot, so a big family
 *  never wants to post everything at the same minute. */
export const spreadSlots = (slots, n, turn = 0) => (n >= slots.length ? slots : Array.from({ length: n }, (_, i) => slots[(Math.floor((i * slots.length) / n) + turn) % slots.length]).sort());
const list = (v) => (typeof v === 'string' ? JSON.parse(v) : v);

export async function plan(db, baby, everyone, now, days = 8) {
  const { config: c, slug } = baby, tz = c.timezone, today = dayIn(now, tz), out = { shorts: 0, longs: 0, rest: 0, empty: 0 };
  const onYt = everyone.filter((b) => b.config.platforms.includes('youtube') && !b.paused).length;
  const n = allowance(baby, everyone), slots = spreadSlots(list(baby.slots_now) ?? c.slots, n, Math.max(0, everyone.findIndex((b) => b.slug === slug)));
  const have = (await db.q(`select p.video, min(p.due_at) as due, v.kind, v.topic from posts p join videos v on v.id = p.video
      where p.baby = $1 and p.status <> 'cancelled' and p.due_at > $2 group by 1, 3, 4 order by 2`, [slug, new Date(now - 2 * 864e5)])).map((h) => ({ ...h, due: +new Date(h.due), day: dayIn(new Date(h.due), tz) }));
  const free = await db.q(`select id, title, topic, quality, seconds, kind from videos v where baby = $1 and status = 'ready'
      and not exists (select 1 from posts p where p.video = v.id and p.status <> 'cancelled')`, [slug]);
  const shorts = order(free.filter((v) => v.kind === 'short'), have.filter((h) => h.kind === 'short').map((h) => h.topic));
  const longs = free.filter((v) => v.kind === 'long');
  const rows = [], platforms = PLATFORMS.filter((p) => c.platforms.includes(p));
  const put = (v, base, where) => { for (const p of where) if (fits(p, v)) rows.push({ baby: slug, video: v.id, platform: p, due_at: new Date(+base + STAGGER_MIN[p] * 60000) }); };
  for (let d = 0; d < days; d++) {
    const day = addDays(today, d), there = have.filter((h) => h.day === day);
    let room = n - there.filter((h) => h.kind === 'short').length;
    for (const s of slots) {
      const when = at(day, s, tz, c.offsetMin);
      if (when <= now || room <= 0) continue;
      // The last copy goes out 20 minutes after the first: none of them may touch the rest day.
      if (resting(when) || resting(new Date(+when + 20 * 60000))) { out.rest++; continue; }
      if (there.some((h) => h.kind === 'short' && Math.abs(h.due - when) < 20 * 60000)) continue;
      const v = shorts.shift();
      if (!v) { out.empty++; continue; }
      put(v, when, platforms); out.shorts++; room--;
    }
    const when = at(day, LONG_SLOT, tz, c.offsetMin);
    if (c.targets.longPerDay && share(onYt) >= 3 && c.platforms.includes('youtube') && longs.length && when > now && !resting(when) && !there.some((h) => h.kind === 'long')) { put(longs.shift(), when, ['youtube']); out.longs++; }
  }
  if (rows.length) {
    await db.q(`insert into posts (baby, video, platform, due_at) select baby, video, platform, due_at
      from jsonb_to_recordset($1::text::jsonb) as t(baby text, video bigint, platform text, due_at timestamptz) on conflict do nothing`, [JSON.stringify(rows)]);
  }
  return out;
}

/** Days of finished, unposted shorts left. */
export async function bankDays(db, baby, everyone) {
  const [r] = await db.q(`select count(*)::int as n from videos v where baby = $1 and kind = 'short' and status = 'ready'
    and not exists (select 1 from posts p where p.video = v.id and p.status in ('posted','dry','claimed','unsure'))`, [baby.slug]);
  return { left: r.n, days: r.n / Math.max(1, allowance(baby, everyone)) };
}
