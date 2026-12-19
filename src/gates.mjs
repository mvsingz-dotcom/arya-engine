// The two gates. Nothing becomes "ready" without passing both, and the poster only takes ready videos.
import { tooClose } from './prints.mjs';
import { LIMITS } from './rules.mjs';

export const json = (v) => (typeof v === 'string' ? JSON.parse(v) : v);
// Words that stop a video until the owner looks at it.
const BAD = /\b(suicide|self[- ]harm|rape|porn|nude|naked|sexy|drugs?|cocaine|heroin|nazi|terrorist|behead(ed)?|free robux|robux generator|giveaway|click the link|guaranteed)\b/i;

export function qualityProblems(v) {
  const c = v.meta?.checks, out = [];
  if (!c) return ['the file was never checked'];
  if (!c.hasVideo || !c.hasAudio) out.push('no picture or no sound');
  if (!(c.height > c.width)) out.push('not vertical');
  if (c.width < 1080) out.push('smaller than 1080 wide');
  if (v.kind === 'short' && (c.seconds < 15 || c.seconds > LIMITS.youtube.shortMaxSec)) out.push(`length ${Math.round(c.seconds)} s`);
  if (v.kind === 'long' && (c.seconds < 480 || c.seconds > 660)) out.push(`long video of ${Math.round(c.seconds)} s`);
  if (!(c.loudness >= -20 && c.loudness <= -10)) out.push(`sound level ${c.loudness} LUFS (wanted -20 to -10)`);
  if (c.peak > 0.5) out.push('sound is clipping');
  if (c.longestSilence > 4) out.push(`silent for ${c.longestSilence} s`);
  if (c.black > 2) out.push(`black picture for ${c.black} s`);
  if (!c.captions) out.push('no captions');
  if (!v.title || v.title.length > LIMITS.youtube.titleMax) out.push('title empty or too long');
  if (!v.meta?.description?.includes('AI')) out.push('no AI note in the description');
  const hit = BAD.exec(`${v.title} ${v.script} ${v.meta?.description ?? ''}`);
  if (hit) out.push(`policy word: ${hit[0].toLowerCase()}`);
  return out;
}

/** Runs both gates on every raw video that has its file. Compares with EVERY baby's videos, past and queued. */
export async function runGates(db) {
  const waiting = await db.q(`select 1 from videos where status = 'raw' and asset is not null limit 1`);
  const out = { ready: 0, blocked: 0, why: [] };
  if (!waiting.length) return out;
  const all = (await db.q(`select id, code, baby, kind, title, script, prints, meta, status, asset from videos where status <> 'retired' order by id`))
    .map((v) => ({ ...v, prints: json(v.prints), meta: json(v.meta) }));
  const accepted = all.filter((v) => v.status === 'ready' && v.kind === 'short');
  for (const v of all) {
    if (v.status !== 'raw' || !v.asset) continue;
    const why = qualityProblems(v);
    // A long video is made of its own baby's shorts on purpose, so only shorts are compared.
    if (!why.length && v.kind === 'short') for (const o of accepted) { const w = tooClose(v, o); if (w) { why.push(w); break; } }
    await db.q(`update videos set status = $2, blocked_why = $3 where id = $1`, [v.id, why.length ? 'blocked' : 'ready', why.join('; ') || null]);
    if (why.length) { out.blocked++; out.why.push(`${v.code}: ${why.join('; ')}`); }
    else { out.ready++; if (v.kind === 'short') accepted.push(v); }
  }
  return out;
}
