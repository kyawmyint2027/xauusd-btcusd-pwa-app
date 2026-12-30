const test = require('node:test');
const assert = require('node:assert');
const S = require('../signals.js');

// a range between 100 (support) and 110 (resistance)
const range = () => Array.from({ length: 60 }, (_, i) => {
  const at = x => 105 - 4.5 * Math.cos(x * Math.PI / 8);
  const o = at(i), c = at(i + 1);
  return { t: i * 60000, o, c, h: Math.max(o, c) + 0.3, l: Math.min(o, c) - 0.3 };
});

test('levels and targets bracket the price', () => {
  const o = S.outlook(range());
  assert.ok(o.up[0] > o.price && o.up[1] > o.up[0]);
  assert.ok(o.down[0] < o.price && o.down[1] < o.down[0]);
});
test('breakout above resistance', () => {
  const b = range();
  b.push({ t: 0, o: 109, h: 109.5, l: 108.8, c: 109.4 }, { t: 1, o: 109.4, h: 113, l: 109.3, c: 112.8 });
  assert.ok(S.detect(b).some(s => s.id === 'breakout' && s.dir === 'up'));
});
test('pin bar at support', () => {
  const b = range();
  b.push({ t: 0, o: 101.5, h: 101.7, l: 101, c: 101.2 }, { t: 1, o: 101.4, h: 101.8, l: 99.5, c: 101.6 });
  assert.ok(S.detect(b).some(s => s.id === 'pin-buy'));
});
test('higher timeframe zones', () => {
  const I = require('../indicators.js');
  const rise = Array.from({ length: 80 }, (_, i) => ({ t: i, o: 100 + i, c: 101 + i, h: 101.2 + i, l: 99.8 + i }));
  const fall = rise.map(b => ({ t: b.t, o: 300 - b.o, c: 300 - b.c, h: 300 - b.l, l: 300 - b.h }));
  assert.equal(S.zone(rise, I).id, 'overbought');
  assert.equal(S.zone(fall, I).id, 'oversold');
  assert.equal(S.zone(rise.slice(0, 20), I), null);
});
test('knows when a new candle should have closed', () => {
  const ms = 300e3;
  assert.equal(S.due(undefined, ms, 900e3), true);
  assert.equal(S.due(600e3, ms, 900e3), false);
  assert.equal(S.due(600e3, ms, 1200e3), true);
  assert.equal(S.closedBars([{ t: 600e3 }, { t: 900e3 }], ms, 1000e3).length, 1);
});
test('session open only on weekdays', () => {
  assert.equal(S.sessionOpen(Date.UTC(2026, 11, 30, 8, 2)), 'London');
  assert.equal(S.sessionOpen(Date.UTC(2026, 11, 30, 13, 2)), 'New York');
  assert.equal(S.sessionOpen(Date.UTC(2026, 5, 30, 7, 2)), 'London');
  assert.equal(S.sessionOpen(Date.UTC(2026, 5, 30, 12, 2)), 'New York');
  assert.equal(S.sessionOpen(Date.UTC(2026, 11, 30, 9, 0)), null);
  assert.equal(S.sessionOpen(Date.UTC(2027, 0, 2, 13, 0)), null);
});
