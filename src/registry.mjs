// The form for a new baby. One JSON file in, one row out. No new code is ever needed for a baby.
import { PLATFORMS, SLOTS } from './rules.mjs';

const text = (v, max = 4000) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;
const CHECKS = {
  slug: (v) => /^[a-z][a-z0-9_]{1,29}$/.test(v ?? ''),
  name: (v) => text(v, 60), niche: (v) => text(v, 200), language: (v) => /^[a-z]{2}(-[A-Z]{2})?$/.test(v ?? ''), audience: (v) => text(v, 300), angle: (v) => text(v, 600),
  timezone: (v) => { try { new Intl.DateTimeFormat('en', { timeZone: v }); return text(v); } catch { return false; } },
  style: (v) => text(v?.guide, 20000) && text(v?.bible, 20000),
  voice: (v) => text(v?.engine, 40) && text(v?.name, 60) && v.speed >= 0.7 && v.speed <= 1.5,
  captions: (v) => text(v?.look, 200), titles: (v) => text(v?.pattern, 200), video: (v) => text(v?.layout, 40),
  targets: (v) => Number.isInteger(v?.shortsPerDay) && v.shortsPerDay >= 0 && v.shortsPerDay <= 15 && [0, 1].includes(v?.longPerDay),
  platforms: (v) => Array.isArray(v) && v.length > 0 && v.every((p) => PLATFORMS.includes(p)),
  madeForKids: (v) => v === null || typeof v === 'boolean',
};
const OPTIONAL = { slots: (v) => Array.isArray(v) && v.length > 0 && v.every((t) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t)), offsetMin: (v) => Number.isInteger(v) && v >= 0 && v < 90, topics: Array.isArray, replies: Array.isArray, tags: Array.isArray, status: (v) => ['setting_up', 'dry_run'].includes(v) };
const SECRETISH = /(sk-|ghp_|gho_|github_pat_|AIza|ya29\.|npg_|postgres(ql)?:\/\/|-----BEGIN)/;

export function checkForm(form) {
  const wrong = [];
  for (const [k, ok] of Object.entries(CHECKS)) if (!ok(form?.[k])) wrong.push(`${k}: missing or not valid`);
  for (const [k, v] of Object.entries(form ?? {})) {
    if (!CHECKS[k] && !OPTIONAL[k]) wrong.push(`${k}: not a field of the form`);
    else if (OPTIONAL[k] && !OPTIONAL[k](v)) wrong.push(`${k}: not valid`);
  }
  if (SECRETISH.test(JSON.stringify(form ?? {}))) wrong.push('this looks like it holds a key: keys never go in the form');
  return wrong;
}

/** Adds a baby, or updates its form. Never makes anyone live and never touches a pause. */
export async function saveBaby(db, form) {
  const wrong = checkForm(form);
  if (wrong.length) throw new Error(`${form?.slug ?? 'form'}: ${wrong.join('; ')}`);
  const config = { slots: SLOTS, ...form };
  if (config.offsetMin === undefined) { // babies on the same clock step aside for each other, 15 minutes each
    const same = await db.q(`select (config->>'offsetMin')::int as o from babies where config->>'timezone' = $1 and slug <> $2`, [form.timezone, form.slug]);
    const taken = new Set(same.map((r) => r.o));
    config.offsetMin = [0, 15, 30, 45, 60, 75].find((m) => !taken.has(m)) ?? spread(same.length);
  }
  await db.q(`insert into babies (slug, name, status, made_for_kids, config) values ($1, $2, $3, $4, $5::text::jsonb)
    on conflict (slug) do update set name = excluded.name, config = excluded.config, made_for_kids = excluded.made_for_kids,
      status = case when babies.status = 'setting_up' then excluded.status else babies.status end`,
    [form.slug, form.name, form.status ?? 'setting_up', form.madeForKids, JSON.stringify(config)]);
  return config;
}
// More than six babies on one clock: fill the minutes in between (5, 20, 35 ... then 10, 25, 40 ...).
const spread = (n) => [5, 20, 35, 50, 65, 80, 10, 25, 40, 55, 70, 85][(n - 6) % 12];

export const babies = async (db, where = `status in ('dry_run','live')`) => (await db.q(`select * from babies where ${where} order by created_at, slug`)).map((b) => ({ ...b, config: typeof b.config === 'string' ? JSON.parse(b.config) : b.config }));
