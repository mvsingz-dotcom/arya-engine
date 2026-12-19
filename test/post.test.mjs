import assert from 'node:assert/strict';
import test from 'node:test';
import { runGates } from '../src/gates.mjs';
import { plan } from '../src/planner.mjs';
import { alert, postDue } from '../src/poster.mjs';
import { babies } from '../src/registry.mjs';
import { lock, unlock } from '../src/vault.mjs';
import { adapters } from '../src/adapters/index.mjs';
import { connectAccount, goLive } from '../tools/baby.mjs';
import { KEY, NOW, family, one } from './help.mjs';

const SLOT = new Date('2027-01-04T13:06:00Z');
const media = async (asset, bytes) => ({ bytes, stream: async () => 'video', link: async () => 'https://x.githubusercontent.com/v' });
const boom = () => { throw new Error('the network was used in a dry run'); };
const answer = (body, status = 200, headers = {}) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers });
async function ready(slugs = ['one', 'two'], videos = 30) { const db = await family(slugs, videos); await runGates(db); const l = await babies(db); for (const b of l) await plan(db, b, l, NOW); return db; }
async function live(db, slug, id = `acc-${slug}`) {
  await db.q(`update babies set made_for_kids = false, taste_ok = true where slug = $1`, [slug]);
  await connectAccount(db, { baby: slug, platform: 'youtube', id, token: { access_token: `tok-${slug}`, refresh_token: 'r', expires_at: +NOW + 864e6 }, key: KEY });
  await goLive(db, slug);
  await db.q(`update posts set status = 'approved' where baby = $1 and status = 'planned'`, [slug]);
}
function youtube(log, fail) {
  return async (url, init = {}) => {
    log.push({ url: String(url), auth: init.headers?.Authorization, body: init.body });
    if (fail) { const r = fail(String(url)); if (r) return r; }
    if (String(url).includes('uploadType=resumable')) return answer({}, 200, { location: 'https://www.googleapis.com/upload/here' });
    if (String(url).endsWith('/upload/here')) return answer({ id: `yt${log.length}` });
    return answer({});
  };
}

test('dry run is the default: builds the exact request, uses no network, posts once', async () => {
  const db = await ready();
  const r = await postDue(db, { now: SLOT, tokenKey: KEY, media, fetchFn: boom });
  assert.equal(r.dry, 2); assert.equal(r.posted, 0);
  const p = await one(db, `select payload from posts where status = 'dry' and platform = 'youtube'`);
  const pay = typeof p.payload === 'string' ? JSON.parse(p.payload) : p.payload;
  assert.equal(pay.status.containsSyntheticMedia, true);
  assert.equal((await postDue(db, { now: SLOT, tokenKey: KEY, media, fetchFn: boom })).dry, 0);
  await db.end();
});

test('two clocks at the same second never take the same post', async () => {
  const db = await ready();
  const at = new Date('2027-01-04T13:16:00Z');
  const r = await Promise.all([postDue(db, { now: at, media, fetchFn: boom }), postDue(db, { now: at, media, fetchFn: boom })]);
  assert.equal(r[0].dry + r[1].dry, (await db.q(`select 1 from posts where status = 'dry'`)).length);
  assert.ok((await db.q('select max(tries) as t from posts'))[0].t === 1);
  await db.end();
});

test('live: sends with its own login only, keeps the platform id, says AI and not for kids', async () => {
  const db = await ready(), log = [];
  await live(db, 'one'); await live(db, 'two');
  await db.q(`update posts set status = 'cancelled' where platform <> 'youtube'`);
  const r = await postDue(db, { now: new Date('2027-01-04T13:21:00Z'), tokenKey: KEY, media, fetchFn: youtube(log) });
  assert.equal(r.posted, 2);
  const starts = log.filter((l) => l.url.includes('uploadType'));
  assert.deepEqual(starts.map((l) => l.auth), ['Bearer tok-one', 'Bearer tok-two']);
  assert.equal(JSON.parse(starts[0].body).status.selfDeclaredMadeForKids, false);
  assert.equal((await db.q(`select 1 from posts where status = 'posted' and remote_id is not null`)).length, 2);
  await db.end();
});

test('going live frees the videos that were only rehearsed', async () => {
  const db = await ready(['one']);
  await postDue(db, { now: SLOT, media, fetchFn: boom });
  const { video } = await one(db, `select video from posts where status = 'dry' limit 1`);
  await live(db, 'one');
  const l = await babies(db); await plan(db, l[0], l, SLOT);
  assert.ok(await one(db, `select 1 as x from posts where video = $1 and status in ('planned','approved')`, [video]));
  await db.end();
});

test('a baby cannot go live without kids decision, Sunday tap and an account', async () => {
  const db = await ready(['one'], 2);
  await assert.rejects(goLive(db, 'one'), /made for kids.*Sunday tap.*account/);
  await assert.rejects(db.q(`update babies set status = 'live' where slug = 'one'`));
  await db.end();
});

