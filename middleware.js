// Sign-in gate for the Vercel deployment of Vaultchart. The app shows private holdings and trades, so every
// request (pages, assets and /api) passes through here first. This file only runs on Vercel; the local server
// (scripts/py -m scripts.charts) listens on this machine only. Everything is in this one file because Vercel
// runs it on its own. Tests: node --test tests/charts/auth.test.mjs
//
// On production, with the Google settings present, access needs a Google sign-in from an allowed email:
//   /auth/login     the sign-in page
//   /auth/google    sends the browser to Google
//   /auth/callback  Google sends it back here; we check the account and set a signed session cookie
//   /auth/logout    clears the cookie
//   /auth/me        who is signed in (the app uses it to show the sign-out button)
// Everywhere else (preview deployments, or before Google is set up) the older shared password still applies:
// HTTP Basic auth against VAULTCHART_PASSWORD. Preview addresses change with every build, so they cannot be
// registered with Google as places to return to.
//
// Settings (Vercel project, Environment Variables):
//   GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET   the OAuth client from Google Cloud Console
//   VAULTCHART_SESSION_SECRET                32+ random characters; signs the session cookie
//   VAULTCHART_ALLOWED_EMAILS                comma-separated Google accounts that may sign in
//   VAULTCHART_PASSWORD                      the fallback password described above

const SESSION = 'vc_session', PENDING = 'vc_oauth';
const DAY = 86400, SESSION_DAYS = 30;
const enc = new TextEncoder();

const b64 = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = text => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const hmacKey = secret => crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);

/** A tamper-proof token: the data and a signature of it. Anyone can read it; only the secret can make it. */
export async function seal(data, secret) {
  const body = b64(enc.encode(JSON.stringify(data)));
  return body + '.' + b64(await crypto.subtle.sign('HMAC', await hmacKey(secret), enc.encode(body)));
}

/** The data inside a token from seal(), or null if it was altered, signed with another secret, or has expired. */
export async function unseal(token, secret, now = Date.now() / 1000) {
  try {
    const [body, signature, extra] = String(token || '').split('.');
    if (!body || !signature || extra !== undefined) return null;
    if (!await crypto.subtle.verify('HMAC', await hmacKey(secret), unb64(signature), enc.encode(body))) return null;
    const data = JSON.parse(new TextDecoder().decode(unb64(body)));
    return typeof data.exp === 'number' && data.exp > now ? data : null;
  } catch { return null; }
}

/** Where to go after signing in: only a path on this site, never another site. Browsers drop tabs and line breaks from an address, so
 *  "/<tab>/evil.example" is another site too; only what an address may hold gets through, and a browser writes the rest as %.. itself. */
export const safeNext = next => (typeof next === 'string' && /^\/(?![/\\])[ -~]*$/.test(next) && !next.startsWith('/auth/') ? next : '/');

export function readCookies(header) {
  const out = {};
  for (const part of String(header || '').split(';')) {
    const at = part.indexOf('=');
    if (at > 0) out[part.slice(0, at).trim()] = part.slice(at + 1).trim();
  }
  return out;
}

const cookie = (name, value, maxAge) => `${name}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;
const allowed = env => String(env.VAULTCHART_ALLOWED_EMAILS || '').toLowerCase().split(',').map(s => s.trim()).filter(Boolean);
export const googleReady = env => env.VERCEL_ENV === 'production' && !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && allowed(env).length && String(env.VAULTCHART_SESSION_SECRET || '').length >= 32);

const PASS = () => new Response(null, { headers: { 'x-middleware-next': '1' } });      // let the request through
const redirect = (to, cookies = []) => {
  const headers = new Headers({ Location: to, 'Cache-Control': 'no-store' });
  for (const c of cookies) headers.append('Set-Cookie', c);
  return new Response(null, { status: 302, headers });
};
/** A refusal in plain words. Never kept: vercel.json has browsers keep the files under /assets/ for a year, and a refusal must not take the place of one. */
const refuse = (status, text, headers = {}) => new Response(text, { status, headers: { ...headers, 'Cache-Control': 'no-store' } });
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

const REASONS = {
  denied: 'That Google account is not allowed to open Vaultchart.',
  expired: 'The sign-in took too long or was started in another tab. Please try again.',
  google: 'Google could not complete the sign-in. Please try again.',
};

/** Nobody who sees this page is signed in, so it also takes the figures away that the app saved in the browser (scripts/charts/web/src/data/saved.ts). The drawings
 *  and the settings beside them stay: they are kept nowhere else. */
export function loginPage(error, next) {
  const message = REASONS[error] || '';
  const go = '/auth/google?next=' + encodeURIComponent(safeNext(next));      // last in the link: the script adds the part after the #, which only the browser knows
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><meta name="color-scheme" content="dark light"><title>Sign in · Vaultchart</title>
<script data-look>try { if (localStorage.getItem('vc.look') === '"light"') document.documentElement.dataset.theme = 'light'; } catch { /* the usual look */ }</script>
<style>
:root{color-scheme:dark;--bg:#101214;--raised:#1d2127;--line:#2a2f36;--ink:#edebe5;--text:#b9b7b0;--dim:#8e9096;--acc:#92aed0}
[data-theme=light]{color-scheme:light;--bg:#f7f5f0;--raised:#efece4;--line:#e0dcd2;--ink:#1e1f22;--text:#4a4b50;--dim:#66676d;--acc:#205db8}
*{box-sizing:border-box}html,body{height:100%;margin:0}
body{display:grid;place-items:center;padding:24px;font:15px/24px ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;color:var(--text);background:var(--bg)}
main{width:100%;max-width:360px}
b{display:block;margin-bottom:32px;font-size:16px;font-weight:600;color:var(--ink)}b span{color:var(--acc)}
h1{margin:0;font:400 28px/36px Georgia,serif;color:var(--ink)}
a.go{display:flex;align-items:center;justify-content:center;gap:12px;margin-top:28px;min-height:48px;border:1px solid var(--line);border-radius:6px;
color:var(--ink);font-weight:500;text-decoration:none}
a.go:hover{background:var(--raised)}a.go:focus-visible{outline:2px solid var(--acc);outline-offset:2px}
.error{margin:20px 0 0;padding-left:12px;border-left:2px solid var(--dim);color:var(--ink)}
small{display:block;margin-top:20px;font-size:13px;line-height:20px;color:var(--dim)}
</style></head><body><main>
<b>Vault<span>chart</span></b>
<h1>Your portfolio is private. Sign in to open it.</h1>
${message ? `<p class="error" role="alert">${message}</p>` : ''}
<a class="go" href="${go}"><svg viewBox="0 0 48 48" width="20" height="20" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>Sign in with Google</a>
<small>Only the owner's Google account can open this site.</small>
</main><script>try { for (const key of Object.keys(localStorage)) if (key.startsWith('vc.cache.')) localStorage.removeItem(key); } catch { /* it keeps nothing */ }
try { const windows = new BroadcastChannel('vc-sign-in'); windows.postMessage('ended'); windows.close(); } catch { /* it cannot tell the other windows */ }
if (location.hash) document.querySelector('a.go').href += encodeURIComponent(location.hash);</script></body></html>`;
}

