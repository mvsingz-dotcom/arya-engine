// New stories. The owner's inbox first, the baby's own ideas second. Both pass the same originality check.
import { json } from './gates.mjs';
import { LIMIT, textPrint, textSame, titleSame } from './prints.mjs';

/** Is this story too close to anything any baby ever had, made or waiting? */
export async function storyClash(db, title, body, not = 0) {
  const print = textPrint(body);
  if (!print) return 'too short to be a story';
  for (const v of await db.q(`select code, title, prints->'text' as print from videos`)) {
    if (textSame(print, json(v.print)) >= LIMIT.text) return `too close to ${v.code}`;
    if (titleSame(title, v.title) >= LIMIT.title) return `title too close to ${v.code}`;
  }
  for (const s of await db.q(`select id, title, body from stories where status in ('new','accepted','made') and id <> $1`, [not])) {
    if (textSame(print, textPrint(s.body)) >= LIMIT.text || titleSame(title, s.title) >= LIMIT.title) return `too close to story ${s.id}`;
  }
  return null;
}

/** files: [{ key, baby, text }]. First line = title, the rest = the story. Text only: nothing in it is ever run or obeyed. */
export async function takeInbox(db, files) {
  const out = { accepted: 0, blocked: 0, unknown: 0 }, known = new Set((await db.q('select slug from babies')).map((b) => b.slug));
  for (const f of files) {
    if (!known.has(f.baby)) { out.unknown++; continue; }
    if ((await db.q('select 1 from stories where inbox_key = $1', [f.key])).length) continue;
    const [first, ...rest] = String(f.text).slice(0, 8000).trim().split('\n'), title = first.replace(/^#+\s*/, '').slice(0, 120), body = rest.join('\n').trim();
    const why = await storyClash(db, title, body);
    await db.q(`insert into stories (baby, origin, title, body, status, why, inbox_key) values ($1, 'inbox', $2, $3, $4, $5, $6)`, [f.baby, title || 'untitled', body || first, why ? 'blocked' : 'accepted', why, f.key]);
    out[why ? 'blocked' : 'accepted']++;
  }
  return out;
}

/** The inbox is a folder in the private bank repo: inbox/<baby>/<anything>.txt */
export async function readInbox({ repo, token, fetchFn = fetch }) {
  const get = async (p) => { const r = await fetchFn(`https://api.github.com/repos/${repo}/contents/${p.split('/').map(encodeURIComponent).join('/')}`, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'arya-engine' } }); if (r.status === 404) return null; if (!r.ok) throw new Error(`inbox: ${r.status}`); return r.json(); };
  const files = [];
  for (const d of (await get('inbox')) ?? []) {
    if (d.type !== 'dir') continue;
    for (const f of (await get(d.path)) ?? []) if (f.type === 'file' && /\.(txt|md)$/i.test(f.name) && f.name !== 'README.md' && f.size < 20000) files.push({ key: `${f.path}@${f.sha}`, baby: d.name, text: new TextDecoder().decode(Uint8Array.from(atob((await get(f.path)).content.replace(/\s/g, '')), (c) => c.charCodeAt(0))) });
  }
  return files;
}

/** Lets a baby write one story with Gemini's free tier. Tries three times, each time told what it was too close to. */
export async function writeStory(db, baby, { key, model = 'gemini-3.5-flash-lite', fetchFn = fetch }) {
  if (!key) throw new Error('no story writer connected (GEMINI_API_KEY)');
  const old = (await db.q(`select title from videos where baby = $1 order by id desc limit 60`, [baby.slug])).map((v) => v.title);
  let hint = '';
  for (let i = 0; i < 3; i++) {
    const ask = `${baby.config.style.guide}\n\n${baby.config.style.bible}\n\nWrite ONE new story in this exact style, about 190 words, in language "${baby.config.language}". No real people, no brands. Do not reuse these ideas:\n${old.join('\n')}\n${hint}`;
    const r = await fetchFn(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify({ contents: [{ parts: [{ text: ask }] }], generationConfig: { responseMimeType: 'application/json', responseSchema: { type: 'OBJECT', properties: { title: { type: 'STRING' }, story: { type: 'STRING' } }, required: ['title', 'story'] } } }) });
    if (!r.ok) throw new Error(`story writer: ${r.status}`);
    let s; try { s = JSON.parse((await r.json()).candidates[0].content.parts[0].text); } catch { continue; }
    const words = String(s.story ?? '').split(/\s+/).length;
    const why = words < 120 || words > 320 ? `it had ${words} words` : await storyClash(db, s.title, s.story);
    if (!why) return (await db.q(`insert into stories (baby, origin, title, body, status) values ($1, 'baby', $2, $3, 'accepted') returning id, title`, [baby.slug, String(s.title).slice(0, 120), s.story]))[0];
    hint = `Your last try was refused: ${why}. Choose a completely different idea.`;
  }
  return null;
}
