# Piece 1 end-to-end: setup, approval queue, per-person ticks, settings, seller tools, isolation between factories, request checks.
import requests, json, subprocess, sys
B = 'http://127.0.0.1:8801/api/?a='
H = {'X-HL': '1', 'Content-Type': 'application/json'}
fails = 0
def ok(n, c, x=''):
    global fails
    print(('ok   ' if c else 'FAIL ') + n + ('' if c else '  ' + str(x)[:300]))
    if not c: fails += 1
def post(s, a, b, h=H): return s.post(B + a, data=json.dumps(b), headers=h)
subprocess.run("mysql -uroot -e 'DROP DATABASE hl; CREATE DATABASE hl CHARACTER SET utf8mb4'", shell=True, check=True)

o = requests.Session()
ok('setup needed', o.get(B + 'me').json()['setup_needed'])
ok('wrong setup code', post(o, 'setup', {'code': 'x', 'slug': 'ssi', 'factory_name': 'S. S. International', 'owner_email': 'shadab@example.com'}).status_code == 403)
r = post(o, 'setup', {'code': 'HL-TEST-SETUP', 'slug': 'ssi', 'factory_name': 'S. S. International', 'owner_email': 'Shadab@Example.com', 'owner_name': 'Shadab'}); ok('setup', r.json().get('ok'), r.text)
ok('setup only once', post(o, 'setup', {'code': 'HL-TEST-SETUP', 'slug': 'x2', 'factory_name': 'x', 'owner_email': 'a@b.com'}).status_code == 403)
ok('brand default', o.get(B + 'me').json()['brand']['brand_name'] == 'Hidelogic')

r = post(o, 'dev_signin', {'email': 'shadab@example.com', 'name': 'Shadab', 'factory': 'ssi'}); ok('owner signs in, active', r.json().get('status') == 'active', r.text)
me = o.get(B + 'me').json(); ok('owner has all', me['perms']['owner'] and len(me['perms']['sections']) == 14 and me['user']['super'])

# a new person: waits, no access
w = requests.Session()
r = post(w, 'dev_signin', {'email': 'ravi@example.com', 'name': 'Ravi', 'factory': 'ssi'}); ok('new person pending', r.json().get('status') == 'pending')
ok('pending sees no perms', 'perms' not in w.get(B + 'me').json())
ok('pending cannot list users', w.get(B + 'users').status_code == 403)
ok('pending cannot read settings', w.get(B + 'settings').status_code == 403)
us = o.get(B + 'users').json()['users']; rv = [u for u in us if u['email'] == 'ravi@example.com'][0]
ok('owner sees him waiting first', us[0]['status'] == 'pending')
ok('bad role refused', post(o, 'user_approve', {'id': rv['id'], 'role': 'king'}).status_code == 400)
r = post(o, 'user_approve', {'id': rv['id'], 'role': 'supervisor'}); ok('approved as supervisor', r.json()['user']['status'] == 'active', r.text)
m = w.get(B + 'me').json(); ok('now sees his ticks', m['perms']['sections'].get('lots') == ['view', 'add', 'edit'] and m['perms']['money'] == [] and m['perms']['own_only'])
ok('supervisor cannot read settings', w.get(B + 'settings').status_code == 403)
ok('supervisor cannot change access', post(w, 'user_update', {'id': rv['id'], 'perms': {'sections': {'settings': ['edit']}}}).status_code == 403)
# owner ticks: add view of settings, money rates; unknown keys dropped; edit implies view
r = post(o, 'user_update', {'id': rv['id'], 'perms': {'sections': {'settings': ['edit'], 'bogus': ['view'], 'lots': ['view', 'fly']}, 'money': ['rates', 'gold'], 'tally': ['delete'], 'own_only': False}})
p = r.json()['user']['perms']; ok('ticks cleaned', p['sections'] == {'settings': ['view', 'edit'], 'lots': ['view']} and p['money'] == ['rates'] and p['tally'] == ['delete'] and not p['own_only'], p)
ok('he can now read settings', w.get(B + 'settings').status_code == 200)
r = post(w, 'settings_save', {'values': {'tally_company': 'S. S. International', 'duty_start': '09:00'}}); ok('he saves settings', r.status_code == 200, r.text)
ok('bad setting refused', post(w, 'settings_save', {'values': {'duty_start': '25:00'}}).status_code == 400)
ok('unknown setting refused', post(w, 'settings_save', {'values': {'nope': 1}}).status_code == 400)
ok('only the owner switches the app ticks', post(w, 'settings_save', {'values': {'app_follows_ticks': True}}).status_code == 403)
ok('bad GSTIN refused', post(w, 'settings_save', {'values': {'gstin': '123'}}).status_code == 400)
ok('good GSTIN', post(w, 'settings_save', {'values': {'gstin': '19ABCDE1234F1Z5'}}).status_code == 200)
ok('owner cannot be changed', post(o, 'user_update', {'id': me['user']['id'], 'perms': {}}).status_code == 400)

