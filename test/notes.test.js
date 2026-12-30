const test = require('node:test');
const assert = require('node:assert');
const N = require('../notes.js');

const at = (m, d) => new Date(2026, m, d, 12, 0).getTime();
const item = (t, type, amount, cur) => ({ id: 1, t, type, amount, cur, cat: 'x', note: '' });

test('totals today and this month for each currency', () => {
  const s = N.summary([item(at(11, 30), 'out', 5000, 'KRW'), item(at(11, 2), 'out', 7000, 'KRW'),
    item(at(11, 30), 'in', 100, 'USD'), item(at(10, 30), 'out', 999, 'KRW')], at(11, 30));
  assert.deepEqual(s.KRW, { todayOut: 5000, todayIn: 0, monthOut: 12000, monthIn: 0 });
  assert.equal(s.USD.todayIn, 100);
});

test('only well-formed books are restored', () => {
  assert.ok(N.valid({ money: [item(1, 'out', 1, 'KRW')], trips: [{ id: 1, t: 1, text: 'a', lat: null }] }));
  assert.ok(!N.valid({ money: [item(1, 'out', '1', 'KRW')], trips: [] }));
  assert.ok(!N.valid({ money: [], trips: [{ id: 1, t: 1, text: 'a', lat: '"><img>', lon: 1 }] }));
  assert.ok(!N.valid(null));
});

test('keeps every month, newest first', () => {
  const m = N.months([item(at(0, 5), 'out', 10, 'KRW'), item(at(11, 30), 'in', 3, 'KRW')]);
  assert.deepEqual(m.map(x => x[0]), ['2026-12', '2026-01']);
  assert.deepEqual(m[1][1].KRW, { out: 10, in: 0 });
});
