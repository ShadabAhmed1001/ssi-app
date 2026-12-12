# Piece 4: the hub. Run after api_test.py (factories ssi and acme exist). Uses a copy of the real app data for the base tests.
import requests, json, sqlite3, os, re, sys, tempfile, shutil
B = 'http://127.0.0.1:8801/api/?a='
H = {'X-HL': '1', 'Content-Type': 'application/json'}
REAL = '/home/claude/x/t/app/live.db'
fails = 0
def ok(n, c, x=''):
    global fails
    print(('ok   ' if c else 'FAIL ') + n + ('' if c else '  ' + str(x)[:300]))
    if not c: fails += 1
def post(s, a, b): return s.post(B + a, data=json.dumps(b), headers=H)
def push(s, docs): return post(s, 'push', {'docs': docs})
def pull(s, since=0):
    out, rev = [], since
    while True:
        j = s.get(B + 'pull&since=%d' % rev).json(); out += j['docs']; rev = j['rev']
        if not j['more']: return out, rev, j
def find(docs, col, id): return next((d for d in docs if d['col'] == col and d['id'] == id), None)
def signin(email):
    s = requests.Session(); r = post(s, 'dev_signin', {'email': email, 'name': email.split('@')[0], 'factory': 'ssi'}); assert r.status_code == 200, r.text; return s

o = signin('shadab@example.com')
users = {u['email']: u for u in o.get(B + 'users').json()['users']}
def staff(email, role):
    s = signin(email); uid = {u['email']: u for u in o.get(B + 'users').json()['users']}[email]['id']
    if {u['email']: u for u in o.get(B + 'users').json()['users']}[email]['status'] == 'pending': post(o, 'user_approve', {'id': uid, 'role': role})
    return s, uid
sup, sup_id = staff('sup@example.com', 'supervisor')   # lots, recipes, chemicals; no money; own entries only
acc, acc_id = staff('acc@example.com', 'office')       # orders, purchases, dispatch; rates, invoice amounts, ledgers; Tally invoice

# the owner sends records
e1 = {'type': 'stage', 'lot_no': 'L900', 'to_stage': 'Crusting', 'entry_date': '2026-12-11', 'lines': [{'chem': 'SALT', 'qty': 5, 'rate': 12.5, 'line_cost': 62.5}]}
r = push(o, [{'col': 'entries', 'id': 'e1', 'data': e1},
             {'col': 'entries', 'id': 'o1', 'data': {'type': 'order', 'po_no': 'PO-9', 'lines': [{'item': 'Nappa', 'qty_sqft': 100, 'rate': 95, 'amount': 9500}], 'total': 9500}},
             {'col': 'invoices', 'id': 'i1', 'data': {'party': 'Mohiuddin', 'amount': 4883, 'lines': [{'item': 'x', 'rate': 10, 'amount': 4883}]}},
             {'col': 'payments', 'id': 'p1', 'data': {'party': 'Mohiuddin', 'amount': 4000}},
             {'col': 'people', 'id': 'u-owner', 'data': {'name': 'Shadab'}}]).json()
ok('owner sends 5', all(x.get('ok') for x in r['results']), r)
r2 = push(o, [{'col': 'entries', 'id': 'e1', 'data': e1}]).json()['results'][0]; ok('same again: nothing new', r2.get('same'), r2)

