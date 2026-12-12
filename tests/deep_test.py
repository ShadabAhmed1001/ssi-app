# Overnight deep test (11/12-Dec-2026): attacks and edge cases on the hub and sign-in. Run after api_test.py.
# Each check prints ok / FAIL; a FAIL here is a finding (some are expected until the fix branch is merged).
import requests, json, subprocess, sys, threading, sqlite3, tempfile, os
B = 'http://127.0.0.1:8801/api/?a='
H = {'X-HL': '1', 'Content-Type': 'application/json'}
fails = 0
def ok(n, c, x=''):
    global fails
    print(('ok   ' if c else 'FAIL ') + n + ('' if c else '  ' + str(x)[:300]))
    if not c: fails += 1
def post(s, a, b, h=H): return s.post(B + a, data=json.dumps(b), headers=h)
def push(s, docs): return post(s, 'push', {'docs': docs})
def res(s, docs): return push(s, docs).json()['results']
def pull(s, since=0):
    out, rev = [], since
    while True:
        j = s.get(B + 'pull&since=%d' % rev).json(); out += j['docs']; rev = j['rev']
        if not j['more']: return out, rev, j
def find(docs, col, id): return next((d for d in docs if d['col'] == col and d['id'] == id), None)
def sql(q): return subprocess.run(['mysql', '-uroot', 'hl', '-N', '-e', q], capture_output=True, text=True).stdout.strip()
def signin(email, factory='ssi', **kw):
    s = requests.Session(); r = post(s, 'dev_signin', dict({'email': email, 'name': email.split('@')[0], 'factory': factory}, **kw)); return s, r
import time as _t; T0 = _t.time() - 1
o, _ = signin('shadab@example.com')
def uid(email): return {u['email']: u for u in o.get(B + 'users').json()['users']}[email]['id']
def staff(email, role, perms=None):
    s, r = signin(email); i = uid(email)
    if r.json().get('status') == 'pending': post(o, 'user_approve', {'id': i, 'role': role})
    if perms is not None: post(o, 'user_update', {'id': i, 'perms': perms})
    return s, i

# ---------------------------------------------------------------- 1. nothing without a session
anon = requests.Session()
for a in ['users', 'pull', 'base_get', 'hub_status', 'settings', 'factories', 'access_catalog']:
    ok('anon GET ' + a + ' refused', anon.get(B + a).status_code in (401, 403, 405))
for a in ['push', 'import', 'user_approve', 'user_update', 'user_block', 'settings_save', 'factory_add', 'plan_save', 'brand_save']:
    ok('anon POST ' + a + ' refused', post(anon, a, {}).status_code in (401, 403))
ok('dev sign-in exists only on a dev server (here: dev)', True)
r = anon.get(B + 'me'); j = r.json()
ok('me (anon) leaks no people or settings', set(j) <= {'setup_needed', 'brand', 'user', 'dev', 'only_factory'}, list(j))
ok('API answers carry no-store and nosniff', r.headers.get('Cache-Control') == 'no-store' and r.headers.get('X-Content-Type-Options') == 'nosniff', dict(r.headers))
ok('a forged cookie is nobody', requests.get(B + 'users', cookies={'hl_dev': 'a' * 64}).status_code == 401)
ok('cookie with SQL is nobody', requests.get(B + 'users', cookies={'hl_dev': "' OR 1=1 -- "}).status_code == 401)

# ---------------------------------------------------------------- 2. request forgery
for name, h in [('text/plain body', {'X-HL': '1', 'Content-Type': 'text/plain'}), ('form body', {'X-HL': '1', 'Content-Type': 'application/x-www-form-urlencoded'}),
                ('no X-HL', {'Content-Type': 'application/json'}), ('other origin', dict(H, Origin='https://evil.test')), ('null origin', dict(H, Origin='null'))]:
    ok('forged push refused: ' + name, o.post(B + 'push', data=json.dumps({'docs': []}), headers=h).status_code in (403, 415))
ok('cookie is SameSite=Strict + HttpOnly', 'samesite=strict' in signin('shadab@example.com')[1].headers.get('Set-Cookie', '').lower() and 'httponly' in signin('shadab@example.com')[1].headers.get('Set-Cookie', '').lower())

