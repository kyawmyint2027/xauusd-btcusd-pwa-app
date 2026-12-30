(function () {
  'use strict';
  const E = window.Engine, $ = id => document.getElementById(id);
  const KEY = 'demo-trader-v1';
  const Frames = window.Timeframes, msOf = tf => Frames.minutes(tf) * 60e3;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = n => (n < 0 ? '-$' : '$') + Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const cls = n => (n > 0 ? 'up' : n < 0 ? 'down' : '');
  const when = ms => new Date(ms).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
  const num = id => { const v = $(id).value.trim(); return v === '' ? null : Number(v); };

  /* ---------- storage ---------- */
  let state = load(KEY, null) || E.newState();
  const ui = Object.assign({ symbol: 'XAUUSD', tf: '5m', ind: { ema: true }, drawings: {}, alText: false, alVoice: false, theme: 'dark', alNews: true, newsDone: [], pushUrl: '', pushOn: false, pushZones: true, pushBrief: 'gold', showTrade: true, alTfs: ['5m', '15m', '30m', '1h', '4h'], tfs: ['1m', '5m', '15m', '1h', '4h', '1d'] }, load(KEY + '-ui', {}));
  function load(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); localStorage.setItem(KEY + '-ui', JSON.stringify(ui)); }
    catch (e) { toast('သိမ်းလို့ မရပါဘူး — storage ပြည့်နေနိုင်ပါတယ်'); }
  }
  // chart screenshots are too big for localStorage
  const dbp = new Promise(res => {
    try {
      const r = indexedDB.open(KEY, 1);
      r.onupgradeneeded = () => r.result.createObjectStore('shots');
      r.onsuccess = () => res(r.result); r.onerror = () => res(null);
    } catch (e) { res(null); }
  });
  async function shot(key, value) {
    const db = await dbp; if (!db) return null;
    return new Promise(res => {
      const s = db.transaction('shots', value === undefined ? 'readonly' : 'readwrite').objectStore('shots');
      const r = value === undefined ? s.get(key) : value === null ? s.clear() : s.put(value, key);
      r.onsuccess = () => res(r.result); r.onerror = () => res(null);
    });
  }
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist();

  /* ---------- chart ---------- */
  const mids = {};
  let picking = null, loadId = 0, loaded = false;
  const view = window.ChartView({ main: $('main'), canvas: $('draw'), rsi: $('rsi'), macd: $('macd') }, {
    changed: d => { ui.drawings[ui.symbol] = d; save(); $('delSel').hidden = true; },
    toolDone: () => setTool(null),
    selected: yes => { $('delSel').hidden = !yes; },
    redraw: () => { lineKey = ''; render(); },
    dragged: (drag, price) => moveLevel(drag, price),
    picked: price => { $(picking).value = price.toFixed(2); setTool(null); sheet('p-order'); }
  });

  /* A dragged chart line: SL, TP, or the entry line (which creates whichever side it was pulled to). */
  function moveLevel(drag, price) {
    const p = state.positions.find(x => x.id === drag.id);
    if (p && fresh(p.symbol)) {
      const v = E.round(price), kind = drag.kind === 'entry' ? ((v - p.entry) * (p.side === 'buy' ? 1 : -1) > 0 ? 'tp' : 'sl') : drag.kind;
      const err = E.modify(state, p.id, kind === 'sl' ? v : p.sl, kind === 'tp' ? v : p.tp, mids[p.symbol]);
      toast(err || `${kind.toUpperCase()} → ${v.toFixed(2)}`);
    } else if (p) toast('ဈေးနှုန်း အသစ် မရသေးပါဘူး');
    lineKey = ''; save(); render();
  }

  function setTool(t, pickFor) {
    picking = pickFor || null;
    view.setTool(t);
    document.querySelectorAll('#tools [data-t]').forEach(b => b.classList.toggle('on', b.dataset.t === t));
    const hint = { hline: 'Chart ပေါ် ၁ ချက်နှိပ်ပါ', trend: 'လက်နဲ့ ဖိဆွဲပါ', rect: 'လက်နဲ့ ဖိဆွဲပါ', fib: 'Swing အစကနေ အဆုံးထိ ဖိဆွဲပါ', pick: 'ဈေးနှုန်းယူဖို့ chart ပေါ် နှိပ်ပါ' }[t];
    $('hint').hidden = !hint; $('hint').textContent = hint || ''; $('delSel').hidden = true;
  }

  /* One pop-up panel at a time, so the chart stays clear. */
  const TITLES = { 'p-news': 'သတင်း', 'p-menu': 'Menu', 'p-tf': 'Timeframe', 'p-ind': 'Indicator', 'p-draw': 'ဆွဲကိရိယာ', 'p-alert': 'သတိပေးချက်', 'p-order': 'SL / TP / Pending' };
  function sheet(id) {
    $('sheet').hidden = !id;
    document.querySelectorAll('.panel').forEach(p => { p.hidden = p.id !== id; });
    document.querySelectorAll('[data-panel]').forEach(b => b.classList.toggle('on', b.dataset.panel === id));
    if (id) $('sheetTitle').textContent = TITLES[id];
    $('sheetBack').hidden = id === 'p-menu';
    if (id === 'p-alert') [$('bell'), $('menuBtn')].forEach(b => b.classList.remove('new'));
  }

  // candles already seen, so switching symbol or timeframe shows them at once
  const cache = {};
  let loading = '';
  async function loadChart() {
    const id = ++loadId, sym = ui.symbol, tf = ui.tf, key = sym + tf;
    loaded = false; loading = key; setTool(null); view.setDrawings(ui.drawings[sym] || []);
    view.setData(cache[key] ? cache[key].slice() : [], msOf(tf)); view.reset(); lineKey = '';
    $('price').textContent = cache[key] ? cache[key][cache[key].length - 1].c.toFixed(2) : '—';
    $('status').textContent = 'ချိတ်ဆက်နေသည်…';
    try {
      const bars = await window.Feed.klines(sym, tf, 500);
      if (id !== loadId) return;
      cache[key] = bars.slice();
      view.setData(bars, msOf(tf)); view.reset(); loaded = true;
      mids[sym] = bars[bars.length - 1].c;
      render();
    } catch (e) {
      if (id === loadId) $('status').textContent = 'ဈေးနှုန်း မရပါ — internet စစ်ပါ';
    } finally {
      if (id === loadId) loading = '';
    }
  }
  /* Fetch the other symbol's candles ahead of the first switch. */
  async function preload() {
    const tf = ui.tf;
    for (const sym of [...Object.keys(E.SYMBOLS), 'DXY']) {
      if (cache[sym + tf]) continue;
      try { cache[sym + tf] = await window.Feed.klines(sym, tf, 500); } catch (e) { /* loaded on switch instead */ }
    }
  }

  /* ---------- live prices ---------- */
  const lastOk = {}, shut = {};
  const needed = () => [...new Set([ui.symbol, ...state.positions.map(p => p.symbol), ...state.pending.map(p => p.symbol)])];
  const fresh = sym => Date.now() - (lastOk[sym] || 0) < 10e3;

  /* Replay 1m candles for the time the app was closed, so SL/TP hit meanwhile are honoured. */
  async function catchUp(sym) {
    const from = state.lastSeen[sym];
    const active = () => state.positions.some(p => p.symbol === sym) || state.pending.some(p => p.symbol === sym);
    if (!from || Date.now() - from < 90e3 || !active()) return;
    for (const bar of await window.Feed.history(sym, from)) {
      if (!active()) break;
      report(E.onBar(state, sym, bar, bar.t), false);
    }
  }

  let busy = false;
  async function tick() {
    if (busy || document.hidden) return;
    busy = true;
    const chartSym = ui.symbol, tf = ui.tf;
    for (const sym of needed()) {
      try {
        if (!fresh(sym)) await catchUp(sym);
        const isChart = sym === chartSym;
        const { bars, open } = await window.Feed.live(sym, isChart ? tf : '1m');
        const c = bars[bars.length - 1].c, now = Date.now();
        mids[sym] = c; state.lastSeen[sym] = now; shut[sym] = !open;
        if (isChart && loaded && ui.symbol === sym && ui.tf === tf) { view.update(bars); cache[sym + tf] = view.bars().slice(); }
        if (!open) continue;                  // market closed: no fills, no new orders
        lastOk[sym] = now;
        if (E.SYMBOLS[sym]) report(E.onBar(state, sym, { o: c, h: c, l: c, c }, now), true);
      } catch (e) { /* retried on the next tick; status shows stale data */ }
    }
    if (!loaded && !loading && (fresh(ui.symbol) || shut[ui.symbol])) await loadChart();
    for (const t of E.stopOut(state, mids, Date.now())) report([{ type: 'close', trade: t }], true);
    save(); render(); updateZones(); watchSignals(); watchNews();
    busy = false;
  }

  function report(events, live) {
    for (const ev of events) {
      const t = ev.trade;
      if (ev.type === 'open') { toast(`Pending ဝင်ပြီ: ${t.side.toUpperCase()} ${t.symbol} @ ${t.entry.toFixed(2)}`); capture(t, 'in'); }
      else { toast(`${t.reason.toUpperCase()} ပိတ်ပြီ: ${t.symbol} ${money(t.pnl)}`); if (live) capture(t, 'out'); }
      if (ev.type === 'close') drawList();
    }
  }
  function capture(t, kind) {
    if (t.symbol !== ui.symbol || !loaded) return;
    const img = view.screenshot();
    if (img) shot(`${t.id}-${kind}`, img);
  }

  /* ---------- background colour ---------- */
  const dark = (name, bg, card, field, line, grid) => ({ name, bg, card, field, line, grid, text: '#e6eaf0', muted: '#93a0b3', ink: '#fbbf24' });
  const THEMES = {
    dark: dark('အနက်ပြာမှိုင်း', '#0e1116', '#151a22', '#1a202a', '#27303d', '#1b212b'),
    black: dark('အနက်', '#000000', '#0c0c0c', '#171717', '#2a2a2a', '#171717'),
    navy: dark('အပြာရင့်', '#0a1633', '#102045', '#162a57', '#294073', '#162750'),
    green: dark('အစိမ်းရင့်', '#07201a', '#0d2d25', '#123a30', '#215446', '#12362d'),
    purple: dark('ခရမ်းရင့်', '#180f2e', '#22163f', '#2c1d50', '#443070', '#291b4a'),
    light: { name: 'အဖြူ', bg: '#ffffff', card: '#f4f6f9', field: '#eef1f5', line: '#d5dbe3', grid: '#eceff3', text: '#111827', muted: '#5b6573', ink: '#b45309' }
  };
  function applyTheme() {
    const t = THEMES[ui.theme] || THEMES.dark;
    for (const k of ['bg', 'card', 'field', 'line', 'text', 'muted']) document.documentElement.style.setProperty('--' + k, t[k]);
    document.querySelector('meta[name=theme-color]').content = t.bg;
    view.setTheme(t);
    document.querySelectorAll('#themes button').forEach(b => b.classList.toggle('on', b.dataset.th === ui.theme));
  }

  /* ---------- alerts ---------- */
  const S = window.Signals;
  let seenSession = '', alerts = [], audio = null, watchBusy = false, watchAt = 0;
  const seenBars = {};

  function beep() {
    if (!audio) return;
    const o = audio.createOscillator(), g = audio.createGain();
    o.frequency.value = 880; g.gain.value = 0.15; o.connect(g); g.connect(audio.destination);
    o.start(); o.stop(audio.currentTime + 0.25);
  }
  // iPhone only allows sound after a tap, so this is also called from the toggle
  function speak(my, en) {
    if (!('speechSynthesis' in window)) return;
    const burmese = speechSynthesis.getVoices().find(v => v.lang.toLowerCase().startsWith('my'));
    const u = new SpeechSynthesisUtterance(burmese ? my : en);
    if (burmese) u.voice = burmese; else u.lang = 'en-US';
    speechSynthesis.speak(u);
  }
  function unlockAudio() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!audio && AC) audio = new AC();
    if (audio && audio.state === 'suspended') audio.resume();
  }
  function announce(title, detail, en) {
    if (ui.alText) {
      alerts.unshift({ time: Date.now(), title, detail }); alerts = alerts.slice(0, 10);
      drawAlerts(); toast('🔔 ' + title);
      if ($('p-alert').hidden || $('sheet').hidden) [$('bell'), $('menuBtn')].forEach(b => b.classList.add('new'));
    }
    if (ui.alVoice) { beep(); speak(title, en); }
  }
  function drawAlerts() {
    $('alerts').innerHTML = !ui.alText ? '' : alerts.map(a => `<div class="alert"><b>${esc(a.title)}</b> <span class="muted">${when(a.time)}</span><br>${esc(a.detail)}</div>`).join('');
  }
  /* Check each chosen timeframe on both symbols whenever a candle closes. */
  async function watchSignals() {
    if (watchBusy || document.hidden || (!ui.alText && !ui.alVoice) || Date.now() - watchAt < 10e3) return;
    watchBusy = true; watchAt = Date.now();
    for (const tf of S.ALERT_TFS) {
      for (const sym in E.SYMBOLS) {
        const key = sym + tf, ms = msOf(tf);
        if (!ui.alTfs.includes(tf) || !S.due(seenBars[key], ms, Date.now())) continue;
        try {
          const closed = S.closedBars(await window.Feed.klines(sym, tf, 200), ms, Date.now());
          if (!closed.length || !ui.alTfs.includes(tf)) continue;
          const last = closed[closed.length - 1].t, before = seenBars[key];
          seenBars[key] = last;
          // silent on the first look, and for candles that closed long ago
          if (before == null || before === last || Date.now() - (last + ms) > Math.max(ms, 120e3)) continue;
          const o = S.outlook(closed), f = x => x.toFixed(2);
          for (const sig of S.detect(closed)) {
            const up = sig.dir === 'up', t = up ? o.up : o.down, back = up ? o.down[0] : o.up[0];
            announce(`${sym} ${tf}: ${sig.name}`,
              `${up ? 'တက်' : 'ကျ'}နိုင်ခြေ ${f(t[0])} → ${f(t[1])} အထိ · ဆန့်ကျင်ဘက်သွားရင် ${f(back)}`,
              `${sym === 'XAUUSD' ? 'Gold' : 'Bitcoin'}, ${spoken(tf)}. ${sig.say}. Possible target ${Math.round(t[0])}`);
          }
        } catch (e) { /* retried on the next round */ }
      }
    }
    watchBusy = false;
  }
  const spoken = tf => ({ '5m': '5 minute', '15m': '15 minute', '30m': '30 minute', '1h': '1 hour', '4h': '4 hour' }[tf]);
  function setAlertTfs(list) {
    for (const k in seenBars) delete seenBars[k];
    ui.alTfs = list; watchAt = 0;
    // choosing a timeframe with both outputs off would stay silent, so switch both on
    if (list.length && !ui.alText && !ui.alVoice) {
      ui.alText = ui.alVoice = true;
      unlockAudio(); beep(); speak('အသံသတိပေး ဖွင့်ပြီး', 'Alerts on');
    }
    alertMarks(); drawAlerts(); save(); render(); watchSignals(); syncPush();
  }
  function checkSignals() {
    const bars = view.bars();
    if (!loaded || bars.length < 31) { $('outlook').textContent = ''; return; }
    const closed = bars.slice(0, -1), o = S.outlook(closed), f = x => x.toFixed(2);
    $('outlook').innerHTML = ui.alText || ui.alVoice
      ? `<span class="up">တက်ရင် ${f(o.up[0])} → ${f(o.up[1])}</span> · <span class="down">ကျရင် ${f(o.down[0])} → ${f(o.down[1])}</span><br>ခန့်မှန်းချက်သာ ဖြစ်ပါတယ်၊ သေချာပေါက် မဟုတ်ပါ · ${ui.symbol} ${ui.tf}`
      : 'ပိတ်ထားပါတယ်';
    if (!ui.alText && !ui.alVoice) return;
    const session = S.sessionOpen(Date.now()), day = new Date().toDateString() + session;
    if (session && day !== seenSession) {
      seenSession = day;
      announce(`${session} session ဖွင့်ပြီ`, `ဈေးလှုပ်ရှားမှု များတတ်ပါတယ်။ အပေါ် ${f(o.up[0])} · အောက် ${f(o.down[0])}`, `${session} session is open`);
    }
  }
  function alertMarks() {
    $('alText').classList.toggle('on', ui.alText); $('alVoice').classList.toggle('on', ui.alVoice);
    document.querySelectorAll('#alTfs [data-al]').forEach(b => b.classList.toggle('on', ui.alTfs.includes(b.dataset.al)));
  }

  /* ---------- 1h / 4h zone banner ---------- */
  const zones = {};
  let zoneBusy = false, zoneAt = 0, zoneSym = '';
  async function updateZones() {
    const sym = ui.symbol;
    if (!E.SYMBOLS[sym]) { zoneSym = ''; $('zones').hidden = true; return; }
    if (zoneBusy || document.hidden || (sym === zoneSym && Date.now() - zoneAt < 60e3)) return;
    zoneBusy = true;
    if (sym !== zoneSym) { zoneSym = sym; drawZones(); }
    for (const tf of ['1h', '4h']) {
      try {
        const z = S.zone(await window.Feed.klines(sym, tf, 200), window.Indicators);
        if (!z) continue;
        const k = sym + tf, old = zones[k];
        zones[k] = z;
        if (old && old.id !== z.id && !shut[sym]) {
          announce(`${sym} ${tf.toUpperCase()}: ${z.name}`, `${z.tip} · သုံးကြည့်ပါ: ${z.use.join(', ')}`,
            `${sym === 'XAUUSD' ? 'Gold' : 'Bitcoin'} ${tf === '1h' ? 'one hour' : 'four hour'} zone changed: ${z.id.replace('-', ' ')}`);
        }
      } catch (e) { /* retried in a minute */ }
    }
    zoneAt = Date.now(); zoneBusy = false; drawZones();
  }
  function drawZones() {
    const html = ['1h', '4h'].map(tf => {
      const z = zones[ui.symbol + tf];
      return z ? `<div class="alert"><b>${tf.toUpperCase()} · ${z.name}</b> <span class="muted">${z.trend} · RSI ${z.rsi}</span><br>👉 <span class="use">${z.use.join(' + ')}</span> သုံးကြည့်ပါ — ${z.tip}</div>` : '';
    }).join('');
    $('zones').innerHTML = html; $('zones').hidden = !html;
  }

  /* ---------- news ---------- */
  const News = window.News;
  let news = [], newsAt = 0, newsBusy = false, newsError = false;
  async function watchNews() {
    if (newsBusy || document.hidden) return;
    newsBusy = true;
    // refetch each minute, and every 15 s around a release so the result shows quickly
    const near = news.some(e => Math.abs(e.t - Date.now()) < 3 * 60e3);
    if (Date.now() - newsAt >= (near ? 15e3 : 60e3)) {
      newsAt = Date.now();
      try { news = await News.load(); newsError = false; } catch (e) { newsError = true; }
      drawNews();
    }
    if (ui.alNews && (ui.alText || ui.alVoice)) {
      for (const d of News.due(news, Date.now(), ui.newsDone)) {
        ui.newsDone = [...ui.newsDone, d.key].slice(-100); save();
        const x = News.explain(d.e);
        const title = d.kind === 'soon' ? `📰 ${d.minutes} မိနစ်အတွင်း: ${d.e.name}` : `📰 သတင်းထွက်ပြီ: ${d.e.name}`;
        const verdict = d.e.actual != null && d.e.forecast != null ? `. Actual ${d.e.actual}, forecast ${d.e.forecast}` : '';
        announce(title, `${x.figures} · ${x.effect}`,
          d.kind === 'soon' ? `Warning. ${d.e.name} in ${d.minutes} minutes` : `News released. ${d.e.name}${verdict}`);
        if (ui.alText && !$('dlg').open) {
          dialog(`<b>${esc(title)}</b><p>${esc(x.about)}</p><p class="muted">${esc(x.figures)}</p><p><b>${esc(x.effect)}</b></p>
            <p class="muted">ယေဘုယျ သဘောတရားသာ ဖြစ်ပြီး ဈေးက ဆန့်ကျင်ဘက်လည်း သွားနိုင်ပါတယ်။</p><button class="wide" data-x>ပိတ်</button>`);
        }
      }
    }
    newsBusy = false;
  }
  function drawNews() {
    $('alNews').classList.toggle('on', ui.alNews);
    $('alNews').textContent = '📰 သတင်း သတိပေး · ' + (ui.alNews ? 'ဖွင့်' : 'ပိတ်');
    const list = news.filter(e => e.t > Date.now() - 6 * 3600e3).slice(0, 12);
    $('news').innerHTML = list.length ? list.map(e => {
      const x = News.explain(e);
      return `<div class="card"><div class="muted">${when(e.t)}${e.t < Date.now() ? ' · ပြီးပြီ' : ''}</div><b>${esc(e.name)}</b>
        <div>${esc(x.about)}</div><div class="muted">${esc(x.figures)}</div><div class="use">${esc(x.effect)}</div></div>`;
    }).join('') : `<p class="muted">${newsError ? 'သတင်း မရပါ — internet စစ်ပါ' : 'လောလောဆယ် အရေးကြီးသတင်း မရှိပါ'}</p>`;
  }
  function toggleNews() {
    ui.alNews = !ui.alNews;
    if (ui.alNews && !ui.alText && !ui.alVoice) {
      ui.alText = ui.alVoice = true;
      unlockAudio(); beep(); speak('အသံသတိပေး ဖွင့်ပြီး', 'News alerts on');
    }
    alertMarks(); drawNews(); save(); watchNews(); syncPush();
  }

  /* ---------- notifications while the app is closed ---------- */
  const pushSay = text => { $('pushState').textContent = text; };
  async function server(path, body) {
    const res = await fetch(ui.pushUrl + path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : { cache: 'no-store' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return res.json();
  }
  const subscription = async () => (await navigator.serviceWorker.ready).pushManager.getSubscription();
  /* Tell the server which alerts this phone wants. */
  async function syncPush() {
    if (!ui.pushOn || !('serviceWorker' in navigator)) return;
    try {
      const sub = await subscription();
      if (!sub) { ui.pushOn = false; save(); return pushSay('ပြန်ဖွင့်ပေးပါ'); }
      await server('/subscribe', { subscription: sub.toJSON(), tfs: ui.alTfs, news: ui.alNews, zones: ui.pushZones, brief: ui.pushBrief });
      pushSay(`✅ ဖွင့်ထားသည် · ${ui.alTfs.join(', ') || 'price action မရွေးထား'}${ui.alNews ? ' · သတင်း' : ''}${ui.pushZones ? ' · zone/ဈေးဖွင့်' : ''}`);
    } catch (e) { pushSay('Server နဲ့ မချိတ်ရသေးပါ'); }
  }
  function drawZonesButton() {
    $('pushZones').classList.toggle('on', ui.pushZones);
    $('pushZones').textContent = '📍 Zone + ဈေးဖွင့် သတိပေး · ' + (ui.pushZones ? 'ဖွင့်' : 'ပိတ်');
  }
  const BRIEFS = { gold: 'ရွှေ', both: 'ရွှေ + BTC', off: 'ပိတ်' };
  function drawBriefButton() {
    $('pushBrief').classList.toggle('on', ui.pushBrief !== 'off');
    $('pushBrief').textContent = '📝 နာရီတိုင်း 1H သုံးသပ်ချက် · ' + BRIEFS[ui.pushBrief];
  }
  async function enablePush() {
    let url;
    try { url = new URL($('pushUrl').value.trim()); } catch (e) { url = null; }
    if (!url || url.protocol !== 'https:') return toast('https:// နဲ့စတဲ့ server link ထည့်ပါ');
    if (!('PushManager' in window) || !('Notification' in window)) return toast('Home Screen ကို ထည့်ထားတဲ့ app ထဲကနေ ဖွင့်ပါ');
    // iPhone only shows the permission question directly after a tap
    if (await Notification.requestPermission() !== 'granted') return toast('Notification ကို Allow လုပ်ပေးရပါမယ်');
    ui.pushUrl = url.origin; save(); pushSay('ချိတ်ဆက်နေသည်…');
    try {
      const { publicKey } = await server('/key');
      const key = Uint8Array.from(atob(publicKey.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
      const old = await subscription();
      if (old) await old.unsubscribe();
      await (await navigator.serviceWorker.ready).pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
      ui.pushOn = true; save(); await syncPush();
    } catch (e) { pushSay('မအောင်မြင်ပါ — server link ကို စစ်ပါ'); }
  }
  async function testPush() {
    if (!ui.pushOn) return toast('အရင် "ဖွင့်မယ်" ကို နှိပ်ပါ');
    try {
      const sub = await subscription();
      const r = await server('/test', { endpoint: sub.endpoint });
      toast(r.ok ? 'ပို့လိုက်ပါပြီ — screen ပိတ်ကြည့်ပါ' : 'ပို့မရပါ (' + r.status + ')');
    } catch (e) { toast('Server နဲ့ မချိတ်ရပါ'); }
  }
  async function disablePush() {
    try {
      const sub = await subscription();
      if (sub) { await server('/unsubscribe', { endpoint: sub.endpoint }).catch(() => {}); await sub.unsubscribe(); }
    } catch (e) { /* switched off locally anyway */ }
    ui.pushOn = false; save(); pushSay('ပိတ်ထားသည်');
  }

  /* ---------- trading ---------- */
  function order(side) {
    const sym = ui.symbol;
    if (!E.SYMBOLS[sym]) return toast('DXY က ကြည့်ဖို့ chart ပါ၊ အရောင်းအဝယ် မရပါ');
    if (shut[sym]) return toast('ဈေးကွက် ပိတ်ထားပါတယ်');
    if (!fresh(sym) || !loaded) return toast('ဈေးနှုန်း အသစ် မရသေးပါဘူး');
    const res = E.placeOrder(state, { symbol: sym, side, lots: num('lots'), sl: num('sl'), tp: num('tp'), price: num('pend'),
      setup: $('setup').value.trim(), emotion: $('emotion').value, note: $('note').value.trim() }, mids[sym], Date.now(), mids);
    if (res.error) return toast(res.error);
    state.lastSeen[sym] = Date.now();
    ['sl', 'tp', 'pend', 'note'].forEach(i => { $(i).value = ''; });
    save(); render();
    if (res.position) { capture(res.position, 'in'); toast(`${side.toUpperCase()} ${res.position.lots} ${sym} @ ${res.position.entry.toFixed(2)}`); }
    else toast(`${side.toUpperCase()} ${res.pending.kind} တင်ပြီး`);
  }

  /* ---------- rendering ---------- */
  let openKey = '', lineKey = '';
  function render() {
    const sym = ui.symbol, mid = mids[sym], a = E.account(state, mids);
    $('aBal').textContent = money(a.balance); $('aEq').textContent = money(a.equity); $('aFree').textContent = money(a.free);
    $('aEq').className = cls(a.float);
    if (mid != null) {
      const q = E.SYMBOLS[sym] ? E.bidAsk(state, sym, mid) : { bid: mid, ask: mid };
      $('price').textContent = mid.toFixed(2); $('bid').textContent = q.bid.toFixed(2); $('ask').textContent = q.ask.toFixed(2);
      $('status').textContent = shut[sym] ? 'ဈေးကွက် ပိတ်ထားသည်' : fresh(sym) ? window.Feed.label(sym) : 'ဈေးနှုန်း ရပ်နေသည်';
    } else { $('bid').textContent = $('ask').textContent = '—'; }
    renderOpen(); renderLines(); checkSignals();
  }

  function renderLines() {
    const list = [];
    for (const p of state.positions) if (p.symbol === ui.symbol) {
      const m = mids[p.symbol] ?? p.lastMid, pl = E.floating(state, p, m);
      const at = (kind, price) => {
        const v = (price - p.entry) * (p.side === 'buy' ? 1 : -1) * p.lots * E.SYMBOLS[p.symbol].contract - p.fee;
        return `${kind} ${money(v)}`;
      };
      list.push({ price: p.entry, color: '#60a5fa', title: `${p.side} ${p.lots}  ${money(pl)}`,
        drag: { id: p.id, kind: 'entry', label: v => at((v - p.entry) * (p.side === 'buy' ? 1 : -1) > 0 ? 'TP' : 'SL', v) } });
      if (p.sl != null) list.push({ price: p.sl, color: '#ef4444', title: at('SL', p.sl), drag: { id: p.id, kind: 'sl', label: v => at('SL', v) } });
      if (p.tp != null) list.push({ price: p.tp, color: '#22c55e', title: at('TP', p.tp), drag: { id: p.id, kind: 'tp', label: v => at('TP', v) } });
    }
    for (const p of state.pending) if (p.symbol === ui.symbol) list.push({ price: p.price, color: '#fbbf24', title: `${p.side} ${p.kind}` });
    const k = JSON.stringify(list);
    if (k !== lineKey) { lineKey = k; view.setPriceLines(list); }
  }

  // rebuild the rows only when orders change, so taps are not lost on every price tick
  function renderOpen() {
    const k = JSON.stringify([state.positions.map(p => [p.id, p.sl, p.tp]), state.pending.map(p => p.id)]);
    if (k !== openKey) {
      openKey = k;
      const total = state.positions.length > 1 ? '<div class="pos total"><span>စုစုပေါင်း အရှုံး/အမြတ်</span><b id="total"></b></div>' : '';
      $('open').innerHTML = total +
        state.positions.map(p => `<div class="pos"><div><b><span class="${p.side === 'buy' ? 'up' : 'down'}">${p.side.toUpperCase()}</span> ${p.lots} ${p.symbol}</b>
          <small>SL ${p.sl?.toFixed(2) ?? '—'} · TP ${p.tp?.toFixed(2) ?? '—'}</small></div><b class="pl" data-pl="${p.id}"></b>
          <button data-mod="${p.id}">SL/TP</button><button data-close="${p.id}">ပိတ်</button></div>`).join('') +
        state.pending.map(p => `<div class="pos"><div><b>${p.side.toUpperCase()} ${p.kind.toUpperCase()} ${p.lots} ${p.symbol}</b>
          <small>@ ${p.price.toFixed(2)} · SL ${p.sl?.toFixed(2) ?? '—'} · TP ${p.tp?.toFixed(2) ?? '—'}</small></div><button data-cancel="${p.id}">ဖျက်</button></div>`).join('');
    }
    let sum = 0;
    for (const p of state.positions) {
      const el = document.querySelector(`[data-pl="${p.id}"]`), v = E.floating(state, p, mids[p.symbol] ?? p.lastMid);
      sum += v;
      el.textContent = money(v); el.className = 'pl ' + cls(v);
    }
    if ($('total')) { $('total').textContent = money(sum); $('total').className = cls(sum); }
  }

  function editLevels(p) {
    const step = p.symbol === 'XAUUSD' ? 1 : 50, dir = p.side === 'buy' ? 1 : -1;
    const row = (id, label, v) => `<label>${label}<div class="pick"><button data-step="${id}:-1">−</button>
      <input id="${id}" type="number" inputmode="decimal" step="any" value="${v?.toFixed(2) ?? ''}" placeholder="မထား"><button data-step="${id}:1">＋</button><button data-clear="${id}">✕</button></div></label>`;
    dialog(`<b>SL / TP ပြင်မယ်</b><p class="muted">Chart ပေါ်က မျဉ်းကို လက်နဲ့ဆွဲရွှေ့လည်း ရပါတယ်</p>${row('mSl', 'Stop Loss', p.sl)}${row('mTp', 'Take Profit', p.tp)}
      <button class="wide" id="mOk">သိမ်းမယ်</button><button class="wide" id="mBe">Breakeven (SL = entry)</button><button class="wide" data-x>မလုပ်တော့ဘူး</button>`);
    $('dlg').querySelectorAll('[data-step]').forEach(b => {
      b.onclick = ev => {
        ev.preventDefault();
        const [id, d] = b.dataset.step.split(':'), mid = mids[p.symbol];
        // an empty box starts a few steps away on the correct side of the price
        const start = E.round(mid + (id === 'mSl' ? -dir : dir) * step * 5);
        $(id).value = (num(id) == null ? start : num(id) + Number(d) * step).toFixed(2);
      };
    });
    $('dlg').querySelectorAll('[data-clear]').forEach(b => { b.onclick = ev => { ev.preventDefault(); $(b.dataset.clear).value = ''; }; });
    const apply = (sl, tp) => {
      const err = E.modify(state, p.id, sl, tp, mids[p.symbol]);
      if (err) return toast(err);
      $('dlg').close(); save(); render();
    };
    $('mOk').onclick = () => apply(num('mSl'), num('mTp'));
    $('mBe').onclick = () => apply(p.entry, num('mTp'));
  }

  function onOpenClick(ev) {
    const b = ev.target.closest('button'); if (!b) return;
    const d = b.dataset, id = Number(d.close || d.mod || d.cancel);
    if (d.cancel) { E.cancel(state, id); save(); render(); return; }
    const p = state.positions.find(x => x.id === id); if (!p) return;
    if (!fresh(p.symbol)) return toast('ဈေးနှုန်း အသစ် မရသေးပါဘူး');
    if (d.close) {
      capture(p, 'out');
      const t = E.closeMarket(state, id, mids[p.symbol], Date.now());
      toast(`ပိတ်ပြီ: ${money(t.pnl)}`); drawList();
    } else editLevels(p);
    save(); render();
  }

  const filtered = () => state.history.filter(t => !$('fSym').value || t.symbol === $('fSym').value).reverse();
  function drawList() {
    const list = filtered();
    $('journal').innerHTML = list.length ? list.map(t => `<div class="card" data-id="${t.id}"><div class="row"><b><span class="${t.side === 'buy' ? 'up' : 'down'}">${t.side.toUpperCase()}</span> ${t.lots} ${t.symbol}</b><b class="${cls(t.pnl)}">${money(t.pnl)}</b></div>
      <div class="muted">${when(t.openTime)} → ${when(t.closeTime)} · ${esc(t.reason)}${t.r != null ? ' · ' + t.r + 'R' : ''}${t.setup ? ' · ' + esc(t.setup) : ''}</div></div>`).join('')
      : '<p class="muted">ပိတ်ပြီးသား trade မရှိသေးပါဘူး။ Trade ပိတ်တိုင်း ဒီမှာ အလိုအလျောက် ဝင်လာပါမယ်။</p>';
  }

  async function detail(id) {
    const t = state.history.find(x => x.id === id); if (!t) return;
    const mins = Math.max(0, Math.round((t.closeTime - t.openTime) / 60e3));
    const rows = [['Entry → Exit', `${t.entry.toFixed(2)} → ${t.exit.toFixed(2)}`], ['SL / TP', `${t.sl?.toFixed(2) ?? '—'} / ${t.tp?.toFixed(2) ?? '—'}`],
      ['Pips', t.pips], ['R', t.r ?? '—'], ['ကြာချိန်', mins + ' မိနစ်'], ['Session', t.session], ['အမြတ်အများဆုံး (MFE)', money(t.mfe)],
      ['အရှုံးအများဆုံး (MAE)', money(t.mae)], ['Commission', money(t.fee)], ['Balance', money(t.balanceAfter)]];
    dialog(`<div class="row"><b>${t.side.toUpperCase()} ${t.lots} ${t.symbol}</b><b class="${cls(t.pnl)}">${money(t.pnl)}</b></div>
      <table>${rows.map(r => `<tr><td>${r[0]}</td><td>${esc(r[1])}</td></tr>`).join('')}</table>
      <label>Setup<input id="dSetup" list="setups" maxlength="40" value="${esc(t.setup)}"></label>
      <textarea id="dNote" rows="3" maxlength="500" placeholder="သင်ခန်းစာ / မှတ်ချက်">${esc(t.note)}</textarea><div id="shots"></div>
      <button class="wide" id="dOk">သိမ်းမယ်</button><button class="wide" data-x>ပိတ်</button>`);
    $('dOk').onclick = () => { t.setup = $('dSetup').value.trim(); t.note = $('dNote').value.trim(); save(); drawList(); $('dlg').close(); };
    for (const k of ['in', 'out']) {
      const src = await shot(`${t.id}-${k}`);
      if (src && $('shots')) { const img = new Image(); img.src = src; img.alt = k; $('shots').append(img); }
    }
  }

  function drawStats() {
    const s = E.stats(state.history, state.statsStart ?? state.settings.startBalance);
    if (!s.count) { $('stats').innerHTML = '<p class="muted">Trade ပိတ်ပြီးမှ စာရင်းဇယား ပေါ်ပါမယ်။</p>'; return; }
    const lo = Math.min(...s.curve), hi = Math.max(...s.curve);
    const pts = s.curve.map((v, i) => `${i / (s.curve.length - 1) * 300},${115 - (v - lo) / (hi - lo || 1) * 110}`).join(' ');
    const k = (name, val, c = '') => `<div class="card"><span class="muted">${name}</span><b class="${c}">${val}</b></div>`;
    const group = (title, key) => {
      const g = new Map();
      for (const t of state.history) { const n = key(t) || '—'; if (!g.has(n)) g.set(n, []); g.get(n).push(t); }
      return `<h3>${title}</h3><table><tr><th></th><th>Trade</th><th>Win%</th><th>Net</th></tr>` + [...g].map(([n, l]) => {
        const x = E.stats(l, state.settings.startBalance);
        return `<tr><td>${esc(n)}</td><td>${x.count}</td><td>${x.winRate}</td><td class="${cls(x.net)}">${money(x.net)}</td></tr>`;
      }).join('') + '</table>';
    };
    $('stats').innerHTML = `<div class="kpis">
      ${k('Net P/L', money(s.net), cls(s.net))}${k('Win rate', s.winRate + '%')}${k('Trades', s.count)}
      ${k('Profit factor', s.profitFactor === Infinity ? '∞' : s.profitFactor)}${k('Expectancy', money(s.expectancy), cls(s.expectancy))}${k('Avg R', s.avgR ?? '—')}
      ${k('Avg win', money(s.avgWin), 'up')}${k('Avg loss', money(s.avgLoss), 'down')}${k('Max DD', s.maxDrawdown + '%')}
      ${k('အနိုင်/အရှုံး', s.wins + ' / ' + s.losses)}${k('ဆက်တိုက်ရှုံး', s.maxLossStreak)}</div>
      <h3>Equity curve</h3><div class="card"><svg viewBox="0 0 300 120" preserveAspectRatio="none"><polyline points="${pts}" fill="none" stroke="#60a5fa" stroke-width="2" vector-effect="non-scaling-stroke"/></svg></div>` +
      group('နေ့စဉ်', t => new Date(t.closeTime).toLocaleDateString('en-CA')) + group('Symbol', t => t.symbol) + group('Buy / Sell', t => t.side) +
      group('Setup', t => t.setup) + group('Session', t => t.session) + group('စိတ်အခြေအနေ', t => t.emotion);
  }

  /* ---------- files ---------- */
  async function download(name, text, type) {
    const file = new File([text], name, { type });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === 'AbortError') return; }
    }
    const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  function csv() {
    const cols = ['id', 'symbol', 'side', 'lots', 'openTime', 'closeTime', 'entry', 'exit', 'sl', 'tp', 'pnl', 'pips', 'r', 'fee', 'mfe', 'mae', 'reason', 'session', 'setup', 'emotion', 'note', 'balanceAfter'];
    const cell = (t, c) => {
      let v = c.endsWith('Time') ? new Date(t[c]).toISOString() : (t[c] ?? '');
      if (typeof v === 'string' && /^[=+\-@]/.test(v)) v = "'" + v;      // no spreadsheet formulas
      return '"' + String(v).replace(/"/g, '""') + '"';
    };
    download('trades.csv', '\ufeff' + [cols.join(','), ...filtered().map(t => cols.map(c => cell(t, c)).join(','))].join('\n'), 'text/csv');
  }
  /* A backup file is outside input: accept only the shapes the app itself writes. */
  function validBackup(s) {
    const n = Number.isFinite, opt = v => v === null || n(v);
    const trade = t => t && n(t.id) && E.SYMBOLS[t.symbol] && ['buy', 'sell'].includes(t.side) && n(t.lots) && opt(t.sl) && opt(t.tp);
    return s && s.v === 1 && n(s.balance) && n(s.seq) && s.settings && n(s.settings.startBalance) && n(s.settings.leverage) &&
      Array.isArray(s.positions) && s.positions.every(t => trade(t) && n(t.entry)) &&
      Array.isArray(s.pending) && s.pending.every(t => trade(t) && n(t.price) && ['limit', 'stop'].includes(t.kind)) &&
      Array.isArray(s.history) && s.history.every(t => trade(t) && ['entry', 'exit', 'pnl', 'openTime', 'closeTime', 'mfe', 'mae', 'pips', 'fee', 'balanceAfter'].every(k => n(t[k])) && opt(t.r));
  }

  /* ---------- misc ui ---------- */
  let toastTimer;
  function toast(msg) {
    const el = $('toast'); el.textContent = msg; el.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.hidden = true; }, 3500);
  }
  function dialog(html) {
    const d = $('dlg'); d.innerHTML = html;
    d.querySelectorAll('[data-x]').forEach(b => { b.onclick = () => d.close(); });
    if (!d.open) d.showModal();
  }
  function fillSettings() {
    const s = state.settings;
    $('sMoney').value = s.startBalance; $('sLev').value = s.leverage; $('sXau').value = s.spread.XAUUSD;
    $('sBtc').value = s.spread.BTCUSD; $('sCom').value = s.commission; $('risk').value = s.riskPct;
  }
  function tab(name) {
    sheet(null);
    document.querySelectorAll('.tab').forEach(s => { s.hidden = s.id !== 'tab-' + name; });
    document.querySelectorAll('nav button').forEach(b => b.classList.toggle('on', b.dataset.tab === name));
    if (name === 'journal') drawList();
    if (name === 'stats') drawStats();
    if (name === 'settings') fillSettings();
    window.scrollTo(0, 0);
  }
  function drawTag() {
    const now = Date.now(), left = tf => Frames.countdown(msOf(tf), now);
    const others = ['1h', '4h'].filter(t => t !== ui.tf).map(t => `${t.toUpperCase()} ${left(t)}`).join(' · ');
    $('tag').textContent = `${ui.symbol} · ${ui.tf} · ` + (shut[ui.symbol] ? 'ဈေးကွက် ပိတ်' : `⏳ ${left(ui.tf)}\n${others} ကျန်`);
  }
  function marks() {
    document.body.classList.toggle('viewonly', !E.SYMBOLS[ui.symbol]);
    document.querySelectorAll('#symbols button').forEach(b => b.classList.toggle('on', b.dataset.s === ui.symbol));
    $('tfNow').textContent = '⏱ Timeframe · ' + ui.tf;
    drawTag();
    document.querySelectorAll('#tfs button').forEach(b => b.classList.toggle('on', b.dataset.tf === ui.tf));
    document.querySelectorAll('#inds button').forEach(b => b.classList.toggle('on', !!ui.ind[b.dataset.i]));
  }

  function drawTfs() {
    ui.tfs = [...new Set(ui.tfs.filter(Frames.minutes))].sort((a, b) => Frames.minutes(a) - Frames.minutes(b));
    if (!ui.tfs.length) ui.tfs = ['5m'];
    if (!ui.tfs.includes(ui.tf)) ui.tf = ui.tfs[0];
    $('tfs').innerHTML = ui.tfs.map(t => `<button data-tf="${t}">${t}</button>`).join('') + '<button id="tfMore">＋ ရွေး</button>';
  }
  function chooseTfs() {
    const all = [...new Set([...Frames.PRESETS, ...ui.tfs])].sort((a, b) => Frames.minutes(a) - Frames.minutes(b));
    dialog(`<b>Timeframe ရွေးပါ</b><p class="muted">နှိပ်ပြီး ထည့် / ဖြုတ် လုပ်ပါ</p>
      <div class="swatches">${all.map(t => `<button data-pre="${t}" class="${ui.tfs.includes(t) ? 'on' : ''}">${t}</button>`).join('')}</div>
      <label>ကိုယ်ပိုင် timeframe<div class="pick"><input id="tfNum" type="number" inputmode="numeric" min="1" placeholder="ဥပမာ 7"><select id="tfUnit"><option value="1">မိနစ်</option><option value="60">နာရီ</option></select><button id="tfAdd">ထည့်</button></div></label>
      <button class="wide" data-x>ပြီးပြီ</button>`);
    const apply = () => { const before = ui.tf; drawTfs(); marks(); save(); if (ui.tf !== before) loadChart(); };
    $('dlg').querySelectorAll('[data-pre]').forEach(b => {
      b.onclick = () => {
        const t = b.dataset.pre;
        if (ui.tfs.includes(t)) {
          if (ui.tfs.length === 1) return toast('အနည်းဆုံး ၁ ခု ထားရပါမယ်');
          ui.tfs = ui.tfs.filter(x => x !== t);
        } else ui.tfs.push(t);
        apply(); b.classList.toggle('on', ui.tfs.includes(t));
      };
    });
    $('tfAdd').onclick = ev => {
      ev.preventDefault();
      const n = Number($('tfNum').value) * Number($('tfUnit').value);
      if (!Number.isInteger(n) || n < 1 || n > 1440) return toast('၁ မိနစ် ကနေ ၂၄ နာရီ အတွင်း ထည့်ပါ');
      const t = Frames.name(n);
      if (!ui.tfs.includes(t)) ui.tfs.push(t);
      ui.tf = t; drawTfs(); marks(); save(); loadChart(); $('dlg').close();
    };
  }
  drawTfs();
  $('inds').innerHTML = [['ema', 'EMA 20/50/200'], ['sma', 'SMA 100'], ['bb', 'Bollinger'], ['rsi', 'RSI'], ['macd', 'MACD']]
    .map(([k, n]) => `<button data-i="${k}">${n}</button>`).join('');
  const on = (id, fn) => $(id).addEventListener('click', ev => { const b = ev.target.closest('button'); if (b) fn(b); });
  on('symbols', b => { ui.symbol = b.dataset.s; ['sl', 'tp', 'pend'].forEach(i => { $(i).value = ''; }); marks(); save(); render(); loadChart(); drawZones(); updateZones(); });
  on('tfs', b => { sheet(null); if (b.id === 'tfMore') return chooseTfs(); ui.tf = b.dataset.tf; marks(); save(); loadChart(); });
  on('inds', b => { ui.ind[b.dataset.i] = !ui.ind[b.dataset.i]; view.setIndicators(ui.ind); applyTheme(); marks(); save(); });
  document.querySelectorAll('#tools [data-t]').forEach(b => { b.onclick = () => { setTool(b.classList.contains('on') ? null : b.dataset.t); sheet(null); }; });
  document.querySelectorAll('[data-pick]').forEach(b => { b.onclick = ev => { ev.preventDefault(); sheet(null); setTool('pick', b.dataset.pick); window.scrollTo(0, 0); }; });
  $('delSel').onclick = () => view.removeSelected();
  $('delAll').onclick = () => { if (confirm('ဒီ symbol ရဲ့ ဆွဲထားတာ အကုန်ဖျက်မလား?')) view.clearDrawings(); };
  document.querySelectorAll('[data-panel]').forEach(b => { b.onclick = () => sheet(b.classList.contains('on') ? null : b.dataset.panel); });
  $('sheetClose').onclick = () => sheet(null);
  const showTrade = () => {
    document.querySelector('.trade').hidden = !ui.showTrade;
    $('tradeToggle').textContent = '💱 SELL/BUY · ' + (ui.showTrade ? 'ဖွင့်' : 'ပိတ်');
    $('tradeToggle').classList.toggle('on', ui.showTrade);
  };
  showTrade();
  $('tradeToggle').onclick = () => { ui.showTrade = !ui.showTrade; showTrade(); save(); };
  $('alNews').onclick = toggleNews;
  $('pushUrl').value = ui.pushUrl;
  $('pushOn').onclick = enablePush;
  $('pushTest').onclick = testPush;
  $('pushOff').onclick = disablePush;
  $('pushZones').onclick = () => { ui.pushZones = !ui.pushZones; save(); drawZonesButton(); syncPush(); };
  drawZonesButton();
  $('pushBrief').onclick = () => {
    const order = Object.keys(BRIEFS);
    ui.pushBrief = order[(order.indexOf(ui.pushBrief) + 1) % order.length];
    save(); drawBriefButton(); syncPush();
  };
  drawBriefButton();
  syncPush();
  drawNews();
  $('menuBtn').onclick = () => sheet($('sheet').hidden ? 'p-menu' : null);
  $('sheetBack').onclick = () => sheet('p-menu');
  document.querySelector('[data-done]').onclick = () => sheet(null);
  const fit = () => document.documentElement.style.setProperty('--head', document.querySelector('header').offsetHeight + 'px');
  new ResizeObserver(fit).observe(document.querySelector('header'));
  $('buyBtn').onclick = () => order('buy');
  $('sellBtn').onclick = () => order('sell');
  $('risk').onchange = () => { const v = num('risk'); if (v > 0) { state.settings.riskPct = v; save(); } };
  $('calcLot').onclick = ev => {
    ev.preventDefault();
    const sl = num('sl'), mid = mids[ui.symbol];
    if (!E.SYMBOLS[ui.symbol]) return toast('DXY ကို အရောင်းအဝယ် မရပါ');
    if (sl == null || mid == null) return toast('SL အရင်ထည့်ပါ');
    const q = E.bidAsk(state, ui.symbol, mid);
    const entry = num('pend') ?? (sl < mid ? q.ask : q.bid);
    const lots = E.lotsForRisk(state, ui.symbol, entry, sl);
    if (lots < 0.01) return toast('ဒီ SL အကွာနဲ့ 0.01 lot တောင် risk ကျော်ပါတယ်');
    $('lots').value = lots.toFixed(2);
  };
  $('themes').innerHTML = Object.entries(THEMES).map(([k, t]) => `<button data-th="${k}" style="background:${t.bg};color:${t.text}">${t.name}</button>`).join('');
  on('themes', b => { ui.theme = b.dataset.th; applyTheme(); save(); });
  $('alTfs').innerHTML = window.Signals.ALERT_TFS.map(t => `<button data-al="${t}">${t}</button>`).join('') +
    '<button data-all="on">အကုန်ဖွင့်</button><button data-all="off">အကုန်ပိတ်</button>';
  on('alTfs', b => {
    const t = b.dataset.al;
    if (b.dataset.all) return setAlertTfs(b.dataset.all === 'on' ? [...S.ALERT_TFS] : []);
    setAlertTfs(ui.alTfs.includes(t) ? ui.alTfs.filter(x => x !== t) : [...ui.alTfs, t]);
  });
  $('alText').onclick = () => { ui.alText = !ui.alText; alertMarks(); drawAlerts(); save(); render(); };
  $('alVoice').onclick = () => {
    ui.alVoice = !ui.alVoice; alertMarks(); save();
    if (ui.alVoice) { unlockAudio(); beep(); speak('အသံသတိပေး ဖွင့်ပြီး', 'Voice alerts on'); }
    else if ('speechSynthesis' in window) speechSynthesis.cancel();
    render();
  };
  // after a restart the saved voice setting needs one tap before iPhone will play sound
  document.addEventListener('pointerup', () => { if (ui.alVoice) unlockAudio(); });
  $('open').addEventListener('click', onOpenClick);
  $('journal').addEventListener('click', ev => { const c = ev.target.closest('[data-id]'); if (c) detail(Number(c.dataset.id)); });
  $('fSym').onchange = drawList;
  $('csv').onclick = csv;
  document.querySelectorAll('nav button').forEach(b => { b.onclick = () => tab(b.dataset.tab); });
  $('saveSet').onclick = () => {
    const s = state.settings, v = [num('sLev'), num('sXau'), num('sBtc'), num('sCom')];
    if (v.some(x => x == null || !(x >= 0)) || v[0] < 1) return toast('တန်ဖိုး မှားနေပါတယ်');
    [s.leverage, s.spread.XAUUSD, s.spread.BTCUSD, s.commission] = v;
    save(); render(); toast('သိမ်းပြီး');
  };
  $('moneyPresets').innerHTML = [100, 500, 1000, 5000, 10000, 100000].map(n => `<button data-money="${n}">$${n.toLocaleString('en-US')}</button>`).join('');
  on('moneyPresets', b => { $('sMoney').value = b.dataset.money; });
  $('setMoney').onclick = () => {
    const err = E.setBalance(state, num('sMoney'));
    if (err) return toast(err);
    save(); render(); toast('Demo ငွေ ' + money(state.balance) + ' သတ်မှတ်ပြီး');
  };
  window.Notes.init({ toast, download });
  $('openMoney').onclick = () => tab('money');
  $('openTrips').onclick = () => tab('trips');
  $('mBack').onclick = $('tBack').onclick = () => tab('settings');
  const backupAge = () => {
    const days = ui.backupAt ? Math.floor((Date.now() - ui.backupAt) / 86400e3) : null;
    $('backupAge').textContent = days === null ? '⚠️ Backup မထုတ်ရသေးပါ — အောက်က "Backup ထုတ်မယ်" နဲ့ Files ထဲ သိမ်းထားပါ'
      : days >= 30 ? `⚠️ Backup မထုတ်တာ ${days} ရက် ရှိပြီ` : `Backup နောက်ဆုံး: ${days ? days + ' ရက်က' : 'ဒီနေ့'}`;
  };
  backupAge();
  $('backup').onclick = async () => {
    await download('demo-trader-backup.json', JSON.stringify(Object.assign({}, state, { book: window.Notes.data() })), 'application/json');
    ui.backupAt = Date.now(); save(); backupAge();
  };
  $('restore').onchange = async ev => {
    const f = ev.target.files[0]; ev.target.value = '';
    if (!f || !confirm('လက်ရှိ data ကို backup နဲ့ အစားထိုးမလား?')) return;
    try {
      const s = JSON.parse(await f.text());
      if (!validBackup(s) || (s.book && !window.Notes.valid(s.book))) throw new Error('bad');
      if (s.book) { await window.Notes.replace(s.book); delete s.book; }
      await shot(null, null);
      s.settings = E.newState(s.settings).settings; s.lastSeen = s.lastSeen || {};
      state = s; openKey = lineKey = ''; save(); fillSettings(); render(); toast('ပြန်သွင်းပြီး');
    } catch (e) { toast('Backup file မမှန်ပါဘူး'); }
  };
  $('reset').onclick = async () => {
    if (!confirm('Trade မှတ်တမ်း အကုန်ဖျက်ပြီး အသစ်စမလား?')) return;
    state = E.newState(state.settings); openKey = lineKey = '';
    await shot(null, null); save(); render(); toast('Account အသစ် စပြီး');
  };
  document.addEventListener('visibilitychange', () => { if (document.hidden) save(); else tick(); });

  for (const sym in E.SYMBOLS) if (![...state.positions, ...state.pending].some(p => p.symbol === sym)) window.Feed.release(sym);
  view.setIndicators(ui.ind); applyTheme(); marks(); alertMarks(); fillSettings(); tab('chart'); render();
  loadChart().then(preload); updateZones(); watchNews(); setInterval(tick, 1500); setInterval(watchNews, 5000); setInterval(drawTag, 1000);
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
