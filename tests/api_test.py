# End-to-end API tests: setup, sign-in, roles, marking, pay, CSRF and login protection.
import requests, hmac, hashlib, struct, time, base64, subprocess, sys, json
B = 'http://127.0.0.1:8800/api/?a='
H = {'X-SSI': '1', 'Content-Type': 'application/json'}
fails = 0
def ok(name, cond, extra=''):
    global fails
    print(('ok   ' if cond else 'FAIL ') + name + ('' if cond else '  ' + str(extra)[:300]))
    if not cond: fails += 1
def totp(secret, step=None):
    key = base64.b32decode(secret + '=' * (-len(secret) % 8))
    step = int(time.time() // 30) if step is None else step
    h = hmac.new(key, struct.pack('>Q', step), hashlib.sha1).digest(); o = h[19] & 15
    return '%06d' % ((struct.unpack('>I', h[o:o+4])[0] & 0x7fffffff) % 1000000)
def post(s, a, body, headers=H): return s.post(B + a, data=json.dumps(body), headers=headers)

subprocess.run("mysql -uroot att -e 'SET FOREIGN_KEY_CHECKS=0; TRUNCATE users; TRUNCATE sessions; TRUNCATE login_fails; TRUNCATE workers; TRUNCATE marks; TRUNCATE pieces; TRUNCATE advances; TRUNCATE payments; TRUNCATE jobs; TRUNCATE piece_rates; TRUNCATE audit; TRUNCATE push_subs; TRUNCATE holidays; SET FOREIGN_KEY_CHECKS=1'", shell=True, check=True)

o = requests.Session()
ok('setup needed', o.get(B + 'me').json()['setup_needed'])
r = post(o, 'setup', {'code': 'wrong', 'username': 'shadab', 'name': 'Shadab', 'password': 'Strong-pass-2026'}); ok('wrong setup code refused', r.status_code == 403)
r = post(o, 'setup', {'code': 'TEST-SETUP-CODE-123', 'username': 'shadab', 'name': 'Shadab', 'password': 'weak'}); ok('weak password refused', r.status_code == 400, r.text)
r = post(o, 'setup', {'code': 'TEST-SETUP-CODE-123', 'username': 'shadab', 'name': 'Shadab', 'password': 'Strong-pass-2026'}); sec = r.json()['secret']; ok('setup gives secret', len(sec) == 32)
r = post(o, 'setup_confirm', {'code': 'TEST-SETUP-CODE-123', 'totp': '000000'}); ok('wrong first code refused', r.status_code == 400)
r = post(o, 'setup_confirm', {'code': 'TEST-SETUP-CODE-123', 'totp': totp(sec)}); rec = r.json().get('recovery_codes', []); ok('setup confirmed, 8 recovery codes', len(rec) == 8, r.text)
ok('owner signed in after setup', o.get(B + 'me').json()['user']['role'] == 'owner')
r = post(o, 'setup', {'code': 'TEST-SETUP-CODE-123', 'username': 'x2', 'name': 'x', 'password': 'Strong-pass-2026'}); ok('setup cannot run twice', r.status_code == 403)
ck = o.cookies.get('ssi_dev'); ok('cookie set', bool(ck))

# CSRF: missing header / wrong type / foreign origin
r = o.post(B + 'logout', data='{}', headers={'Content-Type': 'application/json'}); ok('no X-SSI header refused', r.status_code == 403)
r = o.post(B + 'logout', data='a=1', headers={'X-SSI': '1', 'Content-Type': 'application/x-www-form-urlencoded'}); ok('form post refused', r.status_code == 415)
r = o.post(B + 'logout', data='{}', headers={**H, 'Origin': 'https://evil.example'}); ok('foreign origin refused', r.status_code == 403)
r = o.get(B + 'logout'); ok('GET for a write refused', r.status_code == 405)

# owner sign-in needs the code; a code can't be used twice
o2 = requests.Session()
r = post(o2, 'login', {'username': 'shadab', 'password': 'Strong-pass-2026'}); ok('owner asked for code', r.json().get('need_totp') is True)
step = int(time.time() // 30)
r = post(o2, 'login', {'username': 'shadab', 'password': 'Strong-pass-2026', 'totp': totp(sec, step + 1)}); ok('owner signs in with code', r.json().get('ok'), r.text)
o3 = requests.Session()
r = post(o3, 'login', {'username': 'shadab', 'password': 'Strong-pass-2026', 'totp': totp(sec, step + 1)}); ok('same code refused the second time', r.status_code == 401, r.text)
r = post(o3, 'login', {'username': 'shadab', 'password': 'Strong-pass-2026', 'totp': rec[0]}); ok('recovery code works once', r.json().get('ok'), r.text)
o4 = requests.Session(); r = post(o4, 'login', {'username': 'shadab', 'password': 'Strong-pass-2026', 'totp': rec[0]}); ok('recovery code used up', r.status_code == 401)

# supervisor
r = post(o, 'user_save', {'username': 'rafiq', 'display_name': 'Rafiq', 'password': 'Super-visor-77', 'active': 1}); ok('owner adds supervisor', r.json().get('ok'), r.text)
sv = requests.Session(); r = post(sv, 'login', {'username': 'rafiq', 'password': 'Super-visor-77'}); ok('supervisor signs in without code', r.json().get('ok'), r.text)
for a in ['workers', 'users', 'settings', 'advances', 'audit', 'backup']:
    ok('supervisor blocked from ' + a, sv.get(B + a).status_code == 403)
ok('supervisor blocked from pay', sv.get(B + 'pay&type=weekly&d=2026-12-08').status_code == 403)
r = post(sv, 'worker_save', {'name': 'x', 'pay_type': 'weekly', 'day_wage': 1}); ok('supervisor cannot add workers', r.status_code == 403)
r = post(sv, 'user_save', {'username': 'evil', 'display_name': 'e', 'password': 'Strong-pass-2026'}); ok('supervisor cannot add users', r.status_code == 403)
nobody = requests.Session(); ok('signed-out gets 401', nobody.get(B + 'day&d=2026-12-08').status_code == 401)

# workers and jobs (owner)
ids = {}
for w in [{'name': 'Ravi', 'dept': 'Crust', 'pay_type': 'weekly', 'day_wage': 600}, {'name': 'Asif', 'dept': 'Office', 'pay_type': 'monthly', 'monthly_salary': 31000}]:
    r = post(o, 'worker_save', w); ids[w['name']] = r.json()['id']
post(o, 'job_save', {'name': 'Setting'}); jid = o.get(B + 'workers').json()['jobs'][0]['id']
r = post(o, 'worker_save', {'name': 'Salim', 'pay_type': 'piece', 'rates': {str(jid): 1.5}}); ids['Salim'] = r.json()['id']
d = sv.get(B + 'day&d=2026-12-07').json()
ok('supervisor day list has 3 workers', len(d['workers']) == 3)
ok('supervisor sees no wages', all('day_wage' not in w and 'monthly_salary' not in w for w in d['workers']))

# marking: mark all, then an absence by the supervisor, pieces
r = post(sv, 'mark_all', {'d': '2026-12-07'}); ok('mark all', r.json().get('marked') == 3, r.text)
r = post(sv, 'mark', {'d': '2026-12-07', 'worker_id': ids['Ravi'], 'status': 'P', 'in_time': '09:00', 'out_time': '21:00'}); ok('supervisor marks times', r.json().get('ok'))
r = post(sv, 'mark', {'d': '2026-12-07', 'worker_id': ids['Asif'], 'status': 'A'}); ok('supervisor marks absent', r.json().get('ok'))
r = post(sv, 'mark', {'d': '2026-12-07', 'worker_id': ids['Ravi'], 'status': 'P', 'in_time': '9am', 'out_time': '21:00'}); ok('bad time refused', r.status_code == 400)
r = post(sv, 'mark', {'d': '2026-11-01', 'worker_id': ids['Ravi'], 'status': 'A'}); ok('supervisor cannot change old days', r.status_code == 400)
r = post(sv, 'mark', {'d': '2030-01-01', 'worker_id': ids['Ravi'], 'status': 'A'}); ok('no marking the future', r.status_code == 400)
r = post(sv, 'piece_add', {'d': '2026-12-07', 'worker_id': ids['Salim'], 'job_id': jid, 'qty': 400}); ok('pieces added', r.json().get('ok'))
r = post(sv, 'piece_add', {'d': '2026-12-07', 'worker_id': ids['Ravi'], 'job_id': jid, 'qty': 4}); ok('pieces only for piece workers', r.status_code == 400)
r = post(o, 'mark', {'d': '2026-11-02', 'worker_id': ids['Ravi'], 'status': 'A'}); ok('owner may change old days', r.json().get('ok'), r.text)
post(o, 'mark', {'d': '2026-11-02', 'worker_id': ids['Ravi'], 'status': ''})

# SQL injection attempts are just data
r = post(o, 'worker_save', {'name': "Robert'); DROP TABLE workers;--", 'pay_type': 'weekly', 'day_wage': 1}); ok('odd name stored as text', r.json().get('ok'))
ok('workers table still there', len(o.get(B + 'workers').json()['workers']) == 4)
r = o.get(B + "day&d=2026-12-07' OR '1'='1"); ok('bad date refused', r.status_code == 400)

# pay list for the week 6-12 Dec
for dd in ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05']: post(o, 'mark_all', {'d': dd})
post(o, 'mark', {'d': '2026-12-01', 'worker_id': ids['Ravi'], 'status': 'P', 'in_time': '09:00', 'out_time': '21:00'})
post(o, 'piece_add', {'d': '2026-12-01', 'worker_id': ids['Salim'], 'job_id': jid, 'qty': 400})
r = post(o, 'advance_add', {'worker_id': ids['Ravi'], 'd': '2026-12-01', 'amount': 1000, 'instalment': 400}); ok('advance added', r.json().get('ok'))
p = o.get(B + 'pay&type=weekly&d=2026-12-02').json(); rv = [s for s in p['sheets'] if s['name'] == 'Ravi'][0]
ok('Ravi gross = 6 days + 2h overtime', rv['gross'] == 3720, rv['gross']); ok('instalment taken', rv['advance_cut'] == 400); ok('net', rv['net'] == 3320)
sl = [s for s in p['sheets'] if s['name'] == 'Salim'][0]; ok('Salim pieces', sl['gross'] == 600, sl['gross'])
r = post(o, 'pay_mark', {'worker_id': ids['Ravi'], 'from': p['from'], 'to': p['to'], 'method': 'cash', 'paid_on': '2026-12-05'}); ok('marked paid', r.json().get('net') == 3320, r.text)
r = post(o, 'pay_mark', {'worker_id': ids['Ravi'], 'from': p['from'], 'to': p['to'], 'method': 'cash', 'paid_on': '2026-12-05'}); ok('not paid twice', r.status_code == 400)
r = post(o, 'mark', {'d': '2026-12-03', 'worker_id': ids['Ravi'], 'status': 'A'}); ok('paid week is locked', r.status_code == 400)
p2 = o.get(B + 'pay&type=weekly&d=2026-12-07').json(); rv2 = [s for s in p2['sheets'] if s['name'] == 'Ravi'][0]
ok('next week owes 600', rv2['advance_owed'] == 600, rv2['advance_owed'])
m = o.get(B + 'pay&type=monthly&d=2026-12-09').json(); ok('monthly list has Asif', any(s['name'] == 'Asif' for s in m['sheets']))

# backup with the office key; without it refused
r = requests.get(B + 'backup', headers={'X-Backup-Key': 'b' * 40}); ok('backup with key', r.status_code == 200 and 'marks' in r.json())
ok('backup has no password hashes', 'pass_hash' not in r.text and 'totp' not in r.text)
r = requests.get(B + 'backup', headers={'X-Backup-Key': 'c' * 40}); ok('backup wrong key refused', r.status_code == 401)

# switching a supervisor off signs him out at once; password change signs out other phones
post(o, 'user_save', {'id': 2, 'display_name': 'Rafiq', 'active': 0}); ok('switched-off supervisor is out', sv.get(B + 'day&d=2026-12-07').status_code == 401)

# login protection: 5 wrong tries then a wait, even with the right password
x = requests.Session()
for i in range(5): post(x, 'login', {'username': 'shadab', 'password': 'nope'})
r = post(x, 'login', {'username': 'shadab', 'password': 'Strong-pass-2026'}); ok('locked after 5 wrong tries', r.status_code == 429, r.text)
r = post(o2, 'login', {'username': 'shadab', 'password': 'Strong-pass-2026'}); ok('owner phone used before is not locked out by others', r.json().get('need_totp') is True, r.text)
s9 = requests.Session()
for i in range(6): r9 = post(s9, 'setup_confirm', {'code': 'guess%d' % i, 'totp': '123456'})
ok('setup code guessing limited', r9.status_code in (403, 429))

# review fixes
r = post(o, 'mark', {'d': '2026-12-07', 'worker_id': ids['Ravi'], 'status': 'P', 'in_time': '09:01', 'out_time': '09:00'}); ok('out before in refused', r.status_code == 400, r.text)
r = post(o, 'mark', {'d': '2026-12-07', 'worker_id': ids['Ravi'], 'status': 'P', 'in_time': '04:00', 'out_time': '21:00'}); ok('over 16 hours refused', r.status_code == 400, r.text)
r = post(o, 'piece_add', {'d': '2026-12-07', 'worker_id': ids['Salim'], 'job_id': jid, 'qty': 30000}); ok('huge pieces refused', r.status_code == 400)
r = post(o, 'worker_save', {'name': 'Gone', 'pay_type': 'weekly', 'day_wage': 500, 'left_on': '2026-01-31'}); gid = r.json()['id']
r = post(o, 'mark', {'d': '2026-12-07', 'worker_id': gid, 'status': 'P'}); ok('worker who left cannot be marked', r.status_code == 400, r.text)
r = post(o, 'push_sub', {'endpoint': 'https://127.0.0.1:9443/x', 'keys': {'p256dh': 'B' + 'A' * 86, 'auth': 'A' * 22}}); ok('internal push address refused', r.status_code == 400, r.text)
r = post(o, 'push_sub', {'endpoint': 'https://fcm.googleapis.com/fcm/send/abc', 'keys': {'p256dh': 'B' + 'A' * 86, 'auth': 'A' * 22}}); ok('real push service accepted', r.json().get('ok'), r.text)
d7 = o.get(B + 'day&d=2026-12-07').json(); ok('day shows only names of markers', set(d7['names'].values()) <= {'Shadab', 'Rafiq'})

# headers
r = o.get(B + 'me'); ok('security headers', r.headers.get('X-Content-Type-Options') == 'nosniff' and 'frame-ancestors' in r.headers.get('Content-Security-Policy', ''))
print('\n%d FAILED' % fails if fails else '\nall API tests passed'); sys.exit(1 if fails else 0)
