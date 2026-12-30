/* Candle chart, indicators and drawing tools (lightweight-charts 4). */
(function (root) {
  'use strict';
  const LC = root.LightweightCharts, I = root.Indicators;
  const base = {
    layout: { background: { color: '#0e1116' }, textColor: '#9aa4b2', fontSize: 11 },
    grid: { vertLines: { color: '#1b212b' }, horzLines: { color: '#1b212b' } },
    rightPriceScale: { borderColor: '#2a323f', minimumWidth: 68 },
    timeScale: { borderColor: '#2a323f', timeVisible: true, secondsVisible: false, rightOffset: 4 },
    crosshair: { mode: 0 }, autoSize: true
  };
  const tz = new Date().getTimezoneOffset() * 60;            // show local time
  const T = ms => Math.floor(ms / 1000) - tz;
  const FIB = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];
  const NEED = { hline: 1, trend: 2, rect: 2, fib: 2 };

  function ChartView(els, hooks) {
    const chart = LC.createChart(els.main, base);
    const candles = chart.addCandlestickSeries({ upColor: '#22c55e', downColor: '#ef4444', borderVisible: false,
      wickUpColor: '#22c55e', wickDownColor: '#ef4444' });
    const line = (c, o) => chart.addLineSeries(Object.assign({ color: c, lineWidth: 1, priceLineVisible: false,
      lastValueVisible: false, crosshairMarkerVisible: false }, o));
    let bars = [], step = 60000, on = {}, overlays = {}, subs = {}, priceLines = [];
    let theme = {}, ink = '#fbbf24', drawings = [], tool = null, draft = [], selected = -1;
    const canvas = els.canvas, ctx = canvas.getContext('2d');

    const series = vals => bars.map((b, i) => (vals[i] == null ? { time: T(b.t) } : { time: T(b.t), value: vals[i] }));

    function buildIndicators() {
      for (const k in overlays) overlays[k].forEach(s => chart.removeSeries(s));
      overlays = {};
      if (on.ema) overlays.ema = [line('#facc15'), line('#38bdf8'), line('#e879f9')];
      if (on.sma) overlays.sma = [line('#fb923c')];
      if (on.bb) overlays.bb = [line('#64748b'), line('#64748b', { lineStyle: 2 }), line('#64748b')];
      for (const k of ['rsi', 'macd']) {
        if (on[k] && !subs[k]) {
          const el = els[k]; el.hidden = false;
          const c = LC.createChart(el, Object.assign({}, base, { timeScale: Object.assign({}, base.timeScale, { visible: false }) }));
          const mk = col => c.addLineSeries({ color: col, lineWidth: 1, priceLineVisible: false });
          const s = k === 'rsi' ? [mk('#a78bfa')] : [c.addHistogramSeries({ color: '#475569', priceLineVisible: false, lastValueVisible: false }), mk('#38bdf8'), mk('#fb923c')];
          if (k === 'rsi') [30, 70].forEach(p => s[0].createPriceLine({ price: p, color: '#475569', lineStyle: 2, lineWidth: 1, axisLabelVisible: false }));
          c.applyOptions(theme);
          subs[k] = { chart: c, s };
        } else if (!on[k] && subs[k]) { subs[k].chart.remove(); delete subs[k]; els[k].hidden = true; }
      }
    }

    function feedIndicators() {
      const c = bars.map(b => b.c);
      if (overlays.ema) [20, 50, 200].forEach((n, i) => overlays.ema[i].setData(series(I.ema(c, n))));
      if (overlays.sma) overlays.sma[0].setData(series(I.sma(c, 100)));
      if (overlays.bb) { const b = I.bollinger(c); [b.up, b.mid, b.lo].forEach((v, i) => overlays.bb[i].setData(series(v))); }
      if (subs.rsi) subs.rsi.s[0].setData(series(I.rsi(c)));
      if (subs.macd) {
        const m = I.macd(c);
        subs.macd.s[0].setData(series(m.hist)); subs.macd.s[1].setData(series(m.line)); subs.macd.s[2].setData(series(m.signal));
      }
      syncSubs();
    }
    function syncSubs() {
      const r = chart.timeScale().getVisibleLogicalRange();
      if (r) for (const k in subs) subs[k].chart.timeScale().setVisibleLogicalRange(r);
    }
    chart.timeScale().subscribeVisibleLogicalRangeChange(syncSubs);

    const candle = b => ({ time: T(b.t), open: b.o, high: b.h, low: b.l, close: b.c });
    function setData(next, interval) {
      bars = next; step = interval;
      candles.setData(bars.map(candle));
      feedIndicators();
    }
    function update(recent) {
      if (!bars.length) return;
      for (const b of recent) {
        const last = bars[bars.length - 1];
        if (b.t === last.t) bars[bars.length - 1] = b; else if (b.t > last.t) bars.push(b); else continue;
        candles.update(candle(b));
      }
      feedIndicators();
    }

    /* Drawings are stored as (ms, price) so they survive timeframe changes. */
    function logicalOf(ms) {
      const n = bars.length;
      if (ms >= bars[n - 1].t) return n - 1 + (ms - bars[n - 1].t) / step;
      if (ms <= bars[0].t) return (ms - bars[0].t) / step;
      let a = 0, b = n - 1;
      while (b - a > 1) { const m = (a + b) >> 1; if (bars[m].t <= ms) a = m; else b = m; }
      return a + (ms - bars[a].t) / (bars[b].t - bars[a].t);
    }
    function msOf(l) {
      const n = bars.length;
      if (l >= n - 1) return bars[n - 1].t + (l - n + 1) * step;
      if (l <= 0) return bars[0].t + l * step;
      const a = Math.floor(l);
      return bars[a].t + (l - a) * (bars[a + 1].t - bars[a].t);
    }
    // logicalToCoordinate only takes whole bar indexes, so interpolate between them
    function xOf(ms) {
      const l = logicalOf(ms), a = Math.floor(l), ts = chart.timeScale();
      const x0 = ts.logicalToCoordinate(a), x1 = ts.logicalToCoordinate(a + 1);
      return x0 == null || x1 == null ? null : x0 + (x1 - x0) * (l - a);
    }
    const xy = p => ({ x: xOf(p.t), y: candles.priceToCoordinate(p.p) });

    function segDist(px, py, a, b) {
      const dx = b.x - a.x, dy = b.y - a.y, k = Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / (dx * dx + dy * dy || 1)));
      return Math.hypot(px - a.x - k * dx, py - a.y - k * dy);
    }
    function hit(d, x, y) {
      const [a, b] = d.pts.map(xy);
      if (a.y == null || (b && (a.x == null || b.x == null || b.y == null))) return false;
      if (d.type === 'hline') return Math.abs(y - a.y) < 14;
      if (d.type === 'trend') return segDist(x, y, a, b) < 14;
      const inX = x >= Math.min(a.x, b.x) - 10 && x <= Math.max(a.x, b.x) + 10;
      return inX && y >= Math.min(a.y, b.y) - 10 && y <= Math.max(a.y, b.y) + 10;
    }

    function paint() {
      const dpr = root.devicePixelRatio || 1, w = els.main.clientWidth, h = els.main.clientHeight;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
      if (!bars.length) return;
      ctx.save(); ctx.beginPath();
      ctx.rect(0, 0, w - chart.priceScale('right').width(), h - chart.timeScale().height()); ctx.clip();
      ctx.font = '10px -apple-system, sans-serif';
      drawings.forEach((d, i) => {
        const pts = d.pts.map(xy);
        if (pts.some(p => p.y == null || (d.type !== 'hline' && p.x == null))) return;
        const [a, b] = pts;
        if (i === selected && d.type !== 'hline') { ctx.fillStyle = '#3b82f6'; for (const c of pts) { ctx.beginPath(); ctx.arc(c.x, c.y, 6, 0, 7); ctx.fill(); } }
        ctx.strokeStyle = i === selected ? '#3b82f6' : ink; ctx.fillStyle = ctx.strokeStyle;
        ctx.lineWidth = i === selected ? 2 : 1.3; ctx.beginPath();
        if (d.type === 'hline') { ctx.moveTo(0, a.y); ctx.lineTo(w, a.y); ctx.stroke(); ctx.fillText(d.pts[0].p.toFixed(2), 4, a.y - 3); }
        else if (d.type === 'trend') { ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); }
        else if (d.type === 'rect') {
          ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
          ctx.globalAlpha = 0.12; ctx.fillRect(a.x, a.y, b.x - a.x, b.y - a.y); ctx.globalAlpha = 1;
        } else {
          for (const f of FIB) {
            const price = d.pts[1].p + (d.pts[0].p - d.pts[1].p) * f, y = candles.priceToCoordinate(price);
            ctx.beginPath(); ctx.moveTo(Math.min(a.x, b.x), y); ctx.lineTo(Math.max(a.x, b.x), y); ctx.stroke();
            ctx.fillText(`${f}  ${price.toFixed(2)}`, Math.min(a.x, b.x) + 2, y - 2);
          }
        }
      });
      for (const p of draft) { const c = xy(p); ctx.fillStyle = ink; ctx.beginPath(); ctx.arc(c.x, c.y, 4, 0, 7); ctx.fill(); }
      ctx.restore();
    }
    (function loop() { paint(); root.requestAnimationFrame(loop); })();

    // one gesture handler: tap, drag-to-draw, move a drawing, drag an SL/TP line
    let g = null, lineDefs = [];
    const local = ev => { const r = els.main.getBoundingClientRect(); return { x: ev.clientX - r.left, y: ev.clientY - r.top }; };
    const inPane = p => p.x >= 0 && p.y >= 0 && p.x <= els.main.clientWidth - chart.priceScale('right').width() && p.y <= els.main.clientHeight - chart.timeScale().height();
    function at(p) {
      const price = candles.coordinateToPrice(p.y), l = chart.timeScale().coordinateToLogical(p.x);
      return price == null || l == null ? null : { t: msOf(l), p: price };
    }
    const freeze = on => chart.applyOptions({ handleScroll: !on, handleScale: !on });

    function grab(p) {
      let line = null, best = 18;
      lineDefs.forEach((d, i) => {
        const y = d.drag ? candles.priceToCoordinate(d.price) : null;
        if (y != null && Math.abs(y - p.y) < best) { best = Math.abs(y - p.y); line = i; }
      });
      if (line != null) return { mode: 'line', i: line, price: lineDefs[line].price };
      const d = drawings[selected];
      if (d) {
        const h = d.pts.map(xy).findIndex(c => c.x != null && c.y != null && d.type !== 'hline' && Math.hypot(c.x - p.x, c.y - p.y) < 22);
        if (h >= 0) return { mode: 'handle', d, h };
      }
      const i = drawings.findIndex((x, n) => n === selected && hit(x, p.x, p.y));
      return i >= 0 ? { mode: 'move', d: drawings[i], from: at(p), pts: drawings[i].pts.map(q => Object.assign({}, q)) } : null;
    }

    els.main.addEventListener('pointerdown', ev => {
      if (!ev.isPrimary || !bars.length) return;
      const p = local(ev);
      if (!inPane(p)) return;
      let m = null;
      if (tool && tool !== 'pick' && NEED[tool] === 2 && !draft.length) {
        const q = at(p);
        if (q) { draft = [q, q]; m = { mode: 'draw' }; }
      } else if (!tool) m = grab(p);
      g = Object.assign({ mode: 'tap', x: p.x, y: p.y, t: ev.timeStamp, moved: false }, m);
      if (g.mode !== 'tap') freeze(true);
    }, true);

    root.addEventListener('pointermove', ev => {
      if (!g || !ev.isPrimary) return;
      const p = local(ev);
      if (Math.hypot(p.x - g.x, p.y - g.y) > 8) g.moved = true;
      const q = at(p);
      if (!g.moved || !q) return;
      if (g.mode === 'draw') draft[1] = q;
      else if (g.mode === 'line') {
        g.price = q.p;
        priceLines[g.i].applyOptions({ price: q.p, title: lineDefs[g.i].drag.label(q.p) });
      } else if (g.mode === 'handle') g.d.pts[g.h] = q;
      else if (g.mode === 'move' && g.from) g.d.pts = g.pts.map(o => ({ t: o.t + q.t - g.from.t, p: o.p + q.p - g.from.p }));
    });

    function end(ev, cancelled) {
      if (!g || !ev.isPrimary) return;
      const done = g;
      g = null;
      if (done.mode !== 'tap') freeze(false);
      if (done.mode === 'draw') {
        if (done.moved && !cancelled) finish(draft);
        else draft = cancelled ? [] : [draft[0]];       // a tap: wait for the second point
        return;
      }
      if (done.mode === 'line') {
        if (done.moved && !cancelled) hooks.dragged(lineDefs[done.i].drag, done.price);
        else hooks.redraw();
        return;
      }
      if (done.mode !== 'tap' && done.moved) { hooks.changed(drawings); hooks.selected(true); return; }
      if (cancelled || done.moved || ev.timeStamp - done.t > 600) return;
      tap(done.x, done.y);
    }
    root.addEventListener('pointerup', ev => end(ev, false));
    root.addEventListener('pointercancel', ev => end(ev, true));

    function finish(pts) {
      drawings.push({ type: tool, pts: pts.slice() });
      draft = []; tool = null;
      hooks.changed(drawings); hooks.toolDone();
      selected = drawings.length - 1; hooks.selected(true);    // after toolDone, which clears the selection
    }
    function tap(x, y) {
      const q = at({ x, y });
      if (tool === 'pick') { if (q) hooks.picked(q.p); return; }
      if (tool) {
        if (!q) return;
        draft.push(q);
        if (draft.length === NEED[tool]) finish(draft);
        return;
      }
      let found = -1;
      drawings.forEach((d, i) => { if (hit(d, x, y)) found = i; });
      selected = found; hooks.selected(found >= 0);
    }

    return {
      setData, update,
      bars: () => bars,
      /* Back to automatic price scale and the latest candle, whatever was dragged or zoomed before. */
      reset() {
        chart.priceScale('right').applyOptions({ autoScale: true });
        for (const k in subs) subs[k].chart.priceScale('right').applyOptions({ autoScale: true });
        chart.timeScale().resetTimeScale();
        syncSubs();
      },
      setTheme(t) {
        theme = { layout: { background: { color: t.bg }, textColor: t.muted }, grid: { vertLines: { color: t.grid }, horzLines: { color: t.grid } },
          rightPriceScale: { borderColor: t.line }, timeScale: { borderColor: t.line } };
        ink = t.ink;
        chart.applyOptions(theme);
        for (const k in subs) subs[k].chart.applyOptions(theme);
      },
      setIndicators(next) { on = Object.assign({}, next); buildIndicators(); if (bars.length) feedIndicators(); },
      setDrawings(d) { drawings = d; selected = -1; draft = []; },
      setTool(t) { tool = t; draft = []; selected = -1; },
      removeSelected() { if (selected >= 0) drawings.splice(selected, 1); selected = -1; hooks.changed(drawings); },
      clearDrawings() { drawings = []; selected = -1; draft = []; hooks.changed(drawings); },
      setPriceLines(list) {
        if (g && g.mode === 'line') return;       // do not rebuild under the finger
        priceLines.forEach(p => candles.removePriceLine(p));
        lineDefs = list;
        priceLines = list.map(o => candles.createPriceLine({ price: o.price, color: o.color, title: o.title, lineWidth: o.drag ? 2 : 1, lineStyle: 2, axisLabelVisible: true }));
      },
      screenshot() {
        try {
          const s = chart.takeScreenshot(), c = document.createElement('canvas'), k = Math.min(1, 800 / s.width);
          c.width = s.width * k; c.height = s.height * k;
          const g = c.getContext('2d');
          g.drawImage(s, 0, 0, c.width, c.height);
          if (canvas.width) g.drawImage(canvas, 0, 0, c.width, c.height * (canvas.height / (s.height * (canvas.width / s.width))));
          return c.toDataURL('image/jpeg', 0.7);
        } catch (e) { return null; }
      }
    };
  }
  root.ChartView = ChartView;
})(this);
