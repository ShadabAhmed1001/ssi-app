# Records kept on the server, with change history (12-Dec-2026). Run after api_test.py.
# Checks: a stale copy loses to a newer one and is kept as "lost"; shared invoice settings come back to be joined; resends change nothing;
# every version is kept; the owner sees changes and deleted records and brings them back; staff can't; the switch is the owner's.
import requests, json, subprocess, time
B = 'http://127.0.0.1:8801/api/?a='
H = {'X-HL': '1', 'Content-Type': 'application/json'}
fails = 0
def ok(n, c, x=''):
    global fails
    print(('ok   ' if c else 'FAIL ') + n + ('' if c else '  ' + str(x)[:300]))
    if not c: fails += 1
def post(s, a, b, h=H): return s.post(B + a, data=json.dumps(b), headers=h)
def res(s, docs): r = post(s, 'push', {'docs': docs}); return r.json()['results']
def sql(q): return subprocess.run(['mysql', '-uroot', 'hl', '-N', '-e', q], capture_output=True, text=True).stdout.strip()
def signin(email, factory='ssi'):
    s = requests.Session(); r = post(s, 'dev_signin', {'email': email, 'name': email.split('@')[0], 'factory': factory}); return s, r
o, _ = signin('shadab@example.com')
def uid(email): return {u['email']: u for u in o.get(B + 'users').json()['users']}[email]['id']
def staff(email, role, perms=None):
    s, r = signin(email); i = uid(email)
    if r.json().get('status') == 'pending': post(o, 'user_approve', {'id': i, 'role': role})
    if perms is not None: post(o, 'user_update', {'id': i, 'perms': perms})
    return s, i

# ---------------------------------------------------------------- the switch
ok('switch is off at first', o.get(B + 'me').json()['settings']['records_on_server'] is False)
st, sid = staff('hist-office@example.com', 'office', {'sections': {'settings': ['view', 'edit'], 'lots': ['view', 'add', 'edit', 'delete'], 'dispatch': ['view', 'add', 'edit', 'delete']}, 'money': [], 'tally': [], 'own_only': False})
ok('staff with Settings tick cannot switch it', post(st, 'settings_save', {'values': {'records_on_server': True}}).status_code == 403)
r = post(o, 'settings_save', {'values': {'records_on_server': True}}); ok('owner switches it on', r.status_code == 200 and r.json()['values']['records_on_server'] is True, r.text)
ok('phones learn it from me', st.get(B + 'me').json()['settings']['records_on_server'] is True)