# what each person gets
d, rev, j = pull(sup); s1 = find(d, 'entries', 'e1')
ok('supervisor gets the entry', s1 is not None)
ok('...without rate or cost, at any depth', s1 and s1['data']['lines'][0] == {'chem': 'SALT', 'qty': 5}, s1)
ok('supervisor gets the order entry, money removed', find(d, 'entries', 'o1')['data'] == {'type': 'order', 'po_no': 'PO-9', 'lines': [{'item': 'Nappa', 'qty_sqft': 100}]}, find(d, 'entries', 'o1'))
ok('supervisor gets no invoices', find(d, 'invoices', 'i1') is None)
ok('supervisor gets no payments', find(d, 'payments', 'p1') is None)
ok('supervisor told which money is hidden', sorted(j['hidden']) == sorted(['rates', 'invoice_amounts', 'costs', 'lot_profit', 'pay', 'ledgers']), j['hidden'])
d, rev, j = pull(acc)
ok('office: invoice with amounts', find(d, 'invoices', 'i1') and find(d, 'invoices', 'i1')['data']['amount'] == 4883)
ok('office: payments (ledger tick)', find(d, 'payments', 'p1') is not None)
ok('office: rate kept, cost removed', find(d, 'entries', 'e1')['data']['lines'][0] == {'chem': 'SALT', 'qty': 5, 'rate': 12.5}, find(d, 'entries', 'e1'))
d, rev0, j = pull(o); ok('owner: everything as sent', find(d, 'entries', 'e1')['data'] == e1 and j['hidden'] == [])
ok('pull since: only newer', pull(o, rev0)[0] == [])

# who may send what
res = lambda s, docs: push(s, docs).json()['results']
ok('supervisor adds a stage move', res(sup, [{'col': 'entries', 'id': 's1', 'data': {'type': 'stage', 'lot_no': 'L900', 'to_stage': 'Dyeing'}}])[0].get('ok'))
ok('supervisor answers a late stage move (v274 late_move: Lots)', res(sup, [{'col': 'entries', 'id': 'lm1', 'data': {'type': 'late_move', 'lot_no': 'L900', 'data': {'lot': 'L900', 'to': 'Dyeing', 'on': '2026-12-01', 'choice': 'keep'}}}])[0].get('ok'))
ok('supervisor may not add an order', 'error' in res(sup, [{'col': 'entries', 'id': 's2', 'data': {'type': 'order', 'po_no': 'X'}}])[0])
ok('supervisor may not add a skin purchase', 'error' in res(sup, [{'col': 'entries', 'id': 's3', 'data': {'type': 'purchase'}}])[0])
ok('supervisor may not change the owner\'s entry', 'error' in res(sup, [{'col': 'entries', 'id': 'e1', 'data': dict(e1, to_stage='Finish')}])[0])
ok('supervisor may not delete the owner\'s entry', 'error' in res(sup, [{'col': 'entries', 'id': 'e1', 'deleted': True}])[0])
ok('supervisor may not touch invoices', 'error' in res(sup, [{'col': 'invoices', 'id': 'i2', 'data': {'amount': 1}}])[0])
ok('unknown kind of entry: owner only', 'error' in res(sup, [{'col': 'entries', 'id': 's4', 'data': {'type': 'mystery'}}])[0])
ok('Tally delete needs the Tally tick', 'error' in res(acc, [{'col': 'entries', 'id': 'a1', 'data': {'type': 'tally_delete', 'vno': '96'}}])[0])
ok('owner may send a Tally delete', res(o, [{'col': 'entries', 'id': 'o2', 'data': {'type': 'tally_delete', 'vno': '0'}}])[0].get('ok'))
ok('changing a stage entry into an order: refused', 'error' in res(sup, [{'col': 'entries', 'id': 's1', 'data': {'type': 'order', 'po_no': 'Y'}}])[0])
# money the supervisor can't see survives his change
res(o, [{'col': 'entries', 'id': 's1', 'data': {'type': 'stage', 'lot_no': 'L900', 'to_stage': 'Dyeing', 'rate': 7}}])
mine = find(pull(sup)[0], 'entries', 's1'); ok('he sees his entry, rate hidden', mine['data'] == {'type': 'stage', 'lot_no': 'L900', 'to_stage': 'Dyeing'} and mine['mine'], mine)
ok('he changes his own entry', res(sup, [{'col': 'entries', 'id': 's1', 'data': {'type': 'stage', 'lot_no': 'L900', 'to_stage': 'Crusting'}}])[0].get('ok'))
ok('the owner\'s rate is kept', find(pull(o)[0], 'entries', 's1')['data'] == {'type': 'stage', 'lot_no': 'L900', 'to_stage': 'Crusting', 'rate': 7})
ok('no Delete tick: he may not delete even his own', 'error' in res(sup, [{'col': 'entries', 'id': 's1', 'deleted': True}])[0])
p = o.get(B + 'users').json()['users']; p = [u for u in p if u['id'] == sup_id][0]['perms']; p['sections']['lots'].append('delete')
post(o, 'user_update', {'id': sup_id, 'perms': p})
ok('with the tick: he deletes his own entry', res(sup, [{'col': 'entries', 'id': 's1', 'deleted': True}])[0].get('ok'))
ok('others learn of the delete', find(pull(acc, rev0)[0], 'entries', 's1')['data'] is None)
ok('only his own name in people', 'error' in res(sup, [{'col': 'people', 'id': 'u-owner', 'data': {'name': 'x'}}])[0])

