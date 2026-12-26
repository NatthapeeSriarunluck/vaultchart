// @ts-nocheck
// Technical-analysis maths (TA) and the indicator catalogue (INDICATORS).
// Every series is an array aligned to the bars; NaN means "no value yet".

const TA = (() => {
  const ok = Number.isFinite;
  const nans = n => new Array(n).fill(NaN);

  // Apply f(series, start, end) to every full window of n finite values.
  function roll(s, n, f) {
    const out = nans(s.length);
    for (let i = n - 1; i < s.length; i++) {
      let good = true;
      for (let j = i - n + 1; j <= i; j++) if (!ok(s[j])) { good = false; break; }
      if (good) out[i] = f(s, i - n + 1, i);
    }
    return out;
  }
  const sum = (s, a, b) => { let t = 0; for (let i = a; i <= b; i++) t += s[i]; return t; };
  const sma = (s, n) => roll(s, n, (x, a, b) => sum(x, a, b) / n);
  const highest = (s, n) => roll(s, n, (x, a, b) => { let m = -Infinity; for (let i = a; i <= b; i++) m = Math.max(m, x[i]); return m; });
  const lowest = (s, n) => roll(s, n, (x, a, b) => { let m = Infinity; for (let i = a; i <= b; i++) m = Math.min(m, x[i]); return m; });
  const wma = (s, n) => roll(s, n, (x, a, b) => { let t = 0; for (let i = a; i <= b; i++) t += x[i] * (i - a + 1); return t / (n * (n + 1) / 2); });
  const stdev = (s, n) => roll(s, n, (x, a, b) => {
    const m = sum(x, a, b) / n; let t = 0;
    for (let i = a; i <= b; i++) t += (x[i] - m) ** 2;
    return Math.sqrt(t / n);
  });
  const meandev = (s, n) => roll(s, n, (x, a, b) => {
    const m = sum(x, a, b) / n; let t = 0;
    for (let i = a; i <= b; i++) t += Math.abs(x[i] - m);
    return t / n;
  });

  // Exponential smoothing seeded with the simple average of the first n values.
  function smooth(s, n, k) {
    const out = nans(s.length);
    let prev = NaN, seed = 0, count = 0;
    for (let i = 0; i < s.length; i++) {
      const v = s[i];
      if (!ok(v)) continue;
      if (!ok(prev)) {
        seed += v;
        if (++count === n) out[i] = prev = seed / n;
      } else out[i] = prev = v * k + prev * (1 - k);
    }
    return out;
  }
  const ema = (s, n) => smooth(s, n, 2 / (n + 1));
  const rma = (s, n) => smooth(s, n, 1 / n);   // Wilder's smoothing

  const map2 = (a, b, f) => a.map((v, i) => f(v, b[i], i));
  const change = (s, n = 1) => s.map((v, i) => i >= n ? v - s[i - n] : NaN);

  function tr(s) {
    return s.h.map((h, i) => i === 0 ? h - s.l[i]
      : Math.max(h - s.l[i], Math.abs(h - s.c[i - 1]), Math.abs(s.l[i] - s.c[i - 1])));
  }
  const atr = (s, n) => rma(tr(s), n);

  function rsi(src, n) {
    const d = change(src);
    const up = rma(d.map(v => ok(v) ? Math.max(v, 0) : NaN), n);
    const dn = rma(d.map(v => ok(v) ? Math.max(-v, 0) : NaN), n);
    return map2(up, dn, (u, w) => w === 0 ? 100 : 100 - 100 / (1 + u / w));
  }

  function stoch(src, hi, lo, n) {
    const hh = highest(hi, n), ll = lowest(lo, n);
    return src.map((v, i) => hh[i] === ll[i] ? 50 : 100 * (v - ll[i]) / (hh[i] - ll[i]));
  }

  function psar(h, l, start, inc, max) {
    const n = h.length, out = nans(n);
    if (n < 2) return out;
    let bull = true, af = start, ep = h[0], sar = l[0];
    for (let i = 1; i < n; i++) {
      sar += af * (ep - sar);
      const j = i > 1 ? i - 2 : i - 1;
      if (bull) {
        sar = Math.min(sar, l[i - 1], l[j]);
        if (l[i] < sar) { bull = false; sar = ep; ep = l[i]; af = start; }
        else if (h[i] > ep) { ep = h[i]; af = Math.min(af + inc, max); }
      } else {
        sar = Math.max(sar, h[i - 1], h[j]);
        if (h[i] > sar) { bull = true; sar = ep; ep = h[i]; af = start; }
        else if (l[i] < ep) { ep = l[i]; af = Math.min(af + inc, max); }
      }
      out[i] = sar;
    }
    return out;
  }

  function supertrend(s, n, mult) {
    const a = atr(s, n), up = nans(s.n), dn = nans(s.n);
    let fu = NaN, fl = NaN, dir = 1;
    for (let i = 1; i < s.n; i++) {
      if (!ok(a[i])) continue;
      const bu = s.hl2[i] + mult * a[i], bl = s.hl2[i] - mult * a[i];
      fu = (!ok(fu) || bu < fu || s.c[i - 1] > fu) ? bu : fu;
      fl = (!ok(fl) || bl > fl || s.c[i - 1] < fl) ? bl : fl;
      if (dir === 1 && s.c[i] < fl) dir = -1;
      else if (dir === -1 && s.c[i] > fu) dir = 1;
      if (dir === 1) up[i] = fl; else dn[i] = fu;
    }
    return { up, dn };
  }

  function adx(s, n) {
    const pdm = nans(s.n), mdm = nans(s.n);
    for (let i = 1; i < s.n; i++) {
      const u = s.h[i] - s.h[i - 1], d = s.l[i - 1] - s.l[i];
      pdm[i] = u > d && u > 0 ? u : 0;
      mdm[i] = d > u && d > 0 ? d : 0;
    }
    const t = rma(tr(s).map((v, i) => i ? v : NaN), n);
    const pdi = map2(rma(pdm, n), t, (v, x) => 100 * v / x);
    const mdi = map2(rma(mdm, n), t, (v, x) => 100 * v / x);
    const dx = map2(pdi, mdi, (p, m) => p + m === 0 ? 0 : 100 * Math.abs(p - m) / (p + m));
    return { adx: rma(dx, n), pdi, mdi };
  }

  function vwap(s) {
    const out = nans(s.n);
    let pv = 0, vol = 0, key = null;
    for (let i = 0; i < s.n; i++) {
      const k = s.session(i);
      if (k !== key) { key = k; pv = 0; vol = 0; }
      pv += s.hlc3[i] * s.v[i]; vol += s.v[i];
      out[i] = vol ? pv / vol : NaN;
    }
    return out;
  }

  function obv(s) {
    const out = nans(s.n);
    let t = 0;
    for (let i = 0; i < s.n; i++) {
      if (i) t += Math.sign(s.c[i] - s.c[i - 1]) * s.v[i];
      out[i] = t;
    }
    return out;
  }

  function mfi(s, n) {
    const pos = nans(s.n), neg = nans(s.n);
    for (let i = 1; i < s.n; i++) {
      const flow = s.hlc3[i] * s.v[i], d = s.hlc3[i] - s.hlc3[i - 1];
      pos[i] = d > 0 ? flow : 0; neg[i] = d < 0 ? flow : 0;
    }
    return map2(sma(pos, n), sma(neg, n), (p, m) => m === 0 ? 100 : 100 - 100 / (1 + p / m));
  }

  // Supply and demand zones from swing highs and lows. The rules follow "FluidTrades - SMC Lite" by Pmgjiv,
  // an open-source TradingView indicator (tradingview.com/script/YdtBEh4F-FluidTrades-SMC-Lite), rewritten here:
  //   - a swing high (low) is a bar whose high (low) is the extreme of `swing` bars on each side
  //   - each swing high starts a supply zone below it, each swing low a demand zone above it, ATR(50) x width/10 tall
  //   - a new zone is skipped when its middle is within 2 ATR of the middle of a zone of the same kind still standing
  //   - at most `keep` zones of each kind are tracked; the oldest drops out
  //   - a close through the far side of a zone breaks it: the zone goes and a break-of-structure line marks its middle
  // scripts/charts/zones.py repeats this for the server-side scan; keep the two in step.
  const zones = (s, swing, keep, width, atrLen = 50) => {
    const a = atr(s, atrLen), supply = Array(keep).fill(null), demand = Array(keep).fill(null), all = [], bos = [], swings = [];
    let lastHi = 0, lastLo = 0;
    const pivot = (arr, c, sg) => {
      for (let j = 1; j <= swing; j++) if (!(sg * arr[c] >= sg * arr[c - j]) || !(sg * arr[c] > sg * arr[c + j])) return false;
      return true;
    };
    const add = (slots, kind, price, c, t) => {
      if (!ok(a[t])) return;
      const buf = a[t] * width / 10, top = kind === 'supply' ? price : price + buf, bottom = kind === 'supply' ? price - buf : price, poi = (top + bottom) / 2;
      if (slots.some(z => z && z.to == null && Math.abs(poi - z.poi) <= 2 * a[t])) return;
      const old = slots.pop();
      if (old && old.to == null) { old.to = t; old.dropped = true; }
      const z = { kind, top, bottom, poi, from: c, to: null };
      slots.unshift(z); all.push(z);
    };
    for (let t = 2 * swing; t < s.n; t++) {
      const c = t - swing;
      if (pivot(s.h, c, 1)) { swings.push({ i: c, p: s.h[c], high: true, text: s.h[c] >= lastHi ? 'HH' : 'LH' }); lastHi = s.h[c]; add(supply, 'supply', s.h[c], c, t); }
      else if (pivot(s.l, c, -1)) { swings.push({ i: c, p: s.l[c], high: false, text: s.l[c] >= lastLo ? 'HL' : 'LL' }); lastLo = s.l[c]; add(demand, 'demand', s.l[c], c, t); }
      for (const z of supply) if (z && z.to == null && s.c[t] >= z.top) { z.to = t; bos.push({ from: z.from, to: t, p: z.poi }); }
      for (const z of demand) if (z && z.to == null && s.c[t] <= z.bottom) { z.to = t; bos.push({ from: z.from, to: t, p: z.poi }); }
    }
    return { zones: all, bos, swings };
  };

  return { ok, nans, sma, ema, rma, wma, stdev, meandev, highest, lowest, map2, change, tr, atr, rsi, stoch, psar, supertrend, adx, vwap, obv, mfi, zones };
})();

