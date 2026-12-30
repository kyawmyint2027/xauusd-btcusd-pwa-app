/* Daily money book and travel notes. Everything stays on this phone. */
(function (root) {
  'use strict';
  const KEY = 'demo-trader-book';
  const CURRENCIES = { KRW: '₩ ဝမ်', MMK: 'ကျပ်', USD: '$ ဒေါ်လာ' };
  const CATEGORIES = ['အစားအသောက်', 'သွားလာရေး', 'ဈေးဝယ်', 'အိမ်ခ / ဘေလ်', 'ဖုန်း / အင်တာနက်', 'ကျန်းမာရေး', 'လွှဲငွေ', 'လစာ', 'အခြား'];

  const two = n => String(n).padStart(2, '0');
  const day = t => { const d = new Date(t); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`; };
  const clock = t => { const d = new Date(t); return `${two(d.getHours())}:${two(d.getMinutes())}`; };
  const amount = (v, cur) => Number(v.toFixed(2)).toLocaleString('en-US') + ' ' + cur;
  const mapUrl = e => `https://maps.apple.com/?ll=${e.lat},${e.lon}&q=${e.lat},${e.lon}`;

  /* Spent and received today and this month, kept apart for each currency. */
  function summary(money, now) {
    const today = day(now), month = today.slice(0, 7), out = {};
    for (const e of money) {
      const d = day(e.t);
      if (d.slice(0, 7) !== month) continue;
      const s = out[e.cur] || (out[e.cur] = { todayOut: 0, todayIn: 0, monthOut: 0, monthIn: 0 });
      const side = e.type === 'in' ? 'In' : 'Out';
      s['month' + side] += e.amount;
      if (d === today) s['today' + side] += e.amount;
    }
    return out;
  }

  /* Spending and income per month, newest first: [['2026-12', { KRW: { out, in } }], …] */
  function months(money) {
    const out = {};
    for (const e of money) {
      const m = out[day(e.t).slice(0, 7)] || (out[day(e.t).slice(0, 7)] = {});
      const s = m[e.cur] || (m[e.cur] = { out: 0, in: 0 });
      s[e.type] += e.amount;
    }
    return Object.entries(out).sort((a, b) => b[0].localeCompare(a[0]));
  }

  /* A backup file is outside input. */
  function valid(b) {
    const n = Number.isFinite, str = v => typeof v === 'string';
    return !!b && Array.isArray(b.money) && Array.isArray(b.trips) &&
      b.money.every(e => e && n(e.id) && n(e.t) && n(e.amount) && ['in', 'out'].includes(e.type) && CURRENCIES[e.cur] && str(e.cat) && str(e.note)) &&
      b.trips.every(e => e && n(e.id) && n(e.t) && str(e.text) && (e.lat == null || (n(e.lat) && n(e.lon))));
  }

  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const empty = () => ({ money: [], trips: [], cur: 'KRW' });
  let book = empty();

  /* The book lives in IndexedDB, which holds years of entries (localStorage stops at a few MB). */
  function db(mode, run) {
    return new Promise((resolve, reject) => {
      const open = indexedDB.open(KEY, 1);
      open.onupgradeneeded = () => open.result.createObjectStore('kv');
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const tx = open.result.transaction('kv', mode), request = run(tx.objectStore('kv'));
        tx.oncomplete = () => { open.result.close(); resolve(request.result); };
        tx.onabort = tx.onerror = () => { open.result.close(); reject(tx.error); };
      };
    });
  }
  const write = () => db('readwrite', s => s.put(book, 'book'));
  async function read() {
    const stored = await db('readonly', s => s.get('book'));
    if (valid(stored)) { book = stored; return; }
    // entries saved by the first version of this page move over once
    let old = null;
    try { old = JSON.parse(localStorage.getItem(KEY)); } catch (e) { old = null; }
    if (valid(old)) { book = old; await write(); localStorage.removeItem(KEY); }
  }

  async function init({ toast, download }) {
    const $ = id => document.getElementById(id);
    // nothing can be added until the saved book is in memory, so it is never overwritten by an empty one
    try { await read(); } catch (e) { return toast('စာရင်း ဖွင့်မရပါ — app ကို ပိတ်ပြီး ပြန်ဖွင့်ပါ'); }
    const save = () => write().then(() => true, () => { toast('ဖုန်းမှာ သိမ်းစရာနေရာ မရှိတော့ပါ'); return false; });
    const nextId = list => list.reduce((m, e) => Math.max(m, e.id), 0) + 1;
    // ask the phone not to clear this app's data when it runs short of space
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

    const shown = {};
    const byDay = (list, row, id) => {
      let last = '', html = '';
      const all = [...list].sort((a, b) => b.t - a.t), limit = shown[id] || 100;
      for (const e of all.slice(0, limit)) {
        if (day(e.t) !== last) { last = day(e.t); html += `<h3>${last}</h3>`; }
        html += row(e);
      }
      if (all.length > limit) html += `<button class="wide" data-more="${id}">ဟောင်းတာတွေ ထပ်ပြ (${all.length - limit} ခု ကျန်)</button>`;
      return html || '<p class="muted">မှတ်ထားတာ မရှိသေးပါ</p>';
    };

    function drawMoney() {
      const sums = Object.entries(summary(book.money, Date.now()));
      $('mSum').innerHTML = sums.map(([cur, s]) => `<div class="card"><div class="row"><b>${esc(CURRENCIES[cur])}</b></div>
        <div>ဒီနေ့ ထွက် <b class="down">${amount(s.todayOut, cur)}</b>${s.todayIn ? ` · ဝင် <b class="up">${amount(s.todayIn, cur)}</b>` : ''}</div>
        <div>ဒီလ ထွက် <b class="down">${amount(s.monthOut, cur)}</b>${s.monthIn ? ` · ဝင် <b class="up">${amount(s.monthIn, cur)}</b>` : ''}</div></div>`).join('');
      $('mMonths').innerHTML = months(book.money).map(([month, sums]) => `<div class="alert"><b>${month}</b> ${
        Object.entries(sums).map(([cur, s]) => `<br><span class="down">ထွက် ${amount(s.out, cur)}</span>${s.in ? ` · <span class="up">ဝင် ${amount(s.in, cur)}</span>` : ''}`).join('')}</div>`).join('');
      $('mList').innerHTML = byDay(book.money, e => `<div class="pos"><div><b>${esc(e.cat)}</b><small>${clock(e.t)}${e.note ? ' · ' + esc(e.note) : ''}</small></div>
        <b class="pl ${e.type === 'in' ? 'up' : 'down'}">${e.type === 'in' ? '+' : '−'}${amount(e.amount, e.cur)}</b><button data-del="${e.id}">✕</button></div>`, 'money');
    }
    function drawTrips() {
      $('tList').innerHTML = byDay(book.trips, e => `<div class="pos"><div><b class="note">${esc(e.text)}</b><small>${clock(e.t)} · ${
        e.lat != null ? `<a href="${mapUrl(e)}" target="_blank" rel="noopener">📍 မြေပုံကြည့်</a> (${e.lat}, ${e.lon})` : 'နေရာ မရ'}</small></div>
        <button data-del="${e.id}">✕</button></div>`, 'trips');
    }

    $('mCur').innerHTML = Object.entries(CURRENCIES).map(([k, v]) => `<option value="${k}">${v}</option>`).join('');
    $('mCur').value = CURRENCIES[book.cur] ? book.cur : 'KRW';
    $('mCat').innerHTML = CATEGORIES.map(c => `<option>${c}</option>`).join('');
    async function addMoney(type) {
      const v = Number($('mAmt').value);
      if (!(v > 0) || !Number.isFinite(v)) return toast('ငွေပမာဏ ထည့်ပါ');
      book.cur = $('mCur').value;
      book.money.push({ id: nextId(book.money), t: Date.now(), type, amount: v, cur: book.cur, cat: $('mCat').value, note: $('mNote').value.trim() });
      if (!await save()) return;
      $('mAmt').value = $('mNote').value = '';
      drawMoney(); toast(type === 'in' ? 'ဝင်ငွေ မှတ်ပြီး' : 'အသုံးစရိတ် မှတ်ပြီး');
    }
    $('mOut').onclick = () => addMoney('out');
    $('mIn').onclick = () => addMoney('in');

    $('tSave').onclick = async () => {
      const text = $('tText').value.trim();
      if (!text) return toast('ဘယ်သွားနေလဲ ရေးပါ');
      // saved at once with the time; the place is added when the phone finds it
      const entry = { id: nextId(book.trips), t: Date.now(), text, lat: null, lon: null };
      book.trips.push(entry);
      if (!await save()) return;
      $('tText').value = ''; drawTrips(); toast(`${clock(entry.t)} မှာ မှတ်ပြီး · နေရာ ရှာနေသည်…`);
      if (!navigator.geolocation) return toast('ဒီဖုန်းက နေရာ မပေးနိုင်ပါ');
      navigator.geolocation.getCurrentPosition(p => {
        entry.lat = +p.coords.latitude.toFixed(5); entry.lon = +p.coords.longitude.toFixed(5);
        save(); drawTrips(); toast('နေရာပါ မှတ်ပြီး 📍');
      }, () => toast('နေရာ မရပါ — Location ကို Allow လုပ်ပေးပါ'), { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 });
    };

    const remove = (list, draw) => ev => {
      const more = ev.target.closest('[data-more]');
      if (more) { shown[list] = (shown[list] || 100) + 200; return draw(); }
      const b = ev.target.closest('[data-del]');
      if (!b || !confirm('ဒီ မှတ်တမ်းကို ဖျက်မလား?')) return;
      book[list] = book[list].filter(e => e.id !== +b.dataset.del);
      save(); draw();
    };
    $('mList').addEventListener('click', remove('money', drawMoney));
    $('tList').addEventListener('click', remove('trips', drawTrips));

    const csv = rows => '\ufeff' + rows.map(r => r.map(v => {
      let s = String(v ?? '');
      if (/^[=+\-@]/.test(s) && typeof v === 'string') s = "'" + s;      // no spreadsheet formulas
      return '"' + s.replace(/"/g, '""') + '"';
    }).join(',')).join('\n');
    $('mCsv').onclick = () => download('money.csv', csv([['date', 'time', 'type', 'amount', 'currency', 'category', 'note'],
      ...book.money.map(e => [day(e.t), clock(e.t), e.type, e.amount, e.cur, e.cat, e.note])]), 'text/csv');
    $('tCsv').onclick = () => download('trips.csv', csv([['date', 'time', 'note', 'latitude', 'longitude'],
      ...book.trips.map(e => [day(e.t), clock(e.t), e.text, e.lat, e.lon])]), 'text/csv');

    Notes.draw = () => { drawMoney(); drawTrips(); };
    Notes.draw();
  }

  const Notes = { init, summary, months, valid, mapUrl, data: () => book,
    async replace(b) { book = b; await write(); if (Notes.draw) Notes.draw(); } };
  if (typeof module !== 'undefined') module.exports = Notes; else root.Notes = Notes;
})(this);
