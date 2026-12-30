/* Cloudflare Worker: watches XAUUSD / BTCUSD every minute and pushes alerts to the installed app,
   so they arrive while the phone is locked or another app is open. */
import Signals from '../signals.js';
import Indicators from '../indicators.js';
import News from '../news.js';
import Timeframes from '../timeframes.js';
import * as push from './webpush.js';

const APP_ORIGIN = 'https://kyawmyint2027.github.io';
const APP_URL = APP_ORIGIN + '/xauusd-btcusd-pwa-app/';
const PUSH_HOSTS = /(^|\.)(push\.apple\.com|fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)$/;
const SYMBOLS = ['XAUUSD', 'BTCUSD'];
const MAX_DEVICES = 10;
/* Which symbols get the hourly commentary. */
const BRIEF = { off: [], gold: ['XAUUSD'], both: SYMBOLS };

/* Only real push services may be stored, so the server cannot be used to call other addresses. */
function cleanSubscription(body) {
  const s = body && body.subscription;
  try {
    const url = new URL(s.endpoint);
    if (url.protocol !== 'https:' || !PUSH_HOSTS.test(url.hostname) || s.endpoint.length > 1000) return null;
    if (push.unb64(s.keys.p256dh).length !== 65 || push.unb64(s.keys.auth).length !== 16) return null;
  } catch (e) { return null; }
  return { endpoint: s.endpoint, keys: { p256dh: s.keys.p256dh, auth: s.keys.auth },
    zones: body.zones !== false,
    brief: BRIEF[body.brief] ? body.brief : 'gold',
    tfs: (Array.isArray(body.tfs) ? body.tfs : []).filter(t => Signals.ALERT_TFS.includes(t)), news: body.news !== false };
}

async function getJson(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return res.json();
}
async function candles(symbol, tf) {
  const spot = async () => (await getJson(`https://biquote.io/api/${symbol}/ohlc?interval=${tf}&limit=200`)).bars
    .map(b => ({ t: Date.parse(b.openTime), o: +b.open, h: +b.high, l: +b.low, c: +b.close })).sort((a, b) => a.t - b.t);
  if (symbol !== 'BTCUSD') return spot();
  try {
    return (await getJson(`https://data-api.binance.vision/api/v3/klines?symbol=BTCUSDT&interval=${tf}&limit=200`))
      .map(k => ({ t: k[0], o: +k[1], h: +k[2], l: +k[3], c: +k[4] }));
  } catch (e) { return spot(); }
}

