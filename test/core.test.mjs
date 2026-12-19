import assert from 'node:assert/strict';
import test from 'node:test';
import { qualityProblems, runGates } from '../src/gates.mjs';
import { textPrint, textSame, tooClose } from '../src/prints.mjs';
import { allowance, plan, spreadSlots } from '../src/planner.mjs';
import { babies, checkForm, saveBaby } from '../src/registry.mjs';
import { split } from '../src/split.mjs';
import { at, resting } from '../src/time.mjs';
import { saveVideo } from '../tools/baby.mjs';
import { NOW, card, checks, family, form, hex, one } from './help.mjs';

test('wall clock times survive the summer time change', () => {
  assert.equal(at('2027-03-13', '07:00', 'America/Chicago').toISOString(), '2027-03-13T13:00:00.000Z');
  assert.equal(at('2027-03-14', '07:00', 'America/Chicago').toISOString(), '2027-03-14T12:00:00.000Z');
  assert.equal(at('2027-01-04', '18:30', 'Europe/Paris').toISOString(), '2027-01-04T17:30:00.000Z');
});

test('the form: complete passes; missing, unknown and key-like values are refused', () => {
  assert.deepEqual(checkForm(form('ok')), []);
  assert.ok(checkForm({ ...form('ok'), role: 'admin' }).some((w) => w.startsWith('role')));
  assert.ok(checkForm({ ...form('ok'), status: 'live' }).some((w) => w.startsWith('status')));
  assert.ok(checkForm({ ...form('ok'), angle: 'ghp_' + 'a'.repeat(36) }).some((w) => w.includes('key')));
  assert.ok(checkForm({ ...form('ok'), slug: "x'; drop table babies" }).length);
  assert.ok(checkForm({ ...form('ok'), targets: { shortsPerDay: -1, longPerDay: 0 } }).length);
});

test('babies on the same clock step aside 15 minutes; another clock starts at 0 again', async () => {
  const db = await family(['one', 'two'], 0);
  const c = await saveBaby(db, form('three')), fr = await saveBaby(db, form('french', { timezone: 'Europe/Paris' }));
  assert.deepEqual([c.offsetMin, fr.offsetMin], [30, 0]);
  await db.end();
});

test('saving a form again never wakes, pauses or launches a baby', async () => {
  const db = await family(['one'], 0);
  await db.q(`update babies set paused = true where slug = 'one'`);
  await saveBaby(db, form('one', { name: 'New name' }));
  const b = await one(db, `select name, paused, status, taste_ok from babies where slug = 'one'`);
  assert.deepEqual(b, { name: 'New name', paused: true, status: 'dry_run', taste_ok: false });
  await db.end();
});

test('quality gate names every fault', async () => {
  const good = await card('one', 1);
  assert.deepEqual(qualityProblems(good), []);
  for (const [bad, word] of [[{ captions: false }, 'captions'], [{ loudness: -40 }, 'sound level'], [{ loudness: -99 }, 'sound level'], [{ seconds: 5 }, 'length'], [{ seconds: 400 }, 'length'], [{ hasAudio: false }, 'no sound'], [{ black: 9 }, 'black'], [{ longestSilence: 8 }, 'silent'], [{ width: 1920, height: 1080 }, 'vertical']])
    assert.ok(qualityProblems({ ...good, meta: { ...good.meta, checks: checks(bad) } }).some((p) => p.includes(word)), word);
  assert.ok(qualityProblems({ ...good, title: 'Free Robux for all' }).some((p) => p.includes('policy')));
  assert.ok(qualityProblems({ ...good, meta: { ...good.meta, description: 'nothing' } }).length);
  assert.ok(qualityProblems({ ...good, meta: {} }).length, 'an unchecked file never passes');
});

test('originality gate looks at every baby, past and queued: story, title, pictures', async () => {
  const db = await family(['one', 'two'], 3);
  await runGates(db);
  const [a] = await db.q(`select title, script, prints from videos where baby = 'one' order by id limit 1`);
  const prints = typeof a.prints === 'string' ? JSON.parse(a.prints) : a.prints;
  await saveVideo(db, await card('two', 90, { script: a.script + ' and a new ending here' }), 'gh:1');
  await saveVideo(db, await card('two', 91, { title: a.title }), 'gh:2');
  await saveVideo(db, await card('two', 92, { prints: { text: null, frames: prints.frames } }), 'gh:3');
  const r = await runGates(db);
  assert.equal(r.blocked, 3); assert.equal(r.ready, 0);
  assert.match(r.why.join('|'), /story.*one-0.*title.*one-0.*pictures.*one-0/);
  await db.end();
});

