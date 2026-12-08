// drives the app like the owner and the supervisor would, on a phone-sized screen
const { chromium } = require('playwright');
const crypto = require('crypto');
function totp(secret) { const a = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; let bits = ''; for (const c of secret) bits += a.indexOf(c).toString(2).padStart(5, '0');
  const key = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2))); const step = Math.floor(Date.now() / 30000); const buf = Buffer.alloc(8); buf.writeBigUInt64BE(BigInt(step));
  const h = crypto.createHmac('sha1', key).update(buf).digest(); const o = h[19] & 15; return String((h.readUInt32BE(o) & 0x7fffffff) % 1000000).padStart(6, '0'); }
(async () => {
  const b = await chromium.launch(); const errs = [];
  const mk = async () => { const c = await b.newContext({ viewport: { width: 400, height: 860 }, isMobile: true, hasTouch: true }); const p = await c.newPage(); p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); }); return p; };
  const p = await mk();
  await p.goto('http://localhost:8800/'); await p.waitForSelector('#s-code');
  await p.fill('#s-code', 'TEST-SETUP-CODE-123'); await p.fill('#s-name', 'Shadab'); await p.fill('#s-user', 'shadab'); await p.fill('#s-pw', 'Strong-pass-2026'); await p.fill('#s-pw2', 'Strong-pass-2026'); await p.click('#s-go');
  await p.waitForSelector('#s-t'); const key = (await p.textContent('.small b')).replace(/\s/g, '');
  console.log('qr shown:', await p.locator('.qr img').count() === 1);
  await p.fill('#s-t', totp(key)); await p.click('#s-ok'); await p.waitForSelector('.codes'); await p.click('#s-cont');
  await p.waitForSelector('#nav button'); console.log('owner tabs:', await p.$$eval('#nav button', (x) => x.map((y) => y.textContent).join(',')));
  // jobs and workers
  await p.click('[data-tab=workers]'); await p.waitForSelector('#j-name'); await p.fill('#j-name', 'Setting'); await p.click('#j-add'); await p.waitForTimeout(500);
  const add = async (name, type, amt) => { await p.click('#w-add'); await p.fill('#f-name', name); await p.selectOption('#f-type', type); if (type === 'weekly') await p.fill('#f-wage', amt); if (type === 'monthly') await p.fill('#f-sal', amt); if (type === 'piece') await p.fill('[data-rate]', amt); await p.click('#f-save'); await p.waitForSelector('#w-add'); };
  await add('Ravi', 'weekly', '600'); await add('Asif', 'monthly', '31000'); await add('Salim', 'piece', '1.5');
  console.log('workers listed:', await p.locator('[data-edit]').count());
  // supervisor
  await p.click('[data-tab=more]'); await p.waitForSelector('#u-add'); await p.fill('#u-n', 'Rafiq'); await p.fill('#u-u', 'rafiq'); await p.fill('#u-p', 'Super-visor-77'); await p.click('#u-add'); await p.waitForTimeout(600);
  const s = await mk(); await s.goto('http://localhost:8800/'); await s.waitForSelector('#l-user'); await s.fill('#l-user', 'rafiq'); await s.fill('#l-pw', 'Super-visor-77'); await s.click('#l-go');
  await s.waitForSelector('#nav button'); console.log('supervisor tabs:', await s.$$eval('#nav button', (x) => x.map((y) => y.textContent).join(',')));
  const allBtn = await s.$('#d-all'); console.log('mark-all button:', !!allBtn, allBtn ? await allBtn.textContent() : (await s.textContent('.off').catch(() => '')));
  if (allBtn) { await allBtn.click(); await s.waitForTimeout(800); }
  // Asif absent, Ravi out late, Salim pieces
  const card = (n) => s.locator('.card', { hasText: n });
  await card('Asif').locator('[data-st=A]').click(); await s.waitForTimeout(700);
  await card('Ravi').locator('[data-st=P]').count();
  if (await card('Ravi').locator('[data-out]').count()) { await card('Ravi').locator('[data-out]').fill('21:00'); await card('Ravi').locator('[data-out]').dispatchEvent('change'); await s.waitForTimeout(700); }
  if (await card('Salim').locator('[data-qty]').count()) { await card('Salim').locator('[data-qty]').fill('400'); await card('Salim').locator('[data-padd]').click(); await s.waitForTimeout(700); }
  console.log('supervisor page text:', (await s.textContent('main')).replace(/\s+/g, ' ').slice(0, 260));
  console.log('supervisor sees no ₹:', !(await s.textContent('body')).includes('₹'));
  await s.screenshot({ path: '/tmp/att-sup.png', fullPage: true });
  // owner pay list for this week
  await p.click('[data-tab=pay]'); await p.waitForSelector('.slip, .card'); await p.waitForTimeout(500);
  console.log('pay text:', (await p.textContent('main')).replace(/\s+/g, ' ').slice(0, 400));
  await p.screenshot({ path: '/tmp/att-pay.png', fullPage: true });
  await p.click('[data-tab=day]'); await p.waitForTimeout(800); await p.screenshot({ path: '/tmp/att-day.png', fullPage: true });
  // offline marking waits and sends later
  await s.context().setOffline(true); await card('Ravi').locator('[data-note]').fill('left early'); await card('Ravi').locator('[data-note]').dispatchEvent('change'); await s.waitForTimeout(500);
  console.log('queued offline:', await s.evaluate(() => JSON.parse(localStorage.getItem('ssi-att-queue') || '[]').length));
  await s.context().setOffline(false); await s.evaluate(() => dispatchEvent(new Event('online'))); await s.waitForTimeout(1500);
  console.log('queue after online:', await s.evaluate(() => JSON.parse(localStorage.getItem('ssi-att-queue') || '[]').length));
  console.log('errors:', errs);
  await b.close();
})().catch((e) => { console.log('FAIL', e.message); process.exit(1); });
