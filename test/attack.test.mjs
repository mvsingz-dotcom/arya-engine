// The owner's hacker list, turned into tests, plus the rights of each database login.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { tick } from '../src/mama.mjs';
import { mondayOf } from '../src/time.mjs';
import { postDue } from '../src/poster.mjs';
import { githubBank } from '../src/storage.mjs';
import { watch } from '../src/watch.mjs';
import { copyMissing, findDisk, MARK } from '../tools/disk-sync.mjs';
import { scan } from '../tools/leak-scan.mjs';
import { assetOf } from '../tools/baby.mjs';
import { loginUrl, putEnv } from '../tools/setup-db.mjs';
import { NOW, family, one } from './help.mjs';

test("Mama's login does her whole hour, but can't launch, approve a style, edit a form or read a login", async () => {
  const db = await family(['one', 'two'], 80); await db.as('mama_engine');
  await tick(db, { now: NOW }); await tick(db, { now: new Date('2027-01-10T18:00:00Z') }); await tick(db, { now: new Date('2027-01-11T18:00:00Z') });
  for (const sql of [`update babies set status = 'live'`, 'update babies set taste_ok = true', 'update babies set made_for_kids = false', `update babies set config = '{}'`, 'update settings set live_allowed = true', 'update settings set stop_all = false', 'select token_enc from accounts', `update accounts set status = 'off'`, 'delete from videos', 'delete from posts', `update ideas set status = 'accepted'`, 'drop table posts']) await assert.rejects(db.q(sql), undefined, sql);
  await db.end();
});
test("the clock's login posts and watches, and can't touch videos, forms, stories or the calendar", async () => {
  const db = await family(['one'], 80); await tick(db, { now: NOW }); await db.as('mama_clock');
  const r = await postDue(db, { now: new Date('2027-01-04T13:16:00Z'), media: null, fetchFn: null }); assert.equal(r.dry, 4);
  await postDue(db, { now: new Date('2027-01-04T18:00:00Z'), media: null, fetchFn: null }); await watch(db, new Date('2027-01-04T18:00:00Z'), async () => {});
  for (const sql of ['update videos set title = $$x$$', `update babies set status = 'live'`, 'update babies set config = config', 'select * from stories', 'select * from comments', `insert into posts (baby, video, platform, due_at) values ('one', 1, 'x', now())`, 'update posts set baby = $$two$$', 'update settings set live_allowed = true', 'delete from runs']) await assert.rejects(db.q(sql), undefined, sql);
  await db.end();
});
test("the app page's login has its doors and not one table", async () => {
  const db = await family(['one'], 80); await tick(db, { now: NOW }); await db.as('arya_page');
  const p = await one(db, 'select mama.page() as p'); const v = typeof p.p === 'string' ? JSON.parse(p.p) : p.p;
  assert.equal(v.babies[0].slug, 'one'); assert.ok(!/token|config|script/.test(JSON.stringify(v)));
  assert.equal((await one(db, `select mama.page_pause('one', true) as r`)).r, 'ok');
  assert.equal((await one(db, `select mama.page_pause($1, true) as r`, [`one' or '1'='1`])).r, 'not_found');
  assert.equal((await one(db, `select mama.page_sunday('2027-01-04', 'admin', '') as r`)).r, 'bad');
  assert.ok(await one(db, `select mama.page_push_due() as n`));
  for (const t of ['babies', 'accounts', 'videos', 'posts', 'settings', 'stories', 'comments']) await assert.rejects(db.q(`select * from mama.${t}`), undefined, t);
  await db.end();
});
test('the bank only opens its own files and only follows GitHub', async () => {
  const go = (to) => githubBank({ repo: 'o/r', token: 'sekrit', fetchFn: async (u, i) => (String(u).startsWith('https://api.github.com') ? new Response(null, { status: 302, headers: { location: to } }) : (assert.ok(!i?.headers?.Authorization, 'the login never leaves GitHub'), new Response('v', { status: i?.headers?.Range ? 206 : 200 }))) });
  const m = await go('https://release-assets.githubusercontent.com/x')('gh:12:13', 5); await m.stream(0, 4); assert.ok(await m.link()); assert.ok(m.thumb);
  await assert.rejects((await go('https://evil.example.com/x')('gh:12', 5)).link(), /somewhere else/);
  await assert.rejects((await go('https://a.githubusercontent.com')('gh:../../x', 5)).link(), /not a bank file/); await assert.rejects(go('x')('http:1', 5), /no bank/);
});
test('disk sync: finds the disk by its marker, copies both ways, never overwrites or deletes', async () => {
  const t = mkdtempSync(join(tmpdir(), 'disk-')), pc = join(t, 'pc'), a = join(t, 'one'), b = join(t, 'two'); for (const d of [join(pc, 'sub'), a, b]) mkdirSync(d, { recursive: true });
  assert.equal(findDisk([a, b]), null); writeFileSync(join(b, MARK), ''); assert.equal(findDisk([a, b]), b);
  writeFileSync(join(pc, 'sub', '1.mp4'), 'one'); writeFileSync(join(pc, 'both'), 'mine'); writeFileSync(join(a, 'both'), 'other version'); writeFileSync(join(a, '2.mp4'), 'two');
  const up = await copyMissing(pc, a), down = await copyMissing(a, pc);
  assert.deepEqual([up.copied, down.copied, up.different], [1, 1, ['both']]); assert.equal(readFileSync(join(a, 'both'), 'utf8'), 'other version'); assert.equal(readFileSync(join(pc, 'both'), 'utf8'), 'mine');
  assert.ok(!readdirSync(a).some((f) => f.endsWith('.part'))); rmSync(t, { recursive: true });
});
test('the leak scan sees keys, paths, mails and private words', () => {
  for (const s of ['ghp_' + 'a'.repeat(36), 'AIza' + 'b'.repeat(35), 'postgres' + '://u:pw@host/db', 'C:' + '\\Users\\someone\\x', 'me' + '@gmail.com', '-----BEGIN ' + 'PRIVATE KEY-----', 'hf_' + 'c'.repeat(34)]) assert.ok(scan(s).length, s.slice(0, 8));
  assert.deepEqual(scan('an ordinary line of code'), []); assert.deepEqual(scan('Our Secret Town', ['secret town']), ['private word']);
});
test('logins: same address, other user, and the settings file keeps what it had', () => {
  assert.equal(new URL(loginUrl('postgresql' + '://admin:old@h/db?sslmode=require', 'mama_clock', 'new')).username, 'mama_clock');
  assert.equal(putEnv('A=1\nB=2\n', { B: '3', C: '4' }), 'A=1\nB=3\nC=4\n');
});
test('every automatic job on GitHub is locked down', () => {
  const dir = new URL('../.github/workflows/', import.meta.url);
  for (const f of readdirSync(dir)) {
    const y = readFileSync(new URL(f, dir), 'utf8');
    assert.ok(!/pull_request_target|workflow_run|issue_comment/.test(y), `${f}: outsiders can't start it with our rights`);
    assert.match(y, /^permissions: \{\}|^permissions:\n  contents: read/m, f); assert.ok(!/\$\{\{\s*github\.(event|head_ref)/.test(y), `${f}: no outside text in a command`);
    for (const [, ref] of y.matchAll(/uses:\s*[^@\s]+@(\S+)/g)) assert.match(ref, /^[0-9a-f]{40}$/, `${f}: pinned`);
    if (/secrets\./.test(y)) assert.ok(!/^\s*pull_request/m.test(y), `${f}: secrets never meet a pull request`);
  }
});
test('a Sunday sample opens, any other video does not; a bank file with other bytes is not registered', async () => {
  const db = await family(['one'], 40); const monday = new Date(Date.parse(`${mondayOf(new Date().toISOString().slice(0, 10))}T15:00:00Z`) + 7 * 864e5); await tick(db, { now: monday }); // never the rest day, whatever today is
  const w = (await one(db, 'select samples from weeks')).samples, code = (typeof w === 'string' ? JSON.parse(w) : w)[0].code;
  const other = (await one(db, 'select code from videos where code <> all($1::text[]) limit 1', [(typeof w === 'string' ? JSON.parse(w) : w).map((s) => s.code)])).code;
  await db.as('arya_page');
  assert.match((await one(db, 'select mama.page_sample($1) as r', [code])).r, /^gh:/); assert.equal((await one(db, 'select mama.page_sample($1) as r', [other])).r, null);
  const have = new Map([['a-1.mp4', { id: '7', digest: 'sha256:good' }], ['a-1.jpg', { id: '8', digest: 'x' }]]);
  assert.equal(assetOf({ code: 'a-1', sha256: 'good' }, have), 'gh:7:8'); assert.equal(assetOf({ code: 'a-1', sha256: 'bad' }, have), null);
  await db.end();
});
