#!/usr/bin/env node
// Everything the owner does with a baby, from one command. Needs ADMIN_DATABASE_URL (and TOKEN_KEY for "connect").
//   node --env-file=.env.local tools/baby.mjs new <folder>              makes an empty form to fill in
//   ... check <folder>                                                  says what is missing, needs no database
//   ... save <folder>                                                   adds the baby or updates its form
//   ... videos <bank folder>/<slug> <owner/bank-repo> <release tag>     registers finished videos that are safely in the cloud bank
//   ... connect <slug> <platform> <account id> <token.json>             stores one login, locked to this baby
//   ... golive <slug>                                                   the last step, refuses when something is missing
//   ... list
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdirSync, existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { connect } from '../src/db-url.mjs';
import { readForm } from '../src/forms.mjs';
import { checkForm, saveBaby } from '../src/registry.mjs';
import { PLATFORMS } from '../src/rules.mjs';
import { lock } from '../src/vault.mjs';

/** A video counts only when the bank holds exactly the file we checked (same SHA-256). */
export function assetOf(card, have) {
  const v = have.get(`${card.code}.mp4`), t = have.get(`${card.code}.jpg`);
  return v?.digest === `sha256:${card.sha256}` ? `gh:${v.id}${t ? `:${t.id}` : ''}` : null;
}
async function cloudFiles(repo, tag) {
  const gh = async (...x) => (await promisify(execFile)('gh', x, { maxBuffer: 64e6 })).stdout;
  const id = (await gh('api', `repos/${repo}/releases/tags/${tag}`, '-q', '.id')).trim();
  return new Map((await gh('api', '--paginate', `repos/${repo}/releases/${id}/assets?per_page=100`, '-q', '.[] | [.name, .id, .digest] | @tsv')).trim().split('\n').filter(Boolean).map((l) => { const [n, i, d] = l.split('\t'); return [n, { id: i, digest: d }]; }));
}

export const EMPTY = (slug) => ({ slug, name: '', status: 'setting_up', niche: '', language: 'en', audience: '', angle: '', timezone: 'America/Chicago', voice: { engine: 'kokoro', name: 'af_heart', speed: 1.1 }, captions: { look: '' }, titles: { pattern: '{name}', questions: [] }, video: { layout: 'full' }, targets: { shortsPerDay: 3, longPerDay: 0 }, platforms: ['youtube', 'tiktok', 'instagram', 'facebook'], madeForKids: null, tags: [], replies: [] });

export async function saveVideo(db, c, asset = null) {
  const r = await db.q(`insert into videos (code, baby, kind, title, script, topic, quality, seconds, asset, bytes, sha256, prints, meta, parts) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::text::jsonb,$13::text::jsonb,$14)
    on conflict (code) do update set asset = coalesce(videos.asset, excluded.asset) where videos.baby = excluded.baby returning id`,
  [c.code, c.baby, c.kind, c.title, c.script, c.topic, c.quality, c.seconds, asset, c.bytes, c.sha256, JSON.stringify(c.prints), JSON.stringify(c.meta), c.parts ?? []]);
  if (!r.length) throw new Error(`${c.code} already belongs to another baby`);
  return r[0].id;
}

export async function connectAccount(db, { baby, platform, id, token, key }) {
  if (!PLATFORMS.includes(platform)) throw new Error('unknown platform');
  const account = { baby, platform, external_id: String(id) };
  const [taken] = await db.q(`select baby from accounts where platform = $1 and external_id = $2`, [platform, account.external_id]);
  if (taken && taken.baby !== baby) throw new Error(`this account already belongs to ${taken.baby}`);
  const until = token.refresh_expires_at ?? (token.refresh_token ? null : token.expires_at);
  await db.q(`insert into accounts (baby, platform, external_id, token_enc, token_expires_at) values ($1,$2,$3,$4,$5)
    on conflict (baby, platform) do update set external_id = excluded.external_id, token_enc = excluded.token_enc, token_expires_at = excluded.token_expires_at, status = 'connected'`,
  [baby, platform, account.external_id, await lock(token, account, key), until ? new Date(until) : null]);
}

export async function goLive(db, slug) {
  const [b] = await db.q('select * from babies where slug = $1', [slug]);
  if (!b) throw new Error('no such baby');
  const missing = [];
  if (b.made_for_kids === null) missing.push('made for kids: yes or no (madeForKids in the form)');
  if (!b.taste_ok) missing.push('the Sunday tap on its first videos');
  if (!(await db.q(`select 1 from accounts where baby = $1 and status = 'connected'`, [slug])).length) missing.push('at least one connected account');
  if (missing.length) throw new Error(`not yet. Missing: ${missing.join('; ')}`);
  await db.tx(async (t) => {
    // Rehearsals never reached a platform: they must not stop the real post of the same video.
    await t.q(`update posts set status = 'cancelled', error = 'rehearsal' where baby = $1 and status = 'dry'`, [slug]);
    await t.q(`update babies set status = 'live' where slug = $1`, [slug]);
    await t.q(`update settings set live_allowed = true, updated_at = now()`);
  });
}

async function main([what, a, ...rest]) {
  if (what === 'new') {
    if (existsSync(a)) throw new Error('this folder already exists');
    mkdirSync(a, { recursive: true });
    writeFileSync(join(a, 'form.json'), `${JSON.stringify(EMPTY(basename(a)), null, 2)}\n`); writeFileSync(join(a, 'guide.md'), '# Style guide\n'); writeFileSync(join(a, 'bible.md'), '# Story bible\n');
    return console.log(`Fill in the three files in ${a}, then run: check`);
  }
  if (what === 'check') { const wrong = checkForm(readForm(a)); console.log(wrong.length ? wrong.join('\n') : 'the form is complete'); process.exitCode = wrong.length ? 1 : 0; return; }
  const db = connect(process.env.ADMIN_DATABASE_URL);
  try {
    if (what === 'save') { const c = await saveBaby(db, readForm(a)); console.log(`${c.slug} saved, ${c.offsetMin} minutes after the slot`); }
    else if (what === 'videos') { const have = await cloudFiles(rest[0], rest[1]), list = readdirSync(a).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(join(a, f), 'utf8'))); let n = 0; for (const c of list) { const asset = assetOf(c, have); if (asset) { await saveVideo(db, c, asset); n++; } } console.log(`${n} of ${list.length} registered. The rest is not in the cloud bank yet.`); }
    else if (what === 'connect') { const [platform, id, file] = rest; await connectAccount(db, { baby: a, platform, id, token: JSON.parse(readFileSync(file, 'utf8')), key: process.env.TOKEN_KEY }); console.log('connected. Delete the token file now.'); }
    else if (what === 'golive') { await goLive(db, a); console.log(`${a} is live from the next approved post`); }
    else if (what === 'list') for (const b of await db.q('select slug, status, paused, taste_ok, made_for_kids from babies order by created_at')) console.log(JSON.stringify(b));
    else throw new Error('new, check, save, videos, connect, golive or list');
  } finally { await db.end(); }
}
if (process.argv[1]?.endsWith('baby.mjs')) main(process.argv.slice(2)).catch((e) => { console.error(e.message); process.exit(1); });
