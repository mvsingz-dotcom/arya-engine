// Titles, descriptions and tags from the story text and the baby's own form. No AI key needed.
import { AI_NOTE } from './rules.mjs';

const flat = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
export const sentences = (story) => String(story).split('\n').flatMap((l) => l.trim().split(/(?<=[.!?]["”]?)\s+/)).map(flat).filter(Boolean);
const clip = (s, n) => (s.length <= n ? s : `${s.slice(0, n - 3).replace(/\s+\S*$/, '')}...`);

const TOPICS = [
  ['lies and truth', /\b(lie|lies|lied|liar|truth|honest\w*|secret|promise\w*)\b/g], ['animals', /\b(pet|dog|cat|penguin|animal\w*|goat|duck|chicken|dragon|mammoth|stork|sloth\w*|pigeon|bear|fox|bird\w*|fish|whale|cow)\b/g],
  ['food', /\b(pizza|bread|pancake\w*|cheese|soup|cake|lunch|kitchen|baker\w*|toast|cookie\w*|ice cream|croissant\w*)\b/g], ['music and dance', /\b(sing\w*|song\w*|music|danc\w*|melody|macarena|conga|horn|drum\w*|choir)\b/g],
  ['magic and wishes', /\b(wish\w*|magic\w*|curse\w*|spell|witch|angel|ghost\w*|spirit\w*|genie)\b/g], ['time and weather', /\b(clock\w*|midnight|snow\w*|rain\w*|storm\w*|cloud\w*|moon|winter|hour\w*|yesterday|tomorrow)\b/g],
  ['family', /\b(grand(ma|pa|parent\w*|father|mother)|mom|mum|dad|sister|brother|baby|parents)\b/g], ['bodies', /\b(hair|height|tall\w*|shrink\w*|grow\w*|voice|shadow\w*|skin|face\w*|hands?|beard)\b/g],
  ['school', /\b(school|teacher\w*|class\w*|homework|exam|grades?|principal|students?)\b/g], ['machines', /\b(robot\w*|machine\w*|invent\w*|phone\w*|screen\w*|engine|train|car|bus)\b/g],
];
export function topicOf(title, story) {
  const t = `${title} ${title} ${title} ${story}`.toLowerCase();
  let best = ['other', 1];
  for (const [name, re] of TOPICS) { const n = (t.match(re) ?? []).length; if (n > best[1]) best = [name, n]; }
  return best[0];
}

/** `pattern` uses {rule} = the first line of the story, {name} = the story's name, {number}. */
export function writeMeta(form, { number, name, story }) {
  const all = sentences(story), rule = all[0] ?? name;
  const fill = (p) => flat(p.replaceAll('{rule}', rule.replace(/[.]$/, '')).replaceAll('{name}', name).replaceAll('{number}', number));
  const title = clip(fill(form.titles.pattern), 95);
  const tags = [...new Set([...(form.tags ?? []), topicOf(name, story).replace(/[^a-z]/g, '')])].slice(0, 8);
  const hash = tags.slice(0, 5).map((t) => `#${t}`).join(' ');
  const lead = fill(form.titles.lead ?? '{rule}'), ask = form.titles.questions?.length ? form.titles.questions[Number(number) % form.titles.questions.length] : '';
  return { title, description: [lead, ask, AI_NOTE, hash].filter(Boolean).join('\n\n'), caption: [lead, ask, `${AI_NOTE} ${hash}`].filter(Boolean).join('\n'), tags };
}

const mark = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
export function chapters(parts) { let t = 0; return parts.map((p) => { const line = `${mark(t)} ${clip(p.title, 80)}`; t += p.seconds; return line; }); }
