<?php
// Core: config, database, JSON replies, sessions, login protection, TOTP, audit. (SSI attendance, Dec 2026)
declare(strict_types=1);

function cfg(): array {
    static $c = null; if ($c !== null) return $c;
    // the config file lives outside the web folders when it can (…/ssi-private/config.php in the hosting account's home),
    // else in private/ next to the app (blocked by .htaccess; and as PHP it prints nothing even if asked for)
    $tries = []; $home = null;
    if (getenv('SSI_CONFIG')) $tries[] = getenv('SSI_CONFIG');
    $p = __DIR__; for ($i = 0; $i < 8; $i++) { $p = dirname($p); if (basename($p) === 'domains') { $home = dirname($p) . '/ssi-private/config.php'; $tries[] = $home; break; } }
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
    // first run: make the tables (schema.sql only adds what is missing)
    if (!$pdo->query("SHOW TABLES LIKE 'users'")->fetch()) {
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
function audit(?int $uid, string $action, string $detail = ''): void {
    q('INSERT INTO audit (at, user_id, ip, action, detail) VALUES (?,?,?,?,?)', [now(), $uid, client_ip(), $action, mb_substr($detail, 0, 500)]);
}

// ---------------------------------------------------------------- requests
// state-changing calls must be POST with a JSON body and our own header: a page on another site can't send that
// (browsers only allow custom headers cross-site after a CORS check, which this server never grants); the Origin header,
// when present, must be our own address
function body(): array {
    static $b = null; if ($b !== null) return $b;
    if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') fail('POST only', 405);
    if (($_SERVER['HTTP_X_SSI'] ?? '') !== '1') fail('bad request', 403);
    if (stripos((string)($_SERVER['CONTENT_TYPE'] ?? ''), 'application/json') !== 0) fail('bad request', 415);
    $o = $_SERVER['HTTP_ORIGIN'] ?? '';
    if ($o !== '' && $o !== (cfg()['origin'] ?? '')) fail('bad origin', 403);
    $raw = file_get_contents('php://input', false, null, 0, 200000);
    $b = json_decode((string)$raw, true);
    if (!is_array($b)) fail('bad JSON');
    return $b;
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

// ---------------------------------------------------------------- passwords and login protection
function hash_pass(string $p): string { return password_hash($p, defined('PASSWORD_ARGON2ID') ? PASSWORD_ARGON2ID : PASSWORD_BCRYPT); }
function check_new_password(string $p): void {
    if (mb_strlen($p) < 10) fail('The password needs at least 10 characters');
    if (!preg_match('/[A-Za-z]/', $p) || !preg_match('/\d/', $p)) fail('The password needs letters and numbers');
    if (mb_strlen($p) > 200) fail('The password is too long');
}
// 5 wrong tries for a name, or 30 from one address, in 15 minutes: wait 15 minutes
// A phone that has signed in as this person before (a signed cookie) is not held up by wrong tries made elsewhere,
// so a stranger can't keep the owner out by typing wrong passwords for the owner's name. Its own wrong tries still count.
function known_device(string $user): bool {
    $c = $_COOKIE[device_cookie()] ?? ''; if (!is_string($c) || strlen($c) !== 64) return false;
    return hash_equals(hash_hmac('sha256', 'dev|' . strtolower($user), (string)cfg()['secret']), $c);
}
function device_tag(): string { $c = $_COOKIE[device_cookie()] ?? ''; return is_string($c) && $c !== '' ? substr(hash('sha256', $c), 0, 16) : 'none'; }
function device_cookie(): string { return (cfg()['dev'] ?? false) ? 'ssi_dev_known' : '__Host-ssi-known'; }
function mark_known_device(string $user): void {
    setcookie(device_cookie(), hash_hmac('sha256', 'dev|' . strtolower($user), (string)cfg()['secret']), ['expires' => time() + 400 * 86400, 'path' => '/', 'secure' => !(cfg()['dev'] ?? false), 'httponly' => true, 'samesite' => 'Strict']);
}
function login_blocked(string $user): bool {
    $since = date('Y-m-d H:i:s', time() - 900);
    $i = (int)row('SELECT COUNT(*) n FROM login_fails WHERE k=? AND at>?', [ip_key(), $since])['n'];
    if ($i >= 30) return true;
    $u = (int)row('SELECT COUNT(*) n FROM login_fails WHERE k=? AND at>?', ['u:' . strtolower($user), $since])['n'];
    if ($u < 5) return false;
    if (!known_device($user)) return true;
    // a known phone: only its own wrong tries for this name count
    $d = (int)row('SELECT COUNT(*) n FROM login_fails WHERE k=? AND at>?', ['d:' . strtolower($user) . '|' . device_tag(), $since])['n'];
    return $d >= 5;
}
function login_failed(string $user): void {
    q('INSERT INTO login_fails (k, at) VALUES (?,?),(?,?),(?,?)', ['u:' . strtolower($user), now(), ip_key(), now(), 'd:' . strtolower($user) . '|' . device_tag(), now()]);
    q('DELETE FROM login_fails WHERE at < ?', [date('Y-m-d H:i:s', time() - 86400)]);
    usleep(random_int(400000, 900000));
}
// the same slow check whether or not the name exists, so timing doesn't tell which names are real
function dummy_verify(string $p): void { static $h = null; if ($h === null) $h = password_hash('x-not-a-password', defined('PASSWORD_ARGON2ID') ? PASSWORD_ARGON2ID : PASSWORD_BCRYPT); password_verify($p, $h); }

// ---------------------------------------------------------------- TOTP (RFC 6238: 30 s, 6 digits, SHA-1, as Google Authenticator)
function b32_decode(string $s): string {
    $a = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; $s = strtoupper(preg_replace('/[^A-Za-z2-7]/', '', $s)); $bits = ''; $out = '';
    foreach (str_split($s) as $c) $bits .= str_pad(decbin(strpos($a, $c)), 5, '0', STR_PAD_LEFT);
    foreach (str_split($bits, 8) as $b) if (strlen($b) === 8) $out .= chr(bindec($b));
    return $out;
}
function b32_encode(string $bin): string {
    $a = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; $bits = ''; $out = '';
    foreach (str_split($bin) as $c) $bits .= str_pad(decbin(ord($c)), 8, '0', STR_PAD_LEFT);
    foreach (str_split($bits, 5) as $b) $out .= $a[bindec(str_pad($b, 5, '0'))];
    return $out;
}
function totp_at(string $secret, int $step): string {
    $h = hash_hmac('sha1', pack('J', $step), b32_decode($secret), true);
    $o = ord($h[19]) & 0xf;
    $n = ((ord($h[$o]) & 0x7f) << 24 | ord($h[$o + 1]) << 16 | ord($h[$o + 2]) << 8 | ord($h[$o + 3])) % 1000000;
    return str_pad((string)$n, 6, '0', STR_PAD_LEFT);
}
// returns the step used, or 0. One step either side allows for a phone clock a little off. A step can't be used twice.
function totp_check(string $secret, string $code, int $last): int {
    $code = preg_replace('/\D/', '', $code); if (strlen($code) !== 6) return 0;
    $now = intdiv(time(), 30);
    for ($s = $now - 1; $s <= $now + 1; $s++) if ($s > $last && hash_equals(totp_at($secret, $s), $code)) return $s;
    return 0;
}

// ---------------------------------------------------------------- sessions
function cookie_name(): string { return (cfg()['dev'] ?? false) ? 'ssi_dev' : '__Host-ssi'; }
function session_start_for(int $uid): void {
    $tok = bin2hex(random_bytes(32)); $exp = time() + 30 * 86400;
    q('INSERT INTO sessions (id, user_id, created_at, last_seen, expires_at, device, ip) VALUES (?,?,?,?,?,?,?)',
      [hash('sha256', $tok), $uid, now(), now(), date('Y-m-d H:i:s', $exp), mb_substr((string)($_SERVER['HTTP_USER_AGENT'] ?? ''), 0, 160), client_ip()]);
    setcookie(cookie_name(), $tok, ['expires' => $exp, 'path' => '/', 'secure' => !(cfg()['dev'] ?? false), 'httponly' => true, 'samesite' => 'Strict']);
}
function session_end(): void {
    $tok = $_COOKIE[cookie_name()] ?? ''; if ($tok !== '') q('DELETE FROM sessions WHERE id=?', [hash('sha256', (string)$tok)]);
    setcookie(cookie_name(), '', ['expires' => time() - 3600, 'path' => '/', 'secure' => !(cfg()['dev'] ?? false), 'httponly' => true, 'samesite' => 'Strict']);
}
function current_user(): ?array {
    static $u = false; if ($u !== false) return $u;
    $tok = $_COOKIE[cookie_name()] ?? '';
    if (!is_string($tok) || !preg_match('/^[0-9a-f]{64}$/', $tok)) return $u = null;
    $s = row('SELECT s.id sid, s.last_seen, s.expires_at, u.id, u.username, u.display_name, u.role, u.active FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.id=?', [hash('sha256', $tok)]);
    if (!$s || !$s['active'] || strtotime($s['expires_at']) < time()) return $u = null;
    // idle for 14 days: signed out
    if (strtotime($s['last_seen']) < time() - 14 * 86400) { q('DELETE FROM sessions WHERE id=?', [$s['sid']]); return $u = null; }
    if (strtotime($s['last_seen']) < time() - 300) q('UPDATE sessions SET last_seen=? WHERE id=?', [now(), $s['sid']]);
    $s['id'] = (int)$s['id'];
    return $u = $s;
}
function need_user(): array { $u = current_user(); if (!$u) fail('Please sign in', 401); return $u; }
function need_owner(): array { $u = need_user(); if ($u['role'] !== 'owner') fail('Only the owner can do this', 403); return $u; }

function setting_all(): array { $o = []; foreach (rows('SELECT k, v FROM settings') as $r) $o[$r['k']] = $r['v']; return $o; }
