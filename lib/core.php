<?php
// Hidelogic platform core: config, database, JSON replies, requests, sessions, sign-in limits, audit (piece 1, 10-Dec-2026).
// Built from the SSI attendance server's core. Every factory's data is scoped by factory_id; see current_user().
declare(strict_types=1);

function cfg(): array {
    static $c = null; if ($c !== null) return $c;
    // the config file lives outside the web folders when it can (…/ssi-private/config.php in the hosting account's home),
    // else in private/ next to the app (blocked by .htaccess; and as PHP it prints nothing even if asked for)
    $tries = []; $home = null;
    if (getenv('HL_CONFIG')) $tries[] = getenv('HL_CONFIG');
    $p = __DIR__; for ($i = 0; $i < 8; $i++) { $p = dirname($p); if (basename($p) === 'domains') { $home = dirname($p) . '/hidelogic-private/config.php'; $tries[] = $home; break; } }
    $local = __DIR__ . '/../private/config.php';
    // first run on the server: the uploaded config moves itself out of the web folders into the account's home (mode 600)
    if ($home && !is_file($home) && is_file($local)) {
        if (!is_dir(dirname($home))) @mkdir(dirname($home), 0700, true);
        if (@rename($local, $home)) @chmod($home, 0600);
    }
    $tries[] = $local;
    foreach ($tries as $f) if (is_file($f)) { $c = require $f; return $c; }
    http_response_code(500); header('Content-Type: application/json'); echo '{"error":"not configured"}'; exit;
}

function db(): PDO {
    static $pdo = null; if ($pdo) return $pdo;
    $d = cfg()['db'];
    $pdo = new PDO('mysql:host=' . $d['host'] . ';port=' . ($d['port'] ?? 3306) . ';dbname=' . $d['name'] . ';charset=utf8mb4', $d['user'], $d['pass'], [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC, PDO::ATTR_EMULATE_PREPARES => false]);
    $pdo->exec("SET time_zone = '+05:30'");
    // (12-Dec-2026) no gap locks: two phones sending new records at once deadlocked ("Something went wrong") and the record was not saved
    $pdo->exec('SET SESSION TRANSACTION ISOLATION LEVEL READ COMMITTED');
    // first run: make the tables (schema.sql only adds what is missing)
    if (!$pdo->query("SHOW TABLES LIKE 'backup_states'")->fetch()) {   // the newest table: a server set up before it gets the new tables (all CREATE IF NOT EXISTS)
        foreach (preg_split('/;\s*\n/', (string)file_get_contents(__DIR__ . '/schema.sql')) as $sql) {
            $sql = trim(preg_replace('/^--.*$/m', '', $sql)); if ($sql !== '') $pdo->exec($sql);
        }
    }
    return $pdo;
}
function q(string $sql, array $a = []): PDOStatement { $st = db()->prepare($sql); $st->execute($a); return $st; }
function rows(string $sql, array $a = []): array { return q($sql, $a)->fetchAll(); }
function row(string $sql, array $a = []): ?array { $r = q($sql, $a)->fetch(); return $r === false ? null : $r; }
function now(): string { return date('Y-m-d H:i:s'); }
// (12-Dec-2026) a step that the database refused because another phone was writing the same rows at the same moment is tried again
function db_retry(callable $f, int $tries = 4) {
    for ($i = 1; ; $i++) {
        db()->beginTransaction();
        try { $r = $f(); db()->commit(); return $r; }
        catch (PDOException $e) {
            if (db()->inTransaction()) db()->rollBack();
            $code = (int)($e->errorInfo[1] ?? 0);
            if ($i >= $tries || !in_array($code, [1213, 1205, 1062], true)) throw $e;   // deadlock, lock wait, the same new record from two phones
            usleep(random_int(20000, 120000) * $i);
        }
        catch (Throwable $e) { if (db()->inTransaction()) db()->rollBack(); throw $e; }
    }
}

function security_headers(): void {
    @ini_set('display_errors', '0'); header_remove('X-Powered-By');
    header('X-Content-Type-Options: nosniff');
    header('Referrer-Policy: no-referrer');
    header('X-Frame-Options: DENY');
    header("Content-Security-Policy: default-src 'none'; frame-ancestors 'none'");
    header('Cache-Control: no-store');
    if (!(cfg()['dev'] ?? false)) header('Strict-Transport-Security: max-age=31536000; includeSubDomains');
}
function out($data, int $code = 200): void { http_response_code($code); header('Content-Type: application/json; charset=utf-8'); echo json_encode($data, JSON_UNESCAPED_UNICODE); exit; }
function fail(string $msg, int $code = 400): void { out(['error' => $msg], $code); }