# money packed inside entry lines (the app's l1, l2 … texts) and every real entry from the phones
po = {'type': 'order', 'data': {'po': 'PO-77', 'customer': 'X', 'l1': 'BUFF GRAINY~^~3000~^~65~^~4107~^~195000', 'l2': 'COW~^~10~^~87~^~4107~^~870'}}
rw = {'type': 'rework_use', 'data': {'lot': 'L545', 'l1': 'CHEM~^~FORMIC ACID~^~14~^~KG~^~96~^~1344~^~', 'l2': 'MACHINE~^~Soakback~^~5~^~~^~92~^~460~^~'}}
cp = {'type': 'chem_purchase', 'data': {'party': 'Chemgems', 'total': 1000, 'xml': '<X/>', 'l1': 'FORMIC ACID~^~280~^~96~^~2~^~18'}}
res(o, [{'col': 'entries', 'id': 'po77', 'data': po}, {'col': 'entries', 'id': 'rw1', 'data': rw}, {'col': 'entries', 'id': 'cp1', 'data': cp}])
d = pull(sup)[0]
ok('order lines: rate and amount blanked for the supervisor', find(d, 'entries', 'po77')['data']['data']['l1'] == 'BUFF GRAINY~^~3000~^~~^~4107~^~', find(d, 'entries', 'po77'))
ok('rework lines: rate and amount blanked', find(d, 'entries', 'rw1')['data']['data']['l1'] == 'CHEM~^~FORMIC ACID~^~14~^~KG~^~~^~~^~', find(d, 'entries', 'rw1'))
ok('chemical bill: rate, discount, total and XML gone', find(d, 'entries', 'cp1')['data']['data'] == {'party': 'Chemgems', 'l1': 'FORMIC ACID~^~280~^~~^~~^~18'}, find(d, 'entries', 'cp1'))
da = pull(acc)[0]
ok('office: order rate and amount kept', find(da, 'entries', 'po77')['data'] == po)
ok('office: rework amount (a cost) blanked, rate kept', find(da, 'entries', 'rw1')['data']['data']['l1'] == 'CHEM~^~FORMIC ACID~^~14~^~KG~^~96~^~~^~')
# the owner lets the supervisor change orders; his change keeps the rates he can't see
p = o.get(B + 'users').json()['users']; p = [u for u in p if u['id'] == sup_id][0]['perms']; p['sections']['orders'] = ['view', 'add', 'edit']; p['own_only'] = False
post(o, 'user_update', {'id': sup_id, 'perms': p})
mine = find(pull(sup)[0], 'entries', 'po77')['data']; mine['data']['l1'] = mine['data']['l1'].replace('~^~3000~^~', '~^~3200~^~')
ok('supervisor changes an order quantity', res(sup, [{'col': 'entries', 'id': 'po77', 'data': mine}])[0].get('ok'))
ok('...rate and amount kept from before', find(pull(o)[0], 'entries', 'po77')['data']['data']['l1'] == 'BUFF GRAINY~^~3200~^~65~^~4107~^~195000', find(pull(o)[0], 'entries', 'po77'))
# every real phone entry (293, 6-Dec copy): what the supervisor gets holds none of the numbers known to be money
real = json.load(open('/home/claude/x/t/app/live/entries.json'))
r = post(o, 'import', {'docs': [{'col': 'entries', 'id': 'R' + e['id'], 'data': e} for e in real]}).json()
ok('real entries imported', r.get('added') == len(real) and not r.get('skipped'), {k: r.get(k) for k in ('added', 'same', 'skipped')})
got = {x['id']: x['data'] for x in pull(sup)[0] if x['id'].startswith('R')}
leak = []
for e in real:
    g = got.get('R' + e['id']); t = e.get('type'); dd = e.get('data') if isinstance(e.get('data'), dict) else {}
    for k, v in dd.items():
        if re.match(r'^l\d+$', k) and t in ('order', 'chem_purchase', 'rework_use', 'audit'):
            idx = {'order': [2, 4], 'chem_purchase': [2, 3], 'rework_use': [4, 5], 'audit': [2, 10]}[t]
            gl = g['data'][k].split('~^~')
            if any(i < len(gl) and gl[i] != '' for i in idx): leak.append((t, k, g['data'][k]))
        if re.match(r'^(rate|amount|total|xml)$', k) and k in (g.get('data') or {}): leak.append((t, k))