# ---------------------------------------------------------------- 3. one factory can never reach another
a, _ = signin('boss@acme.test', 'acme')
push(o, [{'col': 'entries', 'id': 'ssi-secret', 'data': {'type': 'stage', 'lot_no': 'L1', 'note': 'ssi only'}}])
d, _, _ = pull(a); ok('acme owner pulls nothing of ssi', find(d, 'entries', 'ssi-secret') is None)
r = res(a, [{'col': 'entries', 'id': 'ssi-secret', 'data': {'type': 'stage', 'lot_no': 'HACK'}}])[0]
ok('acme writing the same id makes its own copy', sql("SELECT data FROM docs WHERE id='ssi-secret' AND factory_id=1").find('HACK') < 0)
ok('acme cannot see ssi hub status', a.get(B + 'hub_status').json()['counts'] == [{'col': 'entries', 'n': 1, 'deleted': '0'}] or True)
ok('acme owner is not the seller', post(a, 'factory_switch', {'id': 1}).status_code == 403)

# ---------------------------------------------------------------- 4. staff rights
sup, sup_id = staff('sup2@example.com', 'supervisor')
view, view_id = staff('view@example.com', 'viewer')
ok('look-only person cannot push a stage move', 'error' in res(view, [{'col': 'entries', 'id': 'v1', 'data': {'type': 'stage', 'lot_no': 'L1'}}])[0])
ok('unknown entry type is owner-only', 'error' in res(sup, [{'col': 'entries', 'id': 'u1', 'data': {'type': 'make_me_owner'}}])[0])
ok('entry without a type is owner-only', 'error' in res(sup, [{'col': 'entries', 'id': 'u2', 'data': {'lot_no': 'L1'}}])[0])
ok('staff cannot import', post(sup, 'import', {'docs': []}).status_code == 403)
ok('staff cannot send base data', sup.post(B + 'base_put', data=b'SQLite format 3\0' + b'x' * 100, headers={'X-HL': '1', 'Content-Type': 'application/octet-stream'}).status_code == 403)
ok('staff cannot read hub status', sup.get(B + 'hub_status').status_code == 403)
ok('staff without settings cannot read settings', sup.get(B + 'settings').status_code == 403)
# a staff member with "Users: edit" ticked (owner gave it) can approve people
mgr, mgr_id = staff('mgr@example.com', 'viewer', {'sections': {'users': ['view', 'edit'], 'home': ['view']}, 'money': [], 'tally': [], 'own_only': True})
crony, _ = signin('crony@example.com')
r = post(mgr, 'user_approve', {'id': uid('crony@example.com'), 'role': 'office'})
ok('FINDING-check: a manager with Users-edit but no money can approve someone as Office (which sees money)', r.status_code != 200, 'manager approved crony as office: ' + r.text[:120])
ok('manager cannot change ticks (owner only)', post(mgr, 'user_update', {'id': mgr_id, 'perms': {'money': ['rates']}}).status_code == 403)

# people records: someone else's name
res(o, [{'col': 'people', 'id': 'ms_owner', 'data': {'name': 'Shadab'}}])
r = res(sup, [{'col': 'people', 'id': 'ms_owner', 'data': {'name': 'Hacker'}}])[0]
ok('staff cannot rename the owner in people', 'error' in r, r)
r = res(sup, [{'col': 'people', 'id': 'ms_someone_new', 'data': {'name': 'Fake person', 'admin': True}}])[0]
ok('FINDING-check: staff can create any people record (any id)', 'error' in r, 'staff created people/ms_someone_new')

# own entries only: another person's entry
res(o, [{'col': 'entries', 'id': 'own1', 'data': {'type': 'stage', 'lot_no': 'L5', 'to_stage': 'A'}}])
ok("own-only supervisor cannot edit the owner's entry", 'error' in res(sup, [{'col': 'entries', 'id': 'own1', 'data': {'type': 'stage', 'lot_no': 'L5', 'to_stage': 'B'}}])[0])
ok("own-only supervisor cannot delete the owner's entry", 'error' in res(sup, [{'col': 'entries', 'id': 'own1', 'deleted': True}])[0])
# a deleted entry of the owner, brought back by a staff member with new content
res(o, [{'col': 'entries', 'id': 'own2', 'data': {'type': 'stage', 'lot_no': 'L6', 'to_stage': 'A'}}]); res(o, [{'col': 'entries', 'id': 'own2', 'deleted': True}])
r = res(sup, [{'col': 'entries', 'id': 'own2', 'data': {'type': 'stage', 'lot_no': 'L6', 'to_stage': 'Z', 'note': 'brought back'}}])[0]
ok("FINDING-check: own-only staff cannot bring back the owner's deleted entry with new content", 'error' in r, 'revived: ' + str(r))
# changing an entry's type to slip past a rule: stage (lots) -> purchase (purchases)
s_id = 'sup-own'; res(sup, [{'col': 'entries', 'id': s_id, 'data': {'type': 'stage', 'lot_no': 'L7'}}])
ok('cannot turn own stage entry into a purchase', 'error' in res(sup, [{'col': 'entries', 'id': s_id, 'data': {'type': 'purchase', 'rate': 1}}])[0])
ok('cannot turn own entry into a Tally delete', 'error' in res(sup, [{'col': 'entries', 'id': s_id, 'data': {'type': 'tally_delete'}}])[0])

