#!/usr/bin/env node
// Turns originals into finished videos for their baby: look, voice, sound level, thumbnail, all checks, fingerprints.
// Stop it whenever you like: it carries on where it was. Originals are only read.
//   node tools/bank-finish.mjs --split split.json --babies <folder with the forms> --from "<originals>" --to "<bank folder>" [--only slug] [--max 10]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { check, finish, framePrints, narrator, thumbnail } from '../src/media.mjs';
import { sentences, writeMeta } from '../src/meta.mjs';
import { textPrint } from '../src/prints.mjs';
import { qualityProblems } from '../src/gates.mjs';
import { readForm } from '../src/forms.mjs';
import { sha256 } from './bank-upload.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const from = arg('--from'), to = arg('--to'), only = arg('--only'), max = Number(arg('--max', Infinity));
const all = JSON.parse(readFileSync(arg('--split'), 'utf8')), forms = Object.fromEntries([...new Set(all.map((v) => v.baby))].map((s) => [s, readForm(join(arg('--babies'), s))]));
// Best ones first, babies in turn, so both banks fill at the same speed.
const queues = Object.keys(forms).filter((s) => !only || s === only).map((s) => all.filter((v) => v.baby === s).sort((a, b) => b.quality - a.quality || (a.number < b.number ? -1 : 1)));
const list = []; for (let i = 0; queues.some((q) => q[i]); i++) for (const q of queues) if (q[i]) list.push(q[i]);

let voice = null, made = 0, begun = 0, failed = 0, bad = 0;
// Two at a time: while one is being drawn, the next one is being spoken.
const lane = async () => { for (let v; (v = list.shift());) {
  const form = forms[v.baby], dir = join(to, v.baby), mp4 = join(dir, `${v.code}.mp4`), card = join(dir, `${v.code}.json`);
  if (existsSync(card) || begun >= max) continue;
  begun++;
  mkdirSync(dir, { recursive: true });
  try {
    const started = Date.now();
    if (form.video.layout !== 'full') voice ??= narrator();
    await finish({ file: join(from, v.path), out: mp4, layout: form.video.layout, voice: form.voice, voiceEngine: await voice, story: sentences(v.story), number: v.number, name: v.name });
    await thumbnail({ file: join(from, v.path), out: join(dir, `${v.code}.jpg`), look: form.video.layout, number: v.number, name: v.name, seconds: v.seconds });
    const checks = await check(mp4, { captions: true }), m = writeMeta(form, v);
    const row = { code: v.code, baby: v.baby, kind: 'short', title: m.title, script: v.story, topic: v.topic, quality: v.quality, seconds: checks.seconds, bytes: checks.bytes, sha256: await sha256(mp4),
      prints: { text: textPrint(v.story), frames: await framePrints(mp4, checks.seconds) }, meta: { name: v.name, number: v.number, description: m.description, caption: m.caption, tags: m.tags, checks } };
    const why = qualityProblems(row); if (why.length) { bad++; console.log(`${v.code}: ${why.join('; ')}`); }
    writeFileSync(card, JSON.stringify(row)); made++; // the card is written last: no card, not finished
    console.log(`${new Date().toISOString()} ${v.baby} ${v.code} ${((Date.now() - started) / 1000).toFixed(0)} s (${made})`);
  } catch (e) { failed++; console.error(`FAILED ${v.code}: ${String(e.message).slice(-400)}`); if (/voice stopped/.test(e.message)) voice = null; if (failed > 10) break; }
} };
await Promise.all([lane(), lane()]);
(await voice)?.stop();
console.log(`finished ${made}, failed ${failed}, with problems ${bad}`);
process.exit(failed ? 1 : 0);
