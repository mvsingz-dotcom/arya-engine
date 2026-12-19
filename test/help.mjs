import { memory } from '../src/db.mjs';
import { saveBaby } from '../src/registry.mjs';
import { saveVideo } from '../tools/baby.mjs';

export const KEY = Buffer.alloc(32, 7).toString('base64');
export const NOW = new Date('2027-01-04T12:00:00Z'); // a Monday, 06:00 in Chicago
export const form = (slug, more = {}) => ({ slug, name: slug, status: 'dry_run', niche: 'test stories', language: 'en', audience: 'testers', angle: 'a test', timezone: 'America/Chicago', voice: { engine: 'kokoro', name: 'af_heart', speed: 1.1 }, captions: { look: 'plain' }, titles: { pattern: '{name}' }, video: { layout: 'full' }, targets: { shortsPerDay: 10, longPerDay: 0 }, platforms: ['youtube', 'tiktok', 'instagram', 'facebook'], madeForKids: null, style: { guide: 'guide', bible: 'bible' }, replies: ['Thank you!', 'Glad you came.'], ...more });
export const checks = (more = {}) => ({ hasVideo: true, hasAudio: true, width: 1080, height: 1920, seconds: 65, loudness: -14, peak: -1, longestSilence: 0.4, black: 0, captions: true, ...more });

let n = 0;
const rnd = () => (n = (Math.imul(n, 1103515245) + 12345) >>> 0);
export const word = () => Array.from({ length: 6 }, () => 'abcdefghijklmnoprstuvwz'[(rnd() >>> 8) % 23]).join('');
export const hex = () => Array.from({ length: 16 }, () => ((rnd() >>> 10) % 16).toString(16)).join('');
export const card = async (baby, i, more = {}) => {
  const { textPrint } = await import('../src/prints.mjs');
  const script = more.script ?? Array.from({ length: 60 }, word).join(' ');
  return { code: `${baby}-${i}`, baby, kind: 'short', title: `${word()} ${word()} ${word()}`, script, topic: ['a', 'b', 'c', 'd'][i % 4], quality: ((i * 37) % 100) / 100, seconds: 65, bytes: 5000, sha256: hex(), prints: { text: textPrint(script), frames: [hex(), hex(), hex(), hex(), hex()] }, meta: { description: 'Made with AI.', caption: 'Made with AI.', tags: ['x'], checks: checks() }, ...more };
};
export async function family(babies = ['one', 'two'], videos = 100, more = {}) {
  const db = await memory();
  for (const b of babies) { await saveBaby(db, form(b, more)); for (let i = 0; i < videos; i++) await saveVideo(db, await card(b, i), `gh:${babies.indexOf(b) + 1}${i + 1000}`); }
  return db;
}
export const one = async (db, sql, p) => (await db.q(sql, p))[0];
