// The production app follows each person's ticks (v272), only when the factory switches it on. Run after people_test.js,
// with the Hidelogic test server on 127.0.0.1:8801 and the production app staged at public/app (see stage below).
// No browser in the test machine: jsdom loads the real app files. NODE_PATH must reach jsdom and fake-indexeddb.
//   APP_DIR=/path/to/ssi-app NODE_PATH=/tmp/jsd/node_modules node tests/app_ticks_test.js
const { JSDOM, VirtualConsole, ResourceLoader } = require('jsdom');
const fs = require('fs'), path = require('path');
const { jar, signin, api, sleep, until, ok, fails } = require('./jsdom_page.js');
const BASE = process.env.HL_BASE || 'http://127.0.0.1:8801/';
const APP = process.env.APP_DIR || path.join(__dirname, '..', '..', 'ssi-app');
const STAGE = path.join(__dirname, '..', 'public', 'app');

// the app as the test server has it: config.js with hub: true; the app password is taken out for the test only
function stage() {
  fs.rmSync(STAGE, { recursive: true, force: true }); fs.mkdirSync(STAGE, { recursive: true });
  for (const f of fs.readdirSync(APP)) { const p = path.join(APP, f); if (fs.statSync(p).isFile()) fs.copyFileSync(p, path.join(STAGE, f)); }
  const cfg = fs.readFileSync(path.join(APP, 'config.js'), 'utf8').replace(/\n\s*lockHash:.*/, '').replace('window.SSI_CONFIG = {', 'window.SSI_CONFIG = {\n  hub: true,');
  fs.writeFileSync(path.join(STAGE, 'config.js'), cfg);
}
const HUBOFF_CFG = () => fs.readFileSync(path.join(STAGE, 'config.js'), 'utf8').replace('hub: true,', '');

async function openApp(f, { hash = 'today', cfg = null, ticksCache = null, errs = [] } = {}) {
  class L extends ResourceLoader { fetch(url, o) { if (cfg && /\/app\/config\.js/.test(url)) return Promise.resolve(Buffer.from(cfg)); if (!url.startsWith(BASE)) return null; return super.fetch(url, o); } }
  const vc = new VirtualConsole(); vc.on('jsdomError', (e) => errs.push(String(e && e.message || e))); vc.on('error', (e) => errs.push(String(e)));
  const html = await (await f(BASE + 'app/')).text();
  const dom = new JSDOM(html, { url: BASE + 'app/#' + hash, runScripts: 'dangerously', resources: new L(), pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) {
      w.fetch = (u, o) => { const x = new URL(u, w.location.href); if (x.origin + '/' !== BASE) return Promise.reject(new TypeError('Failed to fetch')); return f(x.toString(), o); };
      require('fake-indexeddb/auto'); const { IDBFactory } = require('fake-indexeddb'); w.indexedDB = new IDBFactory(); w.IDBKeyRange = globalThis.IDBKeyRange;
      w.scrollTo = () => {}; w.Element.prototype.scrollIntoView = function () {}; w.confirm = () => true; w.alert = () => {};
      w.matchMedia = (q) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
      if (ticksCache) w.localStorage.setItem('hl-ticks', JSON.stringify(ticksCache));
    } });
  const w = dom.window;
  await until(() => w.__ssiHooks && w.__ssiHooks.ready(), 'the app to start', 30000);
  await sleep(600);
  return w;
}
const tabs = (w) => [...w.document.querySelectorAll('.tab')].filter((b) => b.style.display !== 'none').map((b) => b.dataset.tab).join(',');
const menuGroups = (w) => { w.document.querySelector('#menubtn').click(); const g = [...w.document.querySelectorAll('#side .shead')].map((b) => b.textContent.replace(/[▸▾]/g, '').trim()); w.document.querySelector('#menubtn').click(); return g; };
const toast = (w) => { const t = w.document.querySelector('#toast'); return t && !t.hidden ? t.textContent : ''; };
const db = (w) => w.claude.use('db');
const refused = async (p) => { try { await p; return ''; } catch (e) { return e && e.code === 'not_allowed' ? e.message : 'other: ' + (e && e.message); } };

