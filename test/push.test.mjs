import test from 'node:test';
import assert from 'node:assert';
import crypto from 'node:crypto';
import { encrypt, createKeys, vapidHeader } from '../push/webpush.js';
import worker, { collect, cleanSubscription } from '../push/worker.js';

const b64 = b => Buffer.from(b).toString('base64url');
const phone = () => {
  const ecdh = crypto.createECDH('prime256v1'); ecdh.generateKeys();
  const auth = crypto.randomBytes(16);
  return { ecdh, auth, sub: { endpoint: 'https://web.push.apple.com/abc', keys: { p256dh: b64(ecdh.getPublicKey()), auth: b64(auth) } } };
};

test('the phone can decrypt the message', async () => {
  const p = phone(), body = Buffer.from(await encrypt(p.sub, 'မင်္ဂလာပါ'));
  const salt = body.subarray(0, 16), idlen = body[20], as = body.subarray(21, 21 + idlen), sealed = body.subarray(21 + idlen);
  const hkdf = (s, ikm, info, n) => Buffer.from(crypto.hkdfSync('sha256', ikm, s, info, n));
  const ikm = hkdf(p.auth, p.ecdh.computeSecret(as), Buffer.concat([Buffer.from('WebPush: info\0'), p.ecdh.getPublicKey(), as]), 32);
  const d = crypto.createDecipheriv('aes-128-gcm', hkdf(salt, ikm, 'Content-Encoding: aes128gcm\0', 16), hkdf(salt, ikm, 'Content-Encoding: nonce\0', 12));
  d.setAuthTag(sealed.subarray(-16));
  const plain = Buffer.concat([d.update(sealed.subarray(0, -16)), d.final()]);
  assert.equal(plain.at(-1), 2);
  assert.equal(plain.subarray(0, -1).toString(), 'မင်္ဂလာပါ');
});

test('VAPID signature verifies', async () => {
  const keys = await createKeys();
  const header = await vapidHeader('https://web.push.apple.com/x', keys, 'https://example.com');
  const [, jwt, k] = /^vapid t=(.+), k=(.+)$/.exec(header);
  const [h, c, s] = jwt.split('.');
  const pub = await crypto.webcrypto.subtle.importKey('raw', Buffer.from(k, 'base64url'), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  assert.ok(await crypto.webcrypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pub, Buffer.from(s, 'base64url'), Buffer.from(h + '.' + c)));
  assert.equal(JSON.parse(Buffer.from(c, 'base64url')).aud, 'https://web.push.apple.com');
});

test('only real push services are accepted', () => {
  const { sub } = phone();
  assert.ok(cleanSubscription({ subscription: sub, tfs: ['5m', 'zzz'] }).tfs.length === 1);
  for (const endpoint of ['https://evil.example/x', 'http://web.push.apple.com/x', 'https://push.apple.com.evil.example/x']) {
    assert.equal(cleanSubscription({ subscription: { ...sub, endpoint } }), null);
  }
  assert.equal(cleanSubscription(null), null);
});

test('alerts once when a watched candle closes', async () => {
  const ms = 300e3, start = Date.parse('2026-12-30T00:00:00Z');
  const at = x => 105 - 4.5 * Math.cos(x * Math.PI / 8);
  const bars = Array.from({ length: 60 }, (_, i) => ({ t: start + i * ms, o: at(i), c: at(i + 1), h: Math.max(at(i), at(i + 1)) + 0.3, l: Math.min(at(i), at(i + 1)) - 0.3 }));
  bars.push({ t: start + 60 * ms, o: 109, h: 109.5, l: 108.8, c: 109.4 }, { t: start + 61 * ms, o: 109.4, h: 113, l: 109.3, c: 112.8 });
  const feeds = { candles: async () => bars, news: async () => [] };
  const devices = [{ tfs: ['5m'], news: false, zones: false, brief: 'off' }], memory = {};
  assert.equal((await collect(memory, devices, start + 61 * ms + 1000, feeds)).messages.length, 0);   // first look
  const next = await collect(memory, devices, start + 62 * ms + 1000, feeds);
  assert.ok(next.messages.some(m => m.title.startsWith('XAUUSD 5m')));
  assert.equal((await collect(memory, devices, start + 62 * ms + 30e3, feeds)).messages.length, 0);  // not twice
});

test('announces a zone once and each session open once', async () => {
  const ms = 3600e3, start = Date.parse('2026-12-28T00:00:00Z');
  const at = x => 105 - 4.5 * Math.cos(x * Math.PI / 8);
  const bars = Array.from({ length: 56 }, (_, i) => ({ t: start + i * ms, o: at(i), c: at(i + 1), h: Math.max(at(i), at(i + 1)) + 0.3, l: Math.min(at(i), at(i + 1)) - 0.3 }));
  bars.push({ t: start + 56 * ms, o: 109, h: 109.9, l: 108.9, c: 109.7 });   // still forming, at the old highs
  const feeds = { candles: async (s, tf) => (tf === '1h' ? bars : []), news: async () => [] };
  const devices = [{ tfs: [], news: false, brief: 'off' }], memory = {}, now = start + 56 * ms + 60e3;   // Wed 08:01 UTC
  const titles = (await collect(memory, devices, now, feeds)).messages.map(m => m.title);
  assert.ok(titles.some(t => t.includes('XAUUSD Resistance zone')), titles.join());
  assert.ok(titles.some(t => t.includes('London')));
  assert.equal((await collect(memory, devices, now + 60e3, feeds)).messages.length, 0);
  assert.equal((await collect({}, devices, now + 6 * ms, feeds)).messages.length, 0);   // market closed: old candles
});

test('writes one commentary after each hour', async () => {
  const ms = 3600e3, start = Date.parse('2026-12-28T00:00:00Z');
  const bars = Array.from({ length: 70 }, (_, i) => ({ t: start + i * ms, o: 200 - i, h: 200.5 - i, l: 198.5 - i, c: 199 - i }));
  const feeds = { candles: async () => bars, news: async () => [] };
  const devices = [{ tfs: [], news: false, zones: false }], memory = {}, now = start + 70 * ms + 60e3;
  const [m, ...rest] = (await collect(memory, devices, now, feeds)).messages;
  assert.equal(rest.length, 0);                                    // gold only unless asked
  assert.equal(m.title, '📝 XAUUSD 1H: အကျဘက် အားသာ');
  assert.match(m.body, /ဈေး 130\.00 .*\nနောက်: /);
  assert.equal((await collect(memory, devices, now + 60e3, feeds)).messages.length, 0);
  assert.equal((await collect({}, devices, now + 30 * ms, feeds)).messages.length, 0);   // market closed
});

test('other sites and unknown paths are refused', async () => {
  const env = {};
  const post = origin => worker.fetch(new Request('https://w.example/subscribe', { method: 'POST', headers: { Origin: origin }, body: '{}' }), env);
  assert.equal((await post('https://evil.example')).status, 403);
  assert.equal((await worker.fetch(new Request('https://w.example/run'), env)).status, 404);
});
