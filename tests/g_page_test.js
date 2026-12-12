// Google sign-in on the sign-in page (12-Dec-2026), in jsdom: the button sends the person to Google with our Client ID, a fresh
// nonce and state; the token Google sends back in the address is passed to the server, which signs the person in.
// Run after api_test.py and g_test.py (config google.jwks points at tests/keys/gjwks.json). NODE_PATH must reach jsdom.
const { JSDOM, VirtualConsole } = require('jsdom');
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const { jar, api, until, ok } = require('./jsdom_page');
const BASE = process.env.HL_BASE || 'http://127.0.0.1:8801/';
const CID = 'test-client.apps.googleusercontent.com';
const b64u = (b) => Buffer.from(b).toString('base64url');

const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = publicKey.export({ format: 'jwk' });
fs.writeFileSync(path.join(__dirname, 'keys', 'gjwks.json'), JSON.stringify({ keys: [{ kty: 'RSA', kid: 'gp1', alg: 'RS256', n: jwk.n, e: jwk.e }] }));
for (const f of fs.readdirSync('/tmp')) if (f.startsWith('hl-jwks-')) fs.unlinkSync('/tmp/' + f);
function token(claims) {
  const h = b64u(JSON.stringify({ alg: 'RS256', kid: 'gp1', typ: 'JWT' })), p = b64u(JSON.stringify(claims));
  return h + '.' + p + '.' + crypto.sign('RSA-SHA256', Buffer.from(h + '.' + p), privateKey).toString('base64url');
}
function page(f, errs) {
  // our app.js, with the one page-leaving call (location.assign) caught so the test can read where it would go
  const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8').replace('<script src="app.js" defer></script>', '');
  const vc = new VirtualConsole(); vc.on('jsdomError', (e) => errs.push(String(e && e.message || e)));
  const dom = new JSDOM(html, { url: BASE, runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) { w.fetch = (u, o) => f(new URL(u, w.location.href).toString(), o); w.confirm = () => true; w.scrollTo = () => {}; } });
  const w = dom.window; w.__went = [];
  const s = w.document.createElement('script');
  s.textContent = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8').replace(/location\.assign\(/g, 'window.__went.push(');
  w.document.body.appendChild(s); w.document.dispatchEvent(new w.Event('DOMContentLoaded'));
  return w;
}
const btn = (w, t) => [...w.document.querySelectorAll('button')].find((b) => b.textContent.includes(t));

(async () => {
  const errs = [], f = jar(), w = page(f, errs);
  const g = await until(() => btn(w, 'Sign in with Google'), 'the Google button');
  ok('Google button is on and can be pressed', !g.disabled);
  ok('Microsoft button still there', !!btn(w, 'Sign in with Microsoft'));
  ok('the page mentions Gmail', w.document.body.textContent.includes('Google account (Gmail)'));
  const fac = w.document.getElementById('fac');
  fac.value = ''; g.click();
  await new Promise((r) => setTimeout(r, 300)); ok('no factory: does not leave', w.__went.length === 0, w.__went);
  fac.value = 'ssi'; g.click();
  const go = new URL(await until(() => w.__went[0], 'going to Google'));
  const q = go.searchParams;
  ok('goes to Google\'s sign-in', go.origin === 'https://accounts.google.com' && go.pathname === '/o/oauth2/v2/auth', go.href);
  ok('with our Client ID', q.get('client_id') === CID, q.get('client_id'));
  ok('asks only for the id token', q.get('response_type') === 'id_token');
  ok('asks only basic sign-in', q.get('scope').split(' ').sort().join(' ') === 'email openid profile', q.get('scope'));
  ok('comes back to this page', q.get('redirect_uri') === BASE, q.get('redirect_uri'));
  ok('lets the person pick the account', q.get('prompt') === 'select_account');
  ok('nonce and state sent', q.get('nonce').length >= 16 && q.get('state') === w.sessionStorage.getItem('hl_state'));

  // a wrong state in the answer (not started here): refused, nobody signed in
  const now = Math.floor(Date.now() / 1000);
  const claims = { iss: 'https://accounts.google.com', aud: CID, azp: CID, sub: 'gpage-1', email: 'gpage@gmail.com', email_verified: true, name: 'G Page', nonce: q.get('nonce'), iat: now, exp: now + 3600 };
  const st = q.get('state');
  w.location.hash = 'id_token=' + token(claims) + '&state=wrong';
  await new Promise((r) => setTimeout(r, 400));
  ok('answer with another state: refused', !(await api(f, 'me')).json.user, (await api(f, 'me')).json);
  // started again; the real answer signs in (new person: waits for the owner)
  g.click(); const go2 = new URL(await until(() => w.__went[1], 'going to Google again'));
  claims.nonce = go2.searchParams.get('nonce');
  w.location.hash = 'id_token=' + token(claims) + '&state=' + go2.searchParams.get('state');
  const me = await (async () => { for (let i = 0; i < 100; i++) { const r = await api(f, 'me'); if (r.json && r.json.user) return r.json; await new Promise((x) => setTimeout(x, 50)); } return {}; })();
  ok('signed in with Google, waiting for the owner', me.user && me.user.status === 'pending', me);
  ok('the token is gone from the address', !w.location.hash.includes('id_token'), w.location.hash);
  ok('no page errors', errs.filter((e) => !/navigation/i.test(e)).length === 0, errs);
  const n = require('./jsdom_page').fails();
  console.log(n ? '\n' + n + ' failed' : '\nall ok'); process.exit(n ? 1 : 0);
})().catch((e) => { console.log('FAIL ' + e.stack); process.exit(1); });
