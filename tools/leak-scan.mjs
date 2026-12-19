#!/usr/bin/env node
// This repo is public. Before every push: no keys, no personal paths, no mails, no videos, no stories. Files AND history.
//   node tools/leak-scan.mjs [--words file]     extra private words, one per line, kept outside the repo
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const git = (...a) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 256e6 });
const PATTERNS = {
  'GitHub token': /\b(gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})/, 'Google key': /\b(AIza[0-9A-Za-z_-]{35}|AQ\.[0-9A-Za-z_-]{30,}|ya29\.[0-9A-Za-z_-]{20,}|GOCSPX-[0-9A-Za-z_-]{20,})/, 'Anthropic or OpenAI key': /\bsk-[A-Za-z0-9_-]{20,}/,
  'Hugging Face token': /\bhf_[A-Za-z0-9]{30,}/, 'Neon key': /\bnapi_[a-z0-9]{40,}|\bnpg_[A-Za-z0-9]{10,}/, 'database address with a password': /postgres(ql)?:\/\/[^\s:'"`]+:[^\s@'"`]+@/, 'private key': /-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'AWS key': /\bAKIA[0-9A-Z]{16}\b/,
  'Telegram bot token': /\b\d{8,10}:AA[A-Za-z0-9_-]{32,}/, 'JSON web token': /\beyJ[A-Za-z0-9_-]{15,}\.eyJ[A-Za-z0-9_-]{15,}\./, 'personal path': /[A-Z]:[\\/]Users[\\/](?!name|you)[A-Za-z0-9_]+|\/(Users|home)\/(?!runner|name|you)[a-z][A-Za-z0-9_]+\//, 'mail address': /\b[A-Za-z0-9._%+-]+@(?!users\.noreply\.github\.com|anthropic\.com|example\.(com|org))[A-Za-z0-9-]+\.(com|org|net|io)\b/,
};
export function scan(text, words = []) {
  const hits = Object.entries(PATTERNS).filter(([, re]) => re.test(text)).map(([n]) => n);
  const low = text.toLowerCase();
  for (const w of words) if (low.includes(w.toLowerCase())) hits.push('private word');
  return hits;
}
if (process.argv[1]?.endsWith('leak-scan.mjs')) {
  const i = process.argv.indexOf('--words'), words = i > 0 ? readFileSync(process.argv[i + 1], 'utf8').split('\n').map((w) => w.trim()).filter(Boolean) : [];
  let bad = 0;
  const say = (where, hits) => { if (hits.length) { bad++; console.error(`${where}: ${hits.join(', ')}`); } };
  for (const f of git('ls-files', '-z', '--cached', '--others', '--exclude-standard').split('\0').filter(Boolean)) {
    if (/\.(mp4|mov|wav|mp3|onnx|bin|env)$/i.test(f)) say(f, ['this kind of file does not belong here']);
    if (!/\.(ttf|png)$/.test(f)) say(f, scan(readFileSync(f, 'utf8'), words));
  }
  let commits = [];
  try { commits = git('rev-list', '--all').trim().split('\n').filter(Boolean); } catch { /* no commit yet */ }
  for (const c of commits) say(`commit ${c.slice(0, 7)}`, scan(git('show', '--format=%an %ae %cn %ce%n%B', '--text', c, '--', '.', ':!*.ttf'), words));
  console.log(bad ? `${bad} problems: do not push` : `clean: files and ${commits.length} commits`);
  process.exit(bad ? 1 : 0);
}
