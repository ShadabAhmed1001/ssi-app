<?php
// Hidelogic API, piece 1 (10-Dec-2026): who am I, factory setup, approval queue, per-person access, settings, seller tools.
// One entry point: /api/?a=<action>. Every write is POST + JSON + X-HL header + our Origin (see body() in lib/core.php).
declare(strict_types=1);
require __DIR__ . '/../../lib/core.php';
require __DIR__ . '/../../lib/perms.php';
require __DIR__ . '/../../lib/settings.php';
require __DIR__ . '/../../lib/idtoken.php';
require __DIR__ . '/../../lib/sync.php';
require __DIR__ . '/../../lib/backup.php';

date_default_timezone_set('Asia/Kolkata');
security_headers();
set_exception_handler(function (Throwable $e) {
    error_log('hidelogic: ' . $e->getMessage() . ' @' . $e->getFile() . ':' . $e->getLine());
    if ($e instanceof PDOException && ($e->errorInfo[1] ?? 0) == 1062) fail('That already exists');
    fail('Something went wrong on the server', 500);
});
$a = (string)($_GET['a'] ?? '');
if (!preg_match('/^[a-z_]{1,30}$/', $a)) fail('unknown', 404);

function slug_in(array $b, string $k): string { $s = strtolower(str_in($b, $k, 40)); if (!preg_match('/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/', $s)) fail("$k: 3 to 40 small letters, numbers or -"); return $s; }
function email_in(array $b, string $k): string { $e = strtolower(str_in($b, $k, 190)); if (!filter_var($e, FILTER_VALIDATE_EMAIL)) fail("$k: an email address needed"); return $e; }
function user_out(array $r): array {
    return ['id' => (int)$r['id'], 'email' => $r['email'], 'name' => $r['name'], 'status' => $r['status'], 'role' => $r['role'],
            'owner' => (bool)$r['is_owner'], 'email_ok' => (bool)$r['email_ok'], 'perms' => perms_clean(json_decode((string)$r['perms'], true)), 'provider' => $r['provider'],
            'asked_at' => $r['created_at'], 'approved_at' => $r['approved_at'], 'last_seen' => $r['last_seen']];
}
function same_factory_user(array $me, int $id): array {   // the person changed must be in the caller's own factory
    $t = row('SELECT * FROM users WHERE id=? AND factory_id=?', [$id, $me['factory_id']]); if (!$t) fail('No such person', 404); return $t;
}
function new_plan_check(int $fid): void {   // a plan's user limit counts approved people
    $f = row('SELECT p.max_users FROM factories f JOIN plans p ON p.id=f.plan_id WHERE f.id=?', [$fid]);
    $n = (int)row("SELECT COUNT(*) n FROM users WHERE factory_id=? AND status='active'", [$fid])['n'];
    if ($n >= (int)$f['max_users']) fail('Your plan allows ' . $f['max_users'] . ' people. Switch someone off or change the plan.', 403);
}