// params: [key, label, default, step]   colors: [label, default]
// calc(s, p, k) -> { plots, fills?, levels? }   (s = series, p = params, k = colours)
const INDICATORS = (() => {
  const T = TA, LEN = (d = 20) => [['len', 'Length', d, 1]];
  const ma = (name, short, f, d = 20) => ({
    name, short, overlay: true, rotate: true, params: LEN(d), colors: [['Line', '#e8a33d']],
    calc: (s, p, k) => ({ plots: [{ label: short, data: f(s, p.len), color: k[0] }] }),
  });
  const osc = (name, short, params, colors, calc, extra = {}) => ({ name, short, params, colors, calc, ...extra });
  const band = (lo, hi) => [{ v: hi }, { v: lo }];

  return {
    vol: {
      name: 'Volume', short: 'Vol', overlay: true, ownScale: true, fmt: 'vol',
      params: [['ma', 'Average length', 20, 1]], colors: [['Up', '#3fb68b'], ['Down', '#e5566d'], ['Average', '#e8a33d']],
      calc: (s, p, k) => ({ plots: [
        { label: 'Vol', type: 'hist', data: s.v, color: k[0], barColors: s.c.map((c, i) => (c >= s.o[i] ? k[0] : k[1]) + '66') },
        { label: 'Avg', data: T.sma(s.v, p.ma), color: k[2], width: 1 },
      ] }),
    },
    sma: ma('Simple Moving Average', 'SMA', (s, n) => T.sma(s.c, n), 50),
    ema: ma('Exponential Moving Average', 'EMA', (s, n) => T.ema(s.c, n)),
    wma: ma('Weighted Moving Average', 'WMA', (s, n) => T.wma(s.c, n)),
    hma: ma('Hull Moving Average', 'HMA', (s, n) => {
      const half = T.wma(s.c, Math.max(1, Math.round(n / 2))), full = T.wma(s.c, n);
      return T.wma(T.map2(half, full, (a, b) => 2 * a - b), Math.max(1, Math.round(Math.sqrt(n))));
    }),
    vwma: ma('Volume Weighted Moving Average', 'VWMA', (s, n) =>
      T.map2(T.sma(T.map2(s.c, s.v, (c, v) => c * v), n), T.sma(s.v, n), (a, b) => a / b)),
    bb: {
      name: 'Bollinger Bands', short: 'BB', overlay: true,
      params: [['len', 'Length', 20, 1], ['mult', 'Std deviations', 2, 0.1]], colors: [['Basis', '#e8a33d'], ['Bands', '#5aa9e6']],
      calc(s, p, k) {
        const mid = T.sma(s.c, p.len), dev = T.stdev(s.c, p.len);
        return { plots: [{ label: 'Basis', data: mid, color: k[0], width: 1 },
          { label: 'Upper', data: T.map2(mid, dev, (m, d) => m + p.mult * d), color: k[1], width: 1 },
          { label: 'Lower', data: T.map2(mid, dev, (m, d) => m - p.mult * d), color: k[1], width: 1 }],
          fills: [{ a: 1, b: 2, up: k[1] + '14', down: k[1] + '14' }] };
      },
    },
    kc: {
      name: 'Keltner Channels', short: 'KC', overlay: true,
      params: [['len', 'EMA length', 20, 1], ['atr', 'ATR length', 10, 1], ['mult', 'Multiplier', 2, 0.1]],
      colors: [['Basis', '#e8a33d'], ['Bands', '#c77dff']],
      calc(s, p, k) {
        const mid = T.ema(s.c, p.len), a = T.atr(s, p.atr);
        return { plots: [{ label: 'Basis', data: mid, color: k[0], width: 1 },
          { label: 'Upper', data: T.map2(mid, a, (m, d) => m + p.mult * d), color: k[1], width: 1 },
          { label: 'Lower', data: T.map2(mid, a, (m, d) => m - p.mult * d), color: k[1], width: 1 }],
          fills: [{ a: 1, b: 2, up: k[1] + '12', down: k[1] + '12' }] };
      },
    },
    dc: {
      name: 'Donchian Channels', short: 'DC', overlay: true, params: LEN(20), colors: [['Bands', '#5aa9e6'], ['Middle', '#e8a33d']],
      calc(s, p, k) {
        const hi = T.highest(s.h, p.len), lo = T.lowest(s.l, p.len);
        return { plots: [{ label: 'Upper', data: hi, color: k[0], width: 1 }, { label: 'Lower', data: lo, color: k[0], width: 1 },
          { label: 'Mid', data: T.map2(hi, lo, (a, b) => (a + b) / 2), color: k[1], width: 1 }],
          fills: [{ a: 0, b: 1, up: k[0] + '10', down: k[0] + '10' }] };
      },
    },
    vwap: {
      name: 'VWAP (volume weighted average price)', short: 'VWAP', overlay: true, params: [], colors: [['Line', '#5aa9e6']],
      calc: (s, p, k) => ({ plots: [{ label: 'VWAP', data: T.vwap(s), color: k[0] }] }),
    },
    ichi: {
      name: 'Ichimoku Cloud', short: 'Ichimoku', overlay: true,
      params: [['conv', 'Conversion', 9, 1], ['base', 'Base', 26, 1], ['span', 'Span B', 52, 1], ['disp', 'Displacement', 26, 1]],
      colors: [['Conversion', '#5aa9e6'], ['Base', '#e5566d'], ['Lagging', '#8a919c'], ['Span A', '#3fb68b'], ['Span B', '#f2777a']],
      calc(s, p, k) {
        const mid = n => T.map2(T.highest(s.h, n), T.lowest(s.l, n), (a, b) => (a + b) / 2);
        const conv = mid(p.conv), base = mid(p.base);
        return { plots: [{ label: 'Conv', data: conv, color: k[0], width: 1 }, { label: 'Base', data: base, color: k[1], width: 1 },
          { label: 'Lag', data: s.c, color: k[2], width: 1, offset: -p.disp },
          { label: 'A', data: T.map2(conv, base, (a, b) => (a + b) / 2), color: k[3], width: 1, offset: p.disp },
          { label: 'B', data: mid(p.span), color: k[4], width: 1, offset: p.disp }],
          fills: [{ a: 3, b: 4, up: k[3] + '22', down: k[4] + '22' }] };
      },
    },
    psar: {
      name: 'Parabolic SAR', short: 'SAR', overlay: true,
      params: [['start', 'Start', 0.02, 0.01], ['inc', 'Increment', 0.02, 0.01], ['max', 'Maximum', 0.2, 0.01]], colors: [['Dots', '#c77dff']],
      calc: (s, p, k) => ({ plots: [{ label: 'SAR', type: 'dots', data: T.psar(s.h, s.l, p.start, p.inc, p.max), color: k[0] }] }),
    },
    st: {
      name: 'Supertrend', short: 'Supertrend', overlay: true,
      params: [['atr', 'ATR length', 10, 1], ['mult', 'Multiplier', 3, 0.1]], colors: [['Up trend', '#3fb68b'], ['Down trend', '#e5566d']],
      calc(s, p, k) {
        const r = T.supertrend(s, p.atr, p.mult);
        return { plots: [{ label: 'Up', data: r.up, color: k[0] }, { label: 'Down', data: r.dn, color: k[1] }] };
      },
    },
    smc: {
      name: 'Supply & Demand Zones (FluidTrades SMC Lite)', short: 'Zones', overlay: true,
      params: [['swing', 'Swing length', 10, 1], ['keep', 'Zones to keep', 20, 1], ['width', 'Zone width', 2.5, 0.5], ['labels', 'Swing labels', 0, 1, true]],      // true: on or off, 1 or 0
      colors: [['Demand', '#19c5c5'], ['Supply', '#a9afba'], ['Break of structure', '#e8a33d']],
      calc(s, p, k) {
        const r = T.zones(s, Math.max(1, Math.round(p.swing)), Math.max(1, Math.round(p.keep)), p.width);
        return { plots: [],
          zones: r.zones.filter(z => z.to == null).map(z => ({ from: z.from, top: z.top, bottom: z.bottom,
            fill: (z.kind === 'demand' ? k[0] : k[1]) + '38', edge: (z.kind === 'demand' ? k[0] : k[1]) + '90', text: z.kind === 'demand' ? 'DEMAND' : 'SUPPLY' })),
          segs: r.bos.map(b => ({ from: b.from, to: b.to, p: b.p, color: k[2], text: 'BOS' })),
          marks: p.labels >= 1 ? r.swings.map(w => ({ i: w.i, p: w.p, above: w.high, text: w.text })) : [] };
      },
    },

    rsi: osc('Relative Strength Index', 'RSI', LEN(14), [['RSI', '#c77dff']],
      (s, p, k) => ({ plots: [{ label: 'RSI', data: T.rsi(s.c, p.len), color: k[0] }], levels: band(30, 70) })),
    macd: osc('MACD', 'MACD', [['fast', 'Fast', 12, 1], ['slow', 'Slow', 26, 1], ['sig', 'Signal', 9, 1]],
      [['MACD', '#5aa9e6'], ['Signal', '#e8a33d'], ['Histogram up', '#3fb68b'], ['Histogram down', '#e5566d']],
      (s, p, k) => {
        const line = T.map2(T.ema(s.c, p.fast), T.ema(s.c, p.slow), (a, b) => a - b), sig = T.ema(line, p.sig);
        const hist = T.map2(line, sig, (a, b) => a - b);
        const cols = hist.map((v, i) => (v >= 0 ? k[2] : k[3]) + (Math.abs(v) >= Math.abs(hist[i - 1]) ? 'cc' : '66'));
        return { plots: [{ label: 'Hist', type: 'hist', data: hist, color: k[2], barColors: cols },
          { label: 'MACD', data: line, color: k[0] }, { label: 'Signal', data: sig, color: k[1] }], levels: [{ v: 0 }] };
      }),
    stoch: osc('Stochastic', 'Stoch', [['len', '%K length', 14, 1], ['smooth', '%K smoothing', 3, 1], ['d', '%D length', 3, 1]],
      [['%K', '#5aa9e6'], ['%D', '#e8a33d']],
      (s, p, k) => {
        const kk = T.sma(T.stoch(s.c, s.h, s.l, p.len), p.smooth);
        return { plots: [{ label: '%K', data: kk, color: k[0] }, { label: '%D', data: T.sma(kk, p.d), color: k[1] }], levels: band(20, 80) };
      }),
    stochrsi: osc('Stochastic RSI', 'Stoch RSI', [['rsi', 'RSI length', 14, 1], ['len', 'Stochastic length', 14, 1], ['k', '%K smoothing', 3, 1], ['d', '%D length', 3, 1]],
      [['%K', '#5aa9e6'], ['%D', '#e8a33d']],
      (s, p, k) => {
        const r = T.rsi(s.c, p.rsi), kk = T.sma(T.stoch(r, r, r, p.len), p.k);
        return { plots: [{ label: '%K', data: kk, color: k[0] }, { label: '%D', data: T.sma(kk, p.d), color: k[1] }], levels: band(20, 80) };
      }),
    atr: osc('Average True Range', 'ATR', LEN(14), [['ATR', '#f2777a']],
      (s, p, k) => ({ plots: [{ label: 'ATR', data: T.atr(s, p.len), color: k[0] }] })),
    adx: osc('ADX / Directional Movement', 'ADX', LEN(14), [['ADX', '#e8a33d'], ['+DI', '#3fb68b'], ['-DI', '#e5566d']],
      (s, p, k) => {
        const r = T.adx(s, p.len);
        return { plots: [{ label: 'ADX', data: r.adx, color: k[0] }, { label: '+DI', data: r.pdi, color: k[1], width: 1 },
          { label: '-DI', data: r.mdi, color: k[2], width: 1 }], levels: [{ v: 25 }] };
      }),
    cci: osc('Commodity Channel Index', 'CCI', LEN(20), [['CCI', '#5aa9e6']],
      (s, p, k) => {
        const m = T.sma(s.hlc3, p.len), d = T.meandev(s.hlc3, p.len);
        return { plots: [{ label: 'CCI', data: s.hlc3.map((v, i) => d[i] <= 1e-9 * Math.abs(m[i]) ? 0 : (v - m[i]) / (0.015 * d[i])), color: k[0] }], levels: band(-100, 100) };
      }),
    obv: osc('On-Balance Volume', 'OBV', [], [['OBV', '#5aa9e6']],
      (s, p, k) => ({ plots: [{ label: 'OBV', data: T.obv(s), color: k[0] }] }), { fmt: 'vol' }),
    mfi: osc('Money Flow Index', 'MFI', LEN(14), [['MFI', '#7bd88f']],
      (s, p, k) => ({ plots: [{ label: 'MFI', data: T.mfi(s, p.len), color: k[0] }], levels: band(20, 80) })),
    willr: osc('Williams %R', '%R', LEN(14), [['%R', '#c77dff']],
      (s, p, k) => ({ plots: [{ label: '%R', data: T.stoch(s.c, s.h, s.l, p.len).map(v => v - 100), color: k[0] }], levels: band(-80, -20) })),
    roc: osc('Rate of Change', 'ROC', LEN(9), [['ROC', '#5aa9e6']],
      (s, p, k) => ({ plots: [{ label: 'ROC', data: s.c.map((v, i) => i >= p.len ? 100 * (v / s.c[i - p.len] - 1) : NaN), color: k[0] }], levels: [{ v: 0 }] })),
    mom: osc('Momentum', 'Mom', LEN(10), [['Momentum', '#5aa9e6']],
      (s, p, k) => ({ plots: [{ label: 'Mom', data: T.change(s.c, p.len), color: k[0] }], levels: [{ v: 0 }] })),
  };
})();

export { TA, INDICATORS };
