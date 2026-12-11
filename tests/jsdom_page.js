// A Hidelogic page in jsdom (no browser in the test machine): our own fetch with a cookie jar, confirm() answered yes.
// NODE_PATH must reach jsdom (e.g. NODE_PATH=/tmp/jsd/node_modules).
const { JSDOM, VirtualConsole } = require('jsdom');
const fs = require('fs'), path = require('path');
const BASE = process.env.HL_BASE || 'http://127.0.0.1:8801/';
function jar() {
  const c = {};
  const f = async (url, opt = {}) => {
    const u = new URL(url, BASE); const headers = Object.assign({}, opt.headers || {});
    const ck = Object.entries(c).map(([k, v]) => k + '=' + v).join('; '); if (ck) headers.Cookie = ck;
    const r = await fetch(u, Object.assign({}, opt, { headers, redirect: 'manual' }));
    for (const s of r.headers.getSetCookie ? r.headers.getSetCookie() : []) { const [kv] = s.split(';'); const i = kv.indexOf('='); const k = kv.slice(0, i), v = kv.slice(i + 1); if (v === '' || /expires=Thu, 01 Jan 1970/i.test(s) || /Max-Age=0/i.test(s)) delete c[k]; else c[k] = v; }
    return r;
  };
  f.cookies = c; return f;
}
async function signin(f, email, factory = 'ssi') {
  const r = await f('api/?a=dev_signin', { method: 'POST', headers: { 'X-HL': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ email, name: email.split('@')[0], factory }) });
  if (!r.ok) throw new Error('sign-in ' + email + ': ' + await r.text()); return r.json();
}
async function api(f, a, body) {
  const r = body === undefined ? await f('api/?a=' + a) : await f('api/?a=' + a, { method: 'POST', headers: { 'X-HL': '1', 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => null); return { status: r.status, json: j };
}
async function open(f, hash = '', errs = []) {
  const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8').replace('<script src="app.js" defer></script>', '');
  const vc = new VirtualConsole(); vc.on('jsdomError', (e) => errs.push(String(e && e.message || e))); vc.on('error', (e) => errs.push(String(e)));
  const dom = new JSDOM(html, { url: BASE + (hash ? '#' + hash : ''), runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) { w.fetch = (u, o) => f(new URL(u, w.location.href).toString(), o); w.confirm = () => true; w.scrollTo = () => {}; } });
  const w = dom.window;
  w.addEventListener('error', (e) => errs.push(String(e.message)));
  const s = w.document.createElement('script'); s.textContent = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  w.document.body.appendChild(s);
  w.document.dispatchEvent(new w.Event('DOMContentLoaded'));
  return w;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, what, ms = 8000) { const t = Date.now(); for (;;) { try { const v = fn(); if (v) return v; } catch (e) { /* not yet */ } if (Date.now() - t > ms) throw new Error('timed out waiting for ' + what); await sleep(40); } }
let fails = 0;
function ok(n, c, x) { console.log((c ? 'ok   ' : 'FAIL ') + n + (c ? '' : '  ' + String(x === undefined ? '' : JSON.stringify(x)).slice(0, 300))); if (!c) fails++; }
module.exports = { jar, signin, api, open, until, sleep, ok, fails: () => fails, BASE };
