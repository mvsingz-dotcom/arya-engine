import assert from 'node:assert/strict';
import { test } from 'node:test';
import { longCard, nextLong } from '../tools/bank-long.mjs';

const short = (i) => ({ code: `s-${String(i).padStart(2, '0')}`, baby: 'b', kind: 'short', title: `t${i}`, script: `In this town, rule ${i} is odd. Then it ends.`, topic: 'food', quality: 1 - i / 100, seconds: 75, meta: { name: `Story ${i}`, number: String(i) } });
const form = { slug: 'b', name: 'Channel B', titles: { pattern: '{rule}' }, tags: [] };

test('long videos: best shorts first, right length, no short twice, stops when the bank is thin', () => {
  const cards = Array.from({ length: 16 }, (_, i) => short(i));
  const one = nextLong(cards), seconds = one.reduce((t, p) => t + p.seconds, 0);
  assert.ok(seconds >= 480 && seconds <= 660, `${seconds} s`);
  assert.equal(one[0].code, 's-00');
  const card = longCard(form, one, 1), two = nextLong([...cards, card]);
  assert.equal(two.filter((p) => card.parts.includes(p.code)).length, 0);
  assert.equal(nextLong([...cards, card, longCard(form, two, 2)]), null);
  assert.equal(card.code, 'b-long-001');
  assert.ok(card.title.length <= 95);
  assert.match(card.meta.description, /^0:00 Story 0\n1:15 Story 1/);
  assert.match(card.meta.description, /AI/);
});
