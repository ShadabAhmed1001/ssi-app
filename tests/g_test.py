# Google sign-in (12-Dec-2026). Tokens are made here with our own test key, published in a local key list the server reads
# (config google.jwks), so every check the server makes on a real Google token is exercised.
# Run after api_test.py and ms_test.py (it needs the factory 'ssi' with owner shadab@example.com).
import requests, json, time, os, sys, base64, jwt, glob
from cryptography.hazmat.primitives.asymmetric import rsa
B = 'http://127.0.0.1:8801/api/?a='
H = {'X-HL': '1', 'Content-Type': 'application/json'}
CID = 'test-client.apps.googleusercontent.com'
fails = 0
def ok(n, c, x=''):
    global fails
    print(('ok   ' if c else 'FAIL ') + n + ('' if c else '  ' + str(x)[:300]))
    if not c: fails += 1
def post(s, a, b): return s.post(B + a, data=json.dumps(b), headers=H)
def b64(i): return base64.urlsafe_b64encode(i.to_bytes((i.bit_length() + 7) // 8, 'big')).rstrip(b'=').decode()

good = rsa.generate_private_key(public_exponent=65537, key_size=2048)
evil = rsa.generate_private_key(public_exponent=65537, key_size=2048)
pn = good.public_key().public_numbers()
for f in glob.glob('/tmp/hl-jwks-*.json'): os.remove(f)
json.dump({'keys': [{'kty': 'RSA', 'kid': 'g1', 'use': 'sig', 'alg': 'RS256', 'n': b64(pn.n), 'e': b64(pn.e)}]}, open(os.path.dirname(__file__) + '/keys/gjwks.json', 'w'))

def tok(nonce, email, sub, key=good, kid='g1', **kw):
    now = int(time.time())
    c = {'aud': CID, 'azp': CID, 'iss': 'https://accounts.google.com', 'sub': sub, 'nonce': nonce, 'email_verified': True,
         'iat': now, 'nbf': now, 'exp': now + 3600, 'name': 'Test', 'email': email}
    c.update(kw); c = {k: v for k, v in c.items() if v is not None}
    return jwt.encode(c, key, algorithm='RS256', headers={'kid': kid})
def signin(s, email, sub, factory='ssi', **kw):
    n = post(s, 'nonce', {}).json()['nonce']
    return post(s, 'signin_g', {'id_token': tok(n, email, sub, **kw), 'factory': factory})
def once(**kw):   # one try in a fresh browser with a fresh nonce
    s = requests.Session(); n = post(s, 'nonce', {}).json()['nonce']
    return post(s, 'signin_g', {'id_token': tok(n, kw.pop('email', 'x@gmail.com'), kw.pop('sub', '1001'), **kw), 'factory': 'ssi'})

r = post(requests.Session(), 'nonce', {}); ok('nonce tells the page the Google id', r.json().get('google') == CID, r.text)

# the owner, known by email (and already tied to Microsoft), adds Google: Google vouches for the email, so it ties to his Google account
o = requests.Session(); gs = '109876543210987654321'
r = signin(o, 'Shadab@Example.com', gs); ok('owner signs in with Google', r.json().get('status') == 'active', r.text)
ok('owner sees everything', o.get(B + 'me').json()['perms']['owner'])
r = signin(requests.Session(), 'shadab@example.com', '222'); ok('another Google account with his email refused', r.status_code == 403, r.text)
r = signin(requests.Session(), 'shadab@example.com', gs, iss='accounts.google.com'); ok('his account again (short issuer form): in', r.json().get('status') == 'active', r.text)

# forged and broken tokens
ok('signed by another key: refused', once(key=evil).status_code == 401)
ok('unknown key id: refused', once(kid='g9').status_code == 401)
ok('meant for another app: refused', once(aud='other.apps.googleusercontent.com', azp=None).status_code == 401)
ok('made through another app (azp): refused', once(azp='other.apps.googleusercontent.com').status_code == 401)
ok('wrong issuer: refused', once(iss='https://evil.example').status_code == 401)
ok('Microsoft issuer on a Google token: refused', once(iss='https://login.microsoftonline.com/9188040d-6c67-4c5b-b112-36a304b66dad/v2.0').status_code == 401)
ok('expired: refused', once(exp=int(time.time()) - 600).status_code == 401)
ok('no subject: refused', once(sub=None).status_code == 401)
s = requests.Session(); post(s, 'nonce', {})
r = post(s, 'signin_g', {'id_token': tok('made-up', 'x@gmail.com', '1'), 'factory': 'ssi'}); ok('nonce not from this browser: refused', r.status_code == 401, r.text)
hdr = base64.urlsafe_b64encode(b'{"alg":"none","kid":"g1"}').rstrip(b'=').decode()
r = post(s, 'signin_g', {'id_token': hdr + '.' + tok('n', 'x@gmail.com', '1').split('.')[1] + '.', 'factory': 'ssi'}); ok('alg none: refused', r.status_code == 401, r.text)
r = post(s, 'signin_g', {'id_token': 'garbage', 'factory': 'ssi'}); ok('garbage: refused', r.status_code == 401, r.text)
# a Microsoft-shaped token signed by the Google test key must not open the Microsoft door, and a Google one the Microsoft door
s = requests.Session(); n = post(s, 'nonce', {}).json()['nonce']
r = post(s, 'signin_ms', {'id_token': tok(n, 'x@gmail.com', '1'), 'factory': 'ssi'}); ok('Google token at the Microsoft door: refused', r.status_code == 401, r.text)

# a token is good once
s = requests.Session(); n = post(s, 'nonce', {}).json()['nonce']; t = tok(n, 'meena@gmail.com', 'meena-1')
r = post(s, 'signin_g', {'id_token': t, 'factory': 'ssi'}); ok('new person by Google: waits', r.json().get('status') == 'pending', r.text)
r = post(requests.Session(), 'signin_g', {'id_token': t, 'factory': 'ssi'}); ok('replayed elsewhere: refused', r.status_code == 401, r.text)
r = post(s, 'signin_g', {'id_token': t, 'factory': 'ssi'}); ok('reused here: refused', r.status_code == 401, r.text)
us = o.get(B + 'users').json()['users']; me_ = [u for u in us if u['email'] == 'meena@gmail.com'][0]
ok('owner sees her email vouched by Google', me_['email_ok'] is True)

# email Google has not confirmed: may ask, never opens a known person
r = signin(requests.Session(), 'shadab@example.com', 'att-1', email_verified=False); ok('unconfirmed email claiming the owner: refused', r.status_code == 403, r.text)
r = signin(requests.Session(), 'sunil@example.com', 'sunil-1', email_verified=False); ok('unconfirmed email may ask for access', r.json().get('status') == 'pending', r.text)
us = o.get(B + 'users').json()['users']; su = [u for u in us if u['email'] == 'sunil@example.com'][0]
ok('owner is told the email is not vouched', su['email_ok'] is False)
r = signin(requests.Session(), 'sunil@example.com', 'sunil-real'); ok('real owner of that email takes the request over', r.json().get('status') == 'pending', r.text)
r = post(o, 'user_approve', {'id': me_['id'], 'role': 'viewer'}); ok('owner approves meena', r.status_code == 200, r.text)
m = requests.Session(); r = signin(m, 'meena@gmail.com', 'meena-1'); ok('meena back with Google: in', r.json().get('status') == 'active', r.text)
ok('meena sees her ticks', 'perms' in m.get(B + 'me').json())
r = signin(requests.Session(), None, 'noemail-1'); ok('account with no email: refused', r.status_code == 400, r.text)
r = signin(requests.Session(), 'a@gmail.com', 'a-1', factory='nope'); ok('unknown factory', r.status_code == 404, r.text)
ok('signin needs X-HL', requests.post(B + 'signin_g', data='{}', headers={'Content-Type': 'application/json'}).status_code in (400, 403))

print('\n%d failed' % fails if fails else '\nall ok'); sys.exit(1 if fails else 0)
