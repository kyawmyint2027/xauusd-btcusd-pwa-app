/* Price feeds: public market data, no API key. Each symbol has fallbacks. */
(function (root) {
  'use strict';
  const STEP = { '1m': 60e3, '5m': 300e3, '15m': 900e3, '1h': 3600e3, '4h': 14400e3, '1d': 86400e3 };

  async function json(url) {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 8000);
    try {
      const r = await fetch(url, { signal: ctl.signal, cache: 'no-store' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return await r.json();
    } finally { clearTimeout(t); }
  }

  /* biquote.io: real spot quotes. It keeps only a few hundred candles per timeframe. */
  function biquote(sym, label) {
    const api = 'https://biquote.io/api/' + sym;
    const bars = async (interval, limit, from) => {
      const d = await json(`${api}/ohlc?interval=${interval}&limit=${limit}` + (from ? '&from=' + new Date(from).toISOString() : ''));
      const out = d.bars.map(b => ({ t: Date.parse(b.openTime), o: +b.open, h: +b.high, l: +b.low, c: +b.close })).sort((a, b) => a.t - b.t);
      if (!out.length && !from) throw new Error('empty');
      return out;
    };
    const WINDOW = [['1m', 300], ['5m', 288], ['15m', 192], ['1h', 168], ['4h', 180], ['1d', 500]];
    return {
      label, bars,
      async live(interval) {
        const [list, q] = await Promise.all([bars(interval, 2), json(api)]);
        const last = list[list.length - 1], open = q.marketState === 'open' && !q.stale;
        if (open && q.mid > 0) { last.c = q.mid; last.h = Math.max(last.h, q.mid); last.l = Math.min(last.l, q.mid); }
        return { bars: list, open };
      },
      /* finest timeframe whose window still reaches back to `from` */
      history(from) {
        const [interval, n] = WINDOW.find(([i, n]) => Date.now() - from < STEP[i] * (n - 1)) || WINDOW[WINDOW.length - 1];
        const start = Math.ceil(from / STEP[interval]) * STEP[interval];
        return bars(interval, n, start).then(b => b.filter(x => x.t >= start));
      }
    };
  }

  function binance(url, symbol, label) {
    const bars = async (interval, limit, from) => (await json(`${url}?symbol=${symbol}&interval=${interval}&limit=${limit}` + (from ? '&startTime=' + Math.floor(from) : '')))
      .map(k => ({ t: k[0], o: +k[1], h: +k[2], l: +k[3], c: +k[4] }));
    return {
      label, bars,
      async live(interval) { return { bars: await bars(interval, 2), open: true }; },
      async history(from) {
        const all = [];
        let start = Math.ceil(from / 60e3) * 60e3;
        for (let page = 0; page < 30 && start < Date.now(); page++) {
          const b = await bars('1m', 1000, start);
          if (!b.length) break;
          all.push(...b); start = b[b.length - 1].t + 60e3;
        }
        return all;
      }
    };
  }

  const SPOT = 'https://data-api.binance.vision/api/v3/klines';
  const SOURCES = {
    XAUUSD: [
      biquote('XAUUSD', 'XAUUSD spot · biquote.io'),
      binance('https://fapi.binance.com/fapi/v1/klines', 'XAUUSDT', 'Binance XAUUSDT (gold perpetual)'),
      binance(SPOT, 'PAXGUSDT', 'Binance PAXG (gold token · XAUUSD နဲ့ ကွာနိုင်)')
    ],
    BTCUSD: [binance(SPOT, 'BTCUSDT', 'Binance BTCUSDT'), biquote('BTCUSD', 'BTCUSD · biquote.io')],
    DXY: [biquote('DXY', 'US Dollar Index · biquote.io')]    // chart only, not traded
  };

  /* The source is remembered, so open orders are never re-priced on a different feed. */
  const STORE = 'demo-trader-src', chosen = {};
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(STORE)) || {}; } catch (e) { saved = {}; }
  for (const sym in saved) if (SOURCES[sym] && SOURCES[sym][saved[sym]]) chosen[sym] = SOURCES[sym][saved[sym]];
  function keep(sym, src) {
    if (src) { chosen[sym] = src; saved[sym] = SOURCES[sym].indexOf(src); }
    else { delete chosen[sym]; delete saved[sym]; }
    localStorage.setItem(STORE, JSON.stringify(saved));
  }

  async function klines(sym, interval, limit) {
    if (chosen[sym]) return chosen[sym].bars(interval, limit);
    let last;
    for (const src of SOURCES[sym]) {
      try {
        const b = await src.bars(interval, limit);
        if (!chosen[sym]) keep(sym, src);
        return chosen[sym] === src ? b : chosen[sym].bars(interval, limit);
      } catch (e) { last = e; }
    }
    throw last;
  }
  const need = async sym => { if (!chosen[sym]) await klines(sym, '1m', 2); return chosen[sym]; };

  const TF = root.Timeframes;
  root.Feed = {
    async klines(sym, tf, limit) {
      const p = TF.plan(tf);
      const b = await klines(sym, p.interval, Math.min(1000, limit * p.factor));
      return p.factor === 1 ? b : TF.aggregate(b, p.ms).slice(1);     // first candle may be partial
    },
    async live(sym, tf) {
      const p = TF.plan(tf), src = await need(sym);
      if (p.factor === 1) return src.live(p.interval);
      const [now, b] = await Promise.all([src.live(p.interval), src.bars(p.interval, Math.min(1000, p.factor * 2 + 1))]);
      const merged = new Map(b.concat(now.bars).map(x => [x.t, x]));
      return { bars: TF.aggregate([...merged.values()].sort((x, y) => x.t - y.t), p.ms).slice(1), open: now.open };
    },
    history: async (sym, from) => (await need(sym)).history(from),
    release: sym => keep(sym, null),
    label: sym => (chosen[sym] ? chosen[sym].label : '')
  };
})(this);
