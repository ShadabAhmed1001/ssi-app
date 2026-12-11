# Piece 5: the SSI app served by Hidelogic copies the owner's records to the server. Run after api_test.py and sync_test.py,
# with the app staged at public/app (config.js there has hub: true). The app password lock is taken out for the test only.
import json, re, sys, time, requests
from playwright.sync_api import sync_playwright
U = 'http://127.0.0.1:8801/'
fails = 0
def ok(n, c, x=''):
    global fails
    print(('ok   ' if c else 'FAIL ') + n + ('' if c else '  ' + str(x)[:300]))
    if not c: fails += 1
errs = []
with sync_playwright() as p:
    br = p.chromium.launch()
    def ctx_for(email):
        ctx = br.new_context(viewport={'width': 400, 'height': 860}, service_workers='block'); pg = ctx.new_page()
        pg.on('pageerror', lambda e: errs.append(str(e)))
        cfg = open('/tmp/appstage/config.js').read(); cfg = re.sub(r'\n\s*lockHash:.*', '', cfg)
        pg.route('**/app/config.js', lambda r: r.fulfill(status=200, body=cfg, headers={'Content-Type': 'application/javascript'}))
        pg.route('https://**', lambda r: r.abort())   # no Microsoft or OneDrive in the test
        pg.goto(U + '?f=ssi'); pg.wait_for_selector('text=Test sign-in')
        pg.fill('input[placeholder=email]', email); pg.click('text=Test sign-in'); pg.wait_for_selector('#bar:not([hidden])')
        return ctx, pg
    ctx, pg = ctx_for('shadab@example.com')
    ok('Hidelogic home links to the production app', pg.is_visible('text=Open the production app'))
    pg.click('text=Open the production app'); pg.wait_for_function('window.__ssiHooks && window.__ssiHooks.ready()', timeout=60000)
    ok('the app opens from the Hidelogic server', pg.url.endswith('/app/'), pg.url)
    pg.wait_for_function('window.__ssiSync.state().hub.user || window.__ssiSync.state().hub.err', timeout=20000); st = pg.evaluate('window.__ssiSync.state().hub'); ok('the app knows it is on Hidelogic, signed in as the owner', st and st['user'] and st['user']['user']['owner'], st)
    # three records made on this phone, then the copy step
    pg.evaluate("""async () => { const db = await window.claude.use('db');
      await db.collection('entries').doc('hubT1').set({ type: 'stage', lot_no: 'L901', to_stage: 'Dyeing', status: 'pending' });
      await db.collection('entries').doc('hubT2').set({ type: 'order', lot_no: '', data: { po: 'PO-1', l1: 'COW~^~10~^~87~^~4107~^~870' }, status: 'pending' });
      await db.collection('invoices').doc('hubI1').set({ party: 'Test', amount: 100 }); }""")
    pg.evaluate('window.__ssiSync.hubMirror()')
    m = pg.evaluate('window.__ssiSync.state().meta'); ok('copied, and counted', (m.get('hubN') or 0) >= 3 and m.get('hubAt'), {k: m.get(k) for k in ('hubN', 'hubAt')})
    s = requests.Session(); s.post(U + 'api/?a=dev_signin', data=json.dumps({'email': 'shadab@example.com', 'factory': 'ssi'}), headers={'X-HL': '1', 'Content-Type': 'application/json'})
    docs = s.get(U + 'api/?a=pull&since=0').json()['docs']; got = {d['id']: d['data'] for d in docs}
    ok('the server has them as the phone made them', got.get('hubT1', {}).get('to_stage') == 'Dyeing' and got.get('hubT2', {}).get('data', {}).get('l1') == 'COW~^~10~^~87~^~4107~^~870' and got.get('hubI1', {}).get('amount') == 100, {k: got.get(k) for k in ('hubT1', 'hubT2', 'hubI1')})
    n0 = s.get(U + 'api/?a=pull&since=0').json()['rev']
    pg.evaluate('window.__ssiSync.hubMirror()')
    ok('nothing changed: nothing sent again', s.get(U + 'api/?a=pull&since=0').json()['rev'] == n0)
    pg.evaluate("""async () => { const db = await window.claude.use('db'); await db.collection('entries').doc('hubT1').delete();
      await db.collection('entries').doc('hubT2').update({ status: 'done' }); }""")
    pg.evaluate('window.__ssiSync.hubMirror()')
    new = {d['id']: d['data'] for d in s.get(U + 'api/?a=pull&since=%d' % n0).json()['docs']}
    ok('a delete and a change reach the server', 'hubT1' in new and new['hubT1'] is None and new.get('hubT2', {}).get('status') == 'done', new)
    ctx.close()
    # a staff member's phone copies nothing (only the owner's, for now)
    ctx, pg = ctx_for('sup@example.com')
    pg.goto(U + 'app/'); pg.wait_for_function('window.__ssiHooks && window.__ssiHooks.ready()', timeout=60000)
    pg.evaluate("""async () => { const db = await window.claude.use('db'); await db.collection('entries').doc('hubS1').set({ type: 'stage', lot_no: 'L902' }); }""")
    rev = s.get(U + 'api/?a=pull&since=0').json()['rev']; pg.evaluate('window.__ssiSync.hubMirror()')
    ok('staff phone: nothing copied', s.get(U + 'api/?a=pull&since=0').json()['rev'] == rev)
    ctx.close()
    # signed out of Hidelogic: the app still works, says so, copies nothing
    ctx = br.new_context(service_workers='block'); pg = ctx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e)))
    cfg = re.sub(r'\n\s*lockHash:.*', '', open('/tmp/appstage/config.js').read())
    pg.route('**/app/config.js', lambda r: r.fulfill(status=200, body=cfg, headers={'Content-Type': 'application/javascript'})); pg.route('https://**', lambda r: r.abort())
    pg.goto(U + 'app/'); pg.wait_for_function('window.__ssiHooks && window.__ssiHooks.ready()', timeout=60000)
    pg.evaluate('window.__ssiSync.hubMirror()'); h = pg.evaluate('window.__ssiSync.state().hub')
    ok('signed out: the app opens and says it is not signed in to Hidelogic', h['user'] is None and 'not signed in' in h['err'], h)
    ctx.close(); br.close()
errs = [e for e in errs if 'msal' not in e.lower() and 'Failed to fetch' not in e and 'ERR_FAILED' not in e]
ok('no page errors', not errs, errs[:5])
print('\n%d failed' % fails if fails else '\nall ok'); sys.exit(1 if fails else 0)