test('an account belongs to one baby, and its login opens nowhere else', async () => {
  const db = await ready(['one', 'two'], 2);
  await connectAccount(db, { baby: 'one', platform: 'youtube', id: 'chan', token: { access_token: 'a', expires_at: 1 }, key: KEY });
  await assert.rejects(connectAccount(db, { baby: 'two', platform: 'youtube', id: 'chan', token: {}, key: KEY }), /already belongs/);
  await assert.rejects(db.q(`insert into accounts (baby, platform, external_id) values ('two','youtube','chan')`));
  const t = await lock({ access_token: 'secret' }, { baby: 'one', platform: 'youtube', external_id: 'chan' }, KEY);
  assert.ok(!t.includes('secret'));
  assert.equal((await unlock(t, { baby: 'one', platform: 'youtube', external_id: 'chan' }, KEY)).access_token, 'secret');
  for (const a of [{ baby: 'two', platform: 'youtube', external_id: 'chan' }, { baby: 'one', platform: 'tiktok', external_id: 'chan' }, { baby: 'one', platform: 'youtube', external_id: 'other' }]) await assert.rejects(unlock(t, a, KEY), /does not belong/);
  const v = await one(db, `select id from videos where baby = 'one' limit 1`);
  await assert.rejects(db.q(`insert into posts (baby, video, platform, due_at) values ('two', $1, 'x', now())`, [v.id]), 'a baby cannot post a sister\'s video');
  await db.end();
});

test('pause, global stop and the rest day each stop everything', async () => {
  const db = await ready();
  await db.q(`update babies set paused = true where slug = 'one'`);
  assert.equal((await postDue(db, { now: SLOT, media, fetchFn: boom })).dry, 0);
  await db.q(`update babies set paused = false`); await db.q('update settings set stop_all = true');
  assert.equal((await postDue(db, { now: SLOT, media, fetchFn: boom })).stopped, true);
  await db.q('update settings set stop_all = false');
  assert.equal((await postDue(db, { now: new Date('2027-01-09T16:00:00Z'), media, fetchFn: boom })).resting, true);
  await db.end();
});

test('a strike pauses that baby only; a full TikTok inbox does not', async () => {
  const db = await ready(['one'], 5), log = [];
  await live(db, 'one'); await db.q(`update posts set status = 'cancelled' where platform <> 'youtube'`);
  await postDue(db, { now: SLOT, tokenKey: KEY, media, fetchFn: youtube(log, () => answer({ error: { message: 'account suspended for a strike' } }, 403)) });
  assert.equal((await one(db, `select paused from babies`)).paused, true);
  assert.equal((await one(db, `select level from alerts where kind = 'platform_warning'`)).level, 'critical');
  await db.q(`update babies set paused = false`);
  await db.q(`update posts set due_at = $1 where status = 'approved'`, [SLOT]);
  await postDue(db, { now: SLOT, tokenKey: KEY, media, fetchFn: youtube(log, () => answer({ error: { message: 'spam_risk_too_many_pending_share' } }, 403)) });
  assert.equal((await one(db, `select paused from babies`)).paused, false);
  await db.end();
});

test('no answer after the last step = unsure, never posted twice; three refusals = failed + alert', async () => {
  const db = await ready(['one'], 5), log = [];
  await live(db, 'one'); await db.q(`update posts set status = 'cancelled' where platform <> 'youtube'`);
  await postDue(db, { now: SLOT, tokenKey: KEY, media, fetchFn: youtube(log, (u) => { if (u.endsWith('/here')) throw new Error('cut'); }) });
  assert.equal((await one(db, `select status from posts where error is not null and status <> 'cancelled'`)).status, 'unsure');
  for (let i = 0; i < 3; i++) { await db.q(`update posts set due_at = $1 where id = (select min(id) from posts where status = 'approved')`, [SLOT]); await postDue(db, { now: SLOT, tokenKey: KEY, media, max: 1, fetchFn: youtube(log, () => answer({ error: { message: 'bad title' } }, 400)) }); }
  assert.equal((await db.q(`select 1 from posts where status = 'failed'`)).length, 1);
  assert.ok(!JSON.stringify(await db.q('select * from alerts')).includes('tok-one'), 'no login in the alerts');
  await db.end();
});

test('too late for its slot: back to the planner, not dumped in a row', async () => {
  const db = await ready(['one']);
  const r = await postDue(db, { now: new Date('2027-01-04T19:20:00Z'), media, fetchFn: boom, max: 100 });
  assert.ok(r.late >= 12); assert.ok(r.dry <= 8);
  await db.end();
});

test('account and project limits hold', async () => {
  const db = await ready(['one']);
  await db.q(`insert into used values ('2027-01-04', 'posts_youtube', 'someone', 100)`);
  const r = await postDue(db, { now: SLOT, media, fetchFn: boom });
  assert.deepEqual([r.dry, r.waited], [1, 1]);
  await db.end();
});

test('X stays off without the paid yes, and never carries a link', async () => {
  assert.ok(!adapters.x.build({ video: { title: 'Look https://a.b/c', meta: {} } }).text.includes('http'));
  await assert.rejects(adapters.x.send({ payload: {}, token: {}, media: {}, fetchFn: boom }), /costs money/);
});

test('YouTube refuses to guess about kids', async () => { await assert.rejects(adapters.youtube.send({ payload: { status: { selfDeclaredMadeForKids: null } }, token: {}, media: {}, fetchFn: boom }), /not decided/); });

test('TikTok sends big files in the pieces it asks for', async () => {
  const got = [];
  const r = await adapters.tiktok.send({ payload: {}, token: { access_token: 't' }, media: { bytes: 100e6, stream: async (a, b) => { got.push([a, b]); return 'x'; } }, fetchFn: async (u) => answer(String(u).includes('init') ? { data: { upload_url: 'https://open-upload.tiktokapis.com/v', publish_id: 'p1' }, error: { code: 'ok' } } : '') });
  assert.equal(r.id, 'p1'); assert.deepEqual(got, [[0, 31999999], [32000000, 63999999], [64000000, 99999999]]);
});

test('the same alert is open only once', async () => {
  const db = await family([], 0);
  for (let i = 0; i < 5; i++) await alert(db, 'warning', 'x', 'again');
  assert.equal((await db.q('select 1 from alerts')).length, 1);
  await db.end();
});
