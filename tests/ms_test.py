# Piece 2: Microsoft sign-in. Tokens are made here with our own test key, published in a local key list the server reads
# (config microsoft.jwks), so every check the server makes on a real Microsoft token is exercised.
# Run after api_test.py (it needs the factory 'ssi' with owner shadab@example.com).
import requests, json, time, os, sys, uuid, base64, jwt, glob
from cryptography.hazmat.primitives.asymmetric import rsa
B = 'http://127.0.0.1:8801/api/?a='
H = {'X-HL': '1', 'Content-Type': 'application/json'}
CID = '11111111-2222-3333-4444-555555555555'
CONSUMER = '9188040d-6c67-4c5b-b112-36a304b66dad'
WORK = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'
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
json.dump({'keys': [{'kty': 'RSA', 'kid': 'k1', 'use': 'sig', 'n': b64(pn.n), 'e': b64(pn.e)}]}, open(os.path.dirname(__file__) + '/keys/jwks.json', 'w'))

def tok(nonce, email, oid, tid=CONSUMER, key=good, kid='k1', **kw):
    now = int(time.time())
    c = {'aud': CID, 'iss': f'https://login.microsoftonline.com/{tid}/v2.0', 'tid': tid, 'oid': oid, 'nonce': nonce,
         'iat': now, 'nbf': now, 'exp': now + 3600, 'name': 'Test', 'email': email}
    c.update(kw); c = {k: v for k, v in c.items() if v is not None}
    return jwt.encode(c, key, algorithm='RS256', headers={'kid': kid})
def signin(s, email, oid, factory='ssi', **kw):
    n = post(s, 'nonce', {}).json()['nonce']
    return post(s, 'signin_ms', {'id_token': tok(n, email, oid, **kw), 'factory': factory})

r = post(requests.Session(), 'nonce', {}); ok('nonce tells the page the Microsoft id', r.json().get('microsoft') == CID, r.text)

# the owner (added by setup with his email) signs in with a personal Microsoft account: tied to it from now on
o = requests.Session(); oid1 = str(uuid.uuid4())
r = signin(o, 'Shadab@Example.com', oid1); ok('owner signs in with Microsoft', r.json().get('status') == 'active', r.text)
ok('owner sees everything', o.get(B + 'me').json()['perms']['owner'])
r = signin(requests.Session(), 'shadab@example.com', str(uuid.uuid4())); ok('another Microsoft account with his email refused', r.status_code == 403, r.text)
o2 = requests.Session(); r = signin(o2, 'shadab@example.com', oid1); ok('his own account again: in', r.json().get('status') == 'active', r.text)

# forged and broken tokens
s = requests.Session(); n = post(s, 'nonce', {}).json()['nonce']
r = post(s, 'signin_ms', {'id_token': tok(n, 'x@example.com', 'o', key=evil), 'factory': 'ssi'}); ok('signed by another key: refused', r.status_code == 401, r.text)
n = post(s, 'nonce', {}).json()['nonce']
r = post(s, 'signin_ms', {'id_token': tok(n, 'x@example.com', 'o', kid='k9'), 'factory': 'ssi'}); ok('unknown key id: refused', r.status_code == 401, r.text)
n = post(s, 'nonce', {}).json()['nonce']
r = post(s, 'signin_ms', {'id_token': tok(n, 'x@example.com', 'o', aud='someone-else'), 'factory': 'ssi'}); ok('meant for another app: refused', r.status_code == 401, r.text)
n = post(s, 'nonce', {}).json()['nonce']
r = post(s, 'signin_ms', {'id_token': tok(n, 'x@example.com', 'o', iss='https://evil.example/v2.0'), 'factory': 'ssi'}); ok('wrong issuer: refused', r.status_code == 401, r.text)
n = post(s, 'nonce', {}).json()['nonce']
r = post(s, 'signin_ms', {'id_token': tok(n, 'x@example.com', 'o', exp=int(time.time()) - 600), 'factory': 'ssi'}); ok('expired: refused', r.status_code == 401, r.text)
n = post(s, 'nonce', {}).json()['nonce']
r = post(s, 'signin_ms', {'id_token': tok('made-up', 'x@example.com', 'o'), 'factory': 'ssi'}); ok('nonce not from this browser: refused', r.status_code == 401, r.text)
hdr = base64.urlsafe_b64encode(b'{"alg":"none","kid":"k1"}').rstrip(b'=').decode()
body = tok('n', 'x@example.com', 'o').split('.')[1]
r = post(s, 'signin_ms', {'id_token': hdr + '.' + body + '.', 'factory': 'ssi'}); ok('alg none: refused', r.status_code == 401, r.text)
r = post(s, 'signin_ms', {'id_token': 'garbage', 'factory': 'ssi'}); ok('garbage: refused', r.status_code == 401, r.text)