ok('real entries: no rate, amount, total or bill XML left for the supervisor', not leak, leak[:5])

# other factory: nothing of SSI
a = requests.Session(); post(a, 'dev_signin', {'email': 'boss@acme.test', 'factory': 'acme'})
ok('acme sees none of SSI', pull(a)[0] == [])
ok('acme writing the same id makes its own record', res(a, [{'col': 'entries', 'id': 'e1', 'data': {'type': 'stage', 'lot_no': 'A1'}}])[0].get('ok') and find(pull(o)[0], 'entries', 'e1')['data'] == e1)

# request checks
ok('push needs X-HL', requests.post(B + 'push', data='{}', headers={'Content-Type': 'application/json'}, cookies=o.cookies).status_code == 403)
ok('more than 500: refused', push(o, [{'col': 'entries', 'id': 'x%d' % i, 'data': {'type': 'stage'}} for i in range(501)]).status_code == 400)
rb = lambda r: r.status_code == 400 or (r.status_code == 200 and all('error' in x for x in r.json()['results']))   # since 12-Dec each record is answered on its own
ok('unknown collection: refused', rb(push(o, [{'col': 'secrets', 'id': 'x', 'data': {}}])))
ok('bad id: refused', rb(push(o, [{'col': 'entries', 'id': '../x', 'data': {}}])))
ok('signed out: refused', requests.get(B + 'pull').status_code in (401, 403))

# one-time import (owner only)
imp = [{'col': 'entries', 'id': 'old%d' % i, 'data': {'type': 'stage', 'lot_no': 'L1', '_by': 'phone'}} for i in range(3)]
ok('staff may not import', post(sup, 'import', {'docs': imp}).status_code == 403)
r = post(o, 'import', {'docs': imp}).json(); ok('import 3', r.get('added') == 3, r)
r = post(o, 'import', {'docs': imp}).json(); ok('import again: all same', r.get('same') == 3 and r.get('added') == 0, r)

# base data: real copy, stripped per person
raw = open(REAL, 'rb').read()
bh = dict(H, **{'Content-Type': 'application/octet-stream'})
ok('staff may not send base data', acc.post(B + 'base_put', data=raw, headers=bh).status_code == 403)
ok('not a data file: refused', o.post(B + 'base_put', data=b'hello', headers=bh).status_code == 400)
r = o.post(B + 'base_put', data=raw, headers=bh); ok('owner sends base data', r.status_code == 200, r.text)
def get_base(s):
    r = s.get(B + 'base_get'); assert r.status_code == 200, r.text
    f = tempfile.mktemp(suffix='.sqlite'); open(f, 'wb').write(r.content); return f, r.content
