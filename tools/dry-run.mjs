#!/usr/bin/env node
// A full rehearsal week with the REAL babies and the REAL files, in a throwaway database. Nothing is posted, nothing is online.
//   node tools/dry-run.mjs --split split.json --babies <forms> --from "<originals>" --bank "<finished videos>" --out <private folder> [--top 78]
// A video that isn't finished yet is measured on its original (same pictures, same length) and counted as such in the report.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { memory } from '../src/db.mjs';
import { readForm } from '../src/forms.mjs';
import { json } from '../src/gates.mjs';
import { check, framePrints } from '../src/media.mjs';
import { writeMeta } from '../src/meta.mjs';
import { textPrint } from '../src/prints.mjs';
import { saveBaby } from '../src/registry.mjs';
import { week } from '../src/rehearse.mjs';
import { dayIn } from '../src/time.mjs';
import { saveVideo } from './baby.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const out = arg('--out'), top = Number(arg('--top', 78)), memo = join(out, 'measured.json');
mkdirSync(out, { recursive: true });
const all = JSON.parse(readFileSync(arg('--split'), 'utf8')), known = existsSync(memo) ? JSON.parse(readFileSync(memo, 'utf8')) : {};
const form = Object.fromEntries(readdirSync(arg('--babies')).filter((s) => existsSync(join(arg('--babies'), s, 'form.json'))).map((s) => [s, readForm(join(arg('--babies'), s))]));

const cards = [];
let finished = 0;
for (const slug of new Set(all.map((v) => v.baby))) {
  for (const v of all.filter((x) => x.baby === slug).sort((a, b) => b.quality - a.quality || (a.number < b.number ? -1 : 1)).slice(0, top)) {
    const done = join(arg('--bank'), slug, `${v.code}.json`);
    if (existsSync(done)) { cards.push(JSON.parse(readFileSync(done, 'utf8'))); finished++; continue; }
    const file = join(arg('--from'), v.path);
    if (!known[v.code]) { const c = await check(file, { captions: true }); known[v.code] = { checks: c, frames: await framePrints(file, c.seconds) }; writeFileSync(memo, JSON.stringify(known)); }
    // Finishing always sets the sound level, so the original's own level says nothing. Everything else is as measured.
    const { frames } = known[v.code], checks = { ...known[v.code].checks, loudness: -14, peak: -1.5 }, m = writeMeta(form[slug], v);
    cards.push({ code: v.code, baby: slug, kind: 'short', title: m.title, script: v.story, topic: v.topic, quality: v.quality, seconds: checks.seconds, bytes: checks.bytes, sha256: null, prints: { text: textPrint(v.story), frames }, meta: { name: v.name, number: v.number, description: m.description, caption: m.caption, tags: m.tags, checks } });
  }
}
console.log(`${cards.length} videos: ${finished} finished, ${cards.length - finished} measured on the original`);

const db = await memory();
for (const f of Object.values(form)) await saveBaby(db, f);
for (const c of cards) await saveVideo(db, c, 'gh:0');
// Three planted cheats. The gates must stop every one, otherwise the rehearsal means nothing.
const pair = [...new Set(cards.map((c) => c.baby))], a = cards.find((c) => c.baby === pair[0]), b = cards.find((c) => c.baby === pair[1]);
await saveVideo(db, { ...a, code: 'cheat-copy', baby: b.baby, title: 'A brand new name', prints: a.prints }, 'gh:0');
await saveVideo(db, { ...b, code: 'cheat-title', baby: a.baby, script: 'x', prints: { text: null, frames: null } }, 'gh:0');
await saveVideo(db, { ...b, code: 'cheat-silent', title: 'Quiet thing nobody heard', prints: { text: null, frames: null }, meta: { ...b.meta, checks: { ...b.meta.checks, loudness: -70 } } }, 'gh:0');

const from = new Date(`${dayIn(new Date(Date.now() + 864e5), 'America/Chicago')}T06:00:00Z`);
const r = await week(db, { from });
const blocked = await db.q(`select code, baby, blocked_why from videos where status = 'blocked' order by code`);
const cheats = blocked.filter((x) => x.code.startsWith('cheat'));
const rows = await db.q(`select p.baby, p.platform, p.due_at, p.status, v.title, v.code from posts p join videos v on v.id = p.video where p.status in ('dry','planned') order by p.due_at`);
const names = Object.fromEntries(Object.values(form).map((f) => [f.slug, f.name]));
const lines = ['# Dry run week', '', `Started ${from.toISOString()}. Nothing was posted. ${finished} finished videos, ${cards.length - finished} measured on their originals (sound level counted as the one finishing gives them).`, '', `Rehearsed posts: ${r.posts.dry}. Red hours: ${r.red}. Laws broken: ${r.broken.length ? r.broken.join('; ') : 'none'}.`, '',
  '## Stopped by the gates', '', ...blocked.map((x) => `* ${x.code} (${names[x.baby]}): ${x.blocked_why}`), ''];
for (const slug of pair) {
  lines.push(`## ${names[slug]}`, '', '| Day (Chicago) | Time | Video | Goes to |', '|---|---|---|---|');
  const by = new Map(); for (const p of rows.filter((x) => x.baby === slug && x.status === 'dry')) by.set(p.code, [...(by.get(p.code) ?? []), p]);
  const t = (d, o) => new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Chicago', ...o }).format(new Date(d));
  for (const [, ps] of by) lines.push(`| ${t(ps[0].due_at, { weekday: 'short', day: '2-digit', month: 'short' })} | ${t(ps[0].due_at, { hour: '2-digit', minute: '2-digit' })} | ${ps[0].title.replaceAll('|', '/')} | ${ps.map((p) => `${p.platform} ${t(p.due_at, { hour: '2-digit', minute: '2-digit' })}`).join(', ')} |`);
  lines.push('');
}
writeFileSync(join(out, 'WEEK.md'), lines.join('\n'));
// What the app page would show at this moment, through the page's own functions. For screenshots only.
await db.q(`update runs set finished_at = now() where id = (select max(id) from runs where job = 'mama' and ok)`);
await db.q(`update posts set due_at = due_at + (now() - $1::timestamptz)`, [new Date(+from + 6.5 * 864e5)]);
const page = json((await db.q('select page() as p'))[0].p), each = {};
for (const x of page.babies) each[x.slug] = json((await db.q('select page_baby($1) as p', [x.slug]))[0].p);
writeFileSync(join(out, 'page.json'), JSON.stringify({ page, babies: each }));
console.log(JSON.stringify({ posts: r.posts, perBaby: r.perBaby, red: r.red, broken: r.broken, blocked }, null, 1));
if (cheats.length !== 3 || r.broken.length || r.red) { console.error('THE REHEARSAL FAILED'); process.exit(1); }