function passwordGate(request, env) {
  const password = env.VAULTCHART_PASSWORD;
  if (!password) return refuse(503, 'Vaultchart is locked. Set up Google sign-in or VAULTCHART_PASSWORD in the Vercel project (Settings, Environment Variables), then redeploy.');
  const header = request.headers.get('authorization') || '';
  if (header.startsWith('Basic ')) {
    try {
      const given = atob(header.slice(6));
      if (given.slice(given.indexOf(':') + 1) === password) return PASS();
    } catch { /* not valid base64: fall through to the prompt */ }
  }
  return refuse(401, 'Password required.', { 'WWW-Authenticate': 'Basic realm="Vaultchart"' });
}

/** Decide one request: a Response that lets it through, or one that answers it (login page, redirect, refusal). */
export async function gate(request, env, fetcher = fetch, now = Date.now() / 1000) {
  const url = new URL(request.url), path = url.pathname;
  if (!googleReady(env)) return path.startsWith('/auth/') ? refuse(404, 'Not found') : passwordGate(request, env);

  const secret = env.VAULTCHART_SESSION_SECRET, cookies = readCookies(request.headers.get('cookie'));
  const session = await unseal(cookies[SESSION], secret, now);
  const user = session && allowed(env).includes(session.email) ? session : null;      // removing an email from the list signs it out

  if (path === '/auth/me') return user ? json(200, { email: user.email }) : json(401, { error: 'Not signed in' });
  if (path === '/auth/logout') return redirect('/auth/login', [cookie(SESSION, '', 0)]);
  if (path === '/auth/login') {
    if (user) return redirect(safeNext(url.searchParams.get('next')));
    return new Response(loginPage(url.searchParams.get('error'), url.searchParams.get('next')), { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
  }
  const callback = url.origin + '/auth/callback';
  if (path === '/auth/google') {
    const state = b64(crypto.getRandomValues(new Uint8Array(24)));
    const pending = await seal({ state, next: safeNext(url.searchParams.get('next')), exp: now + 600 }, secret);
    const ask = new URLSearchParams({ client_id: env.GOOGLE_CLIENT_ID, redirect_uri: callback, response_type: 'code', scope: 'openid email', state, prompt: 'select_account' });
    return redirect('https://accounts.google.com/o/oauth2/v2/auth?' + ask, [cookie(PENDING, pending, 600)]);
  }
  if (path === '/auth/callback') {
    const fail = reason => redirect('/auth/login?error=' + reason, [cookie(PENDING, '', 0)]);
    const pending = await unseal(cookies[PENDING], secret, now), code = url.searchParams.get('code');
    if (!pending || !code || url.searchParams.get('state') !== pending.state) return fail('expired');
    let claims;
    try {
      const reply = await fetcher('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ code, client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, redirect_uri: callback, grant_type: 'authorization_code' }) });
      if (!reply.ok) return fail('google');
      // The token came straight from Google over HTTPS in exchange for our secret, so its claims can be read as they are.
      claims = JSON.parse(new TextDecoder().decode(unb64((await reply.json()).id_token.split('.')[1])));
    } catch { return fail('google'); }
    const email = String(claims.email || '').toLowerCase();
    const genuine = claims.aud === env.GOOGLE_CLIENT_ID && /^(https:\/\/)?accounts\.google\.com$/.test(claims.iss || '') && claims.exp > now && claims.email_verified === true;
    if (!genuine || !allowed(env).includes(email)) return fail('denied');
    const life = SESSION_DAYS * DAY;
    return redirect(pending.next, [cookie(SESSION, await seal({ email, exp: now + life }, secret), life), cookie(PENDING, '', 0)]);
  }

  if (user) return PASS();
  if (path.startsWith('/api/')) return json(401, { error: 'Your sign-in has ended. Reload the page to sign in again.' });
  return redirect('/auth/login?next=' + encodeURIComponent(safeNext(path + url.search)));
}

export const config = { matcher: '/(.*)', runtime: 'nodejs' };

export default async function middleware(request) {
  try {
    return await gate(request, process.env);
  } catch (error) {      // never let a fault here open the site; say what went wrong so it can be fixed
    return refuse(500, 'Vaultchart sign-in failed: ' + (error && error.message || error));
  }
}
