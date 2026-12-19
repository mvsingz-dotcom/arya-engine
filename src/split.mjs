// Shares one pile of videos between sisters: the same mix of topics, quality, look and length, and never a video twice.
// Two stories that are close to each other go to the SAME baby, so two channels never tell nearly the same story.
import { textSame, titleSame } from './prints.mjs';

/** A simple, honest score from 0 to 1. Real numbers replace it once videos are out. */
export function score(v) {
  const first = String(v.story).split('\n')[0] ?? '', words = first.split(/\s+/).length;
  return +((v.seconds >= 61 ? 0.3 : v.seconds >= 45 ? 0.15 : 0) + (v.seconds <= 95 ? 0.1 : 0) + (words <= 16 ? 0.2 : words <= 24 ? 0.1 : 0) + (v.era === 'new' ? 0.3 : 0) + (/[!?"“]/.test(v.story) ? 0.1 : 0)).toFixed(2);
}

export function families(list, near = (a, b) => textSame(a.print, b.print) >= 0.12 || titleSame(a.name, b.name) >= 0.5) {
  const up = list.map((_, i) => i), root = (i) => (up[i] === i ? i : (up[i] = root(up[i])));
  for (let i = 0; i < list.length; i++) for (let k = i + 1; k < list.length; k++) if (near(list[i], list[k])) up[root(k)] = root(i);
  const out = new Map();
  list.forEach((v, i) => { const r = root(i); out.set(r, [...(out.get(r) ?? []), v]); });
  return [...out.values()];
}

/** Greedy and repeatable: biggest families first, each to the baby that keeps count, topics, quality and era most even. */
export function split(list, babies) {
  const side = babies.map((slug) => ({ slug, videos: [], quality: 0, topics: {}, eras: {} })), half = Math.ceil(list.length / babies.length);
  const groups = families(list).sort((a, b) => b.length - a.length || (a[0].topic < b[0].topic ? -1 : a[0].topic > b[0].topic ? 1 : 0) || b[0].quality - a[0].quality || (a[0].number < b[0].number ? -1 : 1));
  for (const g of groups) {
    const cost = (s) => {
      if (s.videos.length + g.length > half) return Infinity;
      let c = s.videos.length * 2 + s.quality * 2;
      for (const v of g) c += (s.topics[v.topic] ?? 0) * 3 + (s.eras[v.era] ?? 0) * 0.5;
      return c;
    };
    const to = [...side].sort((a, b) => cost(a) - cost(b) || a.videos.length - b.videos.length)[0];
    for (const v of g) { to.videos.push(v); to.quality += v.quality; to.topics[v.topic] = (to.topics[v.topic] ?? 0) + 1; to.eras[v.era] = (to.eras[v.era] ?? 0) + 1; }
  }
  return side;
}
