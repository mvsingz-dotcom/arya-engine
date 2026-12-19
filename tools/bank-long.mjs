#!/usr/bin/env node
// Makes long videos (8 to 11 minutes) from a baby's own best finished shorts. No short is used in two long ones.
//   node tools/bank-long.mjs --babies <folder with the forms> --bank "<bank folder>" [--only slug] [--max 1]
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { check, pickLong, stitch, thumbnail } from '../src/media.mjs';
import { chapters, writeMeta } from '../src/meta.mjs';
import { textPrint } from '../src/prints.mjs';
import { qualityProblems } from '../src/gates.mjs';
import { readForm } from '../src/forms.mjs';
import { sha256 } from './bank-upload.mjs';

/** The shorts for the next long video, or null when there isn't enough unused material. */
export function nextLong(cards) {
  const used = new Set(cards.filter((c) => c.kind === 'long').flatMap((c) => c.parts));
  return pickLong(cards.filter((c) => c.kind === 'short' && !used.has(c.code)).sort((a, b) => b.quality - a.quality || a.code.localeCompare(b.code)));
}
export function longCard(form, parts, n) {
  const [a, b] = parts.map((p) => p.meta.name), m = writeMeta(form, { number: parts[0].meta.number, name: a, story: parts[0].script });
  const title = [`${a}, ${b} and ${parts.length - 2} more | ${form.name}`, `${a} and ${parts.length - 1} more | ${form.name}`].find((t) => t.length <= 95) ?? `${parts.length} stories | ${form.name}`;
  const marks = chapters(parts.map((p) => ({ title: p.meta.name, seconds: p.seconds }))).join('\n'), description = `${marks}\n\n${m.description}`;
  return { code: `${form.slug}-long-${String(n).padStart(3, '0')}`, baby: form.slug, kind: 'long', title, script: parts.map((p) => p.script).join('\n\n'), topic: parts[0].topic,
    quality: parts.reduce((t, p) => t + p.quality, 0) / parts.length, parts: parts.map((p) => p.code), meta: { name: a, number: parts[0].meta.number, description, caption: m.caption, tags: m.tags } };
}

async function main() {
  const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; }, bank = arg('--bank');
  for (const slug of readdirSync(bank).filter((s) => (!arg('--only') || s === arg('--only')) && existsSync(join(arg('--babies'), s, 'form.json')))) {
    const dir = join(bank, slug), form = readForm(join(arg('--babies'), slug));
    for (let i = 0; i < Number(arg('--max', 1)); i++) {
      const cards = readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8'))), parts = nextLong(cards);
      if (!parts) { console.log(`${slug}: not enough unused shorts for another long video`); break; }
      const card = longCard(form, parts, cards.filter((c) => c.kind === 'long').length + 1), file = join(dir, `${card.code}.mp4`);
      await stitch(parts.map((p) => join(dir, `${p.code}.mp4`)), file);
      await thumbnail({ file, out: join(dir, `${card.code}.jpg`), look: form.video.layout, number: card.meta.number, name: card.meta.name, seconds: parts[0].seconds, wide: true });
      const checks = await check(file, { captions: true });
      Object.assign(card, { seconds: checks.seconds, bytes: checks.bytes, sha256: await sha256(file), prints: { text: textPrint(card.script), frames: [] } }); card.meta.checks = checks;
      const why = qualityProblems(card);
      writeFileSync(join(dir, `${card.code}.json`), JSON.stringify(card)); // the card is written last: no card, not finished
      console.log(`${card.code} ${Math.round(card.seconds)} s, ${parts.length} stories, ${why.length ? `PROBLEMS: ${why.join('; ')}` : 'all checks passed'}: ${card.title}`);
    }
  }
}
if (process.argv[1]?.endsWith('bank-long.mjs')) main().catch((e) => { console.error(e.message); process.exit(1); });
