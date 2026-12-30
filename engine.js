/* Demo trading engine: pure logic, no DOM. Works in the browser and in Node. */
(function (root) {
  'use strict';
  const SYMBOLS = {
    XAUUSD: { contract: 100, digits: 2, spread: 0.30, pip: 0.1 },
    BTCUSD: { contract: 1, digits: 2, spread: 12, pip: 1 }
  };
  const DEFAULTS = { startBalance: 10000, leverage: 100, commission: 0, riskPct: 1,
    spread: { XAUUSD: 0.30, BTCUSD: 12 } };

  function newState(settings) {
    const s = Object.assign({}, DEFAULTS, settings);
    s.spread = Object.assign({}, DEFAULTS.spread, s.spread);
    return { v: 1, settings: s, balance: s.startBalance, positions: [], pending: [], history: [], lastSeen: {}, seq: 1 };
  }

  const dir = side => (side === 'buy' ? 1 : -1);
  const round = (n, d = 2) => Math.round((n + Number.EPSILON) * 10 ** d) / 10 ** d;
  const half = (st, sym) => st.settings.spread[sym] / 2;
  const bidAsk = (st, sym, mid) => ({ bid: mid - half(st, sym), ask: mid + half(st, sym) });
  const pnlAt = (p, price) => (price - p.entry) * dir(p.side) * p.lots * SYMBOLS[p.symbol].contract;
  const floating = (st, p, mid) => {
    const q = bidAsk(st, p.symbol, mid);
    return pnlAt(p, p.side === 'buy' ? q.bid : q.ask) - p.fee;
  };
  const margin = (st, sym, lots, price) => lots * SYMBOLS[sym].contract * price / st.settings.leverage;

  function account(st, mids) {
    let float = 0, used = 0;
    for (const p of st.positions) {
      float += floating(st, p, mids[p.symbol] ?? p.lastMid ?? p.entry);
      used += margin(st, p.symbol, p.lots, p.entry);
    }
    const equity = st.balance + float;
    return { balance: st.balance, float, equity, used, free: equity - used };
  }

  /* Lot size that loses `riskPct` of balance if the stop is hit (rounded down to 0.01). */
  function lotsForRisk(st, sym, entry, sl) {
    const dist = Math.abs(entry - sl);
    if (!(dist > 0)) return 0;
    const risk = st.balance * st.settings.riskPct / 100;
    const perLot = dist * SYMBOLS[sym].contract + st.settings.commission;
    return Math.floor(risk / perLot * 100 + 1e-9) / 100;
  }

  function checkLevels(side, entry, sl, tp) {
    const d = dir(side);
    if (sl != null && (entry - sl) * d <= 0) return side === 'buy' ? 'SL က entry အောက်မှာ ရှိရပါမယ်' : 'SL က entry အပေါ်မှာ ရှိရပါမယ်';
    if (tp != null && (tp - entry) * d <= 0) return side === 'buy' ? 'TP က entry အပေါ်မှာ ရှိရပါမယ်' : 'TP က entry အောက်မှာ ရှိရပါမယ်';
    return null;
  }

  const validLots = l => Number.isFinite(l) && l >= 0.01 && l <= 100;

  /* o: {symbol, side, lots, sl, tp, setup, emotion, note, price (pending only)} */
  function placeOrder(st, o, mid, time, mids = {}) {
    if (!validLots(o.lots)) return { error: 'Lot က 0.01 နဲ့ 100 ကြား ဖြစ်ရပါမယ်' };
    const q = bidAsk(st, o.symbol, mid);
    const market = o.side === 'buy' ? q.ask : q.bid;
    const isPending = o.price != null;
    const entry = isPending ? o.price : market;
    if (!(entry > 0)) return { error: 'ဈေးနှုန်း မှားနေပါတယ်' };
    const err = checkLevels(o.side, entry, o.sl, o.tp);
    if (err) return { error: err };
    const free = account(st, Object.assign({}, mids, { [o.symbol]: mid })).free;
    if (margin(st, o.symbol, o.lots, entry) > free) return { error: 'Margin မလောက်ပါဘူး' };
    const base = { id: st.seq++, symbol: o.symbol, side: o.side, lots: round(o.lots), sl: o.sl ?? null, tp: o.tp ?? null,
      setup: o.setup || '', emotion: o.emotion || '', note: o.note || '' };
    if (isPending) {
      const kind = (entry - market) * dir(o.side) < 0 ? 'limit' : 'stop';
      const pend = Object.assign(base, { price: entry, kind, created: time });
      st.pending.push(pend);
      return { pending: pend };
    }
    return { position: open(st, base, entry, time, mid) };
  }

  function open(st, base, entry, time, mid) {
    const p = Object.assign(base, { entry, openTime: time, fee: round(st.settings.commission * base.lots),
      initialSl: base.sl, mfe: 0, mae: 0, lastMid: mid });
    st.positions.push(p);
    return p;
  }

  function close(st, id, exit, time, reason) {
    const i = st.positions.findIndex(p => p.id === id);
    if (i < 0) return null;
    const p = st.positions.splice(i, 1)[0];
    const gross = pnlAt(p, exit);
    const pnl = round(gross - p.fee);
    const risk = p.initialSl != null ? Math.abs(p.entry - p.initialSl) * p.lots * SYMBOLS[p.symbol].contract : 0;
    const t = Object.assign({}, p, { exit, closeTime: time, reason, pnl,
      pips: round((exit - p.entry) * dir(p.side) / SYMBOLS[p.symbol].pip, 1),
      r: risk > 0 ? round(pnl / risk) : null,
      mfe: round(Math.max(p.mfe, gross)), mae: round(Math.min(p.mae, gross)),
      session: sessionOf(p.openTime) });
    delete t.lastMid;
    st.balance = round(st.balance + pnl);
    t.balanceAfter = st.balance;
    st.history.push(t);
    return t;
  }

  function closeMarket(st, id, mid, time) {
    const p = st.positions.find(x => x.id === id);
    if (!p) return null;
    const q = bidAsk(st, p.symbol, mid);
    return close(st, id, p.side === 'buy' ? q.bid : q.ask, time, 'manual');
  }

  function modify(st, id, sl, tp, mid) {
    const p = st.positions.find(x => x.id === id);
    if (!p) return 'Order မရှိတော့ပါဘူး';
    const q = bidAsk(st, p.symbol, mid);
    const now = p.side === 'buy' ? q.bid : q.ask;
    const err = checkLevels(p.side, now, sl, tp);
    if (err) return err.replace('entry', 'လက်ရှိဈေး');
    p.sl = sl; p.tp = tp;
    if (p.initialSl == null) p.initialSl = sl;
    return null;
  }

  function cancel(st, id) { st.pending = st.pending.filter(p => p.id !== id); }

  function track(st, p, favourable, adverse) {
    p.mfe = Math.max(p.mfe, pnlAt(p, favourable));
    p.mae = Math.min(p.mae, pnlAt(p, adverse));
  }

  /* Run one price bar (a live tick is a bar with o=h=l=c). If SL and TP are both
     inside one bar, the SL is assumed to have been hit first. */
  function onBar(st, sym, bar, time) {
    const h = half(st, sym), events = [], fresh = new Set();
    for (const o of st.pending.filter(x => x.symbol === sym)) {
      const d = dir(o.side), adj = d * h;           // trigger on ask for buys, bid for sells
      const lo = bar.l + adj, hi = bar.h + adj, op = bar.o + adj;
      const down = (o.kind === 'limit') === (o.side === 'buy');
      if (down ? lo <= o.price : hi >= o.price) {
        const fill = down ? Math.min(op, o.price) : Math.max(op, o.price);
        cancel(st, o.id);
        const { price, kind, created, ...base } = o;
        const p = open(st, base, fill, time, bar.c);
        fresh.add(p.id);
        events.push({ type: 'open', trade: p });
      }
    }
    for (const p of st.positions.filter(x => x.symbol === sym)) {
      const d = dir(p.side), adj = -d * h;          // exit on bid for buys, ask for sells
      const worst = (d > 0 ? bar.l : bar.h) + adj;
      const best = (d > 0 ? bar.h : bar.l) + adj;
      const op = bar.o + adj;
      let exit = null, reason = '';
      if (p.sl != null && (worst - p.sl) * d <= 0) {
        exit = fresh.has(p.id) || (op - p.sl) * d > 0 ? p.sl : op; reason = 'SL';
      } else if (!fresh.has(p.id) && p.tp != null && (best - p.tp) * d >= 0) {
        exit = p.tp; reason = 'TP';
      }
      p.lastMid = bar.c;
      if (exit != null) {
        track(st, p, exit, exit);
        events.push({ type: 'close', trade: close(st, p.id, exit, time, reason) });
      } else if (!fresh.has(p.id)) track(st, p, best, worst);
    }
    return events;
  }

  function stopOut(st, mids, time) {
    const out = [];
    while (st.positions.length) {
      const a = account(st, mids);
      if (a.equity > a.used * 0.5) break;
      const worst = [...st.positions].sort((x, y) => floating(st, x, mids[x.symbol] ?? x.lastMid) - floating(st, y, mids[y.symbol] ?? y.lastMid))[0];
      const q = bidAsk(st, worst.symbol, mids[worst.symbol] ?? worst.lastMid);
      out.push(close(st, worst.id, worst.side === 'buy' ? q.bid : q.ask, time, 'stop-out'));
    }
    return out;
  }

  /* Trading session by UTC hour of entry. */
  function sessionOf(ms) {
    const h = new Date(ms).getUTCHours();
    if (h >= 7 && h < 13) return 'London';
    if (h >= 13 && h < 22) return 'New York';
    return 'Asia';
  }

  /* Change the demo money without losing the journal. `statsStart` keeps the equity curve
     ending at the new balance. */
  function setBalance(st, amount) {
    if (!(Number.isFinite(amount) && amount >= 10 && amount <= 1e9)) return 'ငွေပမာဏ $10 ကနေ $1,000,000,000 အတွင်း ထည့်ပါ';
    if (st.positions.length || st.pending.length) return 'ဖွင့်ထားတဲ့ order တွေ အရင်ပိတ်ပါ';
    const net = st.history.reduce((s, t) => s + t.pnl, 0);
    st.balance = st.settings.startBalance = round(amount);
    st.statsStart = round(amount - net);
    return null;
  }

  function stats(trades, start) {
    const list = [...trades].sort((a, b) => a.closeTime - b.closeTime);
    const wins = list.filter(t => t.pnl > 0), losses = list.filter(t => t.pnl < 0);
    const sum = a => a.reduce((s, t) => s + t.pnl, 0);
    const gp = sum(wins), gl = -sum(losses), rs = list.filter(t => t.r != null);
    let eq = start, peak = start, dd = 0, streak = 0, maxLossStreak = 0;
    const curve = [start];
    for (const t of list) {
      eq += t.pnl; curve.push(round(eq));
      peak = Math.max(peak, eq);
      if (peak > 0) dd = Math.max(dd, (peak - eq) / peak * 100);
      streak = t.pnl < 0 ? streak + 1 : 0;
      maxLossStreak = Math.max(maxLossStreak, streak);
    }
    return {
      count: list.length, wins: wins.length, losses: losses.length,
      winRate: list.length ? round(wins.length / list.length * 100, 1) : 0,
      net: round(gp - gl), profitFactor: gl > 0 ? round(gp / gl) : (gp > 0 ? Infinity : 0),
      expectancy: list.length ? round((gp - gl) / list.length) : 0,
      avgWin: wins.length ? round(gp / wins.length) : 0,
      avgLoss: losses.length ? round(-gl / losses.length) : 0,
      avgR: rs.length ? round(rs.reduce((s, t) => s + t.r, 0) / rs.length) : null,
      maxDrawdown: round(dd, 1), maxLossStreak, curve
    };
  }

  const Engine = { SYMBOLS, DEFAULTS, newState, bidAsk, floating, margin, account, lotsForRisk, placeOrder, closeMarket,
    modify, cancel, onBar, stopOut, setBalance, stats, sessionOf, round };
  if (typeof module !== 'undefined') module.exports = Engine; else root.Engine = Engine;
})(this);