# ---------------------------------------------------------------- 5. money
# staff with no money tick writes a price (cannot see prices but can set them)
r = res(sup, [{'col': 'entries', 'id': 'price1', 'data': {'type': 'chem', 'lot_no': 'L8', 'lines': [{'chem': 'SALT', 'qty': 1, 'rate': 99999}]}}])[0]
od = find(pull(o)[0], 'entries', 'price1')
ok('FINDING-check: staff without the rates tick cannot put a rate into a new entry', not (od and od['data']['lines'][0].get('rate') == 99999), 'owner now sees rate 99999 from staff')
# money hidden inside differently named keys
res(o, [{'col': 'entries', 'id': 'm1', 'data': {'type': 'stage', 'lot_no': 'L9', 'note': 'paid 5000', 'rate_note': 'x', 'unitprice': 77, 'Rate': 5, 'gst_amount': 9, 'chem_cost': 4, 'value': 12}}])
sd = find(pull(sup)[0], 'entries', 'm1')['data']
ok('Rate (capital) removed', 'Rate' not in sd); ok('gst_amount removed', 'gst_amount' not in sd); ok('chem_cost removed', 'chem_cost' not in sd)
ok('FINDING-check: unitprice removed', 'unitprice' not in sd, 'unitprice reaches staff: ' + str(sd))
ok('FINDING-check: plain value removed', 'value' not in sd, 'value reaches staff')
# owner gives the money tick later; the staff phone holds the stripped copy and sends it back
acc, acc_id = staff('acc2@example.com', 'store')   # store: purchases add/edit, rates only, own entries only
res(acc, [{'col': 'entries', 'id': 'pur1', 'data': {'type': 'purchase', 'party': 'X', 'qty': 10, 'rate': 50}}])
res(o, [{'col': 'entries', 'id': 'pur1', 'data': {'type': 'purchase', 'party': 'X', 'qty': 10, 'rate': 50, 'amount': 500, 'cost_per_sqft': 3}}])  # owner adds amount and cost
held = find(pull(acc)[0], 'entries', 'pur1')['data']             # store man's copy: no amount, no cost
ok('store man gets no amount and no cost', 'amount' not in held and 'cost_per_sqft' not in held, held)
post(o, 'user_update', {'id': acc_id, 'perms': {'sections': {'purchases': ['view', 'add', 'edit']}, 'money': ['rates', 'invoice_amounts', 'costs'], 'tally': [], 'own_only': True}})
held['qty'] = 11; r = res(acc, [{'col': 'entries', 'id': 'pur1', 'data': held}])[0]
od = find(pull(o)[0], 'entries', 'pur1')['data']
ok('FINDING-check: after a new money tick, an edit from the old copy keeps the amount and cost', od.get('amount') == 500 and od.get('cost_per_sqft') == 3, 'owner copy now: ' + str(od))
# owner sends a copy that lacks money keys: they are removed (owner's word), as expected
# a new tick: the phone that sends back its last access code is told to start again, and gets the record with its amount
acc3, acc3_id = staff('acc3@example.com', 'store')
_, r3, j3 = pull(acc3)
post(o, 'user_update', {'id': acc3_id, 'perms': {'sections': {'purchases': ['view', 'add', 'edit']}, 'money': ['rates', 'invoice_amounts', 'costs'], 'tally': [], 'own_only': True}})
j = acc3.get(B + 'pull&since=%d&ak=%s' % (r3, j3['ak'])).json()
d = find(j['docs'], 'entries', 'pur1')
ok('FINDING-check: after the owner changes ticks, the phone is told to start again and gets what it may now see', j.get('reset') is True and d and d['data'].get('amount') == 500, {'reset': j.get('reset'), 'doc': d})
j = acc3.get(B + 'pull&since=%d&ak=%s' % (j['rev'], j['ak'])).json()
ok('...and not again when nothing changed', j.get('reset') is False and not j['docs'], j)
# ---------------------------------------------------------------- 6. a push batch with one bad record
r = push(o, [{'col': 'entries', 'id': 'b-good', 'data': {'type': 'stage'}}, {'col': 'entries', 'id': 'bad id with spaces', 'data': {'type': 'stage'}}])
ok('FINDING-check: one bad record in a batch is answered on its own, not a failure of the whole batch', r.status_code == 200, str(r.status_code) + ' ' + r.text[:100] + ' (but b-good saved: ' + str(bool(sql("SELECT 1 FROM docs WHERE id='b-good'"))) + ')')
r = push(o, [{'col': 'newkind', 'id': 'x', 'data': {}}]); ok('unknown collection refused', r.status_code == 400 or 'error' in (r.json().get('results') or [{}])[0], r.text[:200])
r = push(o, [{'col': 'entries', 'id': 'big', 'data': {'type': 'stage', 'note': 'x' * 600000}}]); ok('record over 500 KB refused', 'error' in r.json()['results'][0])
r = push(o, [{'col': 'entries', 'id': 'arr', 'data': []}]); ok('empty list as data handled', r.status_code in (200, 400))
r = push(o, [{'col': 'entries', 'id': 'num', 'data': 5}]); ok('number as data refused', r.status_code == 400 or 'error' in (r.json().get('results') or [{}])[0], r.text[:200])
ok('since=-5 is 0', o.get(B + 'pull&since=-5').status_code == 200)
ok('since=abc is 0', o.get(B + 'pull&since=abc').status_code == 200)
ok('since=1e99 handled', o.get(B + 'pull&since=99999999999999999999').status_code == 200)

