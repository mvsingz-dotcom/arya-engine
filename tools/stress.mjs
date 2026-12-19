#!/usr/bin/env node
// 5, 10 and 50 made up babies through a full week. --quick: only 5, plus the break-it tests (used on GitHub too).
import { availableParallelism } from 'node:os';
import { FREE } from '../src/rules.mjs';
import { week } from '../src/rehearse.mjs';
import { runGates } from '../src/gates.mjs';
import { family, one } from '../test/help.mjs';

const quick = process.argv.includes('--quick'), from = new Date('2027-01-04T06:00:00Z');
const names = (n) => Array.from({ length: n }, (_, i) => `baby${i + 1}`);
let bad = 0; const fail = (m) => { bad++; console.error(`BROKEN: ${m}`); };
console.log(`node ${process.version} on ${process.platform}/${process.arch}, ${availableParallelism()} cores`);

for (const n of quick ? [5] : [2, 5, 10, 50]) {
  const perDay = Math.min(10, Math.floor(98 / n)), db = await family(names(n), Math.min(100, perDay * 14 + 2));
  const t = performance.now(), r = await week(db, { from });
  const v = r.perBaby.map((b) => b.videos), lo = Math.min(...v), hi = Math.max(...v), cpuHour = r.mamaMs / r.mama / 1000;
  for (const b of r.broken) fail(b);
  if (v.length !== n || hi - lo > Math.max(3, hi * 0.1)) fail(`${n} babies: not fair (${lo} to ${hi} videos)`);
  if (r.red) fail(`${r.red} red hours: ${r.lastRed}`);
  const minutes = Math.ceil(0.75 + cpuHour / 60) * 24 * 30;
  console.log(JSON.stringify({ babies: n, videosPerBabyInTheWeek: [lo, hi], postsInTheWeek: r.posts.dry, missed: r.posts.cancelled ?? 0, mamaSecondsPerHour: +cpuHour.toFixed(2), slowest: +(r.slowestMama / 1000).toFixed(1), clockMs: +(r.clockMs / r.clock).toFixed(1), githubMinutesPerMonth: minutes, simulatedIn: Math.round((performance.now() - t) / 1000) }));
  await db.end();
}

{ // Watchdog: her computer is off from Tuesday 09:00 to 15:00 Chicago time.
  const db = await family(names(2), 100), off = [new Date('2027-01-05T15:00:00Z'), new Date('2027-01-05T21:00:00Z')];
  const r = await week(db, { from, days: 3, mamaWorks: (t) => t < off[0] || t > off[1] });
  const a = await one(db, `select at, closed_at, message from alerts where kind = 'mama_silent'`);
  const during = await one(db, `select count(*)::int as n from posts where status = 'dry' and done_at between $1 and $2`, off);
  if (!a) fail('watchdog: no alert'); else if (!a.closed_at) fail('watchdog: the alert never closed');
  if (during.n < 20) fail(`posting stopped with her (${during.n})`);
  console.log(`watchdog: alert "${a?.message.slice(0, 60)}", closed by itself, ${during.n} posts went out while she was off, ${r.broken.length} laws broken`);
  await db.end();
}
{ // Bank: production broken, nothing new arrives for a week; baby 1 has 40 videos (4 days), baby 2 has 100.
  const db = await family(['full'], 100), { card } = await import('../test/help.mjs'), { saveBaby } = await import('../src/registry.mjs'), { form } = await import('../test/help.mjs'), { saveVideo } = await import('./baby.mjs');
  await saveBaby(db, form('thin')); for (let i = 0; i < 40; i++) await saveVideo(db, await card('thin', i), `gh:9${i}`);
  await runGates(db);
  const r = await week(db, { from, refill: async () => { throw new Error('production is broken'); } });
  const a = await one(db, `select level, message from alerts where kind = 'bank_low' and baby = 'thin'`), get = (b) => r.perBaby.find((x) => x.baby === b)?.videos ?? 0;
  if (!a) fail('bank: nobody was told'); if (get('thin') !== 40) fail(`bank: thin posted ${get('thin')} of 40`); if (get('full') < 50) fail('bank: the healthy baby suffered');
  console.log(`bank: thin used all ${get('thin')} and the owner was told ("${a?.message}"), full went on with ${get('full')}`);
  await db.end();
}
console.log(`free limits: Kaggle ${FREE.gpuHoursWeekOurs} of ${FREE.gpuHoursWeek} h a week, Neon ${FREE.neonCuHours} compute hours a month`);
console.log(bad ? `${bad} things broke` : 'nothing broke');
process.exit(bad ? 1 : 0);