# switch off: sessions end, sign-in refused, back on
ok('switched off', post(o, 'user_block', {'id': rv['id']}).json().get('ok'))
ok('his session ended', w.get(B + 'users').status_code in (401, 403))
ok('blocked cannot sign in', post(requests.Session(), 'dev_signin', {'email': 'ravi@example.com', 'factory': 'ssi'}).status_code == 403)
ok('back on', post(o, 'user_block', {'id': rv['id'], 'on': True}).json().get('ok'))
ok('same email, other account refused', post(requests.Session(), 'dev_signin', {'email': 'ravi@example.com', 'factory': 'ssi', 'subject': 'someone-else'}).status_code == 403)

# seller tools: a second factory, isolation, plan limit, switch off
f = o.get(B + 'factories').json(); ok('one factory listed', len(f['factories']) == 1)
r = post(o, 'plan_save', {'name': 'Small', 'max_users': 2, 'sections': ['home', 'lots', 'attendance', 'nonsense']}); ok('plan added', r.json().get('ok'))
pid = [p for p in o.get(B + 'factories').json()['plans'] if p['name'] == 'Small'][0]['id']
r = post(o, 'factory_add', {'slug': 'acme', 'name': 'Acme Tannery', 'owner_email': 'boss@acme.test', 'plan_id': pid}); ok('factory added', r.json().get('ok'), r.text)
ok('duplicate slug refused', post(o, 'factory_add', {'slug': 'acme', 'name': 'x', 'owner_email': 'x@y.test', 'plan_id': pid}).status_code == 400)
a = requests.Session(); post(a, 'dev_signin', {'email': 'boss@acme.test', 'factory': 'acme'})
am = a.get(B + 'me').json(); ok('acme owner in', am['user']['owner'] and am['factory']['slug'] == 'acme' and not am['user']['super'])
ok('acme sections from plan', sorted(am['sections_on']) == ['attendance', 'home', 'lots'], am.get('sections_on'))
ok('acme sees only acme people', [u['email'] for u in a.get(B + 'users').json()['users']] == ['boss@acme.test'])
ok('acme cannot touch ssi person', post(a, 'user_block', {'id': rv['id']}).status_code == 404)
ok('acme settings separate', a.get(B + 'settings').json()['values']['tally_company'] == '')
ok('acme not seller', a.get(B + 'factories').status_code == 403)
x1 = requests.Session(); post(x1, 'dev_signin', {'email': 'w1@acme.test', 'factory': 'acme'})
x2 = requests.Session(); post(x2, 'dev_signin', {'email': 'w2@acme.test', 'factory': 'acme'})
au = {u['email']: u['id'] for u in a.get(B + 'users').json()['users']}
ok('plan: 2nd person fits', post(a, 'user_approve', {'id': au['w1@acme.test'], 'role': 'office'}).status_code == 200)
r = post(a, 'user_approve', {'id': au['w2@acme.test'], 'role': 'office'}); ok('plan: 3rd person refused', r.status_code == 403 and 'plan allows 2' in r.text, r.text)
ok('plan narrows ticks', set(x1.get(B + 'me').json()['perms']['sections']) <= {'home', 'lots', 'attendance'})
acme_id = [x for x in o.get(B + 'factories').json()['factories'] if x['slug'] == 'acme'][0]['id']
ok('acme switched off', post(o, 'factory_switch', {'id': acme_id, 'reason': 'payment due'}).json().get('ok'))
ok('acme owner out', a.get(B + 'users').status_code in (401, 403))
ok('acme sign-in refused', post(requests.Session(), 'dev_signin', {'email': 'boss@acme.test', 'factory': 'acme'}).status_code == 403)
ok('cannot switch off own', post(o, 'factory_switch', {'id': me['factory']['slug'] and 1}).status_code == 400)
ok('acme back on', post(o, 'factory_switch', {'id': acme_id, 'on': True}).json().get('ok'))
r = post(o, 'brand_save', {'values': {'brand_tagline': 'Every hide, every stage.', 'brand_color': 'red'}}); ok('bad colour refused', r.status_code == 400)
ok('brand saved', post(o, 'brand_save', {'values': {'brand_tagline': 'Every hide, every stage.'}}).json()['brand']['brand_tagline'] == 'Every hide, every stage.')

# request checks
ok('no header refused', o.post(B + 'signout', data='{}', headers={'Content-Type': 'application/json'}).status_code == 403)
ok('foreign origin refused', post(o, 'signout', {}, dict(H, Origin='https://evil.example')).status_code == 403)
ok('GET write refused', o.get(B + 'user_block').status_code == 405 or o.get(B + 'user_block').status_code == 403)
ok('unknown action', o.get(B + 'nope').status_code == 404)
n = int(subprocess.run("mysql -uroot hl -N -e 'SELECT COUNT(*) FROM audit'", shell=True, capture_output=True, text=True).stdout)
ok('audit kept', n > 15, n)
print('FAILS', fails); sys.exit(1 if fails else 0)