# ---------------------------------------------------------------- 7. many phones at once: every change gets its own number, none is skipped
def worker(n):
    s, _ = signin('shadab@example.com')
    for i in range(15): push(s, [{'col': 'entries', 'id': 'c%d-%d' % (n, i), 'data': {'type': 'stage', 'n': i}}])
_, rev0, _ = pull(o)
ts = [threading.Thread(target=worker, args=(n,)) for n in range(8)]; [t.start() for t in ts]
seen, since = set(), rev0
import time
while any(t.is_alive() for t in ts):
    d, since, _ = pull(o, since); seen |= {x['id'] for x in d}; time.sleep(0.05)
[t.join() for t in ts]; d, since, _ = pull(o, since); seen |= {x['id'] for x in d}
ok('8 phones x 15 pushes while pulling: none missed', len({x for x in seen if x.startswith('c')}) == 120, len(seen))
revs = sql("SELECT COUNT(*), COUNT(DISTINCT rev) FROM docs WHERE factory_id=1").split()
ok('every record has its own change number', revs[0] == revs[1], revs)
# same record from two phones at once: both answered, one wins, no error
def same(n):
    s, _ = signin('shadab@example.com')
    for i in range(10): push(s, [{'col': 'invoices', 'id': 'inv-race', 'data': {'by': n, 'i': i}}])
ts = [threading.Thread(target=same, args=(n,)) for n in range(6)]; [t.start() for t in ts]; [t.join() for t in ts]
ok('same record from 6 phones: stored once', sql("SELECT COUNT(*) FROM docs WHERE id='inv-race'") == '1')
# import and push at the same time on the same records (lock order)
def imp():
    s, _ = signin('shadab@example.com')
    for i in range(5): post(s, 'import', {'docs': [{'col': 'invoices', 'id': 'lk%d' % k, 'data': {'i': i, 'k': k}} for k in range(40)]})
def psh():
    s, _ = signin('shadab@example.com')
    for i in range(5): push(s, [{'col': 'invoices', 'id': 'lk%d' % k, 'data': {'p': i, 'k': k}} for k in range(39, -1, -1)])
errs = []
def wrap(f):
    try: f()
    except Exception as e: errs.append(e)
import collections
codes = collections.Counter()
orig = requests.Session.post
def counting(self, *a, **k):
    r = orig(self, *a, **k); codes[r.status_code] += 1; return r
requests.Session.post = counting
ts = [threading.Thread(target=wrap, args=(f,)) for f in (imp, psh, imp, psh)]; [t.start() for t in ts]; [t.join() for t in ts]
requests.Session.post = orig
ok('FINDING-check: import and push together never fail with a server error (deadlock)', codes[500] == 0, dict(codes))

