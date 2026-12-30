const test = require('node:test');
const assert = require('node:assert');
const T = require('../timeframes.js');

test('parses and plans custom timeframes', () => {
  assert.equal(T.minutes('2h'), 120); assert.equal(T.minutes('0m'), 0); assert.equal(T.minutes('2d'), 0); assert.equal(T.minutes('abc'), 0);
  assert.deepEqual(T.plan('45m'), { interval: '15m', factor: 3, ms: 2700000 });
  assert.deepEqual(T.plan('7m'), { interval: '1m', factor: 7, ms: 420000 });
  assert.equal(T.name(120), '2h');
});
test('aggregates candles', () => {
  const b = [0, 1, 2, 3].map(i => ({ t: i * 60e3, o: 10 + i, h: 12 + i, l: 9 + i, c: 11 + i }));
  assert.deepEqual(T.aggregate(b, 180e3), [{ t: 0, o: 10, h: 14, l: 9, c: 13 }, { t: 180e3, o: 13, h: 15, l: 12, c: 14 }]);
});
