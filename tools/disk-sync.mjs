#!/usr/bin/env node
// Keeps the external disk and this computer's bank folder the same. Copies only, checks every copy, never deletes or overwrites.
// The disk is found by a small marker file, never by its letter, so it works on Windows, Mac and Linux.
//   node tools/disk-sync.mjs --init "E:/"                       once, with the disk plugged in: says "this is the archive"
//   node tools/disk-sync.mjs --pair "<folder>=<name on disk>" [--pair ...]     copies both ways, exits quietly when there is no disk
import { copyFileSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statfsSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { sha256 } from './bank-upload.mjs';

export const MARK = 'ARYA_ARCHIVE.txt';
const ls = (d) => { try { return readdirSync(d).map((x) => join(d, x)); } catch { return []; } };
export function places() {
  if (process.env.ARCHIVE_DIR) return [process.env.ARCHIVE_DIR];
  if (process.platform === 'win32') return [...'DEFGHIJKLMNOPQRSTUVWXYZ'].map((l) => `${l}:/`);
  if (process.platform === 'darwin') return ls('/Volumes');
  return [...ls('/media').flatMap(ls), ...ls('/run/media').flatMap(ls), ...ls('/mnt')];
}
export const findDisk = (list = places()) => list.find((p) => existsSync(join(p, MARK))) ?? null;

export function files(dir) {
  const out = [];
  const walk = (d) => { for (const e of readdirSync(d, { withFileTypes: true })) { const p = join(d, e.name); if (e.isDirectory()) walk(p); else if (e.isFile() && !/\.part(\.mp4)?$/.test(e.name)) out.push(relative(dir, p)); } };
  if (existsSync(dir)) walk(dir);
  return out;
}

export async function copyMissing(from, to) {
  const r = { copied: 0, same: 0, different: [] };
  for (const f of files(from)) {
    const a = join(from, f), b = join(to, f), s = statSync(a);
    if (existsSync(b)) { if (statSync(b).size === s.size) r.same++; else r.different.push(f); continue; } // two versions: keep both as they are and say so
    const free = statfsSync(existsSync(to) ? to : dirname(to));
    if (free.bavail * free.bsize < s.size + 2e9) throw new Error(`not enough room for ${f}`);
    mkdirSync(dirname(b), { recursive: true });
    const part = `${b}.part`;
    copyFileSync(a, part);
    if (await sha256(a) !== await sha256(part)) { rmSync(part); throw new Error(`the copy of ${f} came out wrong`); }
    renameSync(part, b); utimesSync(b, s.atime, s.mtime); r.copied++;
  }
  return r;
}

async function main() {
  const i = process.argv.indexOf('--init');
  if (i > 0) { const d = process.argv[i + 1]; if (!existsSync(d)) throw new Error('no such disk'); if (!existsSync(join(d, MARK))) writeFileSync(join(d, MARK), 'This disk is the master archive. Leave this file here.\n'); console.log('This disk is now the archive.'); return; }
  const pairs = process.argv.flatMap((a, k) => (a === '--pair' ? [process.argv[k + 1]] : []));
  if (!pairs.length) throw new Error('say what to sync with --pair "folder=name"');
  const disk = findDisk();
  if (!disk) { console.log('The archive disk is not plugged in. Nothing to do, nothing is waiting for it.'); return; }
  let trouble = 0;
  for (const p of pairs) {
    const cut = p.lastIndexOf('='), here = p.slice(0, cut), there = join(disk, 'Arya', p.slice(cut + 1));
    mkdirSync(there, { recursive: true });
    const up = await copyMissing(here, there), down = await copyMissing(there, here);
    console.log(`${p.slice(cut + 1)}: ${up.copied} to the disk, ${down.copied} back, ${up.same} already the same`);
    for (const d of up.different) { trouble++; console.log(`  two different versions of ${d}: left alone`); }
  }
  if (trouble) process.exit(1);
}
if (process.argv[1]?.endsWith('disk-sync.mjs')) main().catch((e) => { console.error(e.message); process.exit(1); });