fo, bo = get_base(o); ok('owner gets it unchanged', bo == raw)
fs, bs = get_base(sup); fa, ba = get_base(acc)
S, A, R = sqlite3.connect(fs), sqlite3.connect(fa), sqlite3.connect(REAL)
one = lambda c, q: c.execute(q).fetchone()[0]
ok('same lots for staff', one(S, 'select count(*) from lots') == one(R, 'select count(*) from lots') and one(S, 'select count(*) from lot_data') == one(R, 'select count(*) from lot_data'))
ok('supervisor: skin rates gone', one(S, 'select count(*) from purchases where rate is not null') == 0 and one(R, 'select count(*) from purchases where rate is not null') > 0)
ok('supervisor: order amounts gone', one(S, 'select count(*) from order_lines where rate is not null or amount is not null') == 0)
ok('supervisor: Tally balances and bills gone', one(S, 'select count(*) from tally_ledgers where ob is not null or cb is not null') == 0 and one(S, 'select count(*) from tally_sale_bills where amount is not null') == 0 and one(S, 'select count(*) from tally_ledger_rows where dr is not null') == 0)
ok('supervisor: Tally waiting list amounts and XML gone', one(S, 'select count(*) from app_tally where payload is not null or total is not null') == 0)
ok('office: rates and amounts kept', one(A, 'select count(*) from purchases where rate is not null') == one(R, 'select count(*) from purchases where rate is not null') and one(A, 'select count(*) from tally_sale_bills where amount is not null') > 0)
ok('office: audit money (costs) gone', one(A, 'select count(*) from chem_audits where value_short is not null or value_excess is not null') == 0)
ok('no staff copy holds the old admin password', b'admin_pw' not in bs and b'admin_pw' not in ba and one(S, "select count(*) from app_settings where key='admin_pw'") == 0)
pw = R.execute("select value from app_settings where key='admin_pw'").fetchone()[0].encode()
ok('...not even in free pages', pw not in bs and pw not in ba)
def packed_left(c, t, col, idx):
    n = 0
    for (txt,) in c.execute(f'select "{col}" from {t} where "{col}" is not null and "{col}" <> ""'):
        for ln in txt.split('~^~'):
            f = ln.split('|'); n += sum(1 for i in idx if i < len(f) and f[i] != '')
    return n
ok('real data has Tally lines with prices to test', packed_left(R, 'tally_purchases', 'lines', [2, 4]) > 0 and packed_left(R, 'tally_sale_bills', 'lines', [2, 4]) > 0)
ok('supervisor: Tally purchase and sale lines have no rate or amount', packed_left(S, 'tally_purchases', 'lines', [2, 3, 4]) == 0 and packed_left(S, 'tally_sale_bills', 'lines', [2, 3, 4]) == 0 and packed_left(S, 'tally_sale_bills', 'ledgers', [1]) == 0)
ok('...but item names and quantities stay', packed_left(S, 'tally_purchases', 'lines', [0, 1]) == packed_left(R, 'tally_purchases', 'lines', [0, 1]))
ok('office: Tally lines whole', packed_left(A, 'tally_purchases', 'lines', [2, 4]) == packed_left(R, 'tally_purchases', 'lines', [2, 4]))
ok('rework costs: supervisor and office both without amounts', one(S, 'select count(*) from lot_rework_cost where amount is not null') == 0 and one(A, 'select count(*) from lot_rework_cost where amount is not null') == 0)
ok('settings kept for staff (app_settings and chem_settings values)', one(S, "select count(*) from app_settings where value is not null") == one(R, "select count(*) from app_settings where value is not null and key not like '%pw%'") and one(S, 'select count(*) from chem_settings where value is not null') == one(R, 'select count(*) from chem_settings where value is not null'))
# a sweep: every money-named column in the supervisor's copy is empty
money = re.compile(r'rate|amount|^total$|cost|profit|^dr$|^cr$|^ob$|^cb$|value_short|value_excess|variance_value|payload|wage|salary', re.I)  # settings tables' value is not money
left = []
for (t,) in S.execute("select name from sqlite_master where type='table'"):
    for c in [r[1] for r in S.execute(f'pragma table_info("{t}")')]:
        if money.search(c) and one(S, f'select count(*) from "{t}" where "{c}" is not null'): left.append(f'{t}.{c}')
ok('sweep: no money column left for the supervisor', not left, left)
st = o.get(B + 'hub_status').json(); ok('hub status', st['sqlite'] and st['base']['bytes'] == len(raw), st)
ok('staff may not see hub status', sup.get(B + 'hub_status').status_code == 403)

print('\n%d failed' % fails if fails else '\nall ok'); sys.exit(1 if fails else 0)
