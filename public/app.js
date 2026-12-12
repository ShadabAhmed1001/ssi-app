// Hidelogic web app, piece 3 (10-Dec-2026): sign-in, waiting screen, the owner's people and their ticks, settings, seller pages.
// Everything shown is built with textContent (never innerHTML from data). The server checks every permission again.
'use strict';
const API = 'api/?a=';
let ME = null, CAT = null;

// ---------- small helpers
function h(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'class') e.className = v;
    else if (v === true) e.setAttribute(k, '');
    else e.setAttribute(k, v);
  }
  for (const k of kids.flat(9)) if (k !== null && k !== undefined && k !== false) e.append(k instanceof Node ? k : document.createTextNode(String(k)));
  return e;
}
const $ = (s) => document.querySelector(s);
function toast(msg, bad) { const t = $('#toast'); t.textContent = msg; t.className = 'show' + (bad ? ' bad' : ''); clearTimeout(t._t); t._t = setTimeout(() => (t.className = ''), bad ? 6000 : 2500); }
async function get(a) { const r = await fetch(API + a, { credentials: 'same-origin' }); return jfail(r); }
async function post(a, body) {
  const r = await fetch(API + a, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-HL': '1' }, body: JSON.stringify(body || {}) });
  return jfail(r);
}
async function jfail(r) {
  let j = null; try { j = await r.json(); } catch (e) { /* not JSON */ }
  if (!r.ok) { const m = (j && j.error) || ('The server said ' + r.status); const e = new Error(m); e.status = r.status; throw e; }
  return j;
}
function busy(btn, fn) { return async (ev) => { ev && ev.preventDefault(); if (btn.disabled) return; btn.disabled = true; try { await fn(); } catch (e) { toast(e.message, true); } finally { btn.disabled = false; } }; }
function when(s) { if (!s) return '—'; const d = new Date(s.replace(' ', 'T')); return isNaN(d) ? s : d.toLocaleString('en-IN', { day: '2-digit', month: 'short', year: '2-digit', hour: '2-digit', minute: '2-digit' }); }
function view(...kids) { const m = $('#main'); m.replaceChildren(...kids.flat(9).filter((k) => k !== null && k !== undefined && k !== false)); window.scrollTo(0, 0); }
function brand(b) {
  document.documentElement.style.setProperty('--c', b.brand_color || '#0F4C5C');
  document.documentElement.style.setProperty('--a', b.brand_accent || '#C8843B');
  document.title = b.brand_name || 'Hidelogic'; $('#bar-name').textContent = b.brand_name || 'Hidelogic';
}

// ---------- start
addEventListener('DOMContentLoaded', start);
addEventListener('hashchange', () => (/[#&](id_token|error)=/.test(location.hash) ? start() : route()));
let started = false;
async function start() {
  if (!started) { started = true; $('#signout').addEventListener('click', async () => { try { await post('signout'); } catch (e) { /* signed out anyway */ } location.hash = ''; location.reload(); }); }
  // coming back from Microsoft or Google: the token is in the address after #, once
  const frag = new URLSearchParams(location.hash.slice(1));
  if (frag.has('id_token') || frag.has('error')) { history.replaceState(null, '', location.pathname + location.search); await msReturn(frag); }
  await load();
}
async function load() {
  try { ME = await get('me'); } catch (e) { view(h('p', { class: 'center pad' }, 'Could not reach the server. Check the internet and try again.')); return; }
  brand(ME.brand || {});
  if (!ME.user && ME.setup_needed) return setupPage();
  if (!ME.user) return signinPage();
  if (ME.user.status !== 'active' || !ME.perms) return waitPage();
  $('#bar').hidden = false; $('#who').textContent = (ME.user.name || ME.user.email) + ' · ' + ME.factory.name;
  const nav = [['home', 'Home']];
  if (ME.perms.sections.users) nav.push(['people', 'People']);
  if (ME.perms.sections.settings) nav.push(['settings', 'Settings']);
  if (ME.user.owner) nav.push(['changes', 'Changes']);
  if (ME.user.super) nav.push(['seller', 'Factories']);
  $('#nav').replaceChildren(...nav.map(([k, l]) => h('a', { href: '#/' + k, 'data-k': k }, l)));
  route();
}
function route() {
  if (!ME || !ME.perms) return;
  const [, page, id] = location.hash.split('/');
  document.querySelectorAll('#nav a').forEach((a) => a.classList.toggle('on', a.dataset.k === (page === 'person' ? 'people' : page === 'record' ? 'changes' : page || 'home')));
  const pages = { people: peoplePage, person: () => personPage(+id), settings: settingsPage, seller: sellerPage, changes: changesPage,
    record: () => recordPage(decodeURIComponent(id || ''), decodeURIComponent(location.hash.split('/')[3] || '')) };
  (pages[page] || homePage)().catch((e) => view(h('div', { class: 'card' }, h('p', {}, e.message))));
}

// ---------- sign-in
const qs = new URLSearchParams(location.search);
function factoryGuess() { return qs.get('f') || (ME && ME.only_factory) || localStorage.getItem('hl_factory') || ''; }
function signinPage() {
  const b = ME.brand || {};
  const fac = h('input', { id: 'fac', value: factoryGuess(), placeholder: 'e.g. ssi', autocomplete: 'organization', autocapitalize: 'none' });
  const needFac = !(ME && ME.only_factory) && !qs.get('f');
  const msBtn = h('button', { class: 'ms' }, h('i', {}, h('b', { style: 'background:#f25022' }), h('b', { style: 'background:#7fba00' }), h('b', { style: 'background:#00a4ef' }), h('b', { style: 'background:#ffb900' })), 'Sign in with Microsoft');
  msBtn.addEventListener('click', busy(msBtn, () => msStart(fac.value.trim().toLowerCase())));
  const gBtn = h('button', { class: 'g' }, h('img', { src: 'google.svg', alt: '' }), 'Sign in with Google');
  gBtn.addEventListener('click', busy(gBtn, () => gStart(fac.value.trim().toLowerCase())));
  const kids = [
    h('img', { class: 'logo', src: 'logo.svg', alt: '' }),
    h('h1', {}, b.brand_name || 'Hidelogic'), h('p', { class: 'tag' }, b.brand_tagline || ''),
    h('div', { class: 'card' },
      needFac ? h('label', { class: 'f' }, h('span', {}, 'Factory'), fac) : null,
      msBtn,
      gBtn,
      h('p', { class: 'small muted' }, 'Use your own Google account (Gmail) or Microsoft account (Outlook, Hotmail or work). The first time, the owner has to let you in.')),
  ];
  if (ME.setup_needed) kids.push(h('p', { class: 'small muted' }, 'This server is not set up yet. Run the setup first.'));
  if (ME.dev) kids.push(devBox(fac));
  view(h('div', { class: 'signin' }, kids));
  $('#bar').hidden = true;
}
async function msStart(factory) {
  if (!/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/.test(factory)) throw new Error('Type your factory\'s short name');
  const n = await post('nonce');
  if (!n.microsoft) throw new Error('Microsoft sign-in is not set up on this server yet');
  const state = crypto.getRandomValues(new Uint32Array(4)).join('-');
  sessionStorage.setItem('hl_state', state); sessionStorage.setItem('hl_fac', factory); sessionStorage.setItem('hl_prov', 'ms');
  const p = new URLSearchParams({ client_id: n.microsoft, response_type: 'id_token', response_mode: 'fragment', scope: 'openid profile email',
    redirect_uri: location.origin + location.pathname, nonce: n.nonce, state, prompt: 'select_account' });
  location.assign('https://login.microsoftonline.com/common/oauth2/v2.0/authorize?' + p);
}
// Google (12-Dec-2026): the same steps as Microsoft; Google sends the id_token back in the address, and the server checks it
async function gStart(factory) {
  if (!/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/.test(factory)) throw new Error('Type your factory\'s short name');
  const n = await post('nonce');
  if (!n.google) throw new Error('Google sign-in is not set up on this server yet');
  const state = crypto.getRandomValues(new Uint32Array(4)).join('-');
  sessionStorage.setItem('hl_state', state); sessionStorage.setItem('hl_fac', factory); sessionStorage.setItem('hl_prov', 'g');
  const p = new URLSearchParams({ client_id: n.google, response_type: 'id_token', scope: 'openid email profile',
    redirect_uri: location.origin + location.pathname.replace(/index\.html$/, ''), nonce: n.nonce, state, prompt: 'select_account' });
  location.assign('https://accounts.google.com/o/oauth2/v2/auth?' + p);
}
async function msReturn(frag) {
  const want = sessionStorage.getItem('hl_state'); const fac = sessionStorage.getItem('hl_fac');
  const g = sessionStorage.getItem('hl_prov') === 'g'; const who = g ? 'Google' : 'Microsoft';
  sessionStorage.removeItem('hl_state'); sessionStorage.removeItem('hl_prov');
  if (frag.has('error')) { toast(frag.get('error_description') ? who + ': ' + frag.get('error_description').split('\n')[0] : 'Sign-in was cancelled', true); return; }
  if (!want || frag.get('state') !== want) { toast('That sign-in was not started here. Try again.', true); return; }
  try { await post(g ? 'signin_g' : 'signin_ms', { id_token: frag.get('id_token'), factory: fac }); localStorage.setItem('hl_factory', fac); }
  catch (e) { toast(e.message, true); }
}
// first visit to a fresh server: the setup code from the server's config makes the first factory and its owner (who is also the seller)
function setupPage() {
  $('#bar').hidden = true;
  const f = { code: h('input', { autocomplete: 'off' }), factory_name: h('input', { placeholder: 'e.g. S. S. International' }), slug: h('input', { placeholder: 'e.g. ssi', autocapitalize: 'none' }),
    owner_email: h('input', { type: 'email', placeholder: 'your Google or Microsoft account email' }), owner_name: h('input') };
  const lab = (t, e, n) => h('label', { class: 'f' }, h('span', {}, t), e, n ? h('span', { class: 'small muted' }, n) : null);
  const go = h('button', {}, 'Set up');
  go.addEventListener('click', busy(go, async () => {
    const b = {}; for (const [k, e] of Object.entries(f)) b[k] = e.value.trim(); b.slug = b.slug.toLowerCase();
    await post('setup', b); localStorage.setItem('hl_factory', b.slug); toast('Set up. Now sign in with ' + b.owner_email); await load();
  }));
  view(h('div', { class: 'signin' }, h('img', { class: 'logo', src: 'logo.svg', alt: '' }), h('h1', {}, 'Set up ' + ((ME.brand || {}).brand_name || 'Hidelogic')),
    h('p', { class: 'tag' }, 'One time only, on a new server.'),
    h('div', { class: 'card' }, lab('Setup code', f.code, 'From the server\'s setup file'), lab('Factory name', f.factory_name), lab('Short name', f.slug, 'Small letters, numbers or -; used in links'),
      lab('Owner\'s email', f.owner_email, 'The owner signs in with this Google or Microsoft account'), lab('Owner\'s name', f.owner_name), go)));
}
function devBox(fac) {   // test servers only (the server refuses dev_signin unless its config says dev)
  const em = h('input', { placeholder: 'email' }); const btn = h('button', { class: 'sec' }, 'Test sign-in');
  btn.addEventListener('click', busy(btn, async () => { await post('dev_signin', { email: em.value, name: em.value.split('@')[0], factory: fac.value.trim().toLowerCase() }); await load(); }));
  return h('div', { class: 'card' }, h('p', { class: 'small muted' }, 'Test server only'), em, h('p'), btn);
}
function waitPage() {
  $('#bar').hidden = true;
  const st = ME.user.status;
  const msg = st === 'pending' ? ['Waiting for the owner', 'You have asked to use ' + ME.factory.name + '. The owner will let you in and choose what you can see. Open this page again after that.']
    : st === 'blocked' ? ['Your access is switched off', 'Ask the owner of ' + ME.factory.name + ' if you think this is a mistake.']
    : [ME.factory.name + ' is switched off', 'Ask the owner.'];
  const out = h('button', { class: 'sec' }, 'Sign out'); out.addEventListener('click', () => $('#signout').click());
  const again = h('button', {}, 'Check again'); again.addEventListener('click', busy(again, load));
  view(h('div', { class: 'signin' }, h('img', { class: 'logo', src: 'logo.svg', alt: '' }), h('h1', {}, msg[0]), h('p', { class: 'tag' }, msg[1]),
    h('p', { class: 'small muted' }, 'Signed in as ' + ME.user.email), h('div', { class: 'row', style: 'justify-content:center' }, again, out)));
}

// ---------- home (the production screens move here in a later piece)
async function homePage() {
  const cards = [h('h1', {}, ME.settings.company_name || ME.factory.name), h('p', { class: 'muted' }, (ME.brand.brand_tagline || ''))];
  if (ME.perms.sections.users) {
    const u = (await get('users')).users; const w = u.filter((x) => x.status === 'pending');
    cards.push(h('div', { class: 'card' }, h('h2', { style: 'margin-top:0' }, 'People'),
      w.length ? h('p', {}, h('span', { class: 'pill wait' }, w.length + ' waiting'), ' ', h('a', { href: '#/people' }, 'Let them in or say no'))
        : h('p', { class: 'muted' }, 'Nobody is waiting. ', h('a', { href: '#/people' }, 'See everyone')),
      h('p', { class: 'small muted' }, u.filter((x) => x.status === 'active').length + ' people can use the app')));
  }
  if (ME.user.owner) { try { const b = await get('backup_status'); if (b.connected && b.warn) cards.push(h('div', { class: 'card' }, h('h2', { style: 'margin-top:0' }, 'Backups'), h('p', {}, h('span', { class: 'pill warn' }, 'Needs attention'), ' ', b.warn, ' ', h('a', { href: '#/settings' }, 'Open Settings')))); } catch (e) { /* older server */ } }
  cards.push(h('div', { class: 'card' }, h('h2', { style: 'margin-top:0' }, 'Production app'),
    h('p', { class: 'muted' }, ME.settings.records_on_server ? 'The SSI Production app, opened from this server. Its records are kept here: every change is saved on this server, and phones without internet send theirs when it comes back.'
      : 'The SSI Production app, opened from this server. For now it still works with OneDrive as before; on the owner\'s phone it also copies every record here.'),
    h('a', { class: 'btn', href: 'app/' }, 'Open the production app')));
  view(cards);
}

// ---------- people: the waiting list, everyone, and what each person may do
// (12-Dec-2026) plain choices first: Office, Supervisor, Store, Look only, each with one line saying what it means.
// The full tick grid is still there, folded under "More", for an owner who wants to choose each tick.
async function catalog() { return CAT || (CAT = await get('access_catalog')); }
const ACT_ORDER = ['view', 'add', 'edit', 'delete'];
// the same shape the server keeps (perms_clean), so a person's ticks can be compared with a choice
function permsKey(p, secOn) {
  const s = {};
  for (const [k, acts] of Object.entries((p && p.sections) || {})) {
    if (secOn && !secOn.includes(k)) continue;
    const a = ACT_ORDER.filter((x) => (acts || []).includes(x)); if (a.length && !a.includes('view')) a.unshift('view');
    if (a.length) s[k] = a;
  }
  const keys = Object.keys(s).sort();
  return JSON.stringify([keys.map((k) => [k, s[k]]), [...((p && p.money) || [])].sort(), [...((p && p.tally) || [])].sort(), !!(p && p.own_only)]);
}
function choiceOf(p, cat) {
  const secOn = ME.sections_on || Object.keys(cat.sections); const mine = permsKey(p, secOn);
  for (const [k, t] of Object.entries(cat.templates)) if (permsKey(t, secOn) === mine) return k;
  return null;
}
const tName = (cat, k) => { const t = cat.templates[k]; return t ? (t.short || t.label) : ''; };
// four big buttons; one can be chosen. onPick(key) is called on a tap.
function choices(cat, current, onPick, disabled) {
  const box = h('div', { class: 'choices', role: 'radiogroup', 'aria-label': 'What can they do?' });
  const paint = (k) => box.querySelectorAll('.choice').forEach((b) => { const on = b.dataset.k === k; b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); });
  for (const [k, t] of Object.entries(cat.templates)) {
    const b = h('button', { class: 'choice', type: 'button', role: 'radio', 'aria-checked': 'false', 'data-k': k, disabled: !!disabled },
      h('span', { class: 'dot', 'aria-hidden': 'true' }), h('span', { class: 'ct' }, h('b', {}, t.short || t.label), h('span', {}, t.desc || '')));
    b.addEventListener('click', () => { paint(k); onPick(k); });
    box.append(b);
  }
  paint(current);
  box.paint = paint;
  return box;
}
async function peoplePage() {
  const [{ users }, cat] = await Promise.all([get('users'), catalog()]);
  const owner = ME.user.owner; const canEdit = ME.perms.owner || (ME.perms.sections.users || []).includes('edit');
  const wait = users.filter((u) => u.status === 'pending'), rest = users.filter((u) => u.status !== 'pending');
  const waitCards = wait.map((u) => {
    let pick = null;
    const yes = h('button', { class: 'big', disabled: true }, 'Let in'); const no = h('button', { class: 'sec big' }, 'Say no');
    const ch = choices(cat, null, (k) => { pick = k; yes.disabled = false; yes.textContent = 'Let in as ' + tName(cat, k); }, !canEdit);
    yes.addEventListener('click', busy(yes, async () => {
      if (!pick) throw new Error('First choose what they will do');
      const r = await post('user_approve', { id: u.id, role: pick }); toast((u.name || u.email) + ' can now use the app as ' + tName(cat, pick)); location.hash = '#/person/' + r.user.id;
    }));
    no.addEventListener('click', busy(no, async () => {
      if (!confirm('Say no to ' + (u.name || u.email) + '? They will not be able to use the app. You can switch them on later.')) return;
      await post('user_block', { id: u.id, on: false }); toast('Said no to ' + (u.name || u.email)); peoplePage();
    }));
    return h('div', { class: 'card' },
      h('strong', { class: 'pname' }, u.name || u.email), h('div', { class: 'small muted' }, u.email, ' · asked ', when(u.asked_at)),
      u.email_ok ? null : h('p', { class: 'small' }, h('span', { class: 'pill warn' }, 'Email not confirmed by Google or Microsoft'), ' Make sure you know this person.'),
      canEdit ? [h('p', { class: 'q' }, 'What will they do?'), ch, h('div', { class: 'row btns' }, yes, owner ? no : null)] : h('p', { class: 'muted small' }, 'Only the owner can let people in.'));
  });
  const list = rest.map((u) => {
    const k = u.owner ? null : choiceOf(u.perms, cat);
    return h(u.owner ? 'div' : 'a', { class: 'card prow', href: u.owner ? null : '#/person/' + u.id, 'aria-label': u.owner ? null : (u.name || u.email) + ', see what they can do' },
      h('div', { class: 'grow' }, h('strong', {}, u.name || u.email), ' ',
        u.owner ? h('span', { class: 'pill' }, 'Owner') : h('span', { class: 'pill' }, k ? tName(cat, k) : 'Own choice'),
        u.status === 'blocked' ? [' ', h('span', { class: 'pill off' }, 'Switched off')] : null,
        h('div', { class: 'small muted' }, u.email, ' · last used ', when(u.last_seen))),
      u.owner ? null : h('span', { class: 'go', 'aria-hidden': 'true' }, '›'));
  });
  const follow = ME.settings && ME.settings.app_follows_ticks;
  view(h('h1', {}, 'People'), h('p', { class: 'muted' }, 'New people sign in with their own Google or Microsoft account and wait here until you let them in.'),
    h('h2', {}, 'Waiting (' + wait.length + ')'), waitCards.length ? waitCards : h('p', { class: 'muted' }, 'Nobody is waiting.'),
    h('h2', {}, 'Everyone'), list,
    owner ? h('p', { class: 'small muted' }, follow ? 'The production app hides what each person is not given.' : 'For now the production app shows everything to everyone. The server already keeps each person to their choice. To make the app hide what they are not given, switch it on in Settings (People).') : null);
}
async function personPage(id) {
  const [{ users }, cat] = await Promise.all([get('users'), catalog()]);
  const u = users.find((x) => x.id === id); if (!u) throw new Error('No such person');
  if (u.owner) throw new Error((u.name || u.email) + ' is the owner and can use everything.');
  const owner = ME.user.owner, p = u.perms;
  const on = new Set(); for (const [s, acts] of Object.entries(p.sections)) for (const a of acts) on.add(s + ':' + a);
  const box = (key, checked, label) => h('input', { type: 'checkbox', 'data-k': key, checked: checked, disabled: !owner, 'aria-label': label });
  const secOn = ME.sections_on || Object.keys(cat.sections);
  const rows = Object.entries(cat.sections).filter(([s]) => secOn.includes(s)).map(([s, l]) => h('tr', {}, h('td', {}, l), cat.actions.map((a) => h('td', {}, box(s + ':' + a, on.has(s + ':' + a), l + ' ' + a)))));
  const tbl = h('table', { class: 'ticks' }, h('thead', {}, h('tr', {}, h('th', {}, 'Section'), cat.actions.map((a) => h('th', {}, { view: 'See', add: 'Add', edit: 'Change', delete: 'Delete' }[a] || a)))), h('tbody', {}, rows));
  const money = h('div', { class: 'checks grid2' }, Object.entries(cat.money).map(([k, l]) => h('label', {}, box('m:' + k, p.money.includes(k), l), l)));
  const tally = h('div', { class: 'checks grid2' }, Object.entries(cat.tally).map(([k, l]) => h('label', {}, box('t:' + k, p.tally.includes(k), l), l)));
  const own = h('label', {}, box('own', p.own_only, 'Own entries only'), 'Can change only the entries they made (others\' entries: look only)');
  const more = h('details', { class: 'more' }, h('summary', {}, 'More: choose each tick yourself'),
    h('h2', {}, 'What they can use'), h('div', { class: 'scroll' }, tbl),
    h('h2', {}, 'Money they can see'), h('p', { class: 'small muted' }, 'Untick these to hide rates, amounts and profit from this person everywhere in the app.'), money,
    h('h2', {}, 'Tally'), tally,
    h('h2', {}, 'Their own entries'), h('div', { class: 'checks' }, own));
  const scope = () => more.querySelectorAll('input[type=checkbox][data-k]');
  const collect = () => {
    const o = { sections: {}, money: [], tally: [], own_only: false };
    scope().forEach((b) => {
      if (!b.checked) return; const k = b.dataset.k;
      if (k === 'own') o.own_only = true; else if (k.startsWith('m:')) o.money.push(k.slice(2)); else if (k.startsWith('t:')) o.tally.push(k.slice(2));
      else { const [s, a] = k.split(':'); (o.sections[s] = o.sections[s] || []).push(a); }
    });
    return o;
  };
  const fill = (t) => {
    scope().forEach((b) => (b.checked = false));
    const q = (k) => more.querySelector(`[data-k="${k}"]`);
    for (const [s, acts] of Object.entries(t.sections)) for (const a of acts) { const b = q(s + ':' + a); if (b) b.checked = true; if (a !== 'view' && q(s + ':view')) q(s + ':view').checked = true; }
    t.money.forEach((k) => { if (q('m:' + k)) q('m:' + k).checked = true; });
    t.tally.forEach((k) => { if (q('t:' + k)) q('t:' + k).checked = true; });
    q('own').checked = !!t.own_only;
  };
  const savedKey = permsKey(p, secOn);
  const now = h('p', { class: 'now' });
  const save = h('button', { class: 'big' }, 'Save'); const unsaved = h('span', { class: 'small unsaved', hidden: true }, 'Not saved yet');
  const sync = () => {   // after any change: which plain choice it matches, and whether it differs from what is saved
    const cur = collect(), k = choiceOf(cur, cat);
    ch.paint(k); now.textContent = k ? 'Now: ' + tName(cat, k) + '. ' + cat.templates[k].desc : 'Now: own choice (see the ticks under More).';
    const dirty = permsKey(cur, secOn) !== savedKey; unsaved.hidden = !dirty; save.textContent = dirty ? 'Save changes' : 'Save';
  };
  const ch = choices(cat, choiceOf(p, cat), (k) => { fill(cat.templates[k]); sync(); }, !owner);
  // ticking add/change/delete ticks "see" too; unticking "see" clears the row (the server does the same)
  tbl.addEventListener('change', (e) => {
    const [s, a] = e.target.dataset.k.split(':'); const q = (x) => tbl.querySelector(`[data-k="${s}:${x}"]`);
    if (a !== 'view' && e.target.checked) q('view').checked = true;
    if (a === 'view' && !e.target.checked) cat.actions.forEach((x) => (q(x).checked = false));
  });
  more.addEventListener('change', sync);
  save.addEventListener('click', busy(save, async () => {
    const cur = collect(), k = choiceOf(cur, cat);
    await post('user_update', { id: u.id, perms: cur, role: k || 'custom' });
    toast('Saved. ' + (u.name || u.email) + ' gets this the next time the app opens.'); personPage(id);
  }));
  const blocked = u.status === 'blocked';
  const sw = h('button', { class: blocked ? 'sec' : 'warn' }, blocked ? 'Switch back on' : 'Switch off now');
  sw.addEventListener('click', busy(sw, async () => {
    if (!blocked && !confirm('Switch off ' + (u.name || u.email) + ' now? They are signed out at once. Nothing they entered is lost.')) return;
    await post('user_block', { id: u.id, on: blocked }); toast(blocked ? 'Switched back on' : 'Switched off. They are signed out everywhere.'); personPage(id);
  }));
  view(h('p', {}, h('a', { href: '#/people', class: 'back' }, '‹ People')),
    h('h1', {}, u.name || u.email), h('div', { class: 'muted small' }, u.email, ' · ', blocked ? 'switched off' : 'can use the app', ' · let in ', when(u.approved_at), ' · last used ', when(u.last_seen)),
    blocked ? h('p', {}, h('span', { class: 'pill off' }, 'Switched off'), ' They cannot sign in until you switch them back on.') : null,
    owner ? null : h('p', { class: 'muted' }, 'Only the owner can change what people can do.'),
    h('div', { class: 'card' }, h('p', { class: 'q', style: 'margin-top:0' }, 'What can they do?'), ch, now), more,
    owner ? h('div', { class: 'save-bar' }, save, unsaved, h('span', { class: 'grow' }), sw) : null);
  sync();
}

// ---------- settings (every setting comes from the server's catalogue, so new ones appear here by themselves)
async function settingsPage() {
  const [{ values, catalog: c }, cat] = await Promise.all([get('settings'), catalog()]);
  const canEdit = ME.perms.owner || (ME.perms.sections.settings || []).includes('edit');
  const groups = {}; for (const [k, d] of Object.entries(c)) (groups[d.group] = groups[d.group] || []).push([k, d]);
  const inputs = {};
  const field = (k, d) => {
    const v = values[k]; let el;
    if (k === 'sections_off') {
      el = h('div', { class: 'checks grid2' }, Object.entries(cat.sections).map(([s, l]) => h('label', {}, h('input', { type: 'checkbox', value: s, checked: v.includes(s), disabled: !canEdit }), l)));
      inputs[k] = () => [...el.querySelectorAll('input:checked')].map((i) => i.value);
      return h('div', { class: 'f' }, h('span', { class: 'small muted' }, d.label), el);
    }
    if (d.type === 'bool') { el = h('input', { type: 'checkbox', checked: !!v, disabled: !canEdit || ((k === 'app_follows_ticks' || k === 'records_on_server') && !ME.user.owner) }); inputs[k] = () => el.checked; return h('div', { class: 'checks' }, h('label', {}, el, d.label)); }
    if (d.type === 'choice') { el = h('select', { disabled: !canEdit }, d.choices.map((x) => h('option', { value: x, selected: x === v }, x))); inputs[k] = () => el.value; }
    else if (d.type === 'list') { el = h('textarea', { disabled: !canEdit, placeholder: 'One per line' }); el.value = (v || []).join('\n'); inputs[k] = () => el.value.split('\n').map((x) => x.trim()).filter(Boolean); }
    else if (d.type === 'int') { el = h('input', { type: 'number', value: v, disabled: !canEdit }); inputs[k] = () => el.value; }
    else if (d.type === 'time') { el = h('input', { type: 'time', value: v, disabled: !canEdit }); inputs[k] = () => el.value; }
    else { el = h('input', { value: v, disabled: !canEdit }); inputs[k] = () => el.value; }
    return h('label', { class: 'f' }, h('span', {}, d.label), el);
  };
  const save = h('button', {}, 'Save settings');
  save.addEventListener('click', busy(save, async () => {
    const vals = {}; for (const [k, f] of Object.entries(inputs)) { const x = f(); if (JSON.stringify(x) !== JSON.stringify(values[k]) && !(c[k].type === 'int' && +x === values[k])) vals[k] = x; }
    if (!Object.keys(vals).length) return toast('Nothing changed');
    await post('settings_save', { values: vals }); toast('Saved'); settingsPage();
  }));
  if (location.hash.split('/')[2] === 'backup-ok') { history.replaceState(null, '', location.pathname + '#/settings'); toast('Drive connected. The first backup is being made.'); post('backup_now').then(() => settingsPage()).catch(() => {}); }
  view(h('h1', {}, 'Settings'), h('p', { class: 'muted' }, canEdit ? 'Change anything here; the app follows it.' : 'You can look at these. Only people allowed can change them.'),
    ME.user.owner ? await backupCard() : null,
    ME.user.super ? await backupKeysCard() : null,
    Object.entries(groups).map(([g, list]) => h('div', { class: 'card' }, h('h2', { style: 'margin-top:0' }, g), h('div', { class: 'grid2' }, list.map(([k, d]) => field(k, d))))),
    canEdit ? h('div', { class: 'save-bar' }, save) : null);
}

// ---------- backups to the owner's own drive (12-Dec-2026): one button, then every night by itself
async function backupCard() {
  let s; try { s = await get('backup_status'); } catch (e) { return null; }
  const card = h('div', { class: 'card' }, h('h2', { style: 'margin-top:0' }, 'Backups'));
  const connect = (p, name) => { const b = h('button', { class: s.connected ? 'sec' : '' }, (s.connected ? 'Use ' : 'Connect ') + name + (s.connected ? ' instead' : ''));
    b.addEventListener('click', busy(b, async () => { const r = await post('backup_connect', { provider: p }); location.assign(r.url); })); return b; };
  const choices = Object.entries(s.providers || {}).filter(([p]) => !s.connected || p !== s.provider).map(([p, n]) => connect(p, n));
  if (!s.connected) {
    card.append(h('p', {}, 'Keep a copy of all your records in your own Google Drive or OneDrive, made every night by itself. Hidelogic can only see its own backup folder there, nothing else in your drive.'),
      choices.length ? h('div', { class: 'row' }, choices) : h('p', { class: 'small muted' }, 'Backups are not set up on this server yet.'));
    return card;
  }
  const now = h('button', {}, 'Back up now');
  now.addEventListener('click', busy(now, async () => { const r = await post('backup_now'); toast(r.result.ok ? 'Backup made' : r.result.error, !r.result.ok); settingsPage(); }));
  const off = h('button', { class: 'link' }, 'Disconnect');
  off.addEventListener('click', busy(off, async () => { if (!confirm('Stop the nightly backups? The backups already in your drive stay there.')) return; await post('backup_disconnect'); toast('Disconnected'); settingsPage(); }));
  card.append(...[
    h('p', {}, 'Every night a backup goes to your ', h('strong', {}, s.provider_name), s.account ? ' (' + s.account + ')' : '', ', in the folder ', h('strong', {}, s.provider === 'google' ? 'Hidelogic backups' : 'Apps › Hidelogic'), '. The newest ' + s.keep + ' are kept.'),
    h('p', {}, 'Last backup: ', h('strong', {}, s.last_ok ? when(s.last_ok) : 'not yet'), s.last_bytes ? h('span', { class: 'small muted' }, ' · ' + Math.max(1, Math.round(s.last_bytes / 1024)) + ' KB') : null),
    s.warn ? h('p', {}, h('span', { class: 'pill warn' }, 'Needs attention'), ' ', s.warn) : null,
    h('div', { class: 'row' }, now, choices, off)].filter(Boolean));
  return card;
}

// (12-Dec-2026, seller only) the Google and Microsoft keys the backups need, pasted once; the secret is kept on the server and never shown again
async function backupKeysCard() {
  let s; try { s = await get('backup_keys'); } catch (e) { return null; }
  const card = h('div', { class: 'card' }, h('h2', { style: 'margin-top:0' }, 'Backup keys (only you, the seller)'),
    h('p', { class: 'small muted' }, 'Needed once for the whole server, so owners can connect their own drive. Address to give Google and Microsoft: ', h('strong', {}, s.redirect)));
  for (const [n, name] of [['google', 'Google'], ['microsoft', 'Microsoft']]) {
    const k = s[n] || {}, id = h('input', { value: k.client_id || '', placeholder: 'Client ID' }), sec = h('input', { type: 'password', autocomplete: 'off', placeholder: k.secret_set ? 'Saved. Paste a new one to change it' : 'Paste the client secret here' });
    const save = h('button', {}, 'Save ' + name + ' key');
    save.addEventListener('click', busy(save, async () => { await post('backup_keys', { provider: n, client_id: id.value.trim(), client_secret: sec.value.trim() }); sec.value = ''; toast(name + ' key saved'); settingsPage(); }));
    card.append(h('div', { class: 'grid2' }, h('label', { class: 'f' }, h('span', {}, name + ' client ID'), id), h('label', { class: 'f' }, h('span', {}, name + ' client secret ', k.secret_set ? h('span', { class: 'pill ok' }, 'saved') : h('span', { class: 'pill warn' }, 'not yet')), sec)), h('div', { class: 'row' }, save));
  }
  return card;
}

// ---------- changes (12-Dec-2026, owner only): every change to the production app's records is kept, so the owner can bring one back
const KIND = { add: 'Added', edit: 'Changed', delete: 'Deleted', restore: 'Brought back', lost: 'Not kept' };
const recLink = (c, id, label) => h('a', { href: '#/record/' + encodeURIComponent(c) + '/' + encodeURIComponent(id) }, label || id);
async function changesPage(before) {
  const [{ deleted }, { changes, more }] = await Promise.all([get('changes&deleted=1'), get('changes' + (before ? '&before=' + before : ''))]);
  const back = (hist, what) => { const b = h('button', { class: 'sec' }, what); b.addEventListener('click', busy(b, async () => { const r = await post('restore', { hist }); toast(r.same ? 'It is already like that' : 'Done. Phones get it at their next sync.'); changesPage(before); })); return b; };
  const delCard = h('div', { class: 'card' }, h('h2', { style: 'margin-top:0' }, 'Deleted records'),
    deleted.length ? h('p', { class: 'small muted' }, 'Anything deleted from the app can be brought back as it was just before it was deleted.') : h('p', { class: 'muted' }, 'Nothing has been deleted.'),
    deleted.slice(0, 30).map((d) => h('div', { class: 'row hrow' }, h('div', { class: 'grow' }, recLink(d.col, d.id, d.label), h('div', { class: 'small muted' }, 'Deleted ' + when(d.at) + (d.by ? ' by ' + d.by : ''))),
      d.hist ? back(d.hist, 'Bring back') : h('span', { class: 'small muted' }, 'Nothing kept to bring back'))),
    deleted.length > 30 ? h('p', { class: 'small muted' }, (deleted.length - 30) + ' more deleted records are not shown') : null);
  const rows = changes.map((c) => h('div', { class: 'hrow' }, h('div', { class: 'row' },
      h('div', { class: 'grow' }, h('span', { class: 'pill' + (c.kind === 'delete' || c.kind === 'lost' ? ' warn' : '') }, KIND[c.kind] || c.kind), ' ', recLink(c.col, c.id, c.label),
        h('div', { class: 'small muted' }, when(c.at) + (c.by ? ' · ' + c.by : '') + (c.kind === 'lost' ? ' · this change was made on a phone that had an older copy; a newer change was kept instead' : ''))),
      c.lost ? back(c.lost, 'Use this one') : c.undo ? back(c.undo, 'Undo') : null),
    c.diff && c.diff.length ? h('div', { class: 'small diff' }, c.diff.map((x) => h('div', {}, x))) : null));
  const older = more ? h('button', { class: 'sec' }, 'Older changes') : null;
  if (older) older.addEventListener('click', () => changesPage(changes[changes.length - 1].hist));
  view(h('h1', {}, 'Changes'), h('p', { class: 'muted' }, 'Every change made in the production app is kept here. Only you (the owner) see this page.' + (ME.settings.records_on_server ? '' : ' Changes are kept from when the app\'s records are kept on this server.')),
    before ? null : delCard,
    h('div', { class: 'card' }, h('h2', { style: 'margin-top:0' }, before ? 'Older changes' : 'Latest changes'), rows.length ? rows : h('p', { class: 'muted' }, 'No changes yet.'), older));
}
async function recordPage(c, id) {
  const r = await get('history&col=' + encodeURIComponent(c) + '&id=' + encodeURIComponent(id));
  const rows = r.versions.filter((v) => v.kind !== 'lost' || v.data).map((v, i) => {
    const b = i === 0 && !r.now_deleted && v.kind !== 'lost' ? h('span', { class: 'pill' }, 'Now') : h('button', { class: 'sec' }, v.deleted ? 'Delete it again' : 'Bring back this one');
    if (b.tagName === 'BUTTON') b.addEventListener('click', busy(b, async () => { const x = await post('restore', { hist: v.hist }); toast(x.same ? 'It is already like that' : 'Done. Phones get it at their next sync.'); recordPage(c, id); }));
    const det = v.data ? h('details', {}, h('summary', { class: 'small' }, 'What it held'), h('pre', { class: 'small' }, JSON.stringify(v.data, null, 1))) : h('div', { class: 'small muted' }, 'Deleted');
    return h('div', { class: 'hrow' }, h('div', { class: 'row' }, h('div', { class: 'grow' }, h('span', { class: 'pill' + (v.kind === 'delete' || v.kind === 'lost' ? ' warn' : '') }, v.kind === 'before' ? 'Before history' : KIND[v.kind] || v.kind),
      ' ', h('span', { class: 'small muted' }, when(v.at) + (v.by ? ' · ' + v.by : ''))), b), det);
  });
  view(h('p', {}, h('a', { href: '#/changes' }, '← Changes')), h('h1', {}, r.label || id), h('p', { class: 'muted' }, r.now_deleted ? 'This record is deleted now.' : 'Every kept version, newest first.'),
    h('div', { class: 'card' }, rows.length ? rows : h('p', { class: 'muted' }, 'No versions kept.')));
}

// ---------- seller: factories, plans, brand
async function sellerPage() {
  const [{ factories, plans }, cat] = await Promise.all([get('factories'), catalog()]);
  const facCards = factories.map((f) => {
    const reason = h('input', { placeholder: 'Reason (e.g. payment due)', style: 'max-width:240px' });
    const b = h('button', { class: +f.active ? 'warn' : '' }, +f.active ? 'Switch off' : 'Switch on');
    b.addEventListener('click', busy(b, async () => { await post('factory_switch', { id: f.id, on: !+f.active, reason: reason.value }); toast(+f.active ? f.name + ' switched off' : f.name + ' switched on'); sellerPage(); }));
    return h('div', { class: 'card' }, h('div', { class: 'row' },
      h('div', { class: 'grow' }, h('strong', {}, f.name), ' ', +f.active ? null : h('span', { class: 'pill off' }, 'Off' + (f.off_reason ? ': ' + f.off_reason : '')),
        h('div', { class: 'small muted' }, 'Link: ', location.origin + location.pathname + '?f=' + f.slug, ' · plan ', f.plan, ' · ', f.people, ' people', +f.waiting ? ' · ' + f.waiting + ' waiting' : '')),
      +f.active ? reason : null, b));
  });
  // add a factory
  const nf = { name: h('input'), slug: h('input', { placeholder: 'short, for links: e.g. abc-tannery' }), owner_email: h('input', { type: 'email' }), owner_name: h('input'),
    plan_id: h('select', {}, plans.filter((p) => +p.active).map((p) => h('option', { value: p.id }, p.name + ' (' + p.max_users + ' people)'))) };
  const add = h('button', {}, 'Add factory');
  add.addEventListener('click', busy(add, async () => { const b = {}; for (const [k, e] of Object.entries(nf)) b[k] = k === 'plan_id' ? +e.value : e.value.trim(); await post('factory_add', b); toast('Added. Its owner can now sign in with ' + b.owner_email); sellerPage(); }));
  const lab = (t, e) => h('label', { class: 'f' }, h('span', {}, t), e);
  // plans
  const planCard = (p) => {
    const secs = p ? JSON.parse(p.sections) : Object.keys(cat.sections);
    const name = h('input', { value: p ? p.name : '' }), max = h('input', { type: 'number', value: p ? p.max_users : 10 });
    const off = h('input', { type: 'checkbox', checked: p && !+p.active });
    const boxes = h('div', { class: 'checks grid2' }, Object.entries(cat.sections).map(([s, l]) => h('label', {}, h('input', { type: 'checkbox', value: s, checked: secs.includes(s) }), l)));
    const sv = h('button', { class: p ? 'sec' : '' }, p ? 'Save plan' : 'Add plan');
    sv.addEventListener('click', busy(sv, async () => { await post('plan_save', { id: p ? +p.id : undefined, name: name.value, max_users: +max.value, sections: [...boxes.querySelectorAll('input:checked')].map((i) => i.value), off: off.checked }); toast('Plan saved'); sellerPage(); }));
    return h('div', { class: 'card' }, h('div', { class: 'grid2' }, lab('Plan name', name), lab('People allowed', max)), h('h3', {}, 'Sections included'), boxes,
      p ? h('div', { class: 'checks' }, h('label', {}, off, 'Not offered to new factories')) : null, sv);
  };
  // brand
  const br = ME.brand; const bi = {}; const bf = [['brand_name', 'Product name'], ['brand_tagline', 'Tagline'], ['brand_color', 'Main colour'], ['brand_accent', 'Accent colour']];
  const bsave = h('button', {}, 'Save brand');
  bsave.addEventListener('click', busy(bsave, async () => { const v = {}; for (const [k] of bf) v[k] = bi[k].value.trim(); const r = await post('brand_save', { values: v }); ME.brand = r.brand; brand(r.brand); toast('Brand saved'); }));
  view(h('h1', {}, 'Factories'), h('p', { class: 'muted' }, 'Only you (the seller) see this page.'),
    facCards,
    h('h2', {}, 'Add a factory'), h('div', { class: 'card' }, h('div', { class: 'grid2' }, lab('Factory name', nf.name), lab('Short name', nf.slug), lab('Owner\'s email (Google or Microsoft account)', nf.owner_email), lab('Owner\'s name', nf.owner_name), lab('Plan', nf.plan_id)), add),
    h('h2', {}, 'Plans'), plans.map(planCard), h('h3', {}, 'New plan'), planCard(null),
    h('h2', {}, 'Brand'), h('div', { class: 'card' }, h('div', { class: 'grid2' }, bf.map(([k, l]) => lab(l, (bi[k] = h('input', { value: br[k] || '', type: k.includes('color') || k.includes('accent') ? 'color' : 'text' }))))), bsave));
}
