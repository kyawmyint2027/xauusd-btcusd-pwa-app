const test = require('node:test');
const assert = require('node:assert');
const N = require('../news.js');

const now = Date.parse('2026-12-30T12:00:00Z');
const ev = (id, minutes, extra) => Object.assign({ id, time: new Date(now + minutes * 60e3).toISOString(), name: 'Nonfarm Payrolls',
  forecast: 100, previous: 90, actual: null, multiplier: 'thousands', unit: 'none' }, extra);

test('alerts 15 minutes before and when the figure is out, once each', () => {
  const list = N.parse([ev('a', 10), ev('b', 40), ev('c', -5, { actual: 150 }), ev('d', -5), ev('e', -90, { actual: 1 })]);
  const due = N.due(list, now, []);
  assert.deepEqual(due.map(d => d.key).sort(), ['asoon', 'creleased']);
  assert.equal(N.due(list, now, due.map(d => d.key)).length, 0);
});
test('explains the direction for gold and bitcoin', () => {
  const [hot] = N.parse([ev('a', -1, { actual: 150 })]);
  assert.match(N.explain(hot).effect, /မြင့် → ဒေါ်လာ အားကောင်း → Gold \/ BTC ကျနိုင်/);
  const [claims] = N.parse([ev('b', -1, { name: 'Initial Jobless Claims', actual: 150 })]);
  assert.match(N.explain(claims).effect, /ဒေါ်လာ အားနည်း → Gold \/ BTC တက်နိုင်/);
  assert.match(N.explain(hot).figures, /ထွက်ရလဒ် 150K/);
});
test('ignores malformed data', () => {
  assert.deepEqual(N.parse({ error: 'x' }), []);
  assert.equal(N.parse([{ id: 1, time: 'bad', name: 'x' }]).length, 0);
});

test('keeps Federal Reserve items from the medium list', () => {
  const item = (name, time) => ({ id: name, name, time });
  const out = N.merge([item('Initial Jobless Claims', '2026-12-31T13:30:00Z')],
    [item('FOMC Minutes', '2026-12-30T19:00:00Z'), item('Continuing Jobless Claims', '2026-12-31T13:30:00Z')]);
  assert.deepEqual(out.map(e => e.name), ['FOMC Minutes', 'Initial Jobless Claims']);
});
