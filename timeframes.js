/* Any timeframe: build it from the largest feed interval that divides it. */
(function (root) {
  'use strict';
  const BASE = [['1d', 1440], ['4h', 240], ['1h', 60], ['30m', 30], ['15m', 15], ['5m', 5], ['1m', 1]];
  const PRESETS = ['1m', '2m', '3m', '5m', '10m', '15m', '30m', '45m', '1h', '2h', '3h', '4h', '6h', '8h', '12h', '1d'];
  const UNIT = { m: 1, h: 60, d: 1440 };
  function minutes(tf) {
    const m = /^([1-9]\d*)([mhd])$/.exec(tf || '');
    const n = m ? m[1] * UNIT[m[2]] : 0;
    return n <= 1440 ? n : 0;
  }
  const name = n => (n % 1440 === 0 ? n / 1440 + 'd' : n % 60 === 0 ? n / 60 + 'h' : n + 'm');
  function plan(tf) {
    const n = minutes(tf);
    const [interval, size] = BASE.find(([, size]) => n % size === 0);
    return { interval, factor: n / size, ms: n * 60e3 };
  }
  /* Candles are aligned to UTC. */
  function aggregate(bars, ms) {
    const out = [];
    for (const b of bars) {
      const t = Math.floor(b.t / ms) * ms, last = out[out.length - 1];
      if (last && last.t === t) { last.h = Math.max(last.h, b.h); last.l = Math.min(last.l, b.l); last.c = b.c; }
      else out.push({ t, o: b.o, h: b.h, l: b.l, c: b.c });
    }
    return out;
  }
  /* Time left in the current candle, as m:ss or h:mm:ss. Candles are aligned to UTC. */
  function countdown(ms, now) {
    const s = Math.ceil((ms - (now % ms)) / 1000), two = n => String(n).padStart(2, '0');
    const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60;
    return (h ? h + ':' + two(m) : m) + ':' + two(s % 60);
  }
  const T = { PRESETS, minutes, name, plan, aggregate, countdown };
  if (typeof module !== 'undefined') module.exports = T; else root.Timeframes = T;
})(this);