test('fingerprints: the same text is 1, a small edit stays close, another story is far', () => {
  const s = 'In this town every lie makes you one year younger and the mayor is now a baby with a very tiny hat on his head';
  assert.equal(textSame(textPrint(s), textPrint(s.toUpperCase())), 1);
  assert.ok(textSame(textPrint(s), textPrint(s.replace('tiny', 'small'))) > 0.5);
  assert.ok(textSame(textPrint(s), textPrint('In this town the moon comes down at night to drink from the lake and nobody may look at it while it does')) < 0.2);
  assert.equal(tooClose({ title: 'a', prints: {} }, { title: 'b', prints: {} }), null);
});

test('a week: 10 a day, TikTok first then +5 +10 +15, nothing on the rest day, every video once', async () => {
  const db = await family(['one', 'two'], 100);
  await runGates(db);
  const list = await babies(db);
  for (const b of list) await plan(db, b, list, NOW);
  const [first] = await db.q(`select video from posts where baby = 'one' order by due_at limit 1`);
  const order = await db.q(`select platform, due_at from posts where video = $1 order by due_at`, [first.video]);
  assert.deepEqual(order.map((o) => o.platform), ['tiktok', 'youtube', 'instagram', 'facebook']);
  assert.deepEqual(order.map((o) => (new Date(o.due_at) - new Date(order[0].due_at)) / 60000), [0, 5, 10, 15]);
  assert.equal(new Date(order[0].due_at).toISOString(), '2027-01-04T13:00:00.000Z');
  const all = await db.q('select baby, video, platform, due_at from posts');
  assert.ok(all.every((p) => !resting(new Date(p.due_at))));
  assert.equal(new Set(all.map((p) => `${p.platform}${p.video}`)).size, all.length);
  const perDay = await db.q(`select (due_at at time zone 'America/Chicago')::date::text as d, count(*)::int as n from posts where baby = 'one' and platform = 'tiktok' group by 1 order by 1`);
  assert.equal(perDay[0].n, 10);
  const before = all.length;
  for (const b of list) await plan(db, b, list, NOW);
  assert.equal((await db.q('select 1 from posts')).length, before, 'planning twice adds nothing');
  const t = await db.q(`select min(due_at) as t, baby from posts group by baby order by baby`);
  assert.equal(new Date(t[1].t) - new Date(t[0].t), 15 * 60000, 'sisters are 15 minutes apart');
  await db.end();
});

test("YouTube's shared bucket is divided fairly and never passed", () => {
  const list = (n) => Array.from({ length: n }, (_, i) => ({ paused: false, config: form(`b${i}`, { targets: { shortsPerDay: 10, longPerDay: 1 } }) }));
  for (const n of [1, 2, 5, 10, 25, 50, 98]) { const l = list(n), a = allowance(l[0], l); assert.ok(a >= 1, `${n} babies`); assert.ok(n * a <= 98); }
  assert.equal(allowance(list(2)[0], list(2)), 10); assert.equal(allowance(list(10)[0], list(10)), 8); assert.equal(allowance(list(50)[0], list(50)), 1);
});

test('few videos a day: spread over the day, and fifty babies do not all pick the same slot', () => {
  const s = ['07:00', '08:30', '10:00', '11:30', '13:00', '14:30', '16:00', '17:30', '19:00', '20:30'];
  assert.deepEqual(spreadSlots(s, 10, 3), s);
  const busy = {}; for (let b = 0; b < 50; b++) for (const t of spreadSlots(s, 1, b)) busy[t] = (busy[t] ?? 0) + 1;
  assert.deepEqual(Object.values(busy), Array(10).fill(5));
  for (let n = 1; n < 10; n++) for (let b = 0; b < 12; b++) assert.equal(new Set(spreadSlots(s, n, b)).size, n);
});

test('the split: equal, close stories stay together, no video twice, repeatable', async () => {
  const list = [];
  for (let i = 0; i < 100; i++) { const c = await card('x', i); list.push({ number: String(i).padStart(3, '0'), name: c.title, topic: c.topic, quality: c.quality, era: i % 5 ? 'new' : 'old', print: c.prints.text }); }
  list[7].print = list[60].print;
  const s = split(list, ['one', 'two']);
  assert.deepEqual(s.map((x) => x.videos.length), [50, 50]);
  assert.equal(new Set(s.flatMap((x) => x.videos.map((v) => v.number))).size, 100);
  assert.ok(s.some((x) => ['007', '060'].every((n) => x.videos.some((v) => v.number === n))));
  assert.ok(Math.abs(s[0].quality - s[1].quality) < 3);
  assert.deepEqual(split(list, ['one', 'two']).map((x) => x.videos.map((v) => v.number)), s.map((x) => x.videos.map((v) => v.number)));
  assert.ok(hex());
});
