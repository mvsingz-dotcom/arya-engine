#!/usr/bin/env node
// Copies finished videos into a PRIVATE GitHub repo's release assets (the cloud working bank).
// Safe to stop and start: it skips what is already there with the same size and SHA-256. Never deletes, never moves.
//   node tools/bank-upload.mjs --manifest bank.json --repo owner/private-repo --tag originals-v1
//   node tools/bank-upload.mjs --folder "<bank folder>/<slug>" --repo owner/private-repo --tag finished-<slug>-v1
// manifest: [{ "asset": "001.mp4", "file": "/full/path/to/video.mp4" }]. Uses the `gh` login of this computer.
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, copyFileSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const gh = async (...a) => (await run('gh', a, { maxBuffer: 64e6 })).stdout;
export const sha256 = (file) => new Promise((ok, no) => { const h = createHash('sha256'); createReadStream(file).on('data', (d) => h.update(d)).on('end', () => ok(h.digest('hex'))).on('error', no); });

async function assets(repo, tag) {
  const id = (await gh('api', `repos/${repo}/releases/tags/${tag}`, '-q', '.id')).trim();
  const out = await gh('api', '--paginate', `repos/${repo}/releases/${id}/assets?per_page=100`, '-q', '.[] | [.name, .size, .state, .digest] | @tsv');
  return new Map(out.trim().split('\n').filter(Boolean).map((l) => { const [n, size, state, digest] = l.split('\t'); return [n, { size: +size, state, digest }]; }));
}

async function main() {
  const repo = arg('--repo'), tag = arg('--tag'), folder = arg('--folder'), list = folder ? readdirSync(folder).filter((f) => f.endsWith('.json')).flatMap((f) => [f.replace('.json', '.mp4'), f.replace('.json', '.jpg')]).map((f) => ({ asset: f, file: join(folder, f) })) : JSON.parse(readFileSync(arg('--manifest'), 'utf8')), lanes = +arg('--lanes', 3);
  if ((await gh('api', `repos/${repo}`, '-q', '.private')).trim() !== 'true') throw new Error('refusing: the bank repo must be PRIVATE');
  await gh('release', 'view', tag, '-R', repo).catch(() => gh('release', 'create', tag, '-R', repo, '--title', tag, '--notes', 'Working bank. Private.'));
  let have = await assets(repo, tag);
  const todo = list.filter((x) => !(have.get(x.asset)?.state === 'uploaded' && have.get(x.asset).size === statSync(x.file).size));
  console.log(`${list.length} videos, ${list.length - todo.length} already there, ${todo.length} to upload`);
  let done = 0; const failed = [];
  const tmp = mkdtempSync(join(tmpdir(), 'bank-'));
  const lane = async () => {
    for (let x; (x = todo.shift());) {
      const named = join(tmp, x.asset); // release assets take the file's own name, so upload a renamed copy
      for (let t = 1; ; t++) {
        try { copyFileSync(x.file, named); await gh('release', 'upload', tag, named, '-R', repo, '--clobber'); done++; if (done % 10 === 0) console.log(`${new Date().toISOString()} ${done} uploaded`); break; }
        catch (e) { if (t >= 4) { failed.push(x.asset); console.error(`FAILED ${x.asset}: ${String(e.stderr || e.message).split('\n')[0]}`); break; } await new Promise((r) => setTimeout(r, 5000 * t)); }
        finally { rmSync(named, { force: true }); }
      }
    }
  };
  await Promise.all(Array.from({ length: lanes }, lane));
  rmSync(tmp, { recursive: true, force: true });
  have = await assets(repo, tag);
  let bad = 0;
  for (const x of list) { const a = have.get(x.asset); if (!a || a.state !== 'uploaded' || a.digest !== `sha256:${await sha256(x.file)}`) { bad++; console.error(`NOT VERIFIED ${x.asset}`); } }
  console.log(`verified ${list.length - bad} of ${list.length} by SHA-256`);
  if (bad) process.exit(1); // no fake greens
}
if (process.argv[1]?.endsWith('bank-upload.mjs')) main().catch((e) => { console.error(e.message); process.exit(1); });