/* New alerts since the last run. `memory` remembers what was already seen and is updated in place. */
async function collect(memory, devices, now, feeds = { candles, news: News.load }) {
  const messages = [], errors = [], f = x => x.toFixed(2);
  memory.bars = memory.bars || {}; memory.news = memory.news || [];
  for (const tf of Signals.ALERT_TFS) {
    if (!devices.some(d => d.tfs.includes(tf))) continue;
    const ms = Timeframes.minutes(tf) * 60e3;
    for (const symbol of SYMBOLS) {
      const key = symbol + tf, before = memory.bars[key];
      if (!Signals.due(before, ms, now)) continue;
      try {
        const closed = Signals.closedBars(await feeds.candles(symbol, tf), ms, now);
        if (!closed.length) continue;
        const last = closed[closed.length - 1].t;
        memory.bars[key] = last;
        // silent on the first look, and for candles that closed long ago
        if (before == null || before === last || now - (last + ms) > 15 * 60e3) continue;
        const o = Signals.outlook(closed);
        for (const signal of Signals.detect(closed)) {
          const up = signal.dir === 'up', target = up ? o.up : o.down;
          messages.push({ to: d => d.tfs.includes(tf), title: `${symbol} ${tf}: ${signal.name}`,
            body: `${up ? 'တက်' : 'ကျ'}နိုင်ခြေ ${f(target[0])} → ${f(target[1])} အထိ (ခန့်မှန်းချက်)`, tag: key + last + signal.id });
        }
      } catch (e) { errors.push(`${key}: ${e.message}`); }
    }
  }
  const wantsZones = d => d.zones !== false;
  if (devices.some(wantsZones)) {
    const session = Signals.sessionOpen(now), today = new Date(now).toISOString().slice(0, 10) + session;
    if (session && memory.session !== today) {
      memory.session = today;
      messages.push({ to: wantsZones, tag: today, title: `🕗 ${session} ဈေးဖွင့်ပြီ`,
        body: 'Trader ကြီးတွေ ဝင်လာချိန်ပါ။ ဈေး လှုပ်ခတ်မှု များနိုင်ပါတယ်' });
    }
    memory.zones = memory.zones || {};
    for (const symbol of SYMBOLS) {
      // one memory per symbol, so the same price is not announced again by the other timeframe
      const seen = (memory.zones[symbol] || []).filter(z => now - z.at < 6 * 3600e3);
      for (const tf of ['4h', '1h']) {
        try {
          const z = Signals.approach(await feeds.candles(symbol, tf), Timeframes.minutes(tf) * 60e3, now);
          if (!z || seen.some(x => Math.abs(x.level - z.level) <= z.atr * 0.5)) continue;
          seen.push({ level: z.level, at: now });
          messages.push({ to: wantsZones, tag: symbol + tf + 'zone' + now,
            title: `📍 ${symbol} ${z.support ? 'Support' : 'Resistance'} zone ရောက်ပြီ (${tf})`,
            body: `ဈေး ${f(z.price)} · zone ${f(z.level)} (${z.touches} ခါ လှည့်ဖူး)\nPrice action ပေါ်မပေါ် စောင့်ကြည့်ပါ (ခန့်မှန်းချက်)` });
        } catch (e) { errors.push(`${symbol}${tf} zone: ${e.message}`); }
      }
      memory.zones[symbol] = seen;
    }
  }
  const briefs = d => BRIEF[d.brief] || BRIEF.gold;
  for (const symbol of SYMBOLS) {
    const wants = d => briefs(d).includes(symbol), ms = 3600e3;
    // only just after the hour: this also keeps quiet while the market is closed
    if (!devices.some(wants) || now % ms > 10 * 60e3) continue;
    try {
      const closed = Signals.closedBars(await feeds.candles(symbol, '1h'), ms, now);
      const last = closed.length && closed[closed.length - 1].t;
      memory.brief = memory.brief || {};
      if (!last || memory.brief[symbol] === last || now - (last + ms) > 10 * 60e3) continue;
      const x = Signals.brief(closed, Indicators);
      if (!x) continue;
      memory.brief[symbol] = last;
      const side = { up: 'အတက်ဘက် အားသာ', down: 'အကျဘက် အားသာ', side: 'ဘေးတိုက်' }[x.bias];
      const next = x.bias === 'up' ? `နောက်: ${f(x.up[0])} → ${f(x.up[1])} ကို စမ်းနိုင်\nပျက်မယ်: 1H က ${f(x.down[0])} အောက် ပိတ်ရင်`
        : x.bias === 'down' ? `နောက်: ${f(x.down[0])} → ${f(x.down[1])} ကို စမ်းနိုင်\nပျက်မယ်: 1H က ${f(x.up[0])} အထက် ပိတ်ရင်`
        : `${f(x.down[0])} – ${f(x.up[0])} ကြား နေနိုင်\nဘယ်ဘက်ဖောက်မလဲ စောင့်ကြည့်ပါ`;
      messages.push({ to: wants, tag: symbol + 'brief' + last, title: `📝 ${symbol} 1H: ${side}`,
        body: `ဈေး ${f(x.price)} · ${x.story} · RSI ${x.rsi}\n${next}\n(ခန့်မှန်းချက်)` });
    } catch (e) { errors.push(`${symbol} brief: ${e.message}`); }
  }
  if (devices.some(d => d.news)) {
    try {
      for (const due of News.due(await feeds.news(), now, memory.news)) {
        memory.news = [...memory.news, due.key].slice(-100);
        const x = News.explain(due.e);
        messages.push({ to: d => d.news, tag: due.key,
          title: due.kind === 'soon' ? `📰 ${due.minutes} မိနစ်အတွင်း: ${due.e.name}` : `📰 သတင်းထွက်ပြီ: ${due.e.name}`,
          body: `${x.figures}\n${x.effect}` });
      }
    } catch (e) { errors.push('news: ' + e.message); }
  }
  return { messages, errors };
}

