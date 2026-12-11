// The People screens (12-Dec-2026): plain choices, the tick grid under More. Run after api_test.py (factory ssi, owner shadab@example.com).
const { jar, signin, api, open, until, sleep, ok, fails } = require('./jsdom_page');
(async () => {
  const errs = [];
  const o = jar(); await signin(o, 'shadab@example.com');
  const n = jar(); const st = await signin(n, 'nasir@example.com'); ok('a new person waits', st.status === 'pending', st);
  const n2 = jar(); await signin(n2, 'imran@example.com');
  let w = await open(o, '/people', errs);
  await until(() => w.document.querySelector('.choices'), 'waiting cards');
  const card = [...w.document.querySelectorAll('.card')].find((c) => c.textContent.includes('nasir@example.com'));
  ok('waiting card shows four plain choices', card && card.querySelectorAll('.choice').length === 4, card && card.textContent);
  ok('each choice has a one-line meaning', card && [...card.querySelectorAll('.choice .ct span')].every((s) => s.textContent.length > 10));
  const yes = [...card.querySelectorAll('button')].find((b) => /^Let in/.test(b.textContent));
  ok('Let in waits for a choice', yes.disabled);
  [...card.querySelectorAll('.choice')].find((b) => b.dataset.k === 'store').click();
  ok('choosing says what will happen', !yes.disabled && yes.textContent === 'Let in as Store', yes.textContent);
  ok('the chosen one is marked', card.querySelector('.choice[data-k=store]').getAttribute('aria-checked') === 'true' && card.querySelectorAll('.choice.on').length === 1);
  yes.click();
  await until(() => w.location.hash.startsWith('#/person/') && w.document.querySelector('details.more'), 'the person page');
  const me = (await api(n, 'me')).json; ok('let in as Store: the server gave the Store ticks', me.perms && me.perms.money.join() === 'rates' && (me.perms.sections.skins || []).includes('edit'), me.perms);
  const d = w.document;
  ok('person page: Store is chosen', d.querySelector('.choice.on') && d.querySelector('.choice.on').dataset.k === 'store');
  ok('the tick grid is folded under More', !d.querySelector('details.more').open && d.querySelector('details.more table.ticks'));
  ok('says what Store means', /Now: Store/.test(d.querySelector('.now').textContent));
  d.querySelector('.choice[data-k=viewer]').click();
  ok('picking Look only fills the ticks', d.querySelector('[data-k="lots:view"]').checked && !d.querySelector('[data-k="skins:edit"]').checked && !d.querySelector('[data-k="m:rates"]').checked);
  ok('and shows it is not saved yet', !d.querySelector('.unsaved').hidden && /Save changes/.test(d.querySelector('.save-bar button').textContent));
  d.querySelector('[data-k="m:rates"]').click(); d.querySelector('details.more').dispatchEvent(new w.Event('change', { bubbles: true }));
  ok('one extra tick: own choice', !d.querySelector('.choice.on') && /own choice/.test(d.querySelector('.now').textContent), d.querySelector('.now').textContent);
  d.querySelector('[data-k="m:rates"]').click(); d.querySelector('details.more').dispatchEvent(new w.Event('change', { bubbles: true }));
  ok('untick it again: Look only again', d.querySelector('.choice.on') && d.querySelector('.choice.on').dataset.k === 'viewer');
  d.querySelector('.save-bar button').click();
  await until(() => d.querySelector('#toast').textContent.includes('Saved'), 'saved');
  const m2 = (await api(n, 'me')).json.perms; ok('saved as Look only', JSON.stringify(Object.keys(m2.sections).sort()) === '["home","lots","orders"]' && Object.values(m2.sections).every((a) => a.join() === 'view') && !m2.money.length && m2.own_only, m2);
  const us = (await api(o, 'users')).json.users.find((u) => u.email === 'nasir@example.com'); ok('role kept as viewer', us.role === 'viewer', us.role);
  // own choice saved as custom
  await until(() => w.document.querySelector('.choice.on'), 'page again');
  w.document.querySelector('details.more').open = true; w.document.querySelector('[data-k="attendance:view"]').click(); w.document.querySelector('details.more').dispatchEvent(new w.Event('change', { bubbles: true }));
  w.document.querySelector('.save-bar button').click(); await until(() => w.document.querySelector('#toast').textContent.includes('Saved'), 'saved 2'); await sleep(300);
  const us2 = (await api(o, 'users')).json.users.find((u) => u.email === 'nasir@example.com'); ok('own choice saved as custom, with the extra tick', us2.role === 'custom' && us2.perms.sections.attendance, us2);
  // switch off asks first (confirm answered yes here), then switches off
  [...w.document.querySelectorAll('.save-bar button')].find((b) => /Switch off/.test(b.textContent)).click();
  await until(() => w.document.querySelector('#toast').textContent.includes('Switched off'), 'switched off');
  ok('switched off: their session ended', (await api(n, 'users')).status === 401 || (await api(n, 'me')).json.user === null);
  // the list: plain labels, the owner is not a link
  w = await open(o, '/people', errs); await until(() => w.document.querySelector('.prow'), 'list');
  const rows = [...w.document.querySelectorAll('.prow')];
  ok('owner row is not a link', rows.some((r) => r.tagName === 'DIV' && r.textContent.includes('Owner')));
  ok('others show a plain label', rows.some((r) => r.textContent.includes('nasir') && /Own choice|Look only/.test(r.textContent) && r.textContent.includes('Switched off')));
  ok('the app switch is explained', /switch it on in Settings/.test(w.document.body.textContent));
  // Say no from the waiting card
  const c2 = [...w.document.querySelectorAll('.card')].find((c) => c.textContent.includes('imran@example.com'));
  [...c2.querySelectorAll('button')].find((b) => b.textContent === 'Say no').click();
  await until(() => w.document.querySelector('#toast').textContent.includes('Said no'), 'said no');
  ok('said no: imran cannot get in', (await api(n2, 'me')).json.user === null || (await api(n2, 'me')).json.user.status === 'blocked');
  // the owner's own page explains instead of showing ticks
  const ow = (await api(o, 'users')).json.users.find((u) => u.owner);
  w = await open(o, '/person/' + ow.id, errs); await until(() => w.document.querySelector('.card p') || w.document.querySelector('.card'), 'owner page'); await sleep(300);
  ok('owner page says they use everything', /owner and can use everything/.test(w.document.body.textContent));
  // a phone-sized check of the markup: nothing on the People page is wider than a phone (no fixed widths in the new parts)
  const css = require('fs').readFileSync(__dirname + '/../public/app.css', 'utf8'); ok('choices stack on a phone', /max-width: 640px\)[^}]*\.choices \{ grid-template-columns: 1fr/.test(css));
  // the Settings page shows the new switch, off
  w = await open(o, '/settings', errs); await until(() => [...w.document.querySelectorAll('.checks label')].some((l) => /follows each person/.test(l.textContent)), 'settings');
  const sw = [...w.document.querySelectorAll('.checks label')].find((l) => /follows each person/.test(l.textContent)).querySelector('input');
  ok('the app switch is in Settings and off', sw && !sw.checked);
  ok('no page errors', !errs.filter((e) => !/Not implemented: (navigation|window.scrollTo)/.test(e)).length, errs);
  console.log(fails() ? '\n' + fails() + ' failed' : '\nall ok'); process.exit(fails() ? 1 : 0);
})().catch((e) => { console.log('FAIL crashed ' + (e.stack || e)); process.exit(1); });
