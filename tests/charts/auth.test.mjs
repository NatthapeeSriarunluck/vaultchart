// Checks the sign-in gate of the hosted Vaultchart (middleware.js). Run: node --test tests/charts/auth.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import middleware, { gate, googleReady, readCookies, safeNext, seal, unseal } from '../../middleware.js';

const SECRET = 'a-test-secret-that-is-at-least-32-chars';
const ENV = { VERCEL_ENV: 'production', GOOGLE_CLIENT_ID: 'client-id', GOOGLE_CLIENT_SECRET: 'client-secret', VAULTCHART_SESSION_SECRET: SECRET,
  VAULTCHART_ALLOWED_EMAILS: 'Owner@Example.com', VAULTCHART_PASSWORD: 'old-password' };
const NOW = 1_800_000_000, SITE = 'https://vault.example';
const ask = (path, cookie, headers = {}) => new Request(SITE + path, { headers: { ...(cookie ? { cookie } : {}), ...headers } });
const passed = r => r.headers.get('x-middleware-next') === '1';
const setCookies = r => Object.fromEntries(r.headers.getSetCookie().map(c => c.split(';')[0].split('=')));
const part = data => Buffer.from(JSON.stringify(data)).toString('base64url');
/** Stands in for Google's token endpoint: answers with an ID token carrying these claims. */
const google = claims => async () => new Response(JSON.stringify({ id_token: `${part({ alg: 'RS256' })}.${part(claims)}.sig` }));
const CLAIMS = { iss: 'https://accounts.google.com', aud: 'client-id', exp: NOW + 3600, email: 'owner@example.com', email_verified: true };

/** Walk the first half of a sign-in: returns the pending cookie and the state Google would echo back. */
async function begin(next = '/portfolio') {
  const r = await gate(ask('/auth/google?next=' + encodeURIComponent(next)), ENV, fetch, NOW);
  const to = new URL(r.headers.get('location'));
  return { to, state: to.searchParams.get('state'), cookie: 'vc_oauth=' + setCookies(r).vc_oauth };
}

test('a sealed token round-trips, and is refused when altered, re-signed or expired', async () => {
  const token = await seal({ email: 'a@b.c', exp: NOW + 10 }, SECRET);
  assert.deepEqual(await unseal(token, SECRET, NOW), { email: 'a@b.c', exp: NOW + 10 });
  assert.equal(await unseal(token, SECRET, NOW + 11), null);
  assert.equal(await unseal(token, 'another-secret-that-is-32-chars-long!', NOW), null);
  const forged = part({ email: 'evil@b.c', exp: NOW + 10 }) + '.' + token.split('.')[1];
  assert.equal(await unseal(forged, SECRET, NOW), null);
  for (const junk of ['', 'abc', 'a.b.c', null, undefined]) assert.equal(await unseal(junk, SECRET, NOW), null);
});

test('the return path stays on this site', () => {
  assert.equal(safeNext('/portfolio?base=USD#positions'), '/portfolio?base=USD#positions');
  assert.equal(safeNext('/holdings?p=ETFs%20%26%20funds'), '/holdings?p=ETFs%20%26%20funds');
  assert.equal(safeNext('/markets/chart/^GSPC?i=1d'), '/markets/chart/^GSPC?i=1d');
  // A browser drops tabs and line breaks from an address, so a tab between two slashes would lead to another site.
  for (const bad of ['//evil.example', '/\\evil.example', '/\t/evil.example', '/\n/evil.example', '/\r\\evil.example', '/holdings\0', '/\u0e01', 'https://evil.example', 'portfolio', '', null, '/auth/logout']) assert.equal(safeNext(bad), '/');
});

test('cookies are read by name', () => {
  assert.deepEqual(readCookies('a=1; vc_session=x.y; b=two=2'), { a: '1', vc_session: 'x.y', b: 'two=2' });
  assert.deepEqual(readCookies(null), {});
});

test('Google sign-in is used only on production with every setting present', () => {
  assert.equal(googleReady(ENV), true);
  assert.equal(googleReady({ ...ENV, VERCEL_ENV: 'preview' }), false);
  for (const key of ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'VAULTCHART_ALLOWED_EMAILS', 'VAULTCHART_SESSION_SECRET']) assert.equal(googleReady({ ...ENV, [key]: '' }), false);
  assert.equal(googleReady({ ...ENV, VAULTCHART_SESSION_SECRET: 'too-short' }), false);
});

test('without Google set up, the shared password still guards everything', async () => {
  const env = { ...ENV, VERCEL_ENV: 'preview' };
  assert.equal((await gate(ask('/'), env)).status, 401);
  assert.equal((await gate(ask('/', null, { authorization: 'Basic ' + btoa('me:wrong') }), env)).status, 401);
  assert.ok(passed(await gate(ask('/api/portfolio', null, { authorization: 'Basic ' + btoa('me:old-password') }), env)));
  assert.equal((await gate(ask('/'), { ...env, VAULTCHART_PASSWORD: '' })).status, 503);
  assert.equal((await gate(ask('/auth/me'), env)).status, 404);
});