/* One object holds the keys and devices, so there is nothing to set up by hand. */
class Alerts {
  constructor(ctx) { this.storage = ctx.storage; }

  async keys() {
    let keys = await this.storage.get('keys');
    if (!keys) { keys = await push.createKeys(); await this.storage.put('keys', keys); }
    return keys;
  }
  devices() { return this.storage.get('devices').then(d => d || []); }

  async deliver(devices, message) {
    const keys = await this.keys(), gone = [];
    const results = await Promise.all(devices.map(async d => {
      try {
        const result = await push.send(d, { title: message.title, body: message.body, tag: message.tag }, keys, APP_URL);
        if (result.status === 404 || result.status === 410) gone.push(d.endpoint);
        return result;
      } catch (e) { return { status: 0, reason: String(e.message).slice(0, 200) }; }
    }));
    if (gone.length) await this.storage.put('devices', (await this.devices()).filter(d => !gone.includes(d.endpoint)));
    return results;
  }

  async run() {
    const devices = await this.devices();
    if (!devices.length) return { devices: 0 };
    const memory = (await this.storage.get('memory')) || {}, before = JSON.stringify(memory);
    const { messages, errors } = await collect(memory, devices, Date.now());
    if (JSON.stringify(memory) !== before) await this.storage.put('memory', memory);
    for (const m of messages) await this.deliver(devices.filter(m.to), m);
    await this.storage.put('last', { at: new Date().toISOString(), sent: messages.length, errors });
    return { devices: devices.length, sent: messages.length, errors };
  }

  async fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === '/run') return Response.json(await this.run());
    if (path === '/key') return Response.json({ publicKey: (await this.keys()).publicKey });
    if (path === '/health') return Response.json({ devices: (await this.devices()).length, last: (await this.storage.get('last')) || null, test: (await this.storage.get('test')) || null });
    const body = await request.json().catch(() => null);
    const devices = await this.devices();
    if (path === '/subscribe') {
      const device = cleanSubscription(body);
      if (!device) return Response.json({ error: 'bad subscription' }, { status: 400 });
      await this.storage.put('devices', [...devices.filter(d => d.endpoint !== device.endpoint), device].slice(-MAX_DEVICES));
      return Response.json({ ok: true });
    }
    const mine = devices.find(d => body && d.endpoint === body.endpoint);
    if (!mine) return Response.json({ error: 'unknown device' }, { status: 404 });
    if (path === '/unsubscribe') {
      await this.storage.put('devices', devices.filter(d => d !== mine));
      return Response.json({ ok: true });
    }
    const [{ status, reason }] = await this.deliver([mine], { title: '🔔 Demo Trader', body: 'Notification အလုပ်လုပ်ပါပြီ', tag: 'test' });
    await this.storage.put('test', { at: new Date().toISOString(), status, reason });
    return Response.json({ ok: status === 201, status });
  }
}

const ROUTES = { '/key': 'GET', '/health': 'GET', '/subscribe': 'POST', '/unsubscribe': 'POST', '/test': 'POST' };
const stub = env => env.ALERTS.get(env.ALERTS.idFromName('main'));

async function handle(request, env) {
  const cors = { 'Access-Control-Allow-Origin': APP_ORIGIN, 'Access-Control-Allow-Headers': 'Content-Type', Vary: 'Origin' };
  const reply = (body, status = 200) => new Response(body, { status, headers: Object.assign({ 'Content-Type': 'application/json' }, cors) });
  const path = new URL(request.url).pathname;
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (path === '/') return new Response('Demo Trader alert server is running.');
  if (ROUTES[path] !== request.method) return reply('{"error":"not found"}', 404);
  const origin = request.headers.get('Origin');
  if (request.method === 'POST' && origin !== APP_ORIGIN) return reply('{"error":"forbidden"}', 403);
  if (+request.headers.get('Content-Length') > 4000) return reply('{"error":"too large"}', 413);
  const res = await stub(env).fetch(request);
  return reply(await res.text(), res.status);
}

export { Alerts, collect, cleanSubscription };
export default {
  fetch: handle,
  async scheduled(event, env, ctx) {
    ctx.waitUntil(stub(env).fetch('https://alerts/run'));
  }
};
