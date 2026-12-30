/* High-impact US economic releases (they move XAUUSD and BTCUSD) with plain-language explanations. */
(function (root) {
  'use strict';
  const URL_ = 'https://biquote.io/api/calendar?countries=US';
  // the feed rates these "medium", but they move gold and bitcoin
  const FED = /FOMC|Fed Chair|Powell/i;
  const SOON = 15 * 60e3, RECENT = 30 * 60e3;

  /* `higher` says what a higher-than-forecast figure usually does to the US dollar: 1 up, -1 down, 0 unclear. */
  const TOPICS = [
    [/nonfarm|non-farm|payroll/i, 1, 'အမေရိကမှာ လယ်ယာမဟုတ်တဲ့ အလုပ်သစ် ဘယ်လောက်တိုးလဲ (NFP)။ လစဉ် အလှုပ်ခတ်ဆုံး သတင်းတွေထဲက တစ်ခုပါ။'],
    [/unemployment rate/i, -1, 'အလုပ်လက်မဲ့ ရာခိုင်နှုန်း။ မြင့်ရင် စီးပွားရေး အားနည်းတဲ့ လက္ခဏာပါ။'],
    [/jobless claims/i, -1, 'အပတ်စဉ် အလုပ်လက်မဲ့ ထောက်ပံ့ကြေး အသစ်လျှောက်သူ အရေအတွက်။ များရင် အလုပ်အကိုင်ဈေးကွက် အားနည်းတာပါ။'],
    [/\bADP\b|job openings|JOLTS|employment change|hourly earnings/i, 1, 'အလုပ်အကိုင်နဲ့ လုပ်ခ အခြေအနေ။ ကောင်းရင် Fed က အတိုးနှုန်း မြင့်ထားဖို့ အကြောင်းများပါတယ်။'],
    [/\bCPI\b|consumer price/i, 1, 'စားသုံးသူ ဈေးနှုန်း ငွေကြေးဖောင်းပွမှု (CPI)။ မြင့်ရင် Fed အတိုးနှုန်း မြှင့်/မလျှော့ နိုင်ခြေ များပါတယ်။'],
    [/\bPCE\b|\bPPI\b|producer price/i, 1, 'ငွေကြေးဖောင်းပွမှု တိုင်းတာချက် (PCE/PPI)။ Fed က အထူး စောင့်ကြည့်ပါတယ်။'],
    [/interest rate|rate decision|federal funds/i, 1, 'Fed ရဲ့ အတိုးနှုန်း ဆုံးဖြတ်ချက်။ Gold နဲ့ BTC ကို အပြင်းထန်ဆုံး လှုပ်စေနိုင်ပါတယ်။'],
    [/FOMC|Fed Chair|Fed .*(speech|speaks|testif)|Powell|press conference/i, 0, 'Fed တာဝန်ရှိသူတွေရဲ့ ပြောဆိုချက်/မှတ်တမ်း။ အတိုးနှုန်း လမ်းကြောင်း အရိပ်အမြွက် ပါရင် ဈေး ရုတ်တရက် ခုန်တတ်ပါတယ်။'],
    [/\bGDP\b|gross domestic/i, 1, 'စီးပွားရေး တိုးတက်နှုန်း (GDP)။'],
    [/retail sales|consumer (confidence|sentiment)|durable goods/i, 1, 'ပြည်သူတွေရဲ့ သုံးစွဲမှုနဲ့ ယုံကြည်မှု။ ကောင်းရင် စီးပွားရေး အားကောင်းတယ်လို့ ယူဆကြပါတယ်။'],
    [/\bPMI\b|\bISM\b|business barometer|manufacturing/i, 1, 'လုပ်ငန်းတွေရဲ့ အခြေအနေ စစ်တမ်း (PMI/ISM)။ ၅၀ အထက်ဆိုရင် များသောအားဖြင့် တိုးတက်နေတာပါ။'],
    [/crude|oil|natural gas/i, 0, 'ရေနံ/ဓာတ်ငွေ့ သိုလှောင်မှု။ Gold/BTC ကို တိုက်ရိုက် သက်ရောက်မှု နည်းတတ်ပါတယ်။']
  ];

  const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  function parse(list) {
    return (Array.isArray(list) ? list : []).map(e => ({ id: String(e.id), t: Date.parse(e.time), name: String(e.name), actual: num(e.actual),
      forecast: num(e.forecast), previous: num(e.previous), unit: ({ thousands: 'K', millions: 'M', billions: 'B' }[e.multiplier] || '') + (e.unit === 'percent' ? '%' : '') }))
      .filter(e => Number.isFinite(e.t)).sort((a, b) => a.t - b.t);
  }
  const topic = name => TOPICS.find(([re]) => re.test(name)) || [null, 0, 'အမေရိကရဲ့ အရေးကြီး စီးပွားရေး သတင်း။ ထွက်ချိန်မှာ ဈေး လှုပ်ခတ်နိုင်ပါတယ်။'];
  const value = (e, v) => (v == null ? '—' : Number(v.toFixed(2)) + e.unit);

  /* What the figure usually means for gold and bitcoin. */
  function effect(e) {
    const dir = topic(e.name)[1];
    if (!dir) return 'ဦးတည်ရာ ကြိုမပြောနိုင်ပါ။ spread ကျယ်ပြီး ဈေး အတက်အကျ မြန်နိုင်ပါတယ်။';
    const word = d => (d > 0 ? 'ဒေါ်လာ အားကောင်း → Gold / BTC ကျနိုင်' : 'ဒေါ်လာ အားနည်း → Gold / BTC တက်နိုင်');
    if (e.actual != null && e.forecast != null) {
      if (e.actual === e.forecast) return 'ခန့်မှန်းချက်အတိုင်း ထွက်ပါတယ်။ သက်ရောက်မှု နည်းနိုင်ပါတယ်။';
      const d = Math.sign(e.actual - e.forecast) * dir;
      return `ခန့်မှန်းထက် ${e.actual > e.forecast ? 'မြင့်' : 'နိမ့်'} → ${word(d)}ပါတယ်။`;
    }
    return `ခန့်မှန်းထက် မြင့်ရင် ${word(dir)}၊ နိမ့်ရင် ${word(-dir)}ပါတယ်။`;
  }
  const explain = e => ({ about: topic(e.name)[2], effect: effect(e),
    figures: `ခန့်မှန်း ${value(e, e.forecast)} · ယခင် ${value(e, e.previous)}` + (e.actual != null ? ` · ထွက်ရလဒ် ${value(e, e.actual)}` : '') });

  /* Alerts due now that were not given before. `done` holds keys already announced. */
  function due(events, now, done) {
    const out = [];
    for (const e of events) {
      const soon = e.t > now && e.t - now <= SOON, released = e.t <= now && now - e.t <= RECENT && e.actual != null;
      const kind = soon ? 'soon' : released ? 'released' : null;
      if (kind && !done.includes(e.id + kind)) out.push({ e, kind, key: e.id + kind, minutes: Math.max(1, Math.round((e.t - now) / 60e3)) });
    }
    return out;
  }

  /* All high-importance releases, plus the Federal Reserve ones from the medium list. */
  const merge = (high, medium) => parse([...high, ...medium.filter(e => FED.test(e.name))]);

  async function load() {
    const day = 86400e3, iso = t => new Date(t).toISOString();
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 10000);
    try {
      const range = `&from=${iso(Date.now() - day)}&to=${iso(Date.now() + 7 * day)}`;
      const get = async (importance, limit) => {
        const r = await fetch(`${URL_}&importance=${importance}&limit=${limit}${range}`, { signal: ctl.signal, cache: 'no-store' });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      };
      return merge(...await Promise.all([get('high', 60), get('medium', 300)]));
    } finally { clearTimeout(timer); }
  }

  const N = { parse, merge, explain, due, load };
  if (typeof module !== 'undefined') module.exports = N; else root.News = N;
})(this);