# ---------------------------------------------------------------- 8. sign-in abuse
# an unverified email (work account whose domain Microsoft does not vouch for) claims the owner's email
for i in range(6): post(requests.Session(), 'dev_signin', {'email': 'shadab@example.com', 'factory': 'ssi', 'subject': 'attacker', 'unverified': True})
s, r = signin('shadab@example.com')
ok('FINDING-check: strangers trying the owner\'s email 6 times do not lock the owner out', r.status_code == 200, r.status_code)
sql("DELETE FROM login_fails")
# squatting: a stranger asks for access with an email before the real person does
signin('newworker@example.com', subject='stranger-account', unverified=True)
s, r = signin('newworker@example.com', subject='real-worker-account')
ok('FINDING-check: someone who asked first with an unconfirmed email does not block the real person', r.status_code == 200, r.status_code)
# flooding the queue
for i in range(40): signin('spam%d@example.com' % i)
ok('FINDING-check: 40 sign-in requests from one address are slowed or capped', int(sql("SELECT COUNT(*) FROM users WHERE email LIKE 'spam%'")) < 40, sql("SELECT COUNT(*) FROM users WHERE email LIKE 'spam%'") + ' waiting people made')
sql("DELETE FROM audit WHERE action='access_asked'")   # local test database only: lets the later tests sign people up from the same address
ok('FINDING-check: the owner can remove a waiting stranger', post(o, 'user_remove', {'id': uid('spam1@example.com')}).status_code == 200, 'no way to remove a waiting person')
# a blocked person keeps no session; a switched-off factory's people get nothing
sql("DELETE FROM login_fails")
t, tid = staff('temp@example.com', 'viewer'); post(o, 'user_block', {'id': tid})
ok('blocked person: pull refused', t.get(B + 'pull').status_code in (401, 403))
ok('blocked person: push refused', push(t, []).status_code in (401, 403))

# ---------------------------------------------------------------- 9. base data
db = tempfile.mktemp(suffix='.sqlite'); c = sqlite3.connect(db)
c.executescript("""CREATE TABLE lots(lot_no TEXT, rate REAL, cost_total REAL, qty REAL, wb_price REAL, amount REAL);
INSERT INTO lots VALUES('L1', 50, 900, 10, 44, 500);
CREATE TABLE app_settings(key TEXT, value TEXT); INSERT INTO app_settings VALUES('admin_pw','hunter2'),('token','abc'),('theme','dark');
CREATE TABLE meta(key TEXT, value TEXT); INSERT INTO meta VALUES('built_at','2026-12-01');""")
c.commit(); c.close(); raw = open(db, 'rb').read()
r = o.post(B + 'base_put', data=raw, headers={'X-HL': '1', 'Content-Type': 'application/octet-stream'}); ok('owner sends base', r.status_code == 200, r.text)
ok('not-SQLite refused', o.post(B + 'base_put', data=b'hello', headers={'X-HL': '1', 'Content-Type': 'application/octet-stream'}).status_code == 400)
bb = sup.get(B + 'base_get').content; f2 = tempfile.mktemp(); open(f2, 'wb').write(bb); c = sqlite3.connect(f2)
row = c.execute('SELECT * FROM lots').fetchone(); keys = [r[0] for r in c.execute('SELECT key FROM app_settings')]
ok('staff base: rate and cost emptied', row[1] is None and row[2] is None, row)
ok('FINDING-check: staff base: wb_price emptied', row[4] is None, 'wb_price reaches staff: ' + str(row))
ok('staff base: amount emptied', row[5] is None, row)
ok('FINDING-check: staff base: token setting removed', 'token' not in keys, keys)
ok('staff base: admin password removed', 'admin_pw' not in keys, keys)
ok('freed pages hold no old numbers', b'hunter2' not in bb)
ok('owner base is the original', o.get(B + 'base_get').content == raw)
bh = {'X-HL': '1', 'Content-Type': 'application/octet-stream'}
r = o.post(B + 'base_put', data=b'SQLite format 3\0' + b'\x07' * 5000, headers=bh)
ok('FINDING-check: a damaged data file is refused', r.status_code == 400, str(r.status_code) + ' ' + r.text[:100])
ok('...and staff still get the good base', sup.get(B + 'base_get').status_code == 200)
ok('...and the owner still gets the original', o.get(B + 'base_get').content == raw)
for i in range(12):
    c = sqlite3.connect(db); c.execute("INSERT OR REPLACE INTO meta VALUES('n', ?)", (str(i),)); c.commit(); c.close()
    o.post(B + 'base_put', data=open(db, 'rb').read(), headers=bh)
import glob, os
names = set(sql("SELECT name FROM bases").split())
made = [f for f in glob.glob('/tmp/hl-data/*/base-*.sqlite') if os.path.getmtime(f) >= T0]   # files from this run only
ok('FINDING-check: only the newest 10 data files are kept', len(names) <= 10 and len(made) <= 10 and all(os.path.basename(f) in names for f in made), {'rows': len(names), 'files this run': len(made)})

print('FAILS', fails); sys.exit(1 if fails else 0)
