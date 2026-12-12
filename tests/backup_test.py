# Backups to the owner's own Google Drive or OneDrive (12-Dec-2026). Needs the fake drive:  php -S 127.0.0.1:8802 tests/fake_drive.php
# and in private/config.php: 'secret', 'origin' => 'http://127.0.0.1:8801', 'backup' => [google/microsoft client_id+client_secret
# (g-test/gs-test, m-test/ms-test), 'test_base' => 'http://127.0.0.1:8802']. Run after api_test.py.
import requests, json, subprocess, gzip, urllib.parse, time
B = 'http://127.0.0.1:8801/api/?a='
F = 'http://127.0.0.1:8802'
H = {'X-HL': '1', 'Content-Type': 'application/json'}
fails = 0
def ok(n, c, x=''):
    global fails
    print(('ok   ' if c else 'FAIL ') + n + ('' if c else '  ' + str(x)[:400]))
    if not c: fails += 1
def post(s, a, b=None): return s.post(B + a, data=json.dumps(b or {}), headers=H)
def sql(q): return subprocess.run(['mysql', '-uroot', 'hl', '-N', '-e', q], capture_output=True, text=True).stdout.strip()
def signin(email):
    s = requests.Session(); post(s, 'dev_signin', {'email': email, 'name': email.split('@')[0], 'factory': 'ssi'}); return s
def fake(): return requests.get(F + '/fake-state').json()
def files(acc): return sorted([(k, f) for k, f in fake()['files'].items() if f['acc'] == acc and not f.get('folder')], key=lambda x: x[1]['at'])
requests.get(F + '/fake-reset'); requests.get(F + '/fake-mode?m=')
o = signin('shadab@example.com')
fid = sql("SELECT factory_id FROM users WHERE email='shadab@example.com'")
post(o, 'backup_disconnect')

# ---------------------------------------------------------------- who may
st = signin('srv-b@example.com')
ok('staff cannot see backups', st.get(B + 'backup_status').status_code == 403)
ok('staff cannot connect a drive', post(st, 'backup_connect', {'provider': 'google'}).status_code == 403)
s = o.get(B + 'backup_status').json()
ok('owner sees both drives offered, nothing connected', s['connected'] is False and set(s['providers']) == {'google', 'onedrive'}, s)

# ---------------------------------------------------------------- connecting Google Drive
r = post(o, 'backup_connect', {'provider': 'google'}); u = r.json().get('url', '')
q = dict(urllib.parse.parse_qsl(urllib.parse.urlparse(u).query))
ok('connect gives the Google sign-in address', u.startswith(F + '/google-auth?') and q['client_id'] == 'g-test' and q['access_type'] == 'offline', u)
ok('...asking only for its own files', q['scope'] == 'openid email https://www.googleapis.com/auth/drive.file', q.get('scope'))
ok('...and coming back to backup_return.php', q['redirect_uri'] == 'http://127.0.0.1:8801/api/backup_return.php', q.get('redirect_uri'))
ret = 'http://127.0.0.1:8801/api/backup_return.php?'
r = requests.get(ret + urllib.parse.urlencode({'state': 'f' * 32, 'code': 'code-evil@x.test'}), allow_redirects=False)
ok('a made-up state is refused', r.status_code == 400 and 'Try again' in r.text, r.text[:200])
r = requests.get(ret + urllib.parse.urlencode({'state': q['state'], 'error': 'access_denied'}), allow_redirects=False)
ok('saying no at Google changes nothing', r.status_code == 400 and 'said no' in r.text and o.get(B + 'backup_status').json()['connected'] is False, r.text[:200])
ok('...and that sign-in can\'t be used again', requests.get(ret + urllib.parse.urlencode({'state': q['state'], 'code': 'code-owner@gmail.test'}), allow_redirects=False).status_code == 400)
q = dict(urllib.parse.parse_qsl(urllib.parse.urlparse(post(o, 'backup_connect', {'provider': 'google'}).json()['url']).query))
r = requests.get(ret + urllib.parse.urlencode({'state': q['state'], 'code': 'code-owner@gmail.test'}), allow_redirects=False)   # no cookie: Google's redirect brings none
ok('coming back from Google connects it', r.status_code == 302 and r.headers['Location'] == '/#/settings/backup-ok', (r.status_code, r.text[:200]))
s = o.get(B + 'backup_status').json()
ok('status shows the drive and account', s['connected'] and s['provider'] == 'google' and s['account'] == 'owner@gmail.test' and s['last_ok'] is None, s)
tok = sql(f"SELECT token FROM backup_targets WHERE factory_id={fid}")
ok('the drive sign-in is kept sealed', tok.startswith('g1.') and 'rt-' not in tok and 'owner@gmail' not in tok, tok[:40])
ok('it is never sent to the page', 'token' not in json.dumps(s).lower().replace('connected', ''), s)
ok('same address twice is refused', requests.get(ret + urllib.parse.urlencode({'state': q['state'], 'code': 'code-owner@gmail.test'}), allow_redirects=False).status_code == 400)

