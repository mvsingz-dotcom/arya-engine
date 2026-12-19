#!/usr/bin/env node
// Lists a folder of finished videos (one folder per video, "059 Some Name/..mp4", stories next to it or in Stories/) and
// shares it between babies. Writes one private JSON file. Reads only: no video is touched.
//   node tools/bank-split.mjs --from "<folder>" --babies one,two --prefix itt --new-from 58 --out split.json
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { probe } from '../src/media.mjs';
import { topicOf } from '../src/meta.mjs';
import { textPrint } from '../src/prints.mjs';
import { score, split } from '../src/split.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const from = arg('--from'), babies = arg('--babies').split(','), prefix = arg('--prefix', 'v'), newFrom = Number(arg('--new-from', 0));
const stories = readdirSync(join(from, 'Stories'));
const list = [];
for (const d of readdirSync(from).filter((x) => /^\d{3} /.test(x)).sort()) {
  const number = d.slice(0, 3), files = readdirSync(join(from, d)), mp4 = files.filter((f) => f.endsWith('.mp4'));
  const told = files.includes('script.txt') ? join(from, d, 'script.txt') : stories.find((s) => s.startsWith(number)) && join(from, 'Stories', stories.find((s) => s.startsWith(number)));
  if (mp4.length !== 1 || !told) { console.error(`skipped ${d}: ${mp4.length} videos, ${told ? 'has' : 'no'} story`); continue; }
  const story = readFileSync(told, 'utf8').trim(), name = d.slice(4), p = await probe(join(from, d, mp4[0]));
  const v = { number, code: `${prefix}-${number}`, name, path: `${d}/${mp4[0]}`, story, seconds: +p.seconds.toFixed(2), topic: topicOf(name, story), era: Number(number) >= newFrom ? 'new' : 'old', print: textPrint(story) };
  list.push({ ...v, quality: score(v) });
}
const sides = split(list, babies);
writeFileSync(arg('--out'), `${JSON.stringify(sides.flatMap((s) => s.videos.map(({ print: _p, ...v }) => ({ baby: s.slug, ...v }))).sort((a, b) => (a.number < b.number ? -1 : 1)), null, 1)}\n`);
for (const s of sides) console.log(s.slug, s.videos.length, 'videos, quality', (s.quality / s.videos.length).toFixed(3), 'minutes', (s.videos.reduce((t, v) => t + v.seconds, 0) / 60).toFixed(0), JSON.stringify(s.eras), JSON.stringify(s.topics));
const have = new Set(list.map((v) => v.number)), last = Math.max(...list.map((v) => +v.number));
console.log('missing numbers:', Array.from({ length: last }, (_, i) => String(i + 1).padStart(3, '0')).filter((n) => !have.has(n)).join(' '));
