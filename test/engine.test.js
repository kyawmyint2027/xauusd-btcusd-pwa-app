const test = require('node:test');
const assert = require('node:assert');
const E = require('../engine.js');
const I = require('../indicators.js');

const bar = (o, h = o, l = o, c = o) => ({ o, h, l, c });
const fresh = () => E.newState({ spread: { XAUUSD: 0.2, BTCUSD: 10 } });
const buy = (s, extra) => E.placeOrder(s, Object.assign({ symbol: 'XAUUSD', side: 'buy', lots: 0.1 }, extra), 2000, 0);

test('buy fills at ask, closes at bid, writes the journal', () => {
  const s = fresh(); const { position } = buy(s, { sl: 1990, tp: 2020 });
  assert.equal(position.entry, 2000.1);
  const t = E.closeMarket(s, position.id, 2010, 60000);
  assert.equal(t.pnl, 98); assert.equal(s.balance, 10098); assert.equal(s.history.length, 1);
});
test('stop loss, and SL wins when a bar touches both', () => {
  const s = fresh(); buy(s, { sl: 1990, tp: 2020 });
  const [ev] = E.onBar(s, 'XAUUSD', bar(2000, 2030, 1980, 2000), 1);
  assert.equal(ev.trade.reason, 'SL'); assert.equal(ev.trade.exit, 1990); assert.equal(ev.trade.r, -1);
});
test('gap through the stop fills at the open', () => {
  const s = fresh(); buy(s, { sl: 1990 });
  const [ev] = E.onBar(s, 'XAUUSD', bar(1980), 1);
  assert.equal(ev.trade.exit, 1979.9);
});
test('sell take profit', () => {
  const s = fresh();
  E.placeOrder(s, { symbol: 'XAUUSD', side: 'sell', lots: 0.1, tp: 1980 }, 2000, 0);
  const [ev] = E.onBar(s, 'XAUUSD', bar(2000, 2001, 1975, 1980), 1);
  assert.equal(ev.trade.reason, 'TP'); assert.equal(ev.trade.pnl, 199);
});
test('pending limit and stop orders', () => {
  const s = fresh();
  assert.equal(buy(s, { price: 1995 }).pending.kind, 'limit');
  assert.equal(buy(s, { price: 2005 }).pending.kind, 'stop');
  assert.equal(E.onBar(s, 'XAUUSD', bar(2000), 1).length, 0);
  E.onBar(s, 'XAUUSD', bar(2000, 2000, 1994, 1996), 2);
  assert.equal(s.positions[0].entry, 1995); assert.equal(s.pending.length, 1);
});
test('rejects bad levels, lots and margin', () => {
  const s = fresh();
  assert.ok(buy(s, { sl: 2010 }).error); assert.ok(buy(s, { tp: 1990 }).error);
  assert.ok(buy(s, { lots: 0 }).error); assert.ok(buy(s, { lots: 50 }).error);
});
test('risk-based lot size', () => {
  assert.equal(E.lotsForRisk(fresh(), 'XAUUSD', 2000, 1990), 0.1);
});
test('stop-out closes losing positions', () => {
  const s = fresh(); buy(s, { lots: 4 });
  assert.equal(E.stopOut(s, { XAUUSD: 1976 }, 1).length, 1);
});
test('statistics', () => {
  const x = E.stats([{ pnl: 100, r: 2, closeTime: 1 }, { pnl: -50, r: -1, closeTime: 2 }], 1000);
  assert.equal(x.winRate, 50); assert.equal(x.profitFactor, 2); assert.equal(x.avgR, 0.5); assert.equal(x.maxDrawdown, 4.5);
});
test('demo money can be set to any amount', () => {
  const s = fresh(); const { position } = buy(s);
  assert.ok(E.setBalance(s, 500));
  E.closeMarket(s, position.id, 2010, 1);
  assert.equal(E.setBalance(s, 500), null);
  assert.equal(s.balance, 500); assert.equal(s.settings.startBalance, 500);
  assert.equal(E.stats(s.history, s.statsStart).curve.at(-1), 500);
  assert.ok(E.setBalance(s, 5)); assert.ok(E.setBalance(s, NaN));
});
test('indicators', () => {
  assert.deepEqual(I.sma([1, 2, 3, 4], 2), [null, 1.5, 2.5, 3.5]);
  assert.deepEqual(I.ema([1, 2, 3], 2), [null, 1.5, 2.5]);
  assert.equal(I.rsi(Array.from({ length: 20 }, (_, i) => i)).at(-1), 100);
});