# ---------------------------------------------------------------- a backup
r = post(o, 'backup_now').json()
ok('back up now works', r['result']['ok'] and r['last_ok'] and not r['warn'], r)
fs = files('google:owner@gmail.test')
ok('one backup file is in the owner\'s drive', len(fs) == 1 and fs[0][1]['name'].startswith('hidelogic-ssi-') and fs[0][1]['name'].endswith('.json.gz'), fs)
folder = [f for f in fake()['files'].values() if f.get('folder')]
ok('...inside a "Hidelogic backups" folder', len(folder) == 1 and folder[0]['name'] == 'Hidelogic backups' and fs[0][1]['parents'] == [sql(f"SELECT folder FROM backup_targets WHERE factory_id={fid}")], folder)
bk = json.loads(gzip.decompress(requests.get(F + '/fake-file?id=' + fs[0][0]).content))
n = int(sql(f"SELECT COUNT(*) FROM docs WHERE factory_id={fid}"))
ok('the backup holds every record', bk['what'] == 'Hidelogic backup' and bk['records_count'] == n == len(bk['records']), (bk['records_count'], n))
ok('...deleted ones too (as empty)', sum(1 for d in bk['records'] if d['data'] is None) == int(sql(f"SELECT COUNT(*) FROM docs WHERE factory_id={fid} AND data IS NULL")))
hasbase = sql(f"SELECT COUNT(*) FROM bases WHERE factory_id={fid} AND is_current=1") != '0'
ok('...the records file, settings and people', (bk['records_file'] is not None) == hasbase and 'records_on_server' in bk['settings'] and any(p['email'] == 'shadab@example.com' for p in bk['people']), bk.get('records_file', {}) and bk['records_file'].get('name'))
for i in range(8): post(o, 'backup_now'); time.sleep(0.05)
ok('only the newest 7 are kept', len(files('google:owner@gmail.test')) == 7, len(files('google:owner@gmail.test')))
ok('the folder is made once', len([f for f in fake()['files'].values() if f.get('folder')]) == 1)

# ---------------------------------------------------------------- when it fails
requests.get(F + '/fake-mode?m=deny')
r = post(o, 'backup_now').json()
ok('a refused sign-in is told plainly', not r['result']['ok'] and 'Connect it again' in r['result']['error'] and 'Connect it again' in r['warn'], r)
ok('...the older backups stay', len(files('google:owner@gmail.test')) == 7)
requests.get(F + '/fake-mode?m=')
r = post(o, 'backup_now').json(); ok('works again once Google lets it in', r['result']['ok'] and not r['warn'], r)
sql(f"UPDATE backup_targets SET last_ok=NOW() - INTERVAL 3 DAY WHERE factory_id={fid}")
ok('no good backup for two days: a warning', 'two days' in o.get(B + 'backup_status').json()['warn'])

# ---------------------------------------------------------------- the nightly run
sql(f"UPDATE backup_targets SET last_ok=NOW() - INTERVAL 21 HOUR, last_try=NOW() - INTERVAL 21 HOUR WHERE factory_id={fid}")
out = subprocess.run(['php', 'cron/backup.php'], capture_output=True, text=True, env={'HL_CONFIG': 'private/config.php', 'PATH': '/usr/bin:/bin'})
ok('the nightly job backs up a factory that is due', f'factory {fid}: ok hidelogic-ssi-' in out.stdout, out.stdout + out.stderr)
out = subprocess.run(['php', 'cron/backup.php'], capture_output=True, text=True, env={'HL_CONFIG': 'private/config.php', 'PATH': '/usr/bin:/bin'})
ok('...and not again the same day', out.stdout.strip() == '', out.stdout)
ok('the nightly job can\'t be opened from the web', requests.get('http://127.0.0.1:8801/../cron/backup.php').status_code in (403, 404))

# ---------------------------------------------------------------- OneDrive instead
q = dict(urllib.parse.parse_qsl(urllib.parse.urlparse(post(o, 'backup_connect', {'provider': 'onedrive'}).json()['url']).query))
ok('OneDrive asks only for its app folder', q['scope'] == 'openid email profile offline_access Files.ReadWrite.AppFolder' and q['client_id'] == 'm-test', q)
r = requests.get(ret + urllib.parse.urlencode({'state': q['state'], 'code': 'code-ssi@outlook.test'}), allow_redirects=False)
ok('OneDrive connects (in place of Google)', r.status_code == 302 and o.get(B + 'backup_status').json()['provider'] == 'onedrive', r.text[:200])
t1 = sql(f"SELECT token FROM backup_targets WHERE factory_id={fid}")
for i in range(9): r = post(o, 'backup_now').json(); time.sleep(0.05)
ok('OneDrive backups work', r['result']['ok'], r)
od = files('onedrive:ssi@outlook.test')
ok('...in the app folder, newest 7 kept', len(od) == 7 and all(f[1]['parents'] == ['approot'] for f in od), len(od))
bk = json.loads(gzip.decompress(requests.get(F + '/fake-file?id=' + od[-1][0]).content))
ok('...the file is whole', bk['records_count'] == len(bk['records']))
ok('OneDrive\'s new sign-in each time is kept, sealed', sql(f"SELECT token FROM backup_targets WHERE factory_id={fid}") != t1)
ok('the Google backups were left alone', len(files('google:owner@gmail.test')) == 7)

# ---------------------------------------------------------------- disconnect
r = post(o, 'backup_disconnect').json()
ok('disconnect forgets the drive', r['connected'] is False and sql(f"SELECT COUNT(*) FROM backup_targets WHERE factory_id={fid}") == '0')
ok('...the backups in the drive stay', len(files('onedrive:ssi@outlook.test')) == 7)
ok('back up now with nothing connected says so', post(o, 'backup_now').json()['result']['error'] == 'No drive is connected')
print('FAILS', fails)
