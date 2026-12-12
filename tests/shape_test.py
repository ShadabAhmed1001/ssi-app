# A record comes back from the server exactly as the phone sent it (12-Dec-2026): an empty object stays {}, an object keyed 0,1,2 stays
# an object, and a copy stored before this fix (with {} turned into []) is put right by the next copy, with no new version in the history.
# Run after api_test.py.
import requests, json, subprocess
B = 'http://127.0.0.1:8801/api/?a='
H = {'X-HL': '1', 'Content-Type': 'application/json'}
fails = 0
def ok(n, c, x=''):
    global fails
    print(('ok   ' if c else 'FAIL ') + n + ('' if c else '  ' + str(x)[:300]))
    if not c: fails += 1
def post(s, a, b): return s.post(B + a, data=json.dumps(b), headers=H)
def sql(q): return subprocess.run(['mysql', '-uroot', 'hl', '-N', '-e', q], capture_output=True, text=True).stdout.strip()
o = requests.Session(); post(o, 'dev_signin', {'email': 'shadab@example.com', 'name': 'shadab', 'factory': 'ssi'})
canon = lambda v: json.dumps(v, sort_keys=False, separators=(',', ':'))
doc = {'type': 'recipe', 'lot_no': 'S1', 'cells': {}, 'after': {'crust': [{'r': 4, 'q': 1.5}], 'x': {}, 'lst': []}, 'byrow': {'0': 'a', '1': 'b'},
       'note': 'é / ok', 'n': 3200, 'f': 0.1, 'data': {}, '_at': '2026-12-12T10:00:00Z'}
r = post(o, 'push', {'docs': [{'col': 'entries', 'id': 'shape-1', 'data': doc, 'base': 0}]}).json()['results'][0]; ok('saved', r.get('ok'), r)
g = post(o, 'get', {'docs': [{'col': 'entries', 'id': 'shape-1'}]}).json()['docs'][0]['data']
ok('get gives back exactly what was sent', canon(g) == canon(doc), canon(g))
p = [d for d in o.get(B + 'pull&since=0').json()['docs'] if d['id'] == 'shape-1'][0]['data']
ok('pull gives back exactly what was sent', canon(p) == canon(doc), canon(p))
r = post(o, 'push', {'docs': [{'col': 'entries', 'id': 'shape-1', 'data': doc, 'base': r['rev']}]}).json()['results'][0]
ok('the same copy again changes nothing', r.get('same'), r)
r2 = post(o, 'import', {'docs': [{'col': 'entries', 'id': 'shape-1', 'data': doc}]}).json(); ok('import of the same copy: same', r2.get('same') == 1, r2)
# a copy stored before the fix, with {} as []
bad = json.dumps(dict(doc, cells=[], data=[], after=dict(doc['after'], x=[]), byrow=['a', 'b']), separators=(',', ':'), ensure_ascii=False)
sql("UPDATE docs SET data='" + bad.replace("'", "''") + "' WHERE id='shape-1'")
h0 = sql("SELECT COUNT(*) FROM doc_hist WHERE doc_id='shape-1'")
r2 = post(o, 'import', {'docs': [{'col': 'entries', 'id': 'shape-1', 'data': doc}]}).json(); ok('the copying puts it right', r2.get('added') == 1, r2)
g = post(o, 'get', {'docs': [{'col': 'entries', 'id': 'shape-1'}]}).json()['docs'][0]['data']
ok('...and it reads back as sent', canon(g) == canon(doc), canon(g))
ok('...with no new version in the history', sql("SELECT COUNT(*) FROM doc_hist WHERE doc_id='shape-1'") == h0)
# a real change still makes a version, and the Changes page shows no change for an unchanged {}
d2 = dict(doc, note='changed', _at='2026-12-12T11:00:00Z')
rv = post(o, 'get', {'docs': [{'col': 'entries', 'id': 'shape-1'}]}).json()['docs'][0]['rev']
r = post(o, 'push', {'docs': [{'col': 'entries', 'id': 'shape-1', 'data': d2, 'base': rv}]}).json()['results'][0]; ok('a real change is saved', r.get('ok'), r)
ok('...as a new version', int(sql("SELECT COUNT(*) FROM doc_hist WHERE doc_id='shape-1'")) == int(h0) + 1)
ch = [c for c in o.get(B + 'changes').json()['changes'] if c['id'] == 'shape-1'][0]
ok('Changes lists only what changed', ch['diff'] == ['note: é / ok → changed'], ch['diff'])
hv = o.get(B + 'history&col=entries&id=shape-1').json()['versions']
ok('history gives versions in their shape', canon(hv[0]['data']) == canon(d2), canon(hv[0]['data']))
r = post(o, 'restore', {'hist': hv[1]['hist']}); g = post(o, 'get', {'docs': [{'col': 'entries', 'id': 'shape-1'}]}).json()['docs'][0]['data']
ok('bringing back an older version keeps its shape', r.status_code == 200 and canon(g) == canon(doc), canon(g))
print('FAILS', fails)