# ---------------------------------------------------------------- conflicts
E = lambda at, **kw: dict({'type': 'stage', 'lot_no': 'H1', 'stage': 'DYE', '_at': at, '_by': 'x'}, **kw)
r = res(o, [{'col': 'entries', 'id': 'h-1', 'data': E('2026-12-12T10:00:00Z'), 'base': 0}])[0]; ok('new record saved', r.get('ok'), r); rv1 = r['rev']
r = res(o, [{'col': 'entries', 'id': 'h-1', 'data': E('2026-12-12T10:00:00Z'), 'base': 0}])[0]; ok('resend of the same is harmless', r.get('same') and r['rev'] == rv1, r)
r = res(st, [{'col': 'entries', 'id': 'h-1', 'data': E('2026-12-12T10:05:00Z', stage='FINISH'), 'base': rv1}])[0]; ok('staff change on the current copy saved', r.get('ok'), r); rv2 = r['rev']
# the owner's phone still had rev1 and changed it earlier (by its own clock): it loses, its copy is kept, it is sent the winner
r = res(o, [{'col': 'entries', 'id': 'h-1', 'data': E('2026-12-12T10:02:00Z', stage='SHAVE'), 'base': rv1}])[0]
ok('older change on a stale copy loses', r.get('conflict') and r['data']['stage'] == 'FINISH' and r['rev'] == rv2, r)
ok('the losing copy is kept', sql("SELECT COUNT(*) FROM doc_hist WHERE doc_id='h-1' AND kind='lost' AND data LIKE '%SHAVE%'") == '1')
# a newer change on a stale copy wins
r = res(o, [{'col': 'entries', 'id': 'h-1', 'data': E('2026-12-12T10:09:00Z', stage='PACK'), 'base': rv1}])[0]; ok('newer change on a stale copy wins', r.get('ok'), r); rv3 = r['rev']
# no base (the trial's copying, old phones): as before, last one wins
r = res(o, [{'col': 'entries', 'id': 'h-1', 'data': E('2026-12-12T09:00:00Z', stage='OLD')}])[0]; ok('without a base: saved as before', r.get('ok'), r)
r = res(o, [{'col': 'entries', 'id': 'h-1', 'data': E('2026-12-12T10:10:00Z', stage='PACK2'), 'base': r['rev']}])[0]; ok('back to normal', r.get('ok'))
# a record someone deleted: a stale edit does not bring it back
r = res(o, [{'col': 'quotes', 'id': 'q-1', 'data': {'party': 'ACME', '_at': '2026-12-12T10:00:00Z'}, 'base': 0}])[0]; qr = r['rev']
r = res(st, [{'col': 'quotes', 'id': 'q-1', 'deleted': True, 'base': qr}])[0]; ok('staff deletes a quote', r.get('ok'), r)
r = res(o, [{'col': 'quotes', 'id': 'q-1', 'data': {'party': 'ACME 2', '_at': '2026-12-12T11:00:00Z'}, 'base': qr}])[0]
ok('stale edit of a deleted record: told it is deleted', r.get('conflict') and r['data'] is None, r)
ok('...and the edit is kept as lost', sql("SELECT COUNT(*) FROM doc_hist WHERE doc_id='q-1' AND kind='lost'") == '1')
# invset: always joined on the phone
r = res(o, [{'col': 'invset', 'id': 'main', 'data': {'parties': {'A': 1}, 'lastNo': 3, '_at': '2026-12-12T10:00:00Z'}, 'base': 0}])[0]; ir = r['rev']
r = res(st, [{'col': 'invset', 'id': 'main', 'data': {'parties': {'A': 1, 'B': 1}, 'lastNo': 4, '_at': '2026-12-12T10:01:00Z'}, 'base': ir}])[0]; ok('invset change saved', r.get('ok'), r)
r = res(o, [{'col': 'invset', 'id': 'main', 'data': {'parties': {'A': 1, 'C': 1}, 'lastNo': 4, '_at': '2026-12-12T10:02:00Z'}, 'base': ir}])[0]
ok('stale invset comes back to be joined', r.get('conflict') and r.get('join') and 'B' in r['data']['parties'], r)
# a stale delete still deletes (the record is kept in the history)
r = res(o, [{'col': 'quotes', 'id': 'q-2', 'data': {'party': 'BETA', '_at': '2026-12-12T10:00:00Z'}, 'base': 0}])[0]; q2 = r['rev']
res(st, [{'col': 'quotes', 'id': 'q-2', 'data': {'party': 'BETA ltd', '_at': '2026-12-12T10:05:00Z'}, 'base': q2}])
r = res(o, [{'col': 'quotes', 'id': 'q-2', 'deleted': True, 'base': q2}])[0]; ok('stale delete deletes', r.get('ok'), r)

# ---------------------------------------------------------------- get
r = post(st, 'get', {'docs': [{'col': 'entries', 'id': 'h-1'}, {'col': 'quotes', 'id': 'q-1'}, {'col': 'entries', 'id': 'nope'}]}).json()['docs']
ok('get: current copies', r[0]['data']['stage'] == 'PACK2' and r[1]['data'] is None and r[2]['data'] is None and r[2]['rev'] == 0, r)
ok('get: bad kind refused', post(st, 'get', {'docs': [{'col': 'bogus', 'id': 'x'}]}).status_code == 400)