function client_ip(): string { return substr((string)($_SERVER['REMOTE_ADDR'] ?? ''), 0, 45); }
// for counting wrong tries, an IPv6 address counts by its /64 (one home or phone network), IPv4 as it is
function ip_key(): string {
    $ip = client_ip();
    if (strpos($ip, ':') !== false && ($b = @inet_pton($ip)) !== false) return 'ip6:' . bin2hex(substr($b, 0, 8));
    return 'ip:' . $ip;
}
function audit(int $fid, ?int $uid, string $action, string $detail = ''): void {
    q('INSERT INTO audit (factory_id, at, user_id, ip, action, detail) VALUES (?,?,?,?,?,?)', [$fid, now(), $uid, client_ip(), $action, mb_substr($detail, 0, 500)]);
}

// ---------------------------------------------------------------- requests
// state-changing calls must be POST with a JSON body and our own header: a page on another site can't send that
// (browsers only allow custom headers cross-site after a CORS check, which this server never grants); the Origin header,
// when present, must be our own address
function body(int $max = 200000): array {
    static $b = null; if ($b !== null) return $b;
    if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') fail('POST only', 405);
    if (($_SERVER['HTTP_X_HL'] ?? '') !== '1') fail('bad request', 403);
    if (stripos((string)($_SERVER['CONTENT_TYPE'] ?? ''), 'application/json') !== 0) fail('bad request', 415);
    $o = $_SERVER['HTTP_ORIGIN'] ?? '';
    if ($o !== '' && $o !== (cfg()['origin'] ?? '')) fail('bad origin', 403);
    $raw = file_get_contents('php://input', false, null, 0, $max + 1);
    if (strlen((string)$raw) > $max) fail('Too much in one go', 413);
    $b = json_decode((string)$raw, true);
    if (!is_array($b)) fail('bad JSON');
    return $b;
}
// (12-Dec-2026) a record's JSON read without losing its shape: PHP's own decoding turns an empty object {} into [] and an object
// keyed 0,1,2… into a list, so a record came back to the phones changed (an entry's "cells":{} as []) and the app took it as edited.
// Here an empty object stays an object, and so does an object whose keys would read as a list; every other object is an array as before.
function jdoc($s) { if ($s === null) return null; $v = jdoc_conv(json_decode((string)$s)); return $v instanceof stdClass ? [] : $v; }
function jdoc_conv($v) {
    if ($v instanceof stdClass) {
        $o = []; foreach (get_object_vars($v) as $k => $x) $o[$k] = jdoc_conv($x);
        if (!$o) return new stdClass;
        return array_keys($o) === range(0, count($o) - 1) ? (object)$o : $o;   // (array_is_list needs PHP 8.1)
    }
    if (is_array($v)) return array_map('jdoc_conv', $v);
    return $v;
}
// the JSON body of this request read the same way (for records sent by a phone); body() has already checked it
function jdoc_body(): array { static $j = null; if ($j === null) { body(); $j = jdoc(file_get_contents('php://input')); if (!is_array($j)) $j = []; } return $j; }
// a file sent as raw bytes (the base data): the same checks as body(), with its own size limit
function body_raw(int $max): string {
    if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') fail('POST only', 405);
    if (($_SERVER['HTTP_X_HL'] ?? '') !== '1') fail('bad request', 403);
    if (stripos((string)($_SERVER['CONTENT_TYPE'] ?? ''), 'application/octet-stream') !== 0) fail('bad request', 415);
    $o = $_SERVER['HTTP_ORIGIN'] ?? '';
    if ($o !== '' && $o !== (cfg()['origin'] ?? '')) fail('bad origin', 403);
    $raw = (string)file_get_contents('php://input', false, null, 0, $max + 1);
    if (strlen($raw) > $max) fail('The file is too big', 413);
    return $raw;
}
function str_in(array $b, string $k, int $max = 200, bool $req = true): string {
    $v = $b[$k] ?? ''; if (!is_string($v) && !is_int($v) && !is_float($v)) fail("$k: wrong type");
    $v = trim((string)$v); if ($req && $v === '') fail("$k is needed");
    if (mb_strlen($v) > $max) fail("$k is too long"); return $v;
}
function int_in(array $b, string $k): int { $v = $b[$k] ?? null; if (!is_numeric($v) || (int)$v != $v) fail("$k: whole number needed"); return (int)$v; }
function num_in(array $b, string $k, float $min = 0, float $max = 1e9): float { $v = $b[$k] ?? null; if (!is_numeric($v)) fail("$k: number needed"); $v = (float)$v; if ($v < $min || $v > $max) fail("$k is out of range"); return $v; }
function date_in(array $b, string $k, bool $req = true): ?string { $v = $b[$k] ?? ''; if ($v === '' || $v === null) { if ($req) fail("$k is needed"); return null; }
    if (!is_string($v) || !preg_match('/^\d{4}-\d{2}-\d{2}$/', $v) || !checkdate((int)substr($v, 5, 2), (int)substr($v, 8, 2), (int)substr($v, 0, 4))) fail("$k: date needed"); return $v; }