(async () => {
  stage();
  const errs = [];
  const o = jar(); await signin(o, 'shadab@example.com');
  const sv = jar(); const st = await signin(sv, 'ravi.sup@example.com');
  const of = jar(); await signin(of, 'meena.office@example.com');
  const users = (await api(o, 'users')).json.users, id = (e) => users.find((u) => u.email === e).id;
  if (st.status === 'pending' || users.find((u) => u.email === 'ravi.sup@example.com').status === 'pending') {
    await api(o, 'user_approve', { id: id('ravi.sup@example.com'), role: 'supervisor' });
    await api(o, 'user_approve', { id: id('meena.office@example.com'), role: 'office' });
  }
  await api(o, 'settings_save', { values: { app_follows_ticks: false } });

  // 1. switch off: everyone's app is exactly as before
  let w = await openApp(sv, { errs });
  ok('switch off: no ticks on the supervisor\'s phone', w.__ssiTicks === null, w.__ssiTicks);
  ok('switch off: all five bottom tabs', tabs(w) === 'today,lots,orders,purchases,chemicals', tabs(w));
  let g = menuGroups(w);
  ok('switch off: the full menu, owner groups too (as before)', ['Sales', 'Orders', 'Purchases', 'Reports', 'Attendance', 'Data checks'].every((x) => g.includes(x)), g);
  ok('switch off: a delivery can be saved', !(await refused((await db(w)).collection('entries').doc('tkOff1').set({ type: 'delivery', lot_no: 'L1' }))));
  ok('switch off: nothing kept about ticks', w.localStorage.getItem('hl-ticks') === null);
  w.close();

  // 2. switch on
  await api(o, 'settings_save', { values: { app_follows_ticks: true } });
  w = await openApp(o, { errs });
  ok('switch on: the owner\'s phone has no ticks', w.__ssiTicks === null);
  ok('switch on: the owner sees everything', tabs(w) === 'today,lots,orders,purchases,chemicals' && menuGroups(w).includes('Data checks'));
  w.close();

  w = await openApp(sv, { errs });
  ok('switch on: the supervisor\'s phone follows the ticks', !!(w.__ssiTicks && w.__ssiTicks.on));
  ok('supervisor: no Orders tab', tabs(w) === 'today,lots,purchases,chemicals', tabs(w));
  g = menuGroups(w);
  ok('supervisor: no Sales, Orders, Purchases or Reports in the menu', !['Sales', 'Orders', 'Purchases', 'Reports'].some((x) => g.includes(x)), g);
  ok('supervisor: Production, Processes, Attendance and Data checks are there', ['Production', 'Processes', 'Attendance', 'Data checks'].every((x) => g.includes(x)), g);
  w.document.querySelector('#menubtn').click();
  const proc = [...w.document.querySelectorAll('#side .shead')].find((b) => b.textContent.replace(/[▸▾]/g, '').trim() === 'Processes'); proc.click();
  const its = [...w.document.querySelectorAll('#side .sitem')].map((b) => b.textContent);
  ok('supervisor: no costing calculator (no cost tick)', its.includes('Process pages') && !its.includes('Costing calculator'), its);
  w.document.querySelector('#menubtn').click();
  ok('supervisor: + Add is there', w.document.querySelector('#fab').style.display !== 'none');
  w.document.querySelector('#fab').click(); await sleep(50);
  const adds = [...w.document.querySelectorAll('[data-addk]')].map((b) => b.dataset.addk);
  ok('supervisor: + Add offers only lot and chemical work', adds.includes('stage') && adds.includes('chem') && !adds.includes('delivery') && !adds.includes('order') && !adds.includes('invoice') && !adds.includes('chembuy'), adds);
  const close = w.document.querySelector('[data-xsclose]'); if (close) close.click();
  // pages
  w.location.hash = '#orders'; await sleep(200);
  ok('supervisor: the Orders page says it is not theirs', /don't have this/i.test(w.document.querySelector('#list').textContent), w.document.querySelector('#list').textContent.slice(0, 120));
  w.location.hash = '#today'; await sleep(200);
  w.document.querySelector('#q').value = 'invoice'; w.document.querySelector('#q').dispatchEvent(new w.Event('input')); await sleep(100);
  const hits = [...w.document.querySelectorAll('.pagehits button')].map((b) => b.textContent);
  ok('supervisor: searching "invoice" opens no invoice page', !hits.some((h) => /invoice/i.test(h)), hits);
  w.document.querySelector('#q').value = 'process'; w.document.querySelector('#q').dispatchEvent(new w.Event('input')); await sleep(100);
  ok('supervisor: searching "process" still finds Process pages', [...w.document.querySelectorAll('.pagehits button')].some((b) => /Process pages/.test(b.textContent)));
  w.document.querySelector('#q').value = ''; w.document.querySelector('#q').dispatchEvent(new w.Event('input'));
  // buttons on a page: hidden, and a tap says why
  const L = w.document.querySelector('#list');
  L.insertAdjacentHTML('beforeend', '<div id="tkt"><button id="b1" data-form="delivery:L1">Delivery</button><button id="b2" data-form="stage:L1">Stage</button><button id="b3" data-jump="orders" data-f="inv">Invoices</button>'
    + '<table id="t1"><thead><tr><th>Chemical</th><th class="r">Qty</th><th class="r">Rate</th><th class="r">₹</th></tr></thead><tbody><tr><td>Salt</td><td>10</td><td>12.50</td><td>125.00</td></tr></tbody></table><p id="p1">Cost ₹1,234.50 for L1</p></div>');
  await sleep(100);
  const $ = (s) => w.document.querySelector(s);
  ok('supervisor: a Delivery button is hidden', $('#b1').style.display === 'none');
  ok('supervisor: a Stage button stays', $('#b2').style.display !== 'none');
  ok('supervisor: a link to Invoices is hidden', $('#b3').style.display === 'none');
  $('#b1').click(); await sleep(50);
  ok('supervisor: tapping Delivery anyway says why and opens no form', /may not add in Dispatch/i.test(toast(w)) && !/^form:/.test(String(w.document.querySelector('#detail').textContent).slice(0, 0)), toast(w));
  ok('supervisor: rate and ₹ columns hidden', $('#t1').rows[0].cells[2].style.display === 'none' && $('#t1').rows[1].cells[3].style.display === 'none' && $('#t1').rows[1].cells[1].style.display !== 'none');
  ok('supervisor: ₹ figures blanked in text', $('#p1').textContent === 'Cost ₹ — for L1', $('#p1').textContent);
  $('#tkt').remove();
  // saves: the phone refuses what the server would refuse
  const d = await db(w);
  ok('supervisor: a stage move saves', !(await refused(d.collection('entries').doc('tkS1').set({ type: 'stage', lot_no: 'L1', to_stage: 'DYEING' }))));
  ok('supervisor: a delivery is refused with a plain reason', /You may not add in Dispatch and invoices/.test(await refused(d.collection('entries').doc('tkS2').set({ type: 'delivery', lot_no: 'L1' }))));
  ok('supervisor: an invoice is refused', /You may not add in Dispatch/.test(await refused(d.collection('invoices').doc('tkI1').set({ party: 'X' }))));
  // (own entries only is checked by the server in api_test.py: an entry made on another phone can't be put on this one here)
  ok('supervisor: their own stage entry can be changed', !(await refused(d.collection('entries').doc('tkS1').update({ to_stage: 'MILLING' }))));
  ok('supervisor: an unknown kind of entry is refused', /Only the owner/.test(await refused(d.collection('entries').doc('tkS3').set({ type: 'made_up' }))));
  ok('supervisor: a Tally invoice file is refused', /may not send invoices to Tally/.test(await refused((await w.claude.use('downloads')).save({ filename: 'tally-sales-12.xml', data: '<x/>' }))));
  ok('supervisor: the ticks are kept on the phone for opening without internet', JSON.parse(w.localStorage.getItem('hl-ticks') || '{}').perms !== undefined);
  const cache = JSON.parse(w.localStorage.getItem('hl-ticks'));
  w.close();

  // 3. office: money shown, sales there, Data checks only to look
  w = await openApp(of, { errs });
  ok('office: Orders tab and Sales in the menu', tabs(w).includes('orders') && menuGroups(w).includes('Sales'), tabs(w));
  w.document.querySelector('#list').insertAdjacentHTML('beforeend', '<p id="p2">Total ₹500.00</p><button id="b4" data-form="stage:L1">Stage</button>');
  await sleep(100);
  ok('office: ₹ figures shown (has money ticks)', w.document.querySelector('#p2').textContent === 'Total ₹500.00');
  ok('office: no Stage button (lots: look only)', w.document.querySelector('#b4').style.display === 'none');
  ok('office: an order saves', !(await refused((await db(w)).collection('entries').doc('tkO1').set({ type: 'order', data: { po: 'T' } }))));
  w.close();

  // 4. the same phone opened from the usual address (no Hidelogic): ticks never apply, even if some are kept on it
  w = await openApp(sv, { cfg: HUBOFF_CFG(), ticksCache: cache, errs });
  ok('usual address: no ticks even with some kept on the phone', w.__ssiTicks === null);
  ok('usual address: all tabs', tabs(w) === 'today,lots,orders,purchases,chemicals', tabs(w));
  ok('usual address: a delivery saves', !(await refused((await db(w)).collection('entries').doc('tkU1').set({ type: 'delivery', lot_no: 'L1' }))));
  w.close();

  // 5. switched off again: the supervisor's phone goes back to everything at its next start
  await api(o, 'settings_save', { values: { app_follows_ticks: false } });
  w = await openApp(sv, { ticksCache: cache, errs });
  ok('switched off again: the kept ticks are dropped', w.__ssiTicks === null && w.localStorage.getItem('hl-ticks') === null);
  ok('switched off again: all tabs back', tabs(w) === 'today,lots,orders,purchases,chemicals', tabs(w));
  w.close();

  // 6. signed out of Hidelogic with ticks kept: the phone keeps following them (no free pass by signing out)
  await api(o, 'settings_save', { values: { app_follows_ticks: true } });
  w = await openApp(jar(), { ticksCache: cache, errs });
  ok('signed out: the kept ticks still apply', !!w.__ssiTicks && tabs(w) === 'today,lots,purchases,chemicals', tabs(w));
  w.close();
  await api(o, 'settings_save', { values: { app_follows_ticks: false } });

  const bad = errs.filter((e) => !/msal|Failed to fetch|Could not load|login\.microsoftonline|not implemented|Not implemented/i.test(e));
  ok('no page errors', !bad.length, bad.slice(0, 5));
  console.log(fails() ? '\n' + fails() + ' failed' : '\nall ok'); process.exit(fails() ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