# ---------------------------------------------------------------- history, changes, deleted, restore
ok('staff cannot see the history', st.get(B + 'changes').status_code == 403 and st.get(B + 'history&col=entries&id=h-1').status_code == 403)
ok('staff cannot restore', post(st, 'restore', {'hist': 1}).status_code == 403)
h = o.get(B + 'history&col=entries&id=h-1').json(); vs = h['versions']
ok('every version kept', [v['data']['stage'] for v in vs if v['kind'] != 'lost'] == ['PACK2', 'OLD', 'PACK', 'FINISH', 'DYE'], [(v['kind'], v['data']['stage']) for v in vs])
ok('versions say who', vs[-1]['by'] == 'Shadab' and any(v['by'] == 'hist-office' for v in vs), [v['by'] for v in vs])
ch = o.get(B + 'changes').json()['changes']
ok('changes: newest first, with words', ch[0]['col'] == 'quotes' and ch[0]['kind'] == 'delete' and 'Quote' in ch[0]['label'] and 'BETA' in ch[0]['label'], ch[0])
e = next(c for c in ch if c['id'] == 'h-1' and c['kind'] == 'edit')
ok('an edit says what changed', any(l.startswith('stage:') for l in e['diff']), e)
lost = next(c for c in ch if c['kind'] == 'lost')
ok('a lost copy is listed, with a way to use it', lost['lost'] and lost['undo'] is None, lost)
dl = o.get(B + 'changes&deleted=1').json()['deleted']
ok('deleted records listed', {d['id'] for d in dl} >= {'q-1', 'q-2'} and all(d['hist'] for d in dl if d['id'] in ('q-1', 'q-2')), dl)
q2d = next(d for d in dl if d['id'] == 'q-2')
ok('deleted record shows its last content', 'BETA ltd' in q2d['label'], q2d)
rev0 = int(sql("SELECT rev FROM doc_revs WHERE factory_id=1"))
r = post(o, 'restore', {'hist': q2d['hist']}); ok('owner brings a deleted record back', r.status_code == 200 and r.json()['ok'], r.text)
ok('it is back, as its last version', json.loads(sql("SELECT data FROM docs WHERE id='q-2'"))['party'] == 'BETA ltd')
p = st.get(B + 'pull&since=%d' % rev0).json()['docs']; ok('phones get it at their next sync', any(d['id'] == 'q-2' and d['data'] and d['data']['party'] == 'BETA ltd' for d in p), p)
ok('the bring-back is in the history', sql("SELECT kind FROM doc_hist WHERE doc_id='q-2' ORDER BY id DESC LIMIT 1") == 'restore')
# undo an edit: put back the version before it
e2 = next(c for c in o.get(B + 'changes').json()['changes'] if c['id'] == 'h-1' and c['kind'] == 'edit')
r = post(o, 'restore', {'hist': e2['undo']}); ok('owner undoes an edit', r.status_code == 200, r.text)
ok('the record is the version before', json.loads(sql("SELECT data FROM docs WHERE id='h-1'"))['stage'] == 'OLD', sql("SELECT data FROM docs WHERE id='h-1'"))
r = post(o, 'restore', {'hist': e2['undo']}); ok('doing it again changes nothing', r.json().get('same'), r.text)
# the losing copy can be used instead
r = post(o, 'restore', {'hist': lost['lost']}); ok('owner uses the copy that lost', r.status_code == 200)
ok('...now the record', json.loads(sql("SELECT data FROM docs WHERE id='%s'" % lost['id']))['stage' if lost['col'] == 'entries' else 'party'] in ('SHAVE', 'ACME 2'))
ok('restore of another factory\'s version refused', post(o, 'restore', {'hist': 999999}).status_code == 404)

# ---------------------------------------------------------------- records from before history was kept
sql("INSERT INTO docs (factory_id, col, id, data, made_by, changed_by, rev, changed_at) VALUES (1,'quotes','old-1','{\"party\":\"PRE\"}',NULL,1,1,'2026-12-01 10:00:00')")
r = res(o, [{'col': 'quotes', 'id': 'old-1', 'deleted': True}])[0]; ok('old record deleted', r.get('ok'))
dl = o.get(B + 'changes&deleted=1').json()['deleted']; d = next(x for x in dl if x['id'] == 'old-1')
ok('a record from before history can still be brought back', d['hist'] and 'PRE' in d['label'], d)

# ---------------------------------------------------------------- money stays hidden in a conflict answer
r = res(o, [{'col': 'invoices', 'id': 'inv-h', 'data': {'vno': '9/26', 'party': 'X', 'amount': 5000, '_at': '2026-12-12T12:00:00Z'}, 'base': 0}])[0]; iv = r['rev']
res(o, [{'col': 'invoices', 'id': 'inv-h', 'data': {'vno': '9/26', 'party': 'X', 'amount': 5100, '_at': '2026-12-12T12:05:00Z'}, 'base': iv}])
r = res(st, [{'col': 'invoices', 'id': 'inv-h', 'data': {'vno': '9/26', 'party': 'Y', '_at': '2026-12-12T12:01:00Z'}, 'base': iv}])[0]
ok('conflict answer to staff has no money', r.get('conflict') and 'amount' not in r['data'], r)
ok('...and the owner\'s amount is safe', json.loads(sql("SELECT data FROM docs WHERE id='inv-h'"))['amount'] == 5100)

# ---------------------------------------------------------------- the old daily tidy-up check
ok('base_put from a stale parent refused', o.post(B + 'base_put&parent=base-old.sqlite', data=b'SQLite format 3\x00' + b'\x00' * 100, headers={'X-HL': '1', 'Content-Type': 'application/octet-stream'}).status_code in (400, 409))
post(o, 'settings_save', {'values': {'records_on_server': False}})
print('FAILS', fails)