function time_in(array $b, string $k): ?string { $v = $b[$k] ?? ''; if ($v === '' || $v === null) return null;
    if (!is_string($v) || !preg_match('/^([01]\d|2[0-3]):([0-5]\d)$/', $v)) fail("$k: time like 09:30 needed"); return $v; }


// ---------------------------------------------------------------- sign-in limits (by address and by email)
function login_blocked(string $who): bool {
    $since = date('Y-m-d H:i:s', time() - 900);
    if ((int)row('SELECT COUNT(*) n FROM login_fails WHERE k=? AND at>?', [ip_key(), $since])['n'] >= 30) return true;
    return (int)row('SELECT COUNT(*) n FROM login_fails WHERE k=? AND at>?', ['u:' . strtolower($who), $since])['n'] >= 5;
}
function login_failed(string $who): void {
    q('INSERT INTO login_fails (k, at) VALUES (?,?),(?,?)', ['u:' . strtolower($who), now(), ip_key(), now()]);
    q('DELETE FROM login_fails WHERE at < ?', [date('Y-m-d H:i:s', time() - 86400)]);
    usleep(random_int(300000, 700000));
}

// ---------------------------------------------------------------- sessions
function cookie_name(): string { return (cfg()['dev'] ?? false) ? 'hl_dev' : '__Host-hl'; }
function session_start_for(int $uid): void {
    $tok = bin2hex(random_bytes(32)); $exp = time() + 30 * 86400;
    q('INSERT INTO sessions (id, user_id, created_at, last_seen, expires_at, device, ip) VALUES (?,?,?,?,?,?,?)',
      [hash('sha256', $tok), $uid, now(), now(), date('Y-m-d H:i:s', $exp), mb_substr((string)($_SERVER['HTTP_USER_AGENT'] ?? ''), 0, 160), client_ip()]);
    setcookie(cookie_name(), $tok, ['expires' => $exp, 'path' => '/', 'secure' => !(cfg()['dev'] ?? false), 'httponly' => true, 'samesite' => 'Strict']);
}
function session_end(): void {
    $tok = $_COOKIE[cookie_name()] ?? ''; if (is_string($tok) && $tok !== '') q('DELETE FROM sessions WHERE id=?', [hash('sha256', $tok)]);
    setcookie(cookie_name(), '', ['expires' => time() - 3600, 'path' => '/', 'secure' => !(cfg()['dev'] ?? false), 'httponly' => true, 'samesite' => 'Strict']);
}
// the person behind the cookie, with their factory. Pending, blocked or a switched-off factory: returned, but need_user() refuses.
function current_user(): ?array {
    static $u = false; if ($u !== false) return $u;
    $tok = $_COOKIE[cookie_name()] ?? '';
    if (!is_string($tok) || !preg_match('/^[0-9a-f]{64}$/', $tok)) return $u = null;
    $s = row('SELECT s.id sid, s.last_seen sls, s.expires_at, u.*, f.slug f_slug, f.name f_name, f.active f_active, f.plan_id
              FROM sessions s JOIN users u ON u.id=s.user_id JOIN factories f ON f.id=u.factory_id WHERE s.id=?', [hash('sha256', $tok)]);
    if (!$s || strtotime($s['expires_at']) < time()) return $u = null;
    if (strtotime($s['sls']) < time() - 14 * 86400) { q('DELETE FROM sessions WHERE id=?', [$s['sid']]); return $u = null; }
    if (strtotime($s['sls']) < time() - 300) { q('UPDATE sessions SET last_seen=? WHERE id=?', [now(), $s['sid']]); q('UPDATE users SET last_seen=? WHERE id=?', [now(), $s['id']]); }
    foreach (['id', 'factory_id', 'is_owner', 'is_super', 'f_active', 'plan_id'] as $k) $s[$k] = (int)$s[$k];
    return $u = $s;
}
// an approved person of a factory that is switched on. Everyone else gets nothing.
function need_user(): array {
    $u = current_user(); if (!$u) fail('Please sign in', 401);
    if ($u['status'] === 'pending') fail('Waiting for the owner to let you in', 403);
    if ($u['status'] !== 'active') fail('Your access is switched off. Ask the owner.', 403);
    if (!$u['f_active'] && !$u['is_super']) fail('This factory is switched off', 403);
    return $u;
}
function need_owner(): array { $u = need_user(); if (!$u['is_owner']) fail('Only the owner can do this', 403); return $u; }
function need_super(): array { $u = need_user(); if (!$u['is_super']) fail('Only the platform admin can do this', 403); return $u; }
function plan_sections(int $planId): array { $p = row('SELECT sections FROM plans WHERE id=?', [$planId]); return $p ? (json_decode($p['sections'], true) ?: []) : []; }

// ---------------------------------------------------------------- sign-in (Microsoft and Google check the person; see lib/idtoken.php)
// A known, approved person signs in. Someone new for this factory waits in the owner's queue with no access until approved.
// Each person is tied to their account's own id at the first sign-in, so a different account with the same email can't get in.
// An email the provider did not vouch for may ask for access (the owner sees that), but can never open an existing person.
function signin_email(string $email, string $name, string $provider, string $subject, string $slug, bool $verified = true): array {
    $email = strtolower(trim($email)); $col = ['microsoft' => 'ms_sub', 'google' => 'g_sub', 'dev' => 'dev_sub'][$provider] ?? null;
    if (!$col) fail('unknown', 404);
    if (!filter_var($email, FILTER_VALIDATE_EMAIL)) fail('That account has no usable email');
    // (12-Dec-2026) wrong tries count against the account that made them (and its network), not the email it claimed:
    // a stranger trying the owner's email 5 times locked the owner out
    $who = $provider . ':' . $subject;
    if (login_blocked($who)) fail('Too many tries. Wait 15 minutes.', 429);
    $f = row('SELECT * FROM factories WHERE slug=?', [$slug]); if (!$f) fail('Unknown factory', 404);
    // the same account signing in again, found by its own id (the email on it may have changed)
    $u = row("SELECT * FROM users WHERE factory_id=? AND $col=?", [$f['id'], $subject]) ?: row('SELECT * FROM users WHERE factory_id=? AND email=?', [$f['id'], $email]);
    // (12-Dec-2026) someone who asked first with an email Microsoft did not vouch for no longer blocks the real owner of that email
    if ($u && $verified && $u['status'] === 'pending' && !(int)$u['email_ok'] && $u[$col] !== null && $u[$col] !== '' && !hash_equals((string)$u[$col], $subject)) {
        q("UPDATE users SET $col=?, email_ok=1, name=? WHERE id=?", [$subject, mb_substr($name, 0, 120), $u['id']]);
        audit((int)$f['id'], (int)$u['id'], 'access_taken_over', $email . ' by the confirmed account');
        $u = row('SELECT * FROM users WHERE id=?', [$u['id']]);
    }
    if (!$u) {
        // (12-Dec-2026) the queue can't be flooded: at most 10 new requests an hour from one network, 100 waiting in a factory
        $hour = date('Y-m-d H:i:s', time() - 3600);
        if ((int)row("SELECT COUNT(*) n FROM audit WHERE action='access_asked' AND ip=? AND at>?", [client_ip(), $hour])['n'] >= 30) fail('Too many new requests from this network. Try again in an hour.', 429);
        if ((int)row("SELECT COUNT(*) n FROM users WHERE factory_id=? AND status='pending'", [$f['id']])['n'] >= 100) fail('The owner has too many people waiting. Ask the owner.', 429);
        q("INSERT INTO users (factory_id, email, name, provider, $col, email_ok, status, created_at) VALUES (?,?,?,?,?,?,'pending',?)", [$f['id'], $email, mb_substr($name, 0, 120), $provider, $subject, $verified ? 1 : 0, now()]);
        $u = row("SELECT * FROM users WHERE factory_id=? AND $col=?", [$f['id'], $subject]);
        audit((int)$f['id'], (int)$u['id'], 'access_asked', $email . ($verified ? '' : ' (email not vouched)'));
    } else {
        if ($u[$col] === null || $u[$col] === '') {
            // first sign-in with this provider for a person found by email: only when the provider vouches for the email
            if (!$verified) { login_failed($who); audit((int)$f['id'], (int)$u['id'], 'signin_unverified', $provider); fail('This account\'s email is not confirmed by ' . ucfirst($provider) . '. Sign in with the account the owner added, or ask the owner.', 403); }
            q("UPDATE users SET $col=? WHERE id=?", [$subject, $u['id']]);
        } elseif (!hash_equals((string)$u[$col], $subject)) { login_failed($who); audit((int)$f['id'], (int)$u['id'], 'signin_other_account', $provider); fail('This email belongs to another account', 403); }
        q('UPDATE users SET name=IF(name=\'\',?,name), provider=? WHERE id=?', [mb_substr($name, 0, 120), $provider, $u['id']]);
        if ($u['status'] === 'blocked') { audit((int)$f['id'], (int)$u['id'], 'signin_blocked'); fail('Your access is switched off. Ask the owner.', 403); }
        if (!(int)$f['active'] && !(int)$u['is_super']) fail('This factory is switched off', 403);
    }
    session_start_for((int)$u['id']);
    audit((int)$f['id'], (int)$u['id'], 'signin', $provider);
    return ['status' => $u['status']];
}
