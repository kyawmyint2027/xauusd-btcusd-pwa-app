(function (root) {
  'use strict';
  function sma(v, n) {
    const out = Array(v.length).fill(null); let s = 0;
    for (let i = 0; i < v.length; i++) { s += v[i]; if (i >= n) s -= v[i - n]; if (i >= n - 1) out[i] = s / n; }
    return out;
  }
  function ema(v, n) {
    const out = Array(v.length).fill(null), k = 2 / (n + 1);
    let prev = null, s = 0, c = 0;
    for (let i = 0; i < v.length; i++) {
      if (v[i] == null) continue;
      if (prev == null) { s += v[i]; if (++c === n) out[i] = prev = s / n; }
      else out[i] = prev = v[i] * k + prev * (1 - k);
    }
    return out;
  }
  function bollinger(v, n = 20, m = 2) {
    const mid = sma(v, n), up = Array(v.length).fill(null), lo = Array(v.length).fill(null);
    for (let i = n - 1; i < v.length; i++) {
      let q = 0; for (let j = i - n + 1; j <= i; j++) q += (v[j] - mid[i]) ** 2;
      const sd = Math.sqrt(q / n); up[i] = mid[i] + m * sd; lo[i] = mid[i] - m * sd;
    }
    return { mid, up, lo };
  }
  function rsi(v, n = 14) {
    const out = Array(v.length).fill(null); let g = 0, l = 0;
    for (let i = 1; i < v.length; i++) {
      const d = v[i] - v[i - 1], up = Math.max(d, 0), dn = Math.max(-d, 0);
      if (i <= n) { g += up / n; l += dn / n; }
      else { g = (g * (n - 1) + up) / n; l = (l * (n - 1) + dn) / n; }
      if (i >= n) out[i] = l === 0 ? (g === 0 ? 50 : 100) : 100 - 100 / (1 + g / l);
    }
    return out;
  }
  function macd(v, f = 12, s = 26, sig = 9) {
    const a = ema(v, f), b = ema(v, s);
    const line = v.map((_, i) => (a[i] != null && b[i] != null ? a[i] - b[i] : null));
    const signal = ema(line, sig);
    return { line, signal, hist: line.map((x, i) => (signal[i] != null ? x - signal[i] : null)) };
  }
  const I = { sma, ema, bollinger, rsi, macd };
  if (typeof module !== 'undefined') module.exports = I; else root.Indicators = I;
})(this);
