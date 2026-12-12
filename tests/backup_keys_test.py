# Backup keys saved from the seller's Settings page (12-Dec-2026): no 'secret' and no backup keys in the config.
# Starts its own server on :8803 with such a config (HL_CONFIG); needs MariaDB, the fake drive on :8802, and api_test.py run once.
import requests, json, subprocess, urllib.parse, time, os, re
P = 'http://127.0.0.1:8803'; B = P + '/api/?a='; F = 'http://127.0.0.1:8802'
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
src = open('private/config.php').read()
src = re.sub(r"'secret' => '[^']*',\s*", '', src)
src = re.sub(r"'backup' => \[.*?'test_base'", "'backup' => ['test_base'", src, flags=re.S)
src = src.replace("'origin' => 'http://127.0.0.1:8801'", "'origin' => 'http://127.0.0.1:8803'")
open('/tmp/hl-keys-config.php', 'w').write(src)
assert "'secret'" not in src and 'client_secret' not in src
sql("DROP TABLE IF EXISTS server_keys")
env = dict(os.environ, HL_CONFIG='/tmp/hl-keys-config.php')
srv = subprocess.Popen(['php', '-S', '127.0.0.1:8803', '-t', 'public'], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
try:
    requests.get(F + '/fake-reset')
    o = signin('shadab@example.com'); st = signin('srv-b@example.com')
    fid = sql("SELECT factory_id FROM users WHERE email='shadab@example.com'")
    post(o, 'backup_disconnect')
    ok('staff cannot see the keys', st.get(B + 'backup_keys').status_code == 403)
    ok('staff cannot save keys', post(st, 'backup_keys', {'provider': 'google', 'client_id': 'evil-client-id', 'client_secret': 'x'}).status_code == 403)
    k = o.get(B + 'backup_keys').json()
    ok('seller sees the address to give Google and Microsoft', k.get('redirect') == P + '/api/backup_return.php', k)
    ok('...Microsoft uses the sign-in app id, no secrets yet', k['microsoft']['client_id'] == 'test-ms' and not k['google']['secret_set'] and not k['microsoft']['secret_set'], k)
    ok('no drive offered to the owner yet', o.get(B + 'backup_status').json()['providers'] == [] or o.get(B + 'backup_status').json()['providers'] == {}, o.get(B + 'backup_status').json())
    ok('a bad client id is refused', post(o, 'backup_keys', {'provider': 'google', 'client_id': 'a b<c>', 'client_secret': 'gs-test'}).status_code == 400)
    r = post(o, 'backup_keys', {'provider': 'google', 'client_id': 'g-test', 'client_secret': 'gs-test'}).json()
    ok('saving the Google key', r['google']['secret_set'] and r['google']['client_id'] == 'g-test', r)
    ok('...the secret is never sent back', 'gs-test' not in json.dumps(r) and 'gs-test' not in o.get(B + 'backup_keys').text, r)
    r = post(o, 'backup_keys', {'provider': 'google', 'client_id': 'g-test', 'client_secret': ''}).json()
    ok('saving again with the secret left empty keeps it', r['google']['secret_set'], r)
    ok('the owner is offered Google Drive now', set(o.get(B + 'backup_status').json()['providers']) == {'google'})
    q = dict(urllib.parse.parse_qsl(urllib.parse.urlparse(post(o, 'backup_connect', {'provider': 'google'}).json()['url']).query))
    r = requests.get(P + '/api/backup_return.php?' + urllib.parse.urlencode({'state': q['state'], 'code': 'code-keys@gmail.test'}), allow_redirects=False)
    ok('connecting works with the saved key', r.status_code == 302, (r.status_code, r.text[:200]))
    sec = sql("SELECT v FROM server_keys WHERE k='backup_secret'")
    ok('the server made its own secret to seal the sign-in', len(sec) == 64, len(sec))
    tok = sql(f"SELECT token FROM backup_targets WHERE factory_id={fid}")
    ok('...and the sign-in is sealed', tok.startswith('g1.') and 'rt-' not in tok, tok[:30])
    r = post(o, 'backup_now').json()
    ok('a backup works', r['result']['ok'], r)
    r = post(o, 'backup_now').json()
    ok('...and again (the same secret is used)', r['result']['ok'], r)
    out = subprocess.run(['php', 'cron/backup.php'], env=env, capture_output=True, text=True)
    ok('the nightly job runs with these keys', out.returncode == 0 and 'Fatal' not in out.stdout + out.stderr, out.stdout[-300:] + out.stderr[-300:])
    post(o, 'backup_disconnect')
finally:
    srv.terminate()
    sql("DROP TABLE IF EXISTS server_keys")
print('FAILS', fails)