switch ($a) {

case 'me':
    $u = current_user();
    $setup = !row('SELECT id FROM factories LIMIT 1');
    $o = ['setup_needed' => $setup, 'brand' => settings_of(0), 'user' => null] + ((cfg()['dev'] ?? false) ? ['dev' => true] : []);
    $one = rows('SELECT slug FROM factories LIMIT 2'); if (count($one) === 1) $o['only_factory'] = $one[0]['slug'];   // a single-factory server needs no factory name at sign-in
    if ($u) {
        $o['user'] = ['id' => $u['id'], 'email' => $u['email'], 'name' => $u['name'], 'status' => $u['status'], 'owner' => (bool)$u['is_owner'], 'super' => (bool)$u['is_super']];
        $o['factory'] = ['slug' => $u['f_slug'], 'name' => $u['f_name'], 'active' => (bool)$u['f_active']];
        if ($u['status'] === 'active' && ($u['f_active'] || $u['is_super'])) {
            $o['perms'] = perms_for_app($u); $o['sections_on'] = array_values(array_diff(plan_sections($u['plan_id']), settings_of($u['factory_id'])['sections_off']));
            $o['settings'] = settings_of($u['factory_id']);
        }
    }
    out($o);

case 'setup':   // once, on a fresh server: the setup code from the config makes the first plan, factory and its owner (who is also the seller)
    $b = body();
    if (row('SELECT id FROM factories LIMIT 1')) fail('Already set up', 403);
    if (login_blocked('setup')) fail('Too many tries. Wait 15 minutes.', 429);
    $code = (string)(cfg()['setup_code'] ?? '');
    if ($code === '' || !hash_equals($code, str_in($b, 'code', 100))) { login_failed('setup'); fail('Wrong setup code', 403); }
    $slug = slug_in($b, 'slug'); $name = str_in($b, 'factory_name', 120); $email = email_in($b, 'owner_email');
    db()->beginTransaction();
    q('INSERT INTO plans (name, max_users, sections) VALUES (?,?,?)', ['Standard', 25, json_encode(array_keys(SECTIONS))]);
    q('INSERT INTO factories (slug, name, plan_id, created_at) VALUES (?,?,?,?)', [$slug, $name, (int)db()->lastInsertId(), now()]);
    $fid = (int)db()->lastInsertId();
    q("INSERT INTO users (factory_id, email, name, status, is_owner, is_super, role, created_at, approved_at) VALUES (?,?,?,'active',1,1,'owner',?,?)", [$fid, $email, str_in($b, 'owner_name', 120, false), now(), now()]);
    settings_save($fid, ['company_name' => $name], null);
    db()->commit();
    audit($fid, null, 'setup', "$slug $email");
    out(['ok' => true, 'factory' => $slug]);

case 'dev_signin':   // tests only: stands in for Google/Microsoft until piece 2 checks their sign-in tokens
    if (!(cfg()['dev'] ?? false)) fail('unknown', 404);
    $b = body();
    out(signin_email(email_in($b, 'email'), str_in($b, 'name', 120, false), 'dev', str_in($b, 'subject', 190, false) ?: 'dev-' . strtolower(str_in($b, 'email', 190)), slug_in($b, 'factory'), empty($b['unverified'])));

case 'nonce':        // step 1 of signing in: a one-time number for the provider's token (kept in a cookie for 10 minutes)
    body(); out(['nonce' => nonce_new(), 'microsoft' => cfg()['microsoft']['client_id'] ?? null, 'google' => g_client_id()]);

case 'signin_ms':    // step 2: the Microsoft id_token from the sign-in page; the server checks it before anything else
    $b = body();
    [$email, $name, $sub, $ok] = ms_identity(str_in($b, 'id_token', 8000));
    out(signin_email($email, $name, 'microsoft', $sub, slug_in($b, 'factory'), $ok));

case 'signin_g':     // step 2 for Google (12-Dec-2026): the Google id_token from the sign-in page, checked the same way
    $b = body();
    [$email, $name, $sub, $ok] = g_identity(str_in($b, 'id_token', 8000));
    out(signin_email($email, $name, 'google', $sub, slug_in($b, 'factory'), $ok));

case 'signout':
    body(); session_end(); out(['ok' => true]);

// ---------------------------------------------------------------- the owner's people: queue, approval, ticks
case 'access_catalog':   // what can be ticked, and the starting templates
    need_user();
    out(['sections' => SECTIONS, 'actions' => ACTIONS, 'money' => MONEY, 'tally' => TALLY, 'templates' => ROLE_TEMPLATES]);

case 'users':
    $me = need_user(); need($me, 'users', 'view');
    out(['users' => array_map('user_out', rows("SELECT * FROM users WHERE factory_id=? ORDER BY FIELD(status,'pending','active','blocked'), name", [$me['factory_id']]))]);

case 'user_approve':   // let a waiting person in, starting from a template; the owner can change each tick after
    $me = need_user(); need($me, 'users', 'edit'); $b = body();
    $t = same_factory_user($me, int_in($b, 'id'));
    if ($t['status'] !== 'pending') fail('This person is not waiting');
    $role = str_in($b, 'role', 30); if (!isset(ROLE_TEMPLATES[$role])) fail('Choose one of: ' . implode(', ', array_keys(ROLE_TEMPLATES)));
    new_plan_check($me['factory_id']);
    $p = perms_clean(ROLE_TEMPLATES[$role], plan_sections($me['plan_id']));
    if (!perms_within($me, $p)) fail('You can only let people in with the access you have yourself. Ask the owner.', 403);
    q("UPDATE users SET status='active', role=?, perms=?, approved_by=?, approved_at=? WHERE id=?", [$role, json_encode($p), $me['id'], now(), $t['id']]);
    audit($me['factory_id'], $me['id'], 'user_approve', $t['email'] . ' as ' . $role);
    out(['ok' => true, 'user' => user_out(same_factory_user($me, (int)$t['id']))]);

case 'user_remove':   // (12-Dec-2026) the owner clears a waiting request (a stranger, a mistake); people already let in are switched off with user_block instead
    $me = need_owner(); $b = body();
    $t = same_factory_user($me, int_in($b, 'id'));
    if ($t['status'] !== 'pending') fail('Only waiting requests can be removed. Switch off people who are already in.');
    q('DELETE FROM sessions WHERE user_id=?', [$t['id']]);
    q("DELETE FROM users WHERE id=? AND status='pending'", [$t['id']]);
    audit($me['factory_id'], $me['id'], 'user_remove', $t['email']);
    out(['ok' => true]);

case 'user_update':   // the ticks: sections and actions, money, Tally, own entries only. Only the owner changes access.
    $me = need_owner(); $b = body();
    $t = same_factory_user($me, int_in($b, 'id'));
    if ($t['is_owner']) fail('The owner always has everything');
    if (!isset($b['perms']) || !is_array($b['perms'])) fail('perms needed');
    $p = perms_clean($b['perms'], plan_sections($me['plan_id']));
    $role = isset($b['role']) ? str_in($b, 'role', 30) : $t['role'];
    q('UPDATE users SET perms=?, role=? WHERE id=?', [json_encode($p), $role, $t['id']]);
    audit($me['factory_id'], $me['id'], 'user_perms', $t['email'] . ' ' . json_encode($p));
    out(['ok' => true, 'user' => user_out(same_factory_user($me, (int)$t['id']))]);

case 'user_block':     // switch someone off at once (their sessions end too); or back on
    $me = need_owner(); $b = body();
    $t = same_factory_user($me, int_in($b, 'id'));
    if ($t['is_owner']) fail('The owner cannot be switched off');
    $on = !empty($b['on']);
    if ($on) { if ($t['status'] !== 'blocked') fail('This person is not switched off'); new_plan_check($me['factory_id']); q("UPDATE users SET status='active' WHERE id=?", [$t['id']]); }
    else { q("UPDATE users SET status='blocked' WHERE id=?", [$t['id']]); q('DELETE FROM sessions WHERE user_id=?', [$t['id']]); }
    audit($me['factory_id'], $me['id'], $on ? 'user_on' : 'user_off', $t['email']);
    out(['ok' => true]);

// ---------------------------------------------------------------- the hub: records sent and fetched (piece 4)
case 'pull':   // what changed since the phone last asked; money this person may not see is removed
    $me = need_user(); $since = max(0, (int)($_GET['since'] ?? 0)); $hidden = money_hidden($me);
    // (12-Dec-2026) what this person may see, as a short code: the phone sends back the one it last had, and when the owner has changed the ticks
    // since, the phone is told to start again from nothing (records it could not see before come now; ones it may no longer see go)
    $ak = substr(hash('sha256', json_encode([perms_for_app($me), $hidden])), 0, 12);
    $reset = $since > 0 && isset($_GET['ak']) && is_string($_GET['ak']) && !hash_equals($ak, $_GET['ak']); if ($reset) $since = 0;
    $rs = rows('SELECT col, id, data, rev, made_by FROM docs WHERE factory_id=? AND rev>? ORDER BY rev LIMIT 2001', [$me['factory_id'], $since]);
    $more = count($rs) > 2000; if ($more) array_pop($rs);
    $docs = []; $last = $since;
    foreach ($rs as $r) {
        $last = (int)$r['rev']; $d = $r['data'] === null ? null : jdoc($r['data']);
        if ($d !== null && !may_see($me, $r['col'], $d)) continue;   // not theirs to see (as if it does not exist)
        $docs[] = ['col' => $r['col'], 'id' => $r['id'], 'data' => $d === null ? null : strip_doc($r['col'], $d, $hidden), 'rev' => (int)$r['rev'], 'mine' => (int)$r['made_by'] === (int)$me['id']];
    }
    $b = base_current($me['factory_id']);
    out(['docs' => $docs, 'rev' => $last, 'more' => $more, 'base' => $b ? ['name' => $b['name'], 'sha256' => $b['sha256'], 'bytes' => (int)$b['bytes'], 'at' => $b['made_at']] : null,
         'hidden' => $hidden, 'ak' => $ak, 'reset' => $reset]);

case 'push':   // changes from a phone, up to 500 at a time; each one answered on its own
    $me = need_user(); body(4000000); $b = jdoc_body();
    $list = $b['docs'] ?? null; if (!is_array($list) || count($list) > 500) fail('docs: a list of up to 500 needed');
    $res = [];
    foreach ($list as $x) {
        // (12-Dec-2026) a record the server can't take is answered on its own; before, it failed the whole batch after the earlier ones were saved,
        // so the phone could never tell which of them had gone and kept sending the same batch
        $c = is_array($x) ? ($x['col'] ?? null) : null; $id = is_array($x) ? ($x['id'] ?? null) : null;
        $sc = is_string($c) ? mb_substr($c, 0, 20) : ''; $sid = is_string($id) ? mb_substr($id, 0, 80) : '';
        if (!is_array($x)) { $res[] = ['col' => '', 'id' => '', 'error' => 'Bad record']; continue; }
        if (!is_string($c) || !in_array($c, SYNC_COLS, true)) { $res[] = ['col' => $sc, 'id' => $sid, 'error' => 'Unknown kind of record']; continue; }
        if (!is_string($id) || !preg_match('/^[A-Za-z0-9_.:\-]{1,80}$/', $id)) { $res[] = ['col' => $sc, 'id' => $sid, 'error' => 'Bad record id']; continue; }
        $del = !empty($x['deleted']); $data = $x['data'] ?? null;
        if (!$del && !is_array($data)) { $res[] = ['col' => $c, 'id' => $id, 'error' => 'Record has no data']; continue; }
        // (12-Dec-2026) the version the phone last had (records kept on the server); none from the copying in the trial
        $base = isset($x['base']) && is_int($x['base']) && $x['base'] >= 0 ? $x['base'] : null;
        $r = db_retry(fn() => push_one($me, $c, $id, $del ? null : $data, $del, false, $base));
        $res[] = ['col' => $c, 'id' => $id] + $r;
    }
    $bad = count(array_filter($res, fn($r) => isset($r['error'])));
    if ($bad) audit($me['factory_id'], $me['id'], 'push_refused', $bad . ' of ' . count($res));
    out(['results' => $res]);

case 'get':    // (12-Dec-2026) the server's copy of some records, as this person may see them (after the server refused a change from their phone)
    $me = need_user(); $b = body(); $list = $b['docs'] ?? null; if (!is_array($list) || count($list) > 500) fail('docs: a list of up to 500 needed');
    $hidden = money_hidden($me); $o = [];
    foreach ($list as $x) {
        if (!is_array($x)) continue; $c = col_in($x['col'] ?? null); $id = docid_in($x['id'] ?? null);
        $r = row('SELECT data, rev FROM docs WHERE factory_id=? AND col=? AND id=?', [$me['factory_id'], $c, $id]);
        $d = $r && $r['data'] !== null ? jdoc($r['data']) : null;
        if ($d !== null && !may_see($me, $c, $d)) $d = null;
        $o[] = ['col' => $c, 'id' => $id, 'data' => $d === null ? null : strip_doc($c, $d, $hidden), 'rev' => $r ? (int)$r['rev'] : 0];
    }
    out(['docs' => $o]);

// ---------------------------------------------------------------- change history (12-Dec-2026): the owner can bring back a changed or deleted record
case 'changes':   // the latest changes, newest first; deleted=1: only the records that are deleted now
    $me = need_owner(); $fid = $me['factory_id']; $before = max(0, (int)($_GET['before'] ?? 0)); $names = [];
    foreach (rows('SELECT id, name, email FROM users WHERE factory_id=?', [$fid]) as $p) $names[(int)$p['id']] = $p['name'] ?: $p['email'];
    if (!empty($_GET['deleted'])) {
        $o = [];
        foreach (rows('SELECT col, id, changed_at, changed_by, rev FROM docs WHERE factory_id=? AND data IS NULL ORDER BY changed_at DESC, rev DESC LIMIT 200', [$fid]) as $d) {
            $last = row('SELECT id, data FROM doc_hist WHERE factory_id=? AND col=? AND doc_id=? AND data IS NOT NULL ORDER BY id DESC LIMIT 1', [$fid, $d['col'], $d['id']]);
            $o[] = ['col' => $d['col'], 'id' => $d['id'], 'at' => $d['changed_at'], 'by' => $names[(int)$d['changed_by']] ?? '', 'label' => doc_label($d['col'], $last ? json_decode((string)$last['data'], true) : null),
                    'hist' => $last ? (int)$last['id'] : null];
        }
        out(['deleted' => $o]);
    }
    $rs = rows('SELECT id, col, doc_id, data, kind, by_user, at FROM doc_hist WHERE factory_id=? AND kind<>\'before\'' . ($before ? ' AND id<' . $before : '') . ' ORDER BY id DESC LIMIT 100', [$fid]);
    $o = [];
    foreach ($rs as $h) {
        $d = $h['data'] === null ? null : json_decode((string)$h['data'], true);
        $prev = row('SELECT id, data FROM doc_hist WHERE factory_id=? AND col=? AND doc_id=? AND id<? AND kind<>\'lost\' ORDER BY id DESC LIMIT 1', [$fid, $h['col'], $h['doc_id'], $h['id']]);
        $pd = $prev && $prev['data'] !== null ? json_decode((string)$prev['data'], true) : null;
        $o[] = ['hist' => (int)$h['id'], 'col' => $h['col'], 'id' => $h['doc_id'], 'kind' => $h['kind'], 'at' => $h['at'], 'by' => $names[(int)$h['by_user']] ?? '',
                'label' => doc_label($h['col'], $d ?? $pd), 'diff' => $h['kind'] === 'edit' || $h['kind'] === 'restore' ? doc_diff($pd, $d) : [],
                'undo' => $prev && $h['kind'] !== 'add' && $h['kind'] !== 'lost' ? (int)$prev['id'] : null, 'lost' => $h['kind'] === 'lost' ? (int)$h['id'] : null];
    }
    out(['changes' => $o, 'more' => count($rs) === 100]);

case 'history':   // every kept version of one record
    $me = need_owner(); $c = col_in($_GET['col'] ?? null); $id = docid_in($_GET['id'] ?? null); $names = [];
    foreach (rows('SELECT id, name, email FROM users WHERE factory_id=?', [$me['factory_id']]) as $p) $names[(int)$p['id']] = $p['name'] ?: $p['email'];
    $vs = []; foreach (rows('SELECT id, data, kind, by_user, at FROM doc_hist WHERE factory_id=? AND col=? AND doc_id=? ORDER BY id DESC LIMIT 200', [$me['factory_id'], $c, $id]) as $h)
        $vs[] = ['hist' => (int)$h['id'], 'kind' => $h['kind'], 'at' => $h['at'], 'by' => $names[(int)$h['by_user']] ?? '', 'deleted' => $h['data'] === null, 'data' => $h['data'] === null ? null : jdoc($h['data'])];
    $cur = row('SELECT data, rev FROM docs WHERE factory_id=? AND col=? AND id=?', [$me['factory_id'], $c, $id]);
    out(['col' => $c, 'id' => $id, 'label' => doc_label($c, $vs && $vs[0]['data'] ? $vs[0]['data'] : ($cur && $cur['data'] ? json_decode((string)$cur['data'], true) : null)), 'versions' => $vs, 'now_deleted' => !$cur || $cur['data'] === null]);

case 'restore':   // put back one kept version as the record's current copy (a version that was a delete: delete it again). Every phone gets it at its next sync.
    $me = need_owner(); $b = body(); $hid = int_in($b, 'hist');
    $h = row('SELECT * FROM doc_hist WHERE id=? AND factory_id=?', [$hid, $me['factory_id']]); if (!$h) fail('That version is not kept', 404);
    $data = $h['data'] === null ? null : jdoc($h['data']);
    $r = db_retry(fn() => push_one($me, $h['col'], $h['doc_id'], $data, $data === null, false, null, 'restore'));
    if (isset($r['error'])) fail($r['error']);
    audit($me['factory_id'], $me['id'], 'restore', $h['col'] . '/' . $h['doc_id'] . ' to version ' . $hid);
    out(['ok' => true, 'same' => !empty($r['same']), 'label' => doc_label($h['col'], $data)]);

case 'base_get':   // the base data the entries are replayed on: this person's copy (money they may not see is emptied)
    $me = need_user(); $b = base_current($me['factory_id']); if (!$b) fail('No base data on the server yet', 404);
    $f = base_for($me, $b);
    header('Content-Type: application/octet-stream'); header('Content-Length: ' . filesize($f)); header('X-Base-Name: ' . $b['name']);
    readfile($f); exit;

case 'base_put':   // the owner sends new base data (raw bytes; SQLite file). Earlier ones are kept but no longer current.
    $me = need_owner(); $raw = body_raw(60 * 1024 * 1024);
    if (substr($raw, 0, 16) !== "SQLite format 3\0") fail('That is not the app\'s data file');
    // (12-Dec-2026) records kept on the server: a phone sends the daily tidy-up made from the base it had; another phone's newer one is not replaced
    if (isset($_GET['parent']) && is_string($_GET['parent'])) { $cur = base_current($me['factory_id']); if ($cur && !hash_equals($cur['name'], $_GET['parent'])) fail('A newer records file is already on the server', 409); }
    $sha = hash('sha256', $raw); $name = 'base-' . date('Ymd-His') . '-' . substr($sha, 0, 8) . '.sqlite';
    $dir = data_dir($me['factory_id']); $tmp = $dir . '/.in-' . bin2hex(random_bytes(6));
    if (file_put_contents($tmp, $raw) !== strlen($raw)) { @unlink($tmp); fail('The server could not store the data file (disk full?)', 500); }
    // (12-Dec-2026) a damaged file used to become the current base: staff then got a server error and the owner the damaged copy
    if (!base_file_ok($tmp)) { @unlink($tmp); fail('That data file is damaged. Nothing was changed.'); }
    rename($tmp, $dir . '/' . $name); @chmod($dir . '/' . $name, 0600);
    q('UPDATE bases SET is_current=0 WHERE factory_id=?', [$me['factory_id']]);
    q('INSERT INTO bases (factory_id, name, bytes, sha256, made_at, made_by) VALUES (?,?,?,?,?,?)', [$me['factory_id'], $name, strlen($raw), $sha, now(), $me['id']]);
    audit($me['factory_id'], $me['id'], 'base_put', $name . ' ' . strlen($raw));
    bases_trim((int)$me['factory_id'], 10);
    out(['ok' => true, 'name' => $name, 'sha256' => $sha]);

case 'import':   // one time: the owner brings the records from the old app (OneDrive); as they were, no per-type checks
    $me = need_owner(); body(8000000); $b = jdoc_body();
    $list = $b['docs'] ?? null; if (!is_array($list) || count($list) > 2000) fail('docs: a list of up to 2000 needed');
    [$n, $same, $skip] = db_retry(function () use ($me, $list) {   // tried again as a whole if another phone was writing the same records (12-Dec-2026)
      $n = 0; $same = 0; $skip = [];
      foreach ($list as $x) {   // a record the server can't take is listed back, not a reason to drop the others
        $c = is_array($x) ? ($x['col'] ?? null) : null; $id = is_array($x) ? ($x['id'] ?? null) : null;
        if (!is_string($c) || !in_array($c, SYNC_COLS, true) || !is_string($id) || !preg_match('/^[A-Za-z0-9_.:\-]{1,80}$/', $id) || !is_array($x['data'] ?? null)) { $skip[] = ['col' => is_string($c) ? $c : '', 'id' => is_string($id) ? mb_substr($id, 0, 80) : '']; continue; }
        $r = push_one($me, $c, $id, $x['data'], false, true);
        if (isset($r['error'])) { $skip[] = ['col' => $c, 'id' => $id, 'error' => $r['error']]; continue; }
        empty($r['same']) ? $n++ : $same++;
      }
      return [$n, $same, $skip];
    });
    audit($me['factory_id'], $me['id'], 'import', "$n new, $same same, " . count($skip) . ' skipped');
    out(['ok' => true, 'added' => $n, 'same' => $same, 'skipped' => $skip]);

case 'hub_status':   // owner: how much is on the server
    $me = need_owner();
    out(['counts' => rows('SELECT col, COUNT(*) n, SUM(data IS NULL) deleted FROM docs WHERE factory_id=? GROUP BY col', [$me['factory_id']]),
         'history' => (int)(row('SELECT COUNT(*) n FROM doc_hist WHERE factory_id=?', [$me['factory_id']])['n'] ?? 0), 'on_server' => settings_of($me['factory_id'])['records_on_server'],
         'base' => base_current($me['factory_id']), 'rev' => (int)(row('SELECT rev FROM doc_revs WHERE factory_id=?', [$me['factory_id']])['rev'] ?? 0),
         'sqlite' => class_exists('PDO') && in_array('sqlite', PDO::getAvailableDrivers(), true)]);

// ---------------------------------------------------------------- settings
case 'settings':
    $me = need_user(); need($me, 'settings', 'view');
    $cat = []; foreach (SETTINGS as $k => $d) $cat[$k] = ['type' => $d['t'], 'group' => $d['g'], 'label' => $d['l']] + (isset($d['c']) ? ['choices' => $d['c']] : []);
    out(['values' => settings_of($me['factory_id']), 'catalog' => $cat]);

case 'settings_save':
    $me = need_user(); need($me, 'settings', 'edit'); $b = body();
    if (!isset($b['values']) || !is_array($b['values'])) fail('values needed');
    // who follows which ticks is the owner's to decide: someone with the Settings tick can't switch their own limits off
    foreach (OWNER_ONLY_SETTINGS as $k) if (!$me['is_owner'] && array_key_exists($k, $b['values'])) fail('Only the owner can change this', 403);
    $c = settings_save($me['factory_id'], $b['values'], $me['id']);
    audit($me['factory_id'], $me['id'], 'settings', implode(',', array_keys($c)));
    out(['ok' => true, 'values' => settings_of($me['factory_id'])]);

// ---------------------------------------------------------------- backups to the owner's own drive (12-Dec-2026, lib/backup.php)
case 'backup_status':
    $me = need_owner(); out(bk_status($me['factory_id']));

case 'backup_connect':   // the address the owner's browser goes to, to sign in at Google or Microsoft
    $me = need_owner(); $b = body(); out(['url' => bk_connect_url($me, str_in($b, 'provider', 10))]);

case 'backup_return':   // Google or Microsoft sends the owner back here (through backup_return.php); a page, not JSON
    $msg = bk_return($_GET);
    header('Content-Type: text/html; charset=utf-8'); header("Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'");
    if ($msg === '') { header('Location: /#/settings/backup-ok', true, 302); exit; }
    http_response_code(400);
    echo '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Backups</title><div style="font:16px system-ui;max-width:460px;margin:12vh auto;padding:16px">'
        . '<p>' . htmlspecialchars($msg, ENT_QUOTES) . '</p><p><a href="/#/settings">Back to Settings</a></p></div>';
    exit;

case 'backup_now':
    $me = need_owner(); body(); $r = bk_run($me['factory_id']); audit($me['factory_id'], $me['id'], 'backup_now', $r['ok'] ? $r['file'] : 'failed');
    out(['result' => $r] + bk_status($me['factory_id']));

case 'backup_disconnect':   // the server forgets the drive sign-in; the backups already in the drive stay there
    $me = need_owner(); body(); q('DELETE FROM backup_targets WHERE factory_id=?', [$me['factory_id']]); audit($me['factory_id'], $me['id'], 'backup_disconnect');
    out(bk_status($me['factory_id']));

case 'backup_keys':   // (12-Dec-2026, seller) the Google and Microsoft app keys for backups, saved on the server; the secret is never sent back
    $me = need_super();
    if ($_SERVER['REQUEST_METHOD'] === 'POST') {
        $b = body(); $n = str_in($b, 'provider', 10); if (!in_array($n, ['google', 'microsoft'], true)) fail('provider: google or microsoft');
        $id = trim(str_in($b, 'client_id', 200, false)); $sec = trim(str_in($b, 'client_secret', 300, false));
        if ($id !== '' && !preg_match('/^[A-Za-z0-9._-]{3,200}$/', $id)) fail('That client ID does not look right');
        if ($id !== '') bk_db_set($n . '_client_id', $id);
        if ($sec !== '') bk_db_set($n . '_client_secret', $sec);
        audit(0, $me['id'], 'backup_keys', $n . ($id !== '' ? ' id' : '') . ($sec !== '' ? ' secret' : ''));
    }
    out(bk_keys_status());

// ---------------------------------------------------------------- seller tools (platform admin)
case 'factories':
    need_super();
    out(['factories' => rows("SELECT f.id, f.slug, f.name, f.active, f.off_reason, f.created_at, p.name plan,
        (SELECT COUNT(*) FROM users u WHERE u.factory_id=f.id AND u.status='active') people,
        (SELECT COUNT(*) FROM users u WHERE u.factory_id=f.id AND u.status='pending') waiting FROM factories f JOIN plans p ON p.id=f.plan_id ORDER BY f.name"),
         'plans' => rows('SELECT id, name, max_users, sections, active FROM plans ORDER BY name')]);

case 'factory_add':    // a new customer: name, short name for links, its owner's email, a plan
    $me = need_super(); $b = body();
    $slug = slug_in($b, 'slug'); $name = str_in($b, 'name', 120); $email = email_in($b, 'owner_email');
    $plan = row('SELECT id FROM plans WHERE id=? AND active=1', [int_in($b, 'plan_id')]); if (!$plan) fail('Choose a plan');
    db()->beginTransaction();
    q('INSERT INTO factories (slug, name, plan_id, created_at) VALUES (?,?,?,?)', [$slug, $name, $plan['id'], now()]);
    $fid = (int)db()->lastInsertId();
    q("INSERT INTO users (factory_id, email, name, status, is_owner, role, created_at, approved_by, approved_at) VALUES (?,?,?,'active',1,'owner',?,?,?)", [$fid, $email, str_in($b, 'owner_name', 120, false), now(), $me['id'], now()]);
    settings_save($fid, ['company_name' => $name], $me['id']);
    db()->commit();
    audit($fid, $me['id'], 'factory_add', "$slug $email");
    out(['ok' => true, 'id' => $fid]);

case 'factory_switch':  // e.g. payment stopped: nobody of that factory can sign in or use it; nothing is deleted
    $me = need_super(); $b = body();
    $f = row('SELECT * FROM factories WHERE id=?', [int_in($b, 'id')]); if (!$f) fail('No such factory', 404);
    if ((int)$f['id'] === $me['factory_id'] && empty($b['on'])) fail('You cannot switch off your own factory');
    $on = !empty($b['on']);
    q('UPDATE factories SET active=?, off_reason=? WHERE id=?', [$on ? 1 : 0, $on ? null : str_in($b, 'reason', 200, false), $f['id']]);
    if (!$on) q('DELETE s FROM sessions s JOIN users u ON u.id=s.user_id WHERE u.factory_id=?', [$f['id']]);
    audit((int)$f['id'], $me['id'], $on ? 'factory_on' : 'factory_off', (string)($b['reason'] ?? ''));
    out(['ok' => true]);

case 'plan_save':       // add or change a plan: name, people allowed, sections included
    $me = need_super(); $b = body();
    $secs = array_values(array_intersect(array_keys(SECTIONS), (array)($b['sections'] ?? []))); if (!$secs) fail('Choose at least one section');
    $max = int_in($b, 'max_users'); if ($max < 1 || $max > 10000) fail('max_users is out of range');
    if (!empty($b['id'])) q('UPDATE plans SET name=?, max_users=?, sections=?, active=? WHERE id=?', [str_in($b, 'name', 60), $max, json_encode($secs), empty($b['off']) ? 1 : 0, int_in($b, 'id')]);
    else q('INSERT INTO plans (name, max_users, sections) VALUES (?,?,?)', [str_in($b, 'name', 60), $max, json_encode($secs)]);
    audit(0, $me['id'], 'plan_save', str_in($b, 'name', 60));
    out(['ok' => true]);

case 'brand_save':      // the product's own name, tagline, colours, logo: settings, not code
    $me = need_super(); $b = body();
    if (!isset($b['values']) || !is_array($b['values'])) fail('values needed');
    settings_save(0, $b['values'], $me['id']); audit(0, $me['id'], 'brand', implode(',', array_keys($b['values'])));
    out(['ok' => true, 'brand' => settings_of(0)]);

default: fail('unknown', 404);
}
