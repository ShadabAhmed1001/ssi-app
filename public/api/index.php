<?php
// SSI attendance API. One entry point: /api/?a=<action>. Every write is POST + JSON + X-SSI header (see body()).
// Roles: owner sees and changes everything; supervisor only marks attendance and pieces (no rates, pay or advances).
declare(strict_types=1);
require __DIR__ . '/../../lib/core.php';
require __DIR__ . '/../../lib/pay.php';
require __DIR__ . '/../../lib/push.php';

date_default_timezone_set('Asia/Kolkata');
security_headers();
set_exception_handler(function (Throwable $e) {
    error_log('ssi-att: ' . $e->getMessage() . ' @' . $e->getFile() . ':' . $e->getLine());
    if ($e instanceof PDOException && ($e->errorInfo[1] ?? 0) == 1062) fail('That already exists');
    fail('Something went wrong on the server', 500);
});

$a = (string)($_GET['a'] ?? '');
if (!preg_match('/^[a-z_]{1,30}$/', $a)) fail('unknown', 404);

$SUP_DAYS = 7;   // supervisors can mark today and the 7 days before; older days are for the owner only

function worker_public(array $w): array {   // what a supervisor may see of a worker
    return ['id' => (int)$w['id'], 'name' => $w['name'], 'dept' => $w['dept'], 'pay_type' => $w['pay_type'],
            'duty_start' => $w['duty_start'] ? substr($w['duty_start'], 0, 5) : null, 'duty_end' => $w['duty_end'] ? substr($w['duty_end'], 0, 5) : null];
}
function worker_full(array $w): array {
    return worker_public($w) + ['phone' => $w['phone'], 'monthly_salary' => (float)$w['monthly_salary'], 'day_wage' => (float)$w['day_wage'],
        'joined_on' => $w['joined_on'], 'left_on' => $w['left_on'], 'active' => (int)$w['active']];
}
function active_on(string $d): array {
    return rows('SELECT * FROM workers WHERE active=1 AND (joined_on IS NULL OR joined_on<=?) AND (left_on IS NULL OR left_on>=?) ORDER BY dept, name', [$d, $d]);
}
function can_edit_day(array $u, string $d): void {
    global $SUP_DAYS;
    if ($d > date('Y-m-d')) fail('That day has not come yet');
    if ($u['role'] !== 'owner' && $d < date('Y-m-d', time() - $SUP_DAYS * 86400)) fail('Days older than a week can only be changed by the owner');
}
function paid_lock(int $wid, string $d): void {   // a paid period is closed for everyone
    if (row('SELECT id FROM payments WHERE worker_id=? AND period_from<=? AND period_to>=?', [$wid, $d, $d])) fail('This day is in a period already paid. Undo the payment first.');
}
function holidays_map(string $from, string $to): array { $h = []; foreach (rows('SELECT d, name FROM holidays WHERE d BETWEEN ? AND ?', [$from, $to]) as $r) $h[$r['d']] = $r['name']; return $h; }

function sheet_for(array $w, string $from, string $to): array {
    $marks = []; foreach (rows('SELECT * FROM marks WHERE worker_id=? AND d BETWEEN ? AND ?', [$w['id'], $from, $to]) as $m) $marks[$m['d']] = $m;
    $pieces = rows('SELECT p.d, j.name job, p.qty, COALESCE(r.rate,0) rate FROM pieces p JOIN jobs j ON j.id=p.job_id LEFT JOIN piece_rates r ON r.worker_id=p.worker_id AND r.job_id=p.job_id WHERE p.worker_id=? AND p.d BETWEEN ? AND ?', [$w['id'], $from, $to]);
    $adv = rows('SELECT a.id, a.d, a.amount, a.instalment, 0 repaid FROM advances a WHERE a.worker_id=? AND a.d<=?', [$w['id'], $to]);
    // what was already taken back, oldest advance first
    $back = (float)(row('SELECT COALESCE(SUM(advance_cut),0) s FROM payments WHERE worker_id=? AND NOT (period_from=? AND period_to=?)', [$w['id'], $from, $to])['s']);
    usort($adv, fn($x, $y) => strcmp($x['d'] . sprintf('%09d', $x['id']), $y['d'] . sprintf('%09d', $y['id'])));
    foreach ($adv as &$x) { $t = min($back, (float)$x['amount']); $x['repaid'] = $t; $back -= $t; } unset($x);
    $s = pay_sheet($w, $from, $to, $marks, $pieces, setting_all(), holidays_map($from, $to), $adv);
    $paid = row('SELECT id, net, advance_cut, method, paid_on FROM payments WHERE worker_id=? AND period_from=? AND period_to=?', [$w['id'], $from, $to]);
    $s['paid'] = $paid ?: null;
    return $s;
}

