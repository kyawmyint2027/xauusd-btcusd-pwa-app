# xauusd-btcusd-pwa-app — Demo Trader

ဖုန်းအတွက် XAUUSD / BTCUSD demo trading web app (PWA)။ ငွေအစစ် မပါပါဘူး။

## iPhone မှာ သွင်းနည်း
1. Safari နဲ့ GitHub Pages link ကို ဖွင့်ပါ
2. Share → **Add to Home Screen**

## ပါဝင်တာ
- Candle chart (1m မှ 1d အထိ စိတ်ကြိုက် timeframe), EMA, SMA, Bollinger, RSI, MACD
- ဆွဲကိရိယာ: Level, Trend line, Zone, Fibonacci
- Market / Limit / Stop order, SL, TP, Breakeven, risk % lot calculator
- Price action သတိပေး (pin bar, engulfing, breakout, session ဖွင့်ချိန်) စာ/အသံ ဖွင့်ပိတ်နိုင်၊ 5m/15m/30m/1h/4h တစ်ခုချင်း သို့ အကုန်
- 1H / 4H zone စာတန်း (ဘယ် indicator သုံးကြည့်ရမလဲ အကြံပြု)
- US အရေးကြီးသတင်း သတိပေး (၁၅ မိနစ်အလိုနဲ့ ရလဒ်ထွက်ချိန်၊ ရှင်းလင်းချက်ပါ)
- Background အရောင် ၆ မျိုး
- အလိုအလျောက် trade မှတ်တမ်း (chart screenshot ပါ), စာရင်းဇယား, CSV, Backup

ဈေးနှုန်း: XAUUSD ကို [biquote.io](https://biquote.io) (အရန် Binance)၊ BTCUSD ကို Binance public market data (အရန် biquote.io)။
Chart library: [lightweight-charts](https://github.com/tradingview/lightweight-charts) (Apache-2.0)

## Screen ပိတ်ထားချိန် သတိပေး (Cloudflare)
1. https://dash.cloudflare.com မှာ အခမဲ့ account ဖွင့်
2. Workers & Pages → Create → Import a repository → ဒီ repo ကို ရွေး → Deploy
3. ရလာတဲ့ `….workers.dev` link ကို app ထဲ 🔔 သတိပေးချက် → 📲 မှာ ထည့်ပြီး "ဖွင့်မယ်"

## Test
    node --test test/*.test.js
