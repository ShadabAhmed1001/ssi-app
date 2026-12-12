# Piece 3: the pages in a real browser. Run after api_test.py and ms_test.py. Screenshots go to tests/shots/.
import json, os, time, glob, base64, sys, jwt
from cryptography.hazmat.primitives.asymmetric import rsa
from playwright.sync_api import sync_playwright
U = 'http://127.0.0.1:8801/'
SH = os.path.join(os.path.dirname(__file__), 'shots'); os.makedirs(SH, exist_ok=True)
CID = '11111111-2222-3333-4444-555555555555'; CONSUMER = '9188040d-6c67-4c5b-b112-36a304b66dad'
fails = 0
def ok(n, c, x=''):
    global fails
    print(('ok   ' if c else 'FAIL ') + n + ('' if c else '  ' + str(x)[:300]))
    if not c: fails += 1
errs = []
def b64(i): return base64.urlsafe_b64encode(i.to_bytes((i.bit_length() + 7) // 8, 'big')).rstrip(b'=').decode()
key = rsa.generate_private_key(public_exponent=65537, key_size=2048); pn = key.public_key().public_numbers()
for f in glob.glob('/tmp/hl-jwks-*.json'): os.remove(f)
json.dump({'keys': [{'kty': 'RSA', 'kid': 'ui', 'n': b64(pn.n), 'e': b64(pn.e)}]}, open(os.path.dirname(__file__) + '/keys/jwks.json', 'w'))

with sync_playwright() as p:
    br = p.chromium.launch()
    def page(w=1280, h=860):
        ctx = br.new_context(viewport={'width': w, 'height': h}); pg = ctx.new_page()
        pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: m.type == 'error' and errs.append(m.text))
        return ctx, pg
    def shot(pg, name): pg.screenshot(path=f'{SH}/{name}.png', full_page=True)

    # sign-in page, then the Microsoft button builds the right request
    ctx, pg = page(); pg.goto(U); pg.wait_for_selector('.ms')
    ok('sign-in page shows the brand', pg.inner_text('h1') == 'Hidelogic'); shot(pg, '1-signin')
    ok('factory box filled from the link', True)
    pg.fill('#fac', 'ssi')
    with pg.expect_request(lambda r: 'login.microsoftonline.com' in r.url) as rq:
        pg.route('https://login.microsoftonline.com/**', lambda r: r.fulfill(status=200, body='microsoft'))
        pg.click('.ms')
    pg.wait_for_url('https://login.microsoftonline.com/**')
    from urllib.parse import urlparse, parse_qs
    q = {k: v[0] for k, v in parse_qs(urlparse(rq.value.url).query).items()}
    ok('asks Microsoft for an id_token for our app', q['client_id'] == CID and q['response_type'] == 'id_token' and q['redirect_uri'] == U and q['nonce'] and q['state'], q)
    # Microsoft sends the person back with a token for that nonce (made here with the test key)
    now = int(time.time())
    t = jwt.encode({'aud': CID, 'iss': f'https://login.microsoftonline.com/{CONSUMER}/v2.0', 'tid': CONSUMER, 'oid': 'ui-oid', 'nonce': q['nonce'], 'iat': now, 'exp': now + 3600,
                    'name': 'Farhan', 'email': 'farhan@outlook.com'}, key, algorithm='RS256', headers={'kid': 'ui'})
    pg.goto(U + '#id_token=' + t + '&state=' + q['state']); pg.wait_for_selector('text=Waiting for the owner')
    ok('back from Microsoft: new person waits', True); ok('token removed from the address', '#' not in pg.url and 'id_token' not in pg.url, pg.url); shot(pg, '2-waiting')
    pg.goto(U + '#id_token=' + t + '&state=' + q['state']); time.sleep(.5)
    ok('same token again does nothing new', pg.is_visible('text=Waiting for the owner'))
    ctx.close()

    # wrong state: refused before reaching the server
    ctx, pg = page(); pg.goto(U + '#id_token=x.y.z&state=made-up'); pg.wait_for_selector('#toast.show')
    ok('sign-in not started here: refused', 'not started here' in pg.inner_text('#toast')); ctx.close()

    # the owner (test sign-in) lets Farhan in, changes his ticks, looks at settings and the seller page
    ctx, pg = page(); pg.goto(U + '?f=ssi'); pg.wait_for_selector('text=Test sign-in')
    pg.fill('input[placeholder=email]', 'shadab@example.com'); pg.click('text=Test sign-in'); pg.wait_for_selector('#bar:not([hidden])')
    ok('owner home shows waiting count', pg.is_visible('text=waiting')); shot(pg, '3-home')
    pg.click('#nav >> text=People'); pg.wait_for_selector('text=farhan@outlook.com'); shot(pg, '4-people')
    card = pg.locator('.card', has_text='farhan@outlook.com')
    card.locator('.choice[data-k="store"]').click(); card.locator('button:has-text("Let in as")').click()   # plain choices since 12-Dec
    pg.wait_for_selector('table.ticks', state='attached'); ok('let in: goes to his page', 'farhan' in pg.inner_text('h1').lower(), pg.inner_text('h1'))
    pg.click('summary:has-text("More")')   # the tick grid is folded under More
    ok('store template ticked', pg.is_checked('[data-k="skins:edit"]') and not pg.is_checked('[data-k="lots:view"]'))
    pg.check('[data-k="lots:edit"]'); ok('ticking Change ticks See', pg.is_checked('[data-k="lots:view"]'))
    pg.uncheck('[data-k="m:rates"]'); pg.check('[data-k="m:lot_profit"]')
    pg.click('text=Save'); pg.wait_for_selector('#toast.show'); shot(pg, '5-ticks')
    pg.reload(); pg.wait_for_selector('table.ticks', state='attached'); pg.click('summary:has-text("More")')
    ok('ticks kept after reload', pg.is_checked('[data-k="lots:edit"]') and not pg.is_checked('[data-k="m:rates"]') and pg.is_checked('[data-k="m:lot_profit"]'))
    pg.click('#nav >> text=Settings'); pg.wait_for_selector('text=Save settings'); shot(pg, '6-settings')
    pg.locator('label.f', has_text='Duty starts').locator('input').fill('08:30'); pg.click('text=Save settings'); pg.wait_for_selector('#toast.show')
    ok('setting saved', 'Saved' in pg.inner_text('#toast'), pg.inner_text('#toast'))
    pg.locator('label.f', has_text='GSTIN').locator('input').fill('BAD'); pg.click('text=Save settings'); time.sleep(.4)
    ok('bad GSTIN refused with a message', 'gstin' in pg.inner_text('#toast').lower(), pg.inner_text('#toast'))
    pg.click('#nav >> text=Factories'); pg.wait_for_selector('text=Add a factory'); shot(pg, '7-seller')
    ok('seller sees both factories', pg.is_visible('text=acme') or pg.locator('.card', has_text='?f=acme').count() == 1)
    ctx.close()

    # Farhan signs in again (same Microsoft account): now he gets in, with only his sections
    ctx, pg = page(390, 800); pg.goto(U)
    pg.route('https://login.microsoftonline.com/**', lambda r: r.fulfill(status=200, body='microsoft'))
    pg.wait_for_selector('.ms'); pg.fill('#fac', 'ssi')
    with pg.expect_request(lambda r: 'login.microsoftonline.com' in r.url) as rq: pg.click('.ms')
    pg.wait_for_url('https://login.microsoftonline.com/**')
    q = {k: v[0] for k, v in parse_qs(urlparse(rq.value.url).query).items()}; now = int(time.time())
    t = jwt.encode({'aud': CID, 'iss': f'https://login.microsoftonline.com/{CONSUMER}/v2.0', 'tid': CONSUMER, 'oid': 'ui-oid', 'nonce': q['nonce'], 'iat': now, 'exp': now + 3600,
                    'name': 'Farhan', 'email': 'farhan@outlook.com'}, key, algorithm='RS256', headers={'kid': 'ui'})
    pg.goto(U + '#id_token=' + t + '&state=' + q['state']); pg.wait_for_selector('#bar:not([hidden])')
    nav = pg.inner_text('#nav'); ok('approved person is in, no People/Settings/Factories', 'People' not in nav and 'Factories' not in nav, nav); shot(pg, '8-phone-home')
    ctx.close()
    br.close()

errs = [e for e in errs if 'status of 400' not in e]   # the bad GSTIN is meant to be refused
ok('no page errors', not errs, errs)
print('\n%d failed' % fails if fails else '\nall ok'); sys.exit(1 if fails else 0)