switch ($a) {

// ---------------------------------------------------------------- who am I, first-time setup, sign in and out
case 'me':
    $u = current_user();
    $setup = !row('SELECT id FROM users WHERE active=1 LIMIT 1');
    out(['user' => $u ? ['id' => $u['id'], 'name' => $u['display_name'], 'username' => $u['username'], 'role' => $u['role']] : null,
         'setup_needed' => $setup, 'company' => setting_all()['company'] ?? '', 'today' => date('Y-m-d')]);

case 'setup':        // step 1: one-time setup code (from the server config) + owner's name and password -> authenticator secret
    $b = body();
    if (row('SELECT id FROM users WHERE active=1 LIMIT 1')) fail('Already set up', 403);
    if (login_blocked('setup')) fail('Too many tries. Wait 15 minutes.', 429);
    if (!hash_equals((string)(cfg()['setup_code'] ?? ''), str_in($b, 'code', 100)) || (cfg()['setup_code'] ?? '') === '') { login_failed('setup'); fail('Wrong setup code', 403); }
    $un = strtolower(str_in($b, 'username', 40)); if (!preg_match('/^[a-z0-9._-]{3,40}$/', $un)) fail('User name: 3 or more letters or numbers');
    $pw = str_in($b, 'password', 200); check_new_password($pw);
    $secret = b32_encode(random_bytes(20));
    q('DELETE FROM users WHERE active=0 AND role=\'owner\'');
    q('INSERT INTO users (username, display_name, role, pass_hash, totp_secret, active) VALUES (?,?,\'owner\',?,?,0)', [$un, str_in($b, 'name', 80), hash_pass($pw), $secret]);
    audit(null, 'setup_start', $un);
    out(['secret' => $secret, 'uri' => 'otpauth://totp/' . rawurlencode('SSI Attendance:' . $un) . '?secret=' . $secret . '&issuer=' . rawurlencode('SSI Attendance')]);

case 'setup_confirm': // step 2: the first 6-digit code proves the authenticator works; the owner is switched on and signed in
    $b = body();
    if (row('SELECT id FROM users WHERE active=1 LIMIT 1')) fail('Already set up', 403);
    if (login_blocked('setup')) fail('Too many tries. Wait 15 minutes.', 429);
    if ((cfg()['setup_code'] ?? '') === '' || !hash_equals((string)cfg()['setup_code'], str_in($b, 'code', 100))) { login_failed('setup'); fail('Wrong setup code', 403); }
    $o = row("SELECT * FROM users WHERE role='owner' AND active=0 ORDER BY id DESC LIMIT 1"); if (!$o) fail('Start again');
    $st = totp_check($o['totp_secret'], str_in($b, 'totp', 10), (int)$o['totp_last']); if (!$st) { login_failed('setup'); fail('That code is not right. Check the phone clock and try the newest code.'); }
    $codes = []; $hashes = [];
    for ($i = 0; $i < 8; $i++) { $c = strtoupper(bin2hex(random_bytes(5))); $codes[] = $c; $hashes[] = password_hash($c, PASSWORD_BCRYPT); }
    q('UPDATE users SET active=1, totp_last=?, recovery_hashes=? WHERE id=?', [$st, json_encode($hashes), $o['id']]);
    session_start_for((int)$o['id']); audit((int)$o['id'], 'setup_done');
    out(['ok' => true, 'recovery_codes' => $codes]);

case 'login':
    $b = body();
    $un = strtolower(str_in($b, 'username', 40)); $pw = str_in($b, 'password', 200);
    if (login_blocked($un)) fail('Too many wrong tries. Wait 15 minutes and try again.', 429);
    $u = row('SELECT * FROM users WHERE username=? AND active=1', [$un]);
    if (!$u) dummy_verify($pw);
    if (!$u || !password_verify($pw, $u['pass_hash'])) { login_failed($un); audit(null, 'login_fail', $un); fail('Wrong user name or password', 401); }
    if ($u['role'] === 'owner') {
        $code = trim((string)($b['totp'] ?? ''));
        if ($code === '') out(['need_totp' => true]);
        $st = 0;
        if (preg_match('/^\d{6}$/', preg_replace('/\s/', '', $code))) $st = totp_check($u['totp_secret'], $code, (int)$u['totp_last']);
        // claim the step in one statement, so two sign-ins racing with the same code can't both pass
        if ($st && q('UPDATE users SET totp_last=? WHERE id=? AND totp_last<?', [$st, $u['id'], $st])->rowCount() !== 1) $st = 0;
        if ($st) { /* signed in with the code */ }
        else {   // a one-time recovery code instead
            $hs = json_decode((string)$u['recovery_hashes'], true) ?: []; $hit = -1;
            foreach ($hs as $i => $h) if (password_verify(strtoupper(preg_replace('/\s/', '', $code)), $h)) { $hit = $i; break; }
            if ($hit < 0) { login_failed($un); audit((int)$u['id'], 'login_fail_code'); fail('That code is not right', 401); }
            array_splice($hs, $hit, 1);
            if (q('UPDATE users SET recovery_hashes=? WHERE id=? AND recovery_hashes=?', [json_encode($hs), $u['id'], $u['recovery_hashes']])->rowCount() !== 1) { login_failed($un); fail('That code is not right', 401); }
            audit((int)$u['id'], 'recovery_code_used', count($hs) . ' left');
        }
    }
    if (password_needs_rehash($u['pass_hash'], defined('PASSWORD_ARGON2ID') ? PASSWORD_ARGON2ID : PASSWORD_BCRYPT)) q('UPDATE users SET pass_hash=? WHERE id=?', [hash_pass($pw), $u['id']]);
    session_start_for((int)$u['id']); mark_known_device($un); audit((int)$u['id'], 'login');
    out(['ok' => true]);

case 'logout':
    body(); $u = current_user(); session_end(); if ($u) audit($u['id'], 'logout'); out(['ok' => true]);

case 'password':
    $b = body(); $u = need_user();
    if (login_blocked($u['username'])) fail('Too many wrong tries. Wait 15 minutes.', 429);
    $r = row('SELECT pass_hash FROM users WHERE id=?', [$u['id']]);
    if (!password_verify(str_in($b, 'old', 200), $r['pass_hash'])) { login_failed($u['username']); fail('The current password is not right', 401); }
    $n = str_in($b, 'new', 200); check_new_password($n);
    q('UPDATE users SET pass_hash=?, pass_changed_at=? WHERE id=?', [hash_pass($n), now(), $u['id']]);
    // every other phone signed in as this person is signed out
    q('DELETE FROM sessions WHERE user_id=? AND id<>?', [$u['id'], hash('sha256', (string)$_COOKIE[cookie_name()])]);
    audit($u['id'], 'password_changed'); out(['ok' => true]);

// ---------------------------------------------------------------- people who use the app (owner only)
case 'users':
    need_owner();
    out(['users' => rows('SELECT id, username, display_name, role, active, created_at FROM users ORDER BY role DESC, display_name'),
         'sessions' => rows('SELECT LEFT(s.id,12) sid, s.user_id, u.display_name, s.created_at, s.last_seen, s.device, s.ip FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.expires_at>NOW() ORDER BY s.last_seen DESC')]);

case 'user_save':     // add or change a supervisor
    $b = body(); $o = need_owner();
    $id = (int)($b['id'] ?? 0); $name = str_in($b, 'display_name', 80);
    $active = !empty($b['active']) ? 1 : 0; $pw = (string)($b['password'] ?? '');
    if ($id) {
        $u = row('SELECT * FROM users WHERE id=?', [$id]); if (!$u) fail('Not found', 404);
        if ($u['role'] === 'owner' && $u['id'] != $o['id']) fail('Not allowed', 403);
        if ($u['role'] === 'owner') $active = 1;
        q('UPDATE users SET display_name=?, active=? WHERE id=?', [$name, $active, $id]);
        if ($pw !== '') { check_new_password($pw); q('UPDATE users SET pass_hash=?, pass_changed_at=? WHERE id=?', [hash_pass($pw), now(), $id]); q('DELETE FROM sessions WHERE user_id=?', [$id]); }
        if (!$active) q('DELETE FROM sessions WHERE user_id=?', [$id]);
        audit($o['id'], 'user_change', $u['username'] . ($pw !== '' ? ' (new password)' : '') . ($active ? '' : ' (switched off)'));
    } else {
        $un = strtolower(str_in($b, 'username', 40)); if (!preg_match('/^[a-z0-9._-]{3,40}$/', $un)) fail('User name: 3 or more letters or numbers');
        check_new_password($pw);
        q("INSERT INTO users (username, display_name, role, pass_hash, active) VALUES (?,?,'supervisor',?,1)", [$un, $name, hash_pass($pw)]);
        audit($o['id'], 'user_add', $un);
    }
    out(['ok' => true]);

case 'session_end':   // sign a phone out
    $b = body(); $o = need_owner(); $sid = str_in($b, 'sid', 12);
    if (!preg_match('/^[0-9a-f]{12}$/', $sid)) fail('bad');
    q('DELETE FROM sessions WHERE LEFT(id,12)=?', [$sid]); audit($o['id'], 'session_end', $sid); out(['ok' => true]);

// ---------------------------------------------------------------- the day: marking (owner and supervisor)
case 'day':
    $u = need_user(); $d = date_in($_GET, 'd');
    $ws = active_on($d); $ids = array_column($ws, 'id');
    $marks = []; foreach (rows('SELECT worker_id, status, TIME_FORMAT(in_time,\'%H:%i\') in_time, TIME_FORMAT(out_time,\'%H:%i\') out_time, note, marked_by, marked_at FROM marks WHERE d=?', [$d]) as $m) $marks[$m['worker_id']] = $m;
    $pieces = rows('SELECT p.id, p.worker_id, p.job_id, j.name job, p.qty FROM pieces p JOIN jobs j ON j.id=p.job_id WHERE p.d=? ORDER BY p.id', [$d]);
    $s = setting_all(); $h = row('SELECT name FROM holidays WHERE d=?', [$d]);
    $names = []; foreach (rows('SELECT DISTINCT u.id, u.display_name FROM users u JOIN marks m ON m.marked_by=u.id WHERE m.d=?', [$d]) as $x) $names[$x['id']] = $x['display_name'];
    out(['d' => $d, 'off' => pay_is_off($d, $s, $h ? [$d => 1] : []), 'holiday' => $h['name'] ?? null,
         'duty_start' => $s['duty_start'], 'duty_end' => $s['duty_end'], 'lunch' => (int)$s['lunch_minutes'],
         'workers' => array_map(fn($w) => worker_public($w) + ['mark' => $marks[$w['id']] ?? null], $ws),
         'pieces' => $pieces, 'jobs' => rows('SELECT id, name FROM jobs WHERE active=1 ORDER BY name'), 'names' => $names,
         'editable' => $u['role'] === 'owner' || $d >= date('Y-m-d', time() - $SUP_DAYS * 86400)]);

case 'mark':
    $b = body(); $u = need_user();
    $d = date_in($b, 'd'); $wid = int_in($b, 'worker_id'); can_edit_day($u, $d); paid_lock($wid, $d);
    $wk = row('SELECT * FROM workers WHERE id=? AND active=1 AND (joined_on IS NULL OR joined_on<=?) AND (left_on IS NULL OR left_on>=?)', [$wid, $d, $d]);
    if (!$wk) fail('This worker was not working here on that day');
    $st = $b['status'] ?? ''; if (!is_string($st)) fail('status: P, A or L');
    if ($st === '') { q('DELETE FROM marks WHERE worker_id=? AND d=?', [$wid, $d]); audit($u['id'], 'mark_clear', "$wid $d"); out(['ok' => true]); }
    if (!in_array($st, ['P', 'A', 'L'], true)) fail('status: P, A or L');
    $in = $st === 'P' ? time_in($b, 'in_time') : null; $outT = $st === 'P' ? time_in($b, 'out_time') : null;
    if ($in !== null && $outT !== null) {
        // out before in is only allowed for someone whose duty runs past midnight; and nobody is in for more than 16 hours
        $ds = pay_min($wk['duty_start'] ?: setting_all()['duty_start']); $de = pay_min($wk['duty_end'] ?: setting_all()['duty_end']);
        $span = pay_min($outT) - pay_min($in);
        if ($span < 0 && $de > $ds) fail('The out time is before the in time');
        if ($span < 0) $span += 1440;
        if ($span > 16 * 60) fail('More than 16 hours in one day: check the times');
    }
    $note = str_in($b, 'note', 200, false);
    $before = row('SELECT status FROM marks WHERE worker_id=? AND d=?', [$wid, $d]);
    q('INSERT INTO marks (worker_id, d, status, in_time, out_time, note, marked_by, marked_at) VALUES (?,?,?,?,?,?,?,?)
       ON DUPLICATE KEY UPDATE status=VALUES(status), in_time=VALUES(in_time), out_time=VALUES(out_time), note=VALUES(note), marked_by=VALUES(marked_by), marked_at=VALUES(marked_at)',
      [$wid, $d, $st, $in, $outT, $note, $u['id'], now()]);
    audit($u['id'], 'mark', "$wid $d $st $in-$outT");
    // the owner hears about absences the supervisor marks
    if ($st === 'A' && $u['role'] !== 'owner' && (!$before || $before['status'] !== 'A')) {
        $w = row('SELECT name FROM workers WHERE id=?', [$wid]);
        push_owners(['title' => $w['name'] . ' absent', 'body' => date('D j M', strtotime($d)) . ' · marked by ' . $u['display_name'], 'tag' => "abs-$wid-$d", 'url' => '/#day=' . $d]);
    }
    out(['ok' => true]);

case 'mark_all':      // everyone not yet marked: present at their duty time
    $b = body(); $u = need_user(); $d = date_in($b, 'd'); can_edit_day($u, $d);
    $s = setting_all(); $n = 0;
    foreach (active_on($d) as $w) {
        if (row('SELECT 1 FROM marks WHERE worker_id=? AND d=?', [$w['id'], $d])) continue;
        if (row('SELECT id FROM payments WHERE worker_id=? AND period_from<=? AND period_to>=?', [$w['id'], $d, $d])) continue;
        $in = $w['pay_type'] === 'piece' ? null : ($w['duty_start'] ? substr($w['duty_start'], 0, 5) : $s['duty_start']);
        $ot = $w['pay_type'] === 'piece' ? null : ($w['duty_end'] ? substr($w['duty_end'], 0, 5) : $s['duty_end']);
        q('INSERT INTO marks (worker_id, d, status, in_time, out_time, note, marked_by, marked_at) VALUES (?,?,\'P\',?,?,\'\',?,?)', [$w['id'], $d, $in, $ot, $u['id'], now()]);
        $n++;
    }
    audit($u['id'], 'mark_all', "$d $n"); out(['ok' => true, 'marked' => $n]);

case 'piece_add':
    $b = body(); $u = need_user(); $d = date_in($b, 'd'); $wid = int_in($b, 'worker_id'); can_edit_day($u, $d); paid_lock($wid, $d);
    $job = int_in($b, 'job_id'); $qty = num_in($b, 'qty', 1, 20000);
    if (!row("SELECT id FROM workers WHERE id=? AND pay_type='piece' AND active=1 AND (joined_on IS NULL OR joined_on<=?) AND (left_on IS NULL OR left_on>=?)", [$wid, $d, $d])) fail('Not a piece-rate worker working here that day');
    if ((float)row('SELECT COALESCE(SUM(qty),0) s FROM pieces WHERE worker_id=? AND d=?', [$wid, $d])['s'] + $qty > 20000) fail('More than 20,000 pieces in one day: check the number');
    if (!row('SELECT id FROM jobs WHERE id=? AND active=1', [$job])) fail('No such job');
    q('INSERT INTO pieces (worker_id, d, job_id, qty, marked_by, marked_at) VALUES (?,?,?,?,?,?)', [$wid, $d, $job, $qty, $u['id'], now()]);
    audit($u['id'], 'piece_add', "$wid $d job $job x $qty"); out(['ok' => true]);

case 'piece_del':
    $b = body(); $u = need_user(); $p = row('SELECT * FROM pieces WHERE id=?', [int_in($b, 'id')]); if (!$p) fail('Not found', 404);
    can_edit_day($u, $p['d']); paid_lock((int)$p['worker_id'], $p['d']);
    q('DELETE FROM pieces WHERE id=?', [$p['id']]); audit($u['id'], 'piece_del', json_encode($p)); out(['ok' => true]);

// ---------------------------------------------------------------- workers, jobs, rates, settings, holidays (owner)
case 'workers':
    need_owner();
    out(['workers' => array_map('worker_full', rows('SELECT * FROM workers ORDER BY active DESC, dept, name')),
         'jobs' => rows('SELECT id, name, active FROM jobs ORDER BY name'),
         'rates' => rows('SELECT worker_id, job_id, rate FROM piece_rates'),
         'owed' => rows('SELECT a.worker_id, SUM(a.amount) - COALESCE((SELECT SUM(p.advance_cut) FROM payments p WHERE p.worker_id=a.worker_id),0) owed FROM advances a GROUP BY a.worker_id')]);

case 'worker_save':
    $b = body(); $o = need_owner(); $id = (int)($b['id'] ?? 0);
    $type = (string)($b['pay_type'] ?? ''); if (!in_array($type, ['monthly', 'weekly', 'piece'], true)) fail('Pay type: monthly, weekly or piece');
    $f = [str_in($b, 'name', 80), str_in($b, 'phone', 20, false), str_in($b, 'dept', 40, false), $type,
          $type === 'monthly' ? num_in($b, 'monthly_salary', 1, 10000000) : 0, $type === 'weekly' ? num_in($b, 'day_wage', 1, 1000000) : 0,
          time_in($b, 'duty_start'), time_in($b, 'duty_end'), date_in($b, 'joined_on', false), date_in($b, 'left_on', false), !empty($b['active']) || !isset($b['active']) ? 1 : 0];
    if (($f[6] === null) !== ($f[7] === null)) fail('Give both duty times, or neither to use the usual ones');
    if ($id) { q('UPDATE workers SET name=?, phone=?, dept=?, pay_type=?, monthly_salary=?, day_wage=?, duty_start=?, duty_end=?, joined_on=?, left_on=?, active=? WHERE id=?', array_merge($f, [$id])); audit($o['id'], 'worker_change', "$id {$f[0]}"); }
    else { q('INSERT INTO workers (name, phone, dept, pay_type, monthly_salary, day_wage, duty_start, duty_end, joined_on, left_on, active) VALUES (?,?,?,?,?,?,?,?,?,?,?)', $f); $id = (int)db()->lastInsertId(); audit($o['id'], 'worker_add', "$id {$f[0]}"); }
    if ($type === 'piece' && isset($b['rates']) && is_array($b['rates'])) {
        q('DELETE FROM piece_rates WHERE worker_id=?', [$id]);
        foreach ($b['rates'] as $jid => $r) if (is_numeric($jid) && is_numeric($r) && (float)$r > 0 && (float)$r < 100000) q('INSERT INTO piece_rates (worker_id, job_id, rate) VALUES (?,?,?)', [$id, (int)$jid, (float)$r]);
    }
    out(['ok' => true, 'id' => $id]);

case 'job_save':
    $b = body(); $o = need_owner(); $id = (int)($b['id'] ?? 0); $n = str_in($b, 'name', 60); $act = !isset($b['active']) || !empty($b['active']) ? 1 : 0;
    if ($id) q('UPDATE jobs SET name=?, active=? WHERE id=?', [$n, $act, $id]); else q('INSERT INTO jobs (name) VALUES (?)', [$n]);
    audit($o['id'], 'job_save', $n); out(['ok' => true]);

case 'settings':
    need_owner(); out(['settings' => setting_all(), 'holidays' => rows('SELECT d, name FROM holidays WHERE d >= ? ORDER BY d', [date('Y-01-01')])]);

case 'settings_save':
    $b = body(); $o = need_owner();
    $ds = time_in($b, 'duty_start'); $de = time_in($b, 'duty_end'); if (!$ds || !$de) fail('Both duty times are needed');
    $l = int_in($b, 'lunch_minutes'); if ($l < 0 || $l > 180) fail('Lunch: 0 to 180 minutes');
    foreach (['duty_start' => $ds, 'duty_end' => $de, 'lunch_minutes' => (string)$l, 'company' => str_in($b, 'company', 80)] as $k => $v) q('REPLACE INTO settings (k, v) VALUES (?,?)', [$k, $v]);
    audit($o['id'], 'settings', "$ds-$de lunch $l"); out(['ok' => true]);

case 'holiday_save':
    $b = body(); $o = need_owner(); $d = date_in($b, 'd'); $n = str_in($b, 'name', 80, false);
    if ($n === '') q('DELETE FROM holidays WHERE d=?', [$d]); else q('REPLACE INTO holidays (d, name) VALUES (?,?)', [$d, $n]);
    audit($o['id'], 'holiday', "$d $n"); out(['ok' => true]);

// ---------------------------------------------------------------- advances and pay (owner)
case 'advances':
    need_owner(); $wid = (int)($_GET['worker_id'] ?? 0);
    out(['advances' => rows('SELECT a.*, w.name FROM advances a JOIN workers w ON w.id=a.worker_id' . ($wid ? ' WHERE a.worker_id=?' : '') . ' ORDER BY a.d DESC, a.id DESC LIMIT 300', $wid ? [$wid] : [])]);

case 'advance_add':
    $b = body(); $o = need_owner(); $wid = int_in($b, 'worker_id'); if (!row('SELECT id FROM workers WHERE id=?', [$wid])) fail('No such worker');
    $amt = num_in($b, 'amount', 1, 10000000); $ins = isset($b['instalment']) && $b['instalment'] !== '' ? num_in($b, 'instalment', 0, $amt) : 0;
    q('INSERT INTO advances (worker_id, d, amount, instalment, note, created_by, created_at) VALUES (?,?,?,?,?,?,?)', [$wid, date_in($b, 'd'), $amt, $ins, str_in($b, 'note', 200, false), $o['id'], now()]);
    audit($o['id'], 'advance_add', "$wid $amt"); out(['ok' => true]);

case 'advance_del':
    $b = body(); $o = need_owner(); $x = row('SELECT * FROM advances WHERE id=?', [int_in($b, 'id')]); if (!$x) fail('Not found', 404);
    q('DELETE FROM advances WHERE id=?', [$x['id']]); audit($o['id'], 'advance_del', json_encode($x)); out(['ok' => true]);

case 'pay':           // the pay list for a period: weekly (and piece) workers by week, monthly staff by month
    need_owner(); $type = (string)($_GET['type'] ?? 'weekly'); if (!in_array($type, ['weekly', 'monthly'], true)) fail('type');
    [$from, $to] = pay_period($type, date_in($_GET, 'd'));
    $types = $type === 'weekly' ? ['weekly', 'piece'] : ['monthly'];
    $ws = rows('SELECT * FROM workers WHERE pay_type IN (' . implode(',', array_fill(0, count($types), '?')) . ') AND (joined_on IS NULL OR joined_on<=?) AND (left_on IS NULL OR left_on>=?) AND (active=1 OR id IN (SELECT worker_id FROM marks WHERE d BETWEEN ? AND ?)) ORDER BY dept, name', array_merge($types, [$to, $from, $from, $to]));
    out(['from' => $from, 'to' => $to, 'sheets' => array_map(fn($w) => sheet_for($w, $from, $to), $ws)]);

case 'pay_mark':      // "Mark paid": stores the worked-out sheet as it is now
    $b = body(); $o = need_owner(); $wid = int_in($b, 'worker_id'); $w = row('SELECT * FROM workers WHERE id=?', [$wid]); if (!$w) fail('No such worker');
    $from = date_in($b, 'from'); $to = date_in($b, 'to');
    if (pay_period($w['pay_type'] === 'monthly' ? 'monthly' : 'weekly', $from) !== [$from, $to]) fail('Not a pay period');
    $s = sheet_for($w, $from, $to);
    if ($s['paid']) fail('Already marked paid');
    if ($s['problems'] && empty($b['ignore_problems'])) fail('Fix these first: ' . implode('; ', array_slice($s['problems'], 0, 5)));
    $cut = isset($b['advance_cut']) ? num_in($b, 'advance_cut', 0, max(0, min($s['gross'], $s['advance_owed']))) : $s['advance_cut'];
    $method = (string)($b['method'] ?? 'cash'); if (!in_array($method, ['cash', 'bank'], true)) fail('method');
    $net = round($s['gross'] - $cut);
    if ($s['gross'] > 99999999 || $net > 99999999) fail('The amount is too large: check the marks and pieces');
    q('INSERT INTO payments (worker_id, period_from, period_to, gross, advance_cut, net, method, paid_on, detail, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
      [$wid, $from, $to, $s['gross'], $cut, $net, $method, date_in($b, 'paid_on'), json_encode($s), $o['id'], now()]);
    audit($o['id'], 'paid', "$wid $from..$to net $net"); out(['ok' => true, 'net' => $net]);

case 'pay_undo':
    $b = body(); $o = need_owner(); $p = row('SELECT * FROM payments WHERE id=?', [int_in($b, 'id')]); if (!$p) fail('Not found', 404);
    q('DELETE FROM payments WHERE id=?', [$p['id']]); audit($o['id'], 'paid_undo', "{$p['worker_id']} {$p['period_from']} net {$p['net']}"); out(['ok' => true]);

case 'worker_month':  // one worker's calendar
    $u = need_user(); $wid = (int)($_GET['id'] ?? 0); $m = (string)($_GET['m'] ?? date('Y-m')); if (!preg_match('/^\d{4}-\d{2}$/', $m)) fail('month');
    $w = row('SELECT * FROM workers WHERE id=?', [$wid]); if (!$w) fail('Not found', 404);
    $from = "$m-01"; $to = date('Y-m-t', strtotime($from));
    out(['worker' => $u['role'] === 'owner' ? worker_full($w) : worker_public($w), 'from' => $from, 'to' => $to,
         'marks' => rows('SELECT d, status, TIME_FORMAT(in_time,\'%H:%i\') in_time, TIME_FORMAT(out_time,\'%H:%i\') out_time, note FROM marks WHERE worker_id=? AND d BETWEEN ? AND ? ORDER BY d', [$wid, $from, $to]),
         'holidays' => holidays_map($from, $to), 'weekly_off' => (int)(setting_all()['weekly_off'] ?? 0)]);

// ---------------------------------------------------------------- notifications
case 'push_key':
    need_owner(); $v = cfg()['vapid'] ?? null; out(['key' => $v ? vapid_public($v) : null]);

case 'push_sub':
    $b = body(); $u = need_owner();
    $ep = str_in($b, 'endpoint', 600); $p = $b['keys']['p256dh'] ?? ''; $au = $b['keys']['auth'] ?? '';
    $host = strtolower((string)parse_url($ep, PHP_URL_HOST));
    $okHost = in_array($host, ['fcm.googleapis.com', 'web.push.apple.com', 'android.googleapis.com'], true) || preg_match('/(^|\.)push\.services\.mozilla\.com$/', $host) || preg_match('/(^|\.)notify\.windows\.com$/', $host);
    if (!$okHost || parse_url($ep, PHP_URL_PORT) !== null || !preg_match('#^https://#i', $ep) || !is_string($p) || !is_string($au) || !preg_match('/^[A-Za-z0-9_-]{80,100}$/', $p) || !preg_match('/^[A-Za-z0-9_-]{16,30}$/', $au)) fail('bad subscription');
    q('REPLACE INTO push_subs (user_id, endpoint, p256dh, auth, created_at) VALUES (?,?,?,?,?)', [$u['id'], $ep, $p, $au, now()]);
    audit($u['id'], 'push_on'); out(['ok' => true]);

case 'push_test':
    body(); $u = need_owner(); push_owners(['title' => 'SSI Attendance', 'body' => 'Notifications are working on this phone.', 'tag' => 'test', 'url' => '/']); out(['ok' => true]);

// ---------------------------------------------------------------- activity log and backup
case 'audit':
    need_owner(); out(['rows' => rows('SELECT a.at, u.display_name who, a.ip, a.action, a.detail FROM audit a LEFT JOIN users u ON u.id=a.user_id ORDER BY a.id DESC LIMIT 300')]);

case 'backup':        // full copy for the office PC (its own key) or the owner; read-only. No passwords, codes or sessions in it.
    $key = (string)($_SERVER['HTTP_X_BACKUP_KEY'] ?? ''); $ck = (string)(cfg()['backup_key'] ?? '');
    if (!($ck !== '' && strlen($key) >= 32 && hash_equals($ck, $key))) need_owner();
    $out = ['made_at' => now(), 'app' => 'ssi-attendance', 'version' => 1];
    foreach (['settings', 'holidays', 'workers', 'jobs', 'piece_rates', 'marks', 'pieces', 'advances', 'payments'] as $t) $out[$t] = rows("SELECT * FROM $t");
    $out['users'] = rows('SELECT id, username, display_name, role, active FROM users');
    audit(current_user()['id'] ?? null, 'backup', $key !== '' ? 'office PC' : 'owner'); out($out);

default:
    fail('unknown', 404);
}
