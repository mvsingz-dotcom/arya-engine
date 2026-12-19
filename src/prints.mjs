// Fingerprints: small number lists that say "these two are the same thing" without keeping the thing itself.
const words = (s) => String(s ?? '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').match(/[a-z0-9]+/g) ?? [];
function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); h ^= h >>> 15; h = Math.imul(h, 2246822507); return (h ^ (h >>> 13)) >>> 0; }
function mix(h, seed) { h = Math.imul(h ^ seed, 2246822519); h ^= h >>> 15; h = Math.imul(h, 3266489917); return (h ^ (h >>> 16)) >>> 0; }

const N = 64, SEEDS = Array.from({ length: N }, (_, i) => Math.imul(i + 1, 2654435761));
/** MinHash of every run of three words. Comparing two costs 64 number checks, whatever the length. */
export function textPrint(text) {
  const w = words(text);
  if (w.length < 3) return null;
  const out = new Array(N).fill(0xffffffff);
  for (let i = 0; i + 2 < w.length; i++) {
    const base = hash(`${w[i]} ${w[i + 1]} ${w[i + 2]}`);
    for (let k = 0; k < N; k++) { const h = mix(base, SEEDS[k]); if (h < out[k]) out[k] = h; }
  }
  return out;
}
export function textSame(a, b) { if (!a || !b) return 0; let n = 0; for (let i = 0; i < N; i++) if (a[i] === b[i]) n++; return n / N; }

const SMALL = new Set('a an the in of on to and or this that every everyone town who with for is it at your you his her case file'.split(' '));
export const titleKey = (t) => new Set(words(t).filter((w) => !SMALL.has(w) && !/^\d+$/.test(w)));
export function titleSame(a, b) {
  const x = titleKey(a), y = titleKey(b);
  if (!x.size || !y.size) return 0;
  let n = 0;
  for (const w of x) if (y.has(w)) n++;
  return n / (x.size + y.size - n);
}

const bits = (a, b) => { let x = BigInt(`0x${a}`) ^ BigInt(`0x${b}`), n = 0; while (x) { n += Number(x & 1n); x >>= 1n; } return n; };
/** Frames are 64 bit picture hashes taken at the same five points of each video. 1 = the same pictures. */
export function framesSame(a, b) {
  if (!a?.length || a.length !== b?.length) return 0;
  let n = 0;
  for (let i = 0; i < a.length; i++) if (bits(a[i], b[i]) <= 8) n++;
  return n / a.length;
}

export const LIMIT = { text: 0.3, title: 0.75, frames: 0.6 };
/** Why `one` is too close to `other`, or null. */
export function tooClose(one, other) {
  const t = textSame(one.prints?.text, other.prints?.text);
  if (t >= LIMIT.text) return `story ${Math.round(t * 100)}% the same as ${other.code}`;
  if (titleSame(one.title, other.title) >= LIMIT.title) return `title too close to ${other.code}`;
  if (framesSame(one.prints?.frames, other.prints?.frames) >= LIMIT.frames) return `pictures the same as ${other.code}`;
  if (framesSame(one.prints?.thumb, other.prints?.thumb) === 1) return `thumbnail the same as ${other.code}`;
  return null;
}