test('once Google is set up, the old password no longer opens the site', async () => {
  const r = await gate(ask('/portfolio', null, { authorization: 'Basic ' + btoa('me:old-password') }), ENV, fetch, NOW);
  assert.equal(r.status, 302);
});

test('a visitor who is not signed in is sent to the login page, and the API answers 401', async () => {
  const page = await gate(ask('/portfolio?base=USD'), ENV, fetch, NOW);
  assert.equal(page.status, 302);
  assert.equal(page.headers.get('location'), '/auth/login?next=' + encodeURIComponent('/portfolio?base=USD'));
  const api = await gate(ask('/api/portfolio'), ENV, fetch, NOW);
  assert.equal(api.status, 401);
  assert.match((await api.json()).error, /sign-in has ended/);
  const login = await gate(ask('/auth/login?error=denied&next=/stats'), ENV, fetch, NOW);
  assert.equal(login.status, 200);
  const html = await login.text();
  assert.match(html, /Sign in with Google/);
  assert.match(html, /not allowed/);
  assert.match(html, /href="\/auth\/google\?next=%2Fstats"/);
});

test('an old link to a part of the portfolio keeps that part through the sign-in', async () => {
  const html = await (await gate(ask('/auth/login?next=/portfolio'), ENV, fetch, NOW)).text(), script = html.match(/<script>(.*?)<\/script>/s)[1];
  const link = { href: SITE + html.match(/<a class="go" href="([^"]+)"/)[1] };
  new Function('location', 'document', script)({ hash: '#risk' }, { querySelector: selector => selector === 'a.go' && link });      // only the browser knows what stands after the #
  assert.equal(new URL(link.href).searchParams.get('next'), '/portfolio#risk');
  assert.equal(safeNext('/portfolio#risk'), '/portfolio#risk');
});

test('the login page says what the site is, who can open it and why a sign-in failed', async () => {
  const says = async error => (await gate(ask('/auth/login' + (error ? `?error=${error}` : '')), ENV, fetch, NOW)).text(), plain = await says();
  for (const text of ['Your portfolio is private. Sign in to open it.', 'Sign in with Google', "Only the owner's Google account can open this site."]) assert.ok(plain.includes(text), text);
  assert.doesNotMatch(plain, /role="alert"/);
  for (const [error, text] of [['denied', 'That Google account is not allowed to open Vaultchart.'], ['expired', 'The sign-in took too long or was started in another tab. Please try again.'],
    ['google', 'Google could not complete the sign-in. Please try again.']]) assert.ok((await says(error)).includes(`role="alert">${text}`), error);
});

