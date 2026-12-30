/* Price-action alerts from closed candles: patterns at support/resistance, breakouts, targets.
   These are estimates from past price, not predictions. */
(function (root) {
  'use strict';
  function atr(b, n = 14) {
    const from = Math.max(1, b.length - n);
    let s = 0;
    for (let i = from; i < b.length; i++) s += Math.max(b[i].h - b[i].l, Math.abs(b[i].h - b[i - 1].c), Math.abs(b[i].l - b[i - 1].c));
    return s / Math.max(1, b.length - from);
  }

  /* Swing highs/lows, merged when closer than half an ATR. */
  function levels(b, a = atr(b), k = 3) {
    const pts = [];
    for (let i = k; i < b.length - k; i++) {
      const win = b.slice(i - k, i + k + 1);
      if (b[i].h === Math.max(...win.map(x => x.h))) pts.push(b[i].h);
      if (b[i].l === Math.min(...win.map(x => x.l))) pts.push(b[i].l);
    }
    pts.sort((x, y) => x - y);
    const out = [];
    for (const p of pts) {
      const z = out[out.length - 1];
      if (z && p - z.first <= a * 0.5) { z.price = (z.price * z.touches + p) / (z.touches + 1); z.touches++; }
      else out.push({ price: p, first: p, touches: 1 });
    }
    return out.map(z => ({ price: z.price, touches: z.touches }));
  }

  /* Nearest two levels each side; ATR multiples fill in when there are none. */
  function outlook(b) {
    const a = atr(b), price = b[b.length - 1].c, lv = levels(b, a);
    const side = d => {
      const near = lv.filter(z => (z.price - price) * d > a * 0.3).sort((x, y) => (x.price - y.price) * d).slice(0, 2).map(z => z.price);
      let next = near.length ? near[near.length - 1] : price;
      while (near.length < 2) { next += d * a * 1.5; near.push(next); }
      return near;
    };
    return { price, atr: a, up: side(1), down: side(-1), levels: lv };
  }

  /* Signals on the last candle of `b` (which must be closed). */
  function detect(b) {
    if (b.length < 30) return [];
    const c = b[b.length - 1], p = b[b.length - 2], prior = b.slice(0, -1);
    const a = atr(prior), lv = levels(prior, a).filter(z => z.touches >= 2);
    const range = c.h - c.l, body = Math.abs(c.c - c.o), out = [];
    const low = Math.min(c.o, c.c) - c.l, high = c.h - Math.max(c.o, c.c);
    const at = x => lv.some(z => Math.abs(z.price - x) <= a * 0.4);
    const add = (id, dir, name, say) => out.push({ id, dir, name, say });

    const up = lv.find(z => p.c <= z.price && c.c > z.price + a * 0.2);
    const dn = lv.find(z => p.c >= z.price && c.c < z.price - a * 0.2);
    if (up) add('breakout', 'up', `Resistance ${up.price.toFixed(2)} ကို ဖောက်တက်`, 'Resistance breakout, bullish');
    if (dn) add('breakdown', 'down', `Support ${dn.price.toFixed(2)} ကို ဖောက်ကျ`, 'Support breakdown, bearish');

    if (range > a * 0.7) {
      if (low >= range * 0.6 && body <= range * 0.3 && at(c.l)) add('pin-buy', 'up', 'Support မှာ Bullish Pin Bar', 'Bullish pin bar at support');
      if (high >= range * 0.6 && body <= range * 0.3 && at(c.h)) add('pin-sell', 'down', 'Resistance မှာ Bearish Pin Bar', 'Bearish pin bar at resistance');
    }
    if (body > a * 0.6) {
      const engulf = body > Math.abs(p.c - p.o);
      if (engulf && p.c < p.o && c.c > c.o && c.c >= p.o && c.o <= p.c + a * 0.05 && at(Math.min(c.l, p.l))) add('engulf-buy', 'up', 'Support မှာ Bullish Engulfing', 'Bullish engulfing at support');
      if (engulf && p.c > p.o && c.c < c.o && c.c <= p.o && c.o >= p.c - a * 0.05 && at(Math.max(c.h, p.h))) add('engulf-sell', 'down', 'Resistance မှာ Bearish Engulfing', 'Bearish engulfing at resistance');
    }
    return out;
  }

  /* London and New York open at 08:00 their own time (summer time included), weekdays.
     Returns a name within 5 minutes of the open. */
  const SESSIONS = [['London', 'Europe/London'], ['New York', 'America/New_York']].map(([name, timeZone]) =>
    [name, new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' })]);
  function sessionOpen(ms) {
    for (const [name, format] of SESSIONS) {
      const p = {};
      for (const x of format.formatToParts(new Date(ms))) p[x.type] = x.value;
      if (+p.hour === 8 && +p.minute < 5 && p.weekday !== 'Sat' && p.weekday !== 'Sun') return name;
    }
    return null;
  }

  /* Support or resistance (touched at least twice) that the current price has just come to.
     `b` ends with the candle still forming; a stale one means the market is closed. */
  function approach(b, ms, now) {
    if (b.length < 55) return null;
    const last = b[b.length - 1];
    if (now - last.t > ms + 5 * 60e3) return null;
    const closed = closedBars(b, ms, now), a = atr(closed), price = last.c;
    const near = levels(closed, a).filter(z => z.touches >= 2 && Math.abs(z.price - price) <= a * 0.25)
      .sort((x, y) => Math.abs(x.price - price) - Math.abs(y.price - price))[0];
    return near ? { level: near.price, price, atr: a, touches: near.touches, support: near.price <= price } : null;
  }

  /* A short commentary on the candle that just closed: what happened, which side looks
     stronger, what price may test next and what would cancel that view. */
  function brief(b, I) {
    if (b.length < 55) return null;
    const last = b[b.length - 1], o = outlook(b), c = b.map(x => x.c), end = x => x[x.length - 1];
    const fast = end(I.ema(c, 20)), slow = end(I.ema(c, 50)), rsi = Math.round(end(I.rsi(c)));
    const prior = b.slice(-7, -1), hi = Math.max(...prior.map(x => x.h)), lo = Math.min(...prior.map(x => x.l));
    const range = last.h - last.l, big = range > o.atr * 0.7, f = x => x.toFixed(2);
    const broke = last.c > hi ? 1 : last.c < lo ? -1 : 0;
    const rejected = !big ? 0 : last.h - Math.max(last.o, last.c) >= range * 0.5 ? -1
      : Math.min(last.o, last.c) - last.l >= range * 0.5 ? 1 : 0;
    const quiet = hi - lo < o.atr * 2.5;
    const score = Math.sign(last.c - fast) + Math.sign(fast - slow) + Math.sign(last.c - last.o) + 2 * broke + rejected;
    const bias = score >= 2 ? 'up' : score <= -2 ? 'down' : 'side';
    const story = broke ? `${quiet ? '၆ နာရီ ငြိမ်နေရာကနေ' : '၆ နာရီ' + (broke > 0 ? ' အမြင့်' : ' အနိမ့်') + 'ကို'} ${broke > 0 ? 'အပေါ်ဖောက်တက်' : 'အောက်ဖောက်ကျ'}`
      : rejected < 0 ? `${f(last.h)} ကို မဖောက်နိုင်ဘဲ ပြန်ဆင်း`
      : rejected > 0 ? `${f(last.l)} ကနေ ပြန်တက်`
      : quiet ? `${f(lo)}–${f(hi)} ကြား ငြိမ်နေ`
      : `${last.c >= last.o ? 'အတက်' : 'အကျ'} candle နဲ့ ပိတ်`;
    return { bias, story, rsi, price: last.c, up: o.up, down: o.down };
  }

  /* Where price sits on a higher timeframe, and which indicator suits that situation. */
  function zone(b, I) {
    if (b.length < 55) return null;
    const c = b.map(x => x.c), price = c[c.length - 1], last = a => a[a.length - 1];
    const fast = last(I.ema(c, 20)), slow = last(I.ema(c, 50)), rsi = last(I.rsi(c)), bb = I.bollinger(c);
    const a = atr(b), lv = levels(b, a).filter(z => z.touches >= 2);
    const near = lv.filter(z => Math.abs(z.price - price) <= a * 0.6).sort((x, y) => Math.abs(x.price - price) - Math.abs(y.price - price))[0];
    const trend = price > slow && fast > slow ? 'up' : price < slow && fast < slow ? 'down' : 'side';
    const trendText = { up: 'Uptrend', down: 'Downtrend', side: 'Sideway' }[trend];
    let id, name, tip, use;
    if (rsi >= 70 || price > last(bb.up)) {
      id = 'overbought'; name = 'Overbought zone (ဝယ်အား လွန်နေ)';
      tip = 'အမြင့်ကို လိုက်မဝယ်ပါနဲ့။ ပြန်ဆင်းနိုင်တဲ့ price action ကို စောင့်ကြည့်ပါ'; use = ['RSI', 'Bollinger'];
    } else if (rsi <= 30 || price < last(bb.lo)) {
      id = 'oversold'; name = 'Oversold zone (ရောင်းအား လွန်နေ)';
      tip = 'အနိမ့်ကို လိုက်မရောင်းပါနဲ့။ ပြန်တက်နိုင်တဲ့ price action ကို စောင့်ကြည့်ပါ'; use = ['RSI', 'Bollinger'];
    } else if (near) {
      const support = near.price <= price;
      id = support ? 'support' : 'resistance';
      name = `${support ? 'Support' : 'Resistance'} zone ${near.price.toFixed(2)} အနီး`;
      tip = 'Pin bar / Engulfing ပေါ်မပေါ် စောင့်ကြည့်ပါ။ ဖောက်သွားရင် ဦးတည်ရာ ပြောင်းနိုင်ပါတယ်'; use = ['Level / Zone ဆွဲပါ', 'RSI'];
    } else if (trend !== 'side') {
      const pull = Math.abs(price - fast) <= a * 0.6 || (price - fast) * (trend === 'up' ? 1 : -1) < 0;
      id = trend + (pull ? '-pullback' : '-run');
      name = pull ? `${trendText} pullback zone (EMA 20–50)` : `${trendText} ဆက်သွားနေတဲ့ zone`;
      tip = pull ? `EMA နားမှာ ${trend === 'up' ? 'Buy' : 'Sell'} ဘက် signal စောင့်ကြည့်ပါ` : 'EMA ဆီ ပြန်ဆွဲတာကို စောင့်ပါ။ လိုက်မဝင်ပါနဲ့';
      use = ['EMA 20/50', 'MACD'];
    } else {
      id = 'range'; name = 'Range zone (ဘေးတိုက်)';
      tip = 'အပေါ်/အောက် အစွန်းရောက်မှ စဉ်းစားပါ။ အလယ်မှာ မဝင်ပါနဲ့'; use = ['Bollinger', 'RSI'];
    }
    return { id, name, tip, use, trend: trendText, rsi: Math.round(rsi), price };
  }

  const ALERT_TFS = ['5m', '15m', '30m', '1h', '4h'];
  const closedBars = (b, ms, now) => b.filter(x => x.t + ms <= now);
  /* True once a candle newer than `seen` (open time) should have closed. */
  const due = (seen, ms, now) => seen == null || seen < Math.floor(now / ms) * ms - ms;

  const S = { atr, levels, outlook, detect, sessionOpen, approach, brief, zone, ALERT_TFS, closedBars, due };
  if (typeof module !== 'undefined') module.exports = S; else root.Signals = S;
})(this);