# a token is good once: stolen and replayed in another browser, or reused in the same one
s = requests.Session(); n = post(s, 'nonce', {}).json()['nonce']; t = tok(n, 'neha@example.com', 'neha-oid')
r = post(s, 'signin_ms', {'id_token': t, 'factory': 'ssi'}); ok('new person by Microsoft: waits', r.json().get('status') == 'pending', r.text)
r = post(requests.Session(), 'signin_ms', {'id_token': t, 'factory': 'ssi'}); ok('replayed elsewhere: refused', r.status_code == 401, r.text)
r = post(s, 'signin_ms', {'id_token': t, 'factory': 'ssi'}); ok('reused here: refused', r.status_code == 401, r.text)

# work accounts: the email is the organisation's to set, so trusted only when Microsoft vouches (xms_edov)
us = o.get(B + 'users').json()['users']; neha = [u for u in us if u['email'] == 'neha@example.com'][0]
ok('owner sees email vouched', neha['email_ok'] is True)
r = signin(requests.Session(), 'shadab@example.com', 'attacker', tid=WORK); ok('work account claiming the owner\'s email: refused', r.status_code == 403, r.text)
r = signin(requests.Session(), 'kiran@example.com', 'kiran-oid', tid=WORK); ok('unvouched work email may ask for access', r.json().get('status') == 'pending', r.text)
us = o.get(B + 'users').json()['users']; ki = [u for u in us if u['email'] == 'kiran@example.com'][0]
ok('owner is told the email is not vouched', ki['email_ok'] is False)
# the owner adds a person by email; their first Microsoft sign-in needs a vouched email
r = post(o, 'user_approve', {'id': ki['id'], 'role': 'viewer'}); ok('owner approves kiran', r.status_code == 200, r.text)
k = requests.Session(); r = signin(k, 'kiran@example.com', 'kiran-oid', tid=WORK); ok('kiran back with the same account: in', r.json().get('status') == 'active', r.text)
r = signin(requests.Session(), 'ravi@example.com', 'ravi-ms', tid=WORK); ok('unvouched email for a person known only by email: refused', r.status_code == 403, r.text)
r = signin(requests.Session(), 'ravi@example.com', 'ravi-ms', tid=WORK, xms_edov=True); ok('same, vouched: in and tied', r.status_code == 200, r.text)
r = signin(requests.Session(), 'ravi@example.com', 'ravi-ms-2', tid=WORK, xms_edov=True); ok('other account, same email: refused', r.status_code == 403, r.text)

# personal accounts without an email claim use preferred_username
r = signin(requests.Session(), None, 'p-oid', preferred_username='Asha@Outlook.com'); ok('personal account, no email claim', r.json().get('status') == 'pending', r.text)
r = signin(requests.Session(), None, 'w-oid', tid=WORK, preferred_username='x@corp.com'); ok('work account with no email: refused', r.status_code == 400, r.text)
r = signin(requests.Session(), 'a@example.com', 'a-oid', factory='nope'); ok('unknown factory', r.status_code == 404, r.text)
ok('signin needs X-HL', requests.post(B + 'signin_ms', data='{}', headers={'Content-Type': 'application/json'}).status_code in (400, 403))

print('\n%d failed' % fails if fails else '\nall ok'); sys.exit(1 if fails else 0)
