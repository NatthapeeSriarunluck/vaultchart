// Measures every Vaultchart page in both themes at desktop and phone width, and returns counts, so "better" is a
// number and not an opinion. For use by hand: after scripts/charts/gate.py has run, open any page of the running app
// and run `await import('/assets/probe.js?' + Date.now())`, then `await window.vcProbe`. (Without the time the browser may run an older one that it kept.)
// It loads the pages in hidden frames and changes nothing (the theme and the chart you had are put back). The examples it
// returns name elements by tag and class, never by the figures they show.
window.vcProbe = (async () => {
  const PAGES = ['/', '/reviews', '/reviews/all', '/reviews/calendar', '/holdings', '/holdings/allocation', '/holdings/closed', '/performance', '/performance/risk', '/performance/income', '/performance/purchases', '/performance/decisions',
    '/plan', '/plan/goal', '/markets', '/markets/chart/SPY', '/ledger', '/ledger/health', '/ledger/method'], WIDTHS = [1440, 390], THEMES = ['light', 'dark'];
  const wait = ms => new Promise(done => setTimeout(done, ms));
  const ctx = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
  const rgba = css => { ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = css; ctx.fillRect(0, 0, 1, 1); const d = ctx.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
  const over = (top, under) => [0, 1, 2].map(i => top[i] * top[3] + under[i] * (1 - top[3])).concat(1);
  const lum = c => { const [r, g, b] = c.slice(0, 3).map(v => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

  function measure(win, errors) {
    const doc = win.document, root = doc.documentElement, css = el => win.getComputedStyle(el);
    // The solid colour behind an element, or null when a gradient or picture makes it unknowable from styles.
    const behind = el => {
      const layers = [];
      for (let e = el; e; e = e.parentElement) {
        const s = css(e);
        if (s.backgroundImage !== 'none') return null;
        const c = rgba(s.backgroundColor);
        if (c[3] > 0) layers.push(c);
        if (c[3] === 1) break;
      }
      return layers.reverse().reduce((under, top) => over(top, under), [255, 255, 255, 1]);
    };
    const seen = el => { const r = el.getBoundingClientRect(), s = css(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && +s.opacity > 0; };
    const name = el => `${el.tagName.toLowerCase()}.${String(el.getAttribute('class') || '').split(/\s+/).slice(0, 4).join('.')}`;
    const all = sel => [...doc.querySelectorAll(sel)].filter(seen);

    const contrast = [];
    for (const el of all('body *')) {
      if (![...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()) || el.closest('[disabled]')) continue;
      const s = css(el), bg = behind(el);
      if (!bg) continue;
      const size = parseFloat(s.fontSize), large = size >= 24 || (size >= 18.66 && +s.fontWeight >= 700);
      const got = ratio(over(rgba(s.color), bg), bg);
      if (got < (large ? 3 : 4.5)) contrast.push(`${name(el)} ${got.toFixed(2)}`);
    }
    const controls = all('button, a[href], input, select, textarea, [role=button]');
    const label = el => (el.getAttribute('aria-label') || el.title || el.labels?.[0]?.textContent || el.placeholder || el.textContent || el.querySelector('img[alt]')?.alt || '').trim();
    const pointer = el => css(el).cursor === 'pointer';
    const found = {
      low_contrast: contrast,
      unnamed: controls.filter(el => !label(el)).map(name),
      small_targets: controls.filter(el => { const r = el.getBoundingClientRect(); return r.width < 24 || r.height < 24; }).map(name),
      // Look clickable, but the keyboard cannot reach them.
      mouse_only: all('th, td, div, span, li, tr').filter(el => pointer(el) && !pointer(el.parentElement) && el.tabIndex < 0
        && !el.closest('button, a, label, [role=button]') && !el.querySelector('button, a, input')).map(name),
      broken_text: [...doc.body.innerText.matchAll(/\b(NaN|undefined|Infinity)\b|\[object Object\]/g)].map(m => m[0]),
      errors,
    };
    const api = win.performance.getEntriesByType('resource').filter(e => e.name.includes('/api/')).sort((a, b) => b.duration - a.duration);
    // The page can scroll sideways in the window or inside its tall main area; a wide table in its own strip is fine.
    const tall = all('body *').filter(el => el.clientHeight > win.innerHeight / 2 && /auto|scroll/.test(css(el).overflowX));
    // The share of the window's width the biggest chart gets (null: the page draws no canvas).
    const charts = all('canvas').map(el => el.getBoundingClientRect().width);
    return {
      sideways_px: Math.max(0, root.scrollWidth - win.innerWidth, doc.body.scrollWidth - win.innerWidth, ...tall.map(el => el.scrollWidth - el.clientWidth)),
      chart_share: charts.length ? +(Math.max(...charts) / win.innerWidth).toFixed(2) : null,
      ...Object.fromEntries(Object.entries(found).map(([k, list]) => [k, list.length])),
      slowest_api: api[0] ? `${new URL(api[0].name).pathname} ${Math.round(api[0].duration)}ms` : null,
      examples: Object.fromEntries(Object.entries(found).filter(([, list]) => list.length).map(([k, list]) => [k, [...new Set(list)].slice(0, 4)])),
    };
  }

  async function open(path, width) {
    const frame = Object.assign(document.createElement('iframe'), { width, height: 900 });
    frame.style.cssText = 'position:fixed;left:0;top:0;border:0;opacity:0;pointer-events:none;z-index:-1';
    document.body.append(frame);
    const errors = [];
    frame.src = path;
    await new Promise(done => { frame.onload = done; });
    frame.contentWindow.addEventListener('error', e => errors.push(String(e.message)));
    frame.contentWindow.addEventListener('unhandledrejection', e => errors.push(String(e.reason)));
    // Loaded = the page has text and no new request for 3 seconds (40 seconds at most).
    let count = -1, quiet = 0, waited = 0;
    while (quiet < 3 && waited < 40) {
      await wait(1000); waited++;
      const now = frame.contentWindow.performance.getEntriesByType('resource').length;
      quiet = now === count && frame.contentDocument.body.innerText.trim().length > 40 ? quiet + 1 : 0;
      count = now;
    }
    const result = { page: path, width, settled: quiet >= 3, ...measure(frame.contentWindow, errors) };
    frame.remove();
    return result;
  }

  const before = ['vc.look', 'vc.symbol'].map(key => [key, localStorage.getItem(key)]), out = [];
  try {
    for (const theme of THEMES) {
      localStorage.setItem('vc.look', JSON.stringify(theme));
      for (const path of PAGES) for (const r of await Promise.all(WIDTHS.map(w => open(path, w)))) out.push({ theme, ...r });
    }
  } finally {
    for (const [key, value] of before) if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value);
  }
  // One short line per page, then the offenders once each: the caller pays for every character.
  const examples = {};
  for (const r of out) for (const [k, list] of Object.entries(r.examples)) for (const e of list) (examples[`${r.page} ${k}`] ||= new Set()).add(e);
  return {
    rows: out.map(({ examples: _, theme, page, width, settled, ...n }) => `${theme} ${page} ${width}${settled ? '' : ' NOT SETTLED'}: ` + Object.entries(n).map(([k, v]) => `${k}=${v}`).join(' ')),
    examples: Object.fromEntries(Object.entries(examples).map(([k, set]) => [k, [...set].slice(0, 5)])),
  };
})();
'measuring: now call await window.vcProbe';
