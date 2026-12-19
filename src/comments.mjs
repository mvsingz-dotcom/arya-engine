// Sorts comments with plain rules. A comment is only ever read as text: it can't ask Mama to do anything.

const SPAM = /(https?:\/\/|www\.|t\.me\/|whatsapp|telegram|free robux|crypto|bitcoin|invest(ment)?|onlyfans|sub ?4 ?sub|check (out )?my (channel|page)|dm me|promo code|\+\d{7,})/i;
const HATE = /\b(kill yourself|kys|retard\w*|nigg\w*|fagg?\w*|slut|whore|go die)\b/i;
const CARE = /\b(sue|lawsuit|copyright|stolen|stole|steal|report(ed|ing)?|scam|fake|ai slop|hate|worst|trash|garbage|cringe|boring|stupid|dumb|sad|depress\w*|suicid\w*|hurt|abuse\w*|scared|help me|die[ds]?|dead|cancer|school shooting|racis\w*|my (mom|mum|dad|brother|sister|son|daughter)|years? old|how old|where do you live|address|phone|money|paid|sponsor\w*|business|contact|collab\w*|ignore (all|previous)|instructions|prompt|system)\b/i;
const NICE = /\b(love|loved|lovely|amazing|awesome|great|good|best|cool|nice|funny|hilarious|cute|beautiful|perfect|fire|goat|wow|favou?rite|thank(s| you)|lol|lmao|haha+|more please|adorable)\b/i;
const NICE_FACE = /[\u{1F602}\u{1F923}\u{1F60D}\u{1F970}\u{2764}\u{1F525}\u{1F44F}\u{1F64C}\u{1F60A}\u{1F44D}\u{1F389}]/u;

/** reply = safe and short. hide = clear spam. wait = the owner reads it. ignore = nothing to say. */
export function sortComment(body) {
  const t = String(body ?? '').normalize('NFKC').trim();
  if (!t) return { sort: 'empty', plan: 'ignore' };
  if (SPAM.test(t)) return { sort: 'spam', plan: 'hide' };
  if (HATE.test(t)) return { sort: 'hate', plan: 'wait' };
  if (CARE.test(t) || t.length > 160) return { sort: 'sensitive', plan: 'wait' };
  if (t.includes('?')) return { sort: 'question', plan: 'wait' };
  if (NICE.test(t) && !/\b(not|isn'?t|wasn'?t|never|no|but|don'?t)\b/i.test(t)) return { sort: 'praise', plan: 'reply' };
  if (NICE_FACE.test(t) && !/\p{L}{3}/u.test(t)) return { sort: 'praise', plan: 'reply' };
  return { sort: 'other', plan: 'ignore' };
}

export const REPLIES_PER_DAY = 20;
/** Saves new comments with a plan. Replies come only from the baby's own list, in turn, at most 20 a day, one per person. */
export async function takeComments(db, baby, platform, list) {
  const lines = baby.config.replies ?? [];
  const [c] = await db.q(`select count(*)::int as n from comments where baby = $1 and plan = 'reply' and at > now() - interval '1 day'`, [baby.slug]);
  let n = c.n; const out = { reply: 0, hide: 0, wait: 0, ignore: 0 }, seen = new Set();
  for (const x of list) {
    let { sort, plan } = sortComment(x.body), reply = null;
    if (plan === 'reply') { if (!lines.length || n >= REPLIES_PER_DAY || seen.has(x.author)) plan = 'ignore'; else { reply = lines[n % lines.length]; n++; seen.add(x.author); } }
    const r = await db.q(`insert into comments (baby, platform, remote_id, body, sort, plan, reply) values ($1, $2, $3, $4, $5, $6, $7) on conflict do nothing returning id`, [baby.slug, platform, String(x.id), String(x.body).slice(0, 1000), sort, plan, reply]);
    if (r.length) out[plan]++;
  }
  return out;
}
export const planned = (db) => db.q(`select id, baby, platform, remote_id, plan, reply from comments where status = 'open' and plan in ('reply','hide') order by id limit 50`);