test('the login page has the look of the app, the one that this browser used last', async () => {
  const html = await (await gate(ask('/auth/login'), ENV, fetch, NOW)).text(), tokens = readFileSync(new URL('../../scripts/charts/web/src/ds/tokens.css', import.meta.url), 'utf8');
  const [dark, light] = tokens.split('[data-theme="light"]'), [own, ownLight] = html.match(/<style>(.*?)<\/style>/s)[1].split('[data-theme=light]');
  for (const [mine, theirs] of [[own, dark], [ownLight.split('}')[0], light]]) {
    const colours = [...mine.matchAll(/--(\w+):(#\w+)/g)];
    assert.ok(colours.length >= 6);
    for (const [, name, colour] of colours) assert.equal(colour, theirs.match(new RegExp(`--color-${name}: (#\\w+)`))[1], name);
  }
  const script = html.match(/<script data-look>(.*?)<\/script>/s)[1], chosen = kept => { const at = { dataset: {} }; new Function('localStorage', 'document', script)({ getItem: key => key === 'vc.look' ? kept : null }, { documentElement: at }); return at.dataset.theme; };
  assert.deepEqual(['"light"', '"dark"', null].map(chosen), ['light', undefined, undefined]);
  assert.doesNotThrow(() => new Function('localStorage', 'document', script)({ getItem() { throw new Error('blocked'); } }, {}));
});

test('the login page takes the saved figures out of the browser, and nothing else the app keeps there', async () => {
  // One gets here when signed out in whatever way: with the link, from an address, or because the session ended while the app was closed.
  const html = await (await gate(ask('/auth/login'), ENV, fetch, NOW)).text(), script = html.match(/<script>(.*?)<\/script>/s)[1];
  const kept = { 'vc.cache.A1.Total.THB.average.usual': '1', 'vc.cache.A1.attention': '2', 'vc.drawings': '3', 'vc.cached': '4', other: '5' };
  const localStorage = Object.defineProperty(kept, 'removeItem', { value: key => { delete kept[key]; } });      // like a browser's, its keys are its own properties
  const run = get => new Function('window', 'location', 'document', `with (window) { ${script} }`)(Object.defineProperty({}, 'localStorage', { get }), { hash: '' }, {});
  run(() => localStorage);
  assert.deepEqual(Object.keys(kept), ['vc.drawings', 'vc.cached', 'other']);
  run(() => { throw new Error('Access is denied for this document.'); });      // a browser that keeps nothing still shows the page
});

test('the login page tells the other windows, however one got there', async () => {
  // The link itself tells them only when it is clicked: not when it is opened in a new tab.
  const html = await (await gate(ask('/auth/login'), ENV, fetch, NOW)).text(), script = html.match(/<script>(.*?)<\/script>/s)[1], said = [];
  const Channel = function (name) { return { postMessage: text => said.push([name, text]), close: () => said.push('closed') }; };
  new Function('localStorage', 'location', 'BroadcastChannel', script)({}, { hash: '' }, Channel);
  assert.deepEqual(said, [['vc-sign-in', 'ended'], 'closed']);
});

test('a full sign-in sets a session that opens pages and the API, and sign-out ends it', async () => {
  const { to, state, cookie } = await begin('/portfolio');
  assert.equal(to.origin + to.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
  assert.equal(to.searchParams.get('redirect_uri'), SITE + '/auth/callback');
  assert.equal(to.searchParams.get('client_id'), 'client-id');

  let sent;
  const back = await gate(ask(`/auth/callback?code=abc&state=${state}`, cookie), ENV, async (url, init) => { sent = { url, body: String(init.body) }; return google(CLAIMS)(); }, NOW);
  assert.equal(back.status, 302);
  assert.equal(back.headers.get('location'), '/portfolio');
  assert.equal(sent.url, 'https://oauth2.googleapis.com/token');
  assert.match(sent.body, /code=abc/);
  assert.match(back.headers.getSetCookie().find(c => c.startsWith('vc_session=')), /HttpOnly; Secure; SameSite=Lax/);

  const session = 'vc_session=' + setCookies(back).vc_session;
  assert.ok(passed(await gate(ask('/stats', session), ENV, fetch, NOW)));
  assert.ok(passed(await gate(ask('/api/portfolio', session), ENV, fetch, NOW)));
  assert.deepEqual(await (await gate(ask('/auth/me', session), ENV, fetch, NOW)).json(), { email: 'owner@example.com' });
  assert.equal((await gate(ask('/stats', session), ENV, fetch, NOW + 31 * 86400)).status, 302, 'the session ends after 30 days');
  assert.equal((await gate(ask('/stats', session), { ...ENV, VAULTCHART_ALLOWED_EMAILS: 'someone@else.com' }, fetch, NOW)).status, 302, 'removing the email signs it out');

  const out = await gate(ask('/auth/logout', session), ENV, fetch, NOW);
  assert.equal(out.headers.get('location'), '/auth/login');
  assert.match(out.headers.getSetCookie()[0], /^vc_session=; .*Max-Age=0/);
});

test('sign-in is refused for another account, an unverified email, a token for another app, or a wrong state', async () => {
  const attempt = async (claims, tweak = {}) => {
    const { state, cookie } = await begin();
    const r = await gate(ask(`/auth/callback?code=abc&state=${tweak.state ?? state}`, tweak.cookie === null ? null : cookie), ENV, google(claims), NOW);
    return { to: r.headers.get('location'), session: setCookies(r).vc_session };
  };
  for (const claims of [{ ...CLAIMS, email: 'stranger@example.com' }, { ...CLAIMS, email_verified: false }, { ...CLAIMS, aud: 'another-app' },
    { ...CLAIMS, iss: 'https://evil.example' }, { ...CLAIMS, exp: NOW - 1 }]) {
    const r = await attempt(claims);
    assert.equal(r.to, '/auth/login?error=denied');
    assert.equal(r.session, undefined);
  }
  assert.equal((await attempt(CLAIMS, { state: 'not-the-state' })).to, '/auth/login?error=expired');
  assert.equal((await attempt(CLAIMS, { cookie: null })).to, '/auth/login?error=expired');

  const { state, cookie } = await begin();
  const down = await gate(ask(`/auth/callback?code=abc&state=${state}`, cookie), ENV, async () => new Response('no', { status: 400 }), NOW);
  assert.equal(down.headers.get('location'), '/auth/login?error=google');
});

test('no browser keeps an answer of the gate in the place of a file', async () => {
  const file = '/assets/Home-BJ9MYOQY.js', preview = { ...ENV, VERCEL_ENV: 'preview' };
  const answers = [await gate(ask(file), ENV, fetch, NOW), await gate(ask(file), preview), await gate(ask(file), { ...preview, VAULTCHART_PASSWORD: '' }),
    await gate(ask('/auth/me'), preview), await middleware({ url: 'no address' })];
  assert.deepEqual(answers.map(r => r.status), [302, 401, 503, 404, 500]);
  for (const r of answers) assert.equal(r.headers.get('cache-control'), 'no-store', String(r.status));
});
