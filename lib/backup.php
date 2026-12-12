<?php
// Nightly backups to each owner's own Google Drive or OneDrive (12-Dec-2026).
// In Settings the owner presses "Connect Google Drive" or "Connect OneDrive" and signs in there once. Hidelogic asks only for its own
// folder: on Google Drive the files it makes itself (drive.file), on OneDrive its app folder (Files.ReadWrite.AppFolder, "Apps/Hidelogic").
// It can't see or change anything else in that drive. Each night the server puts a fresh backup of that factory's records there and keeps
// the last few; Settings shows the last backup and warns when one failed. Every factory has its own connection (backup_targets.factory_id),
// so one company's backup never goes to another company's drive. The sign-in that lets the server write is kept sealed (AES-256-GCM with a
// key made from the server's secret), and never sent to any phone or page.
// Needs (in the config, or saved from the seller's Settings page; the secret is made by itself): 'secret', and 'backup' => ['google' => ['client_id','client_secret'], 'microsoft' => ['client_id','client_secret']]
// (a web client in Google Cloud and an app in Microsoft Entra, each with the redirect address https://<server>/api/backup_return.php).
// The nightly run: cron/backup.php (a cron job on the hosting) or the owner's "Back up now".
declare(strict_types=1);

const BK_PROVIDERS = ['google' => 'Google Drive', 'onedrive' => 'OneDrive'];
const BK_SCOPES = ['google' => 'openid email https://www.googleapis.com/auth/drive.file', 'onedrive' => 'openid email profile offline_access Files.ReadWrite.AppFolder'];
const BK_FOLDER = 'Hidelogic backups';

// (12-Dec-2026) the keys can also be saved from the seller's Settings page (kept in the server's database, never sent to any page), so
// nobody has to edit the config file; the config wins where it has them. Google can use the sign-in app's id; Microsoft the sign-in app's id.
function bk_db(bool $again = false): array {
    static $k = null; if ($k !== null && !$again) return $k; $k = [];
    try { db()->exec('CREATE TABLE IF NOT EXISTS server_keys (k VARCHAR(40) NOT NULL PRIMARY KEY, v TEXT NOT NULL, at DATETIME NULL) DEFAULT CHARSET=utf8mb4');
          foreach (rows('SELECT k, v FROM server_keys') as $r) $k[$r['k']] = (string)$r['v']; } catch (Throwable $e) { error_log('hidelogic: server_keys ' . $e->getMessage()); }
    return $k;
}
function bk_db_set(string $k, string $v): void { bk_db(); q('INSERT INTO server_keys (k, v, at) VALUES (?,?,?) ON DUPLICATE KEY UPDATE v=VALUES(v), at=VALUES(at)', [$k, $v, now()]); bk_db(true); }
function bk_cfg(string $p): array {
    $n = $p === 'onedrive' ? 'microsoft' : $p; $c = (array)((cfg()['backup'] ?? [])[$n] ?? []); $d = bk_db();
    if (empty($c['client_id'])) $c['client_id'] = ($d[$n . '_client_id'] ?? '') ?: ($n === 'google' ? (string)g_client_id() : (string)(cfg()['microsoft']['client_id'] ?? ''));
    if (empty($c['client_secret'])) $c['client_secret'] = $d[$n . '_client_secret'] ?? '';
    return $c;
}
// the key that seals the drive sign-ins: the config's 'secret', else one the server makes for itself once (nobody ever sees it)
function bk_secret(): string {
    $s = (string)(cfg()['secret'] ?? ''); if ($s !== '') return $s;
    $d = bk_db(); if (($d['backup_secret'] ?? '') !== '') return $d['backup_secret'];
    q('INSERT IGNORE INTO server_keys (k, v, at) VALUES (?,?,?)', ['backup_secret', bin2hex(random_bytes(32)), now()]);
    bk_db(true);
    return (string)(row('SELECT v FROM server_keys WHERE k=?', ['backup_secret'])['v'] ?? '');
}
function bk_ready(string $p): bool { $c = bk_cfg($p); return !empty($c['client_id']) && !empty($c['client_secret']); }
function bk_keys_status(): array {
    $o = ['redirect' => bk_redirect()]; $d = bk_db();
    foreach (['google' => 'google', 'microsoft' => 'onedrive'] as $n => $p) { $c = bk_cfg($p); $fromCfg = !empty(((cfg()['backup'] ?? [])[$n] ?? [])['client_secret']);
        $o[$n] = ['client_id' => (string)$c['client_id'], 'secret_set' => !empty($c['client_secret']), 'in_config' => $fromCfg]; }
    return $o;
}
// where each provider answers (the tests point all of them at a fake drive)
function bk_url(string $p, string $what): string {
    $t = (string)((cfg()['backup'] ?? [])['test_base'] ?? '');
    if ($t !== '') return $t . '/' . $p . '-' . $what;
    if ($p === 'google') return ['auth' => 'https://accounts.google.com/o/oauth2/v2/auth', 'token' => 'https://oauth2.googleapis.com/token',
        'api' => 'https://www.googleapis.com/drive/v3', 'upload' => 'https://www.googleapis.com/upload/drive/v3'][$what];
    return ['auth' => 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize', 'token' => 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
        'api' => 'https://graph.microsoft.com/v1.0'][$what];
}
function bk_redirect(): string {
    $o = (string)(cfg()['origin'] ?? '');
    if ($o === '') { $host = preg_replace('/[^A-Za-z0-9.:-]/', '', (string)($_SERVER['HTTP_HOST'] ?? '')); $o = ((!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || (cfg()['dev'] ?? false) === false ? 'https://' : 'http://') . $host; }
    return rtrim($o, '/') . '/api/backup_return.php';
}

// ---------- sealing the drive sign-in
function bk_key(): string { $s = bk_secret(); if ($s === '') throw new RuntimeException('no secret on the server'); return hash('sha256', 'hl-backup|' . $s, true); }
function bk_seal(string $t): string { $iv = random_bytes(12); $tag = ''; $c = openssl_encrypt($t, 'aes-256-gcm', bk_key(), OPENSSL_RAW_DATA, $iv, $tag); return 'g1.' . base64_encode($iv . $tag . $c); }
function bk_open(string $s): ?string {
    if (strncmp($s, 'g1.', 3) !== 0) return null; $b = base64_decode(substr($s, 3), true); if ($b === false || strlen($b) < 29) return null;
    $t = openssl_decrypt(substr($b, 28), 'aes-256-gcm', bk_key(), OPENSSL_RAW_DATA, substr($b, 0, 12), substr($b, 12, 16)); return $t === false ? null : $t;
}

// ---------- web requests to the drives
function bk_http(string $method, string $url, array $headers = [], ?string $body = null, int $timeout = 120): array {
    $ch = curl_init($url); $rh = [];
    curl_setopt_array($ch, [CURLOPT_CUSTOMREQUEST => $method, CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => $timeout, CURLOPT_CONNECTTIMEOUT => 15,
        CURLOPT_HTTPHEADER => $headers, CURLOPT_FOLLOWLOCATION => false, CURLOPT_SSL_VERIFYPEER => true,
        CURLOPT_HEADERFUNCTION => function ($c, $l) use (&$rh) { $p = strpos($l, ':'); if ($p) $rh[strtolower(trim(substr($l, 0, $p)))] = trim(substr($l, $p + 1)); return strlen($l); }]);
    if ($body !== null) curl_setopt($ch, CURLOPT_POSTFIELDS, $body);
    $out = curl_exec($ch); $code = (int)curl_getinfo($ch, CURLINFO_RESPONSE_CODE); $err = curl_error($ch); curl_close($ch);
    if ($out === false) throw new RuntimeException('could not reach ' . parse_url($url, PHP_URL_HOST) . ' (' . $err . ')');
    return [$code, $rh, (string)$out];
}
function bk_json(array $r, string $what): array {
    [$code, , $body] = $r; $j = json_decode($body, true);
    if ($code < 200 || $code >= 300) {
        $m = is_array($j) ? (string)($j['error']['message'] ?? $j['error_description'] ?? $j['error'] ?? '') : ''; if (is_array($m)) $m = json_encode($m);
        throw new RuntimeException($what . ' failed (' . $code . ($m !== '' ? ': ' . mb_substr($m, 0, 120) : '') . ')');
    }
    return is_array($j) ? $j : [];
}
// the email in a token answer's id_token (straight from the provider over https, so read, not checked again)
function bk_email(array $tok): string {
    $p = explode('.', (string)($tok['id_token'] ?? '')); if (count($p) < 2) return '';
    $c = json_decode((string)base64_decode(strtr($p[1], '-_', '+/')), true); return is_array($c) ? mb_substr((string)($c['email'] ?? $c['preferred_username'] ?? ''), 0, 190) : '';
}

// ---------- connecting (the owner signs in at the provider once)
function bk_connect_url(array $me, string $p): string {
    if (!isset(BK_PROVIDERS[$p])) fail('Unknown drive');
    if (!bk_ready($p)) fail(BK_PROVIDERS[$p] . ' backups are not set up on this server yet', 503);
    $state = bin2hex(random_bytes(16));
    q('DELETE FROM backup_states WHERE exp < ?', [date('Y-m-d H:i:s')]);
    q('INSERT INTO backup_states (state, factory_id, user_id, provider, exp) VALUES (?,?,?,?,?)', [$state, $me['factory_id'], $me['id'], $p, date('Y-m-d H:i:s', time() + 900)]);
    $c = bk_cfg($p);
    $q = ['client_id' => $c['client_id'], 'response_type' => 'code', 'redirect_uri' => bk_redirect(), 'scope' => BK_SCOPES[$p], 'state' => $state, 'prompt' => 'consent'];
    if ($p === 'google') $q += ['access_type' => 'offline', 'include_granted_scopes' => 'false'];
    return bk_url($p, 'auth') . '?' . http_build_query($q);
}
// the provider sends the owner back here with a one-time code; the server swaps it for the lasting sign-in and seals it
function bk_return(array $get): string {
    $state = is_string($get['state'] ?? null) ? $get['state'] : '';
    if (!preg_match('/^[0-9a-f]{32}$/', $state)) return 'That sign-in was not started here. Try again from Settings.';
    $s = row('SELECT * FROM backup_states WHERE state=?', [$state]); q('DELETE FROM backup_states WHERE state=?', [$state]);   // once only
    if (!$s || strtotime($s['exp']) < time()) return 'That sign-in took too long or was already used. Try again from Settings.';
    if (isset($get['error'])) return 'The drive said no (' . mb_substr((string)$get['error'], 0, 60) . '). Nothing was changed.';
    $code = is_string($get['code'] ?? null) ? $get['code'] : ''; if ($code === '' || strlen($code) > 2000) return 'The drive sent no sign-in code. Try again from Settings.';
    $u = row('SELECT id FROM users WHERE id=? AND factory_id=? AND is_owner=1 AND status=\'active\'', [$s['user_id'], $s['factory_id']]);
    if (!$u) return 'Only the owner can connect backups.';
    $p = $s['provider']; $c = bk_cfg($p);
    try {
        $tok = bk_json(bk_http('POST', bk_url($p, 'token'), ['Content-Type: application/x-www-form-urlencoded'], http_build_query(['code' => $code, 'client_id' => $c['client_id'],
            'client_secret' => $c['client_secret'], 'redirect_uri' => bk_redirect(), 'grant_type' => 'authorization_code'] + ($p === 'onedrive' ? ['scope' => BK_SCOPES[$p]] : []))), 'Signing in');
    } catch (Throwable $e) { return 'Could not finish connecting: ' . $e->getMessage(); }
    if (empty($tok['refresh_token'])) return 'The drive did not allow lasting access. Try again and allow access when asked.';
    $fid = (int)$s['factory_id'];
    q('DELETE FROM backup_targets WHERE factory_id=?', [$fid]);
    q('INSERT INTO backup_targets (factory_id, provider, account, token, folder, keep_n, connected_by, connected_at) VALUES (?,?,?,?,?,?,?,?)',
        [$fid, $p, bk_email($tok), bk_seal((string)$tok['refresh_token']), '', 7, (int)$s['user_id'], now()]);
    audit($fid, (int)$s['user_id'], 'backup_connect', $p . ' ' . bk_email($tok));
    return '';
}
function bk_status(int $fid): array {
    $t = row('SELECT * FROM backup_targets WHERE factory_id=?', [$fid]);
    $ready = []; foreach (BK_PROVIDERS as $p => $n) if (bk_ready($p)) $ready[$p] = $n;
    $o = ['providers' => $ready, 'connected' => (bool)$t];
    if ($t) {
        $ok = $t['last_ok'] ? strtotime($t['last_ok']) : 0;
        $o += ['provider' => $t['provider'], 'provider_name' => BK_PROVIDERS[$t['provider']] ?? $t['provider'], 'account' => $t['account'], 'keep' => (int)$t['keep_n'],
            'connected_at' => $t['connected_at'], 'last_try' => $t['last_try'], 'last_ok' => $t['last_ok'], 'last_error' => $t['last_error'], 'last_file' => $t['last_file'], 'last_bytes' => $t['last_bytes'] === null ? null : (int)$t['last_bytes'],
            // a warning when the last try failed, or no backup worked for two days
            'warn' => $t['last_error'] ? 'The last backup did not work: ' . $t['last_error'] : (time() - ($ok ?: strtotime($t['connected_at'])) > 2 * 86400 ? 'No backup has worked for more than two days.' : '')];
    }
    return $o;
}

// ---------- making one backup
function bk_access(array $t): string {
    $p = $t['provider']; $c = bk_cfg($p); $rt = bk_open((string)$t['token']);
    if ($rt === null) throw new RuntimeException('the saved sign-in can\'t be read. Connect the drive again');
    $r = bk_http('POST', bk_url($p, 'token'), ['Content-Type: application/x-www-form-urlencoded'], http_build_query(['refresh_token' => $rt, 'client_id' => $c['client_id'],
        'client_secret' => $c['client_secret'], 'grant_type' => 'refresh_token'] + ($p === 'onedrive' ? ['scope' => BK_SCOPES[$p]] : [])));
    if ($r[0] === 400 || $r[0] === 401) throw new RuntimeException(BK_PROVIDERS[$p] . ' no longer lets Hidelogic in. Connect it again in Settings');
    $j = bk_json($r, 'Signing in to ' . BK_PROVIDERS[$p]);
    if (!empty($j['refresh_token']) && $j['refresh_token'] !== $rt) q('UPDATE backup_targets SET token=? WHERE factory_id=?', [bk_seal((string)$j['refresh_token']), $t['factory_id']]);   // Microsoft hands out a new one each time
    if (empty($j['access_token'])) throw new RuntimeException('Signing in to ' . BK_PROVIDERS[$p] . ' gave no access');
    return (string)$j['access_token'];
}
// everything of one factory in one file: its records (every kind, deleted ones as null), the records file, its settings and people
function bk_bundle(int $fid): array {
    $f = row('SELECT id, slug, name FROM factories WHERE id=?', [$fid]);
    $docs = []; foreach (rows('SELECT col, id, data, rev, changed_at FROM docs WHERE factory_id=? ORDER BY rev', [$fid]) as $d)
        $docs[] = ['col' => $d['col'], 'id' => $d['id'], 'data' => $d['data'] === null ? null : jdoc($d['data']), 'rev' => (int)$d['rev'], 'at' => $d['changed_at']];
    $people = rows('SELECT id, email, name, role, status, is_owner, perms, created_at, approved_at FROM users WHERE factory_id=?', [$fid]);
    $base = null; $b = base_current($fid);
    if ($b) { $file = data_dir($fid) . '/' . $b['name']; if (is_file($file)) $base = ['name' => $b['name'], 'sha256' => $b['sha256'], 'made_at' => $b['made_at'], 'b64' => base64_encode((string)file_get_contents($file))]; }
    $o = ['what' => 'Hidelogic backup', 'version' => 1, 'made_at' => date('c'), 'factory' => $f, 'settings' => settings_of($fid), 'people' => $people,
          'records' => $docs, 'records_count' => count($docs), 'records_file' => $base];
    $gz = gzencode((string)json_encode($o, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), 6);
    return ['bytes' => $gz, 'name' => 'hidelogic-' . $f['slug'] . '-' . date('Y-m-d-Hi') . '.json.gz', 'count' => count($docs)];
}
function bk_put_google(array &$t, string $tok, array $b): void {
    $H = ['Authorization: Bearer ' . $tok];
    if ($t['folder'] !== '') {   // the folder may have been deleted or moved to the bin by hand: then a new one is made
        $r = bk_http('GET', bk_url('google', 'api') . '/files/' . rawurlencode($t['folder']) . '?fields=id,trashed', $H);
        $j = json_decode($r[2], true); if ($r[0] === 404 || (is_array($j) && !empty($j['trashed']))) $t['folder'] = '';
    }
    if ($t['folder'] === '') {
        $j = bk_json(bk_http('POST', bk_url('google', 'api') . '/files', array_merge($H, ['Content-Type: application/json']), json_encode(['name' => BK_FOLDER, 'mimeType' => 'application/vnd.google-apps.folder'])), 'Making the backup folder');
        $t['folder'] = (string)$j['id']; q('UPDATE backup_targets SET folder=? WHERE factory_id=?', [$t['folder'], $t['factory_id']]);
    }
    $r = bk_http('POST', bk_url('google', 'upload') . '/files?uploadType=resumable', array_merge($H, ['Content-Type: application/json; charset=UTF-8', 'X-Upload-Content-Type: application/gzip', 'X-Upload-Content-Length: ' . strlen($b['bytes'])]),
        json_encode(['name' => $b['name'], 'parents' => [$t['folder']], 'mimeType' => 'application/gzip']));
    if ($r[0] !== 200 || empty($r[1]['location'])) bk_json($r, 'Starting the upload');
    bk_json(bk_http('PUT', $r[1]['location'], array_merge($H, ['Content-Type: application/gzip']), $b['bytes'], 600), 'Uploading the backup');
    // keep the newest few: older Hidelogic backups in that folder go
    $l = bk_json(bk_http('GET', bk_url('google', 'api') . '/files?' . http_build_query(['q' => "'" . $t['folder'] . "' in parents and trashed=false", 'orderBy' => 'createdTime desc', 'fields' => 'files(id,name,createdTime)', 'pageSize' => 100]), $H), 'Listing old backups');
    $mine = array_values(array_filter($l['files'] ?? [], fn($f) => str_starts_with((string)($f['name'] ?? ''), 'hidelogic-')));
    foreach (array_slice($mine, max(1, (int)$t['keep_n'])) as $f) bk_http('DELETE', bk_url('google', 'api') . '/files/' . rawurlencode((string)$f['id']), $H);
}
function bk_put_onedrive(array $t, string $tok, array $b): void {
    $H = ['Authorization: Bearer ' . $tok]; $api = bk_url('onedrive', 'api');
    $s = bk_json(bk_http('POST', $api . '/me/drive/special/approot:/' . rawurlencode($b['name']) . ':/createUploadSession', array_merge($H, ['Content-Type: application/json']),
        json_encode(['item' => ['@microsoft.graph.conflictBehavior' => 'rename']])), 'Starting the upload');
    $url = (string)($s['uploadUrl'] ?? ''); if ($url === '') throw new RuntimeException('OneDrive gave no upload address');
    $n = strlen($b['bytes']); $step = 320 * 1024 * 30;   // pieces of about 9.4 MB (OneDrive wants multiples of 320 KB)
    for ($i = 0; $i < $n; $i += $step) {
        $part = substr($b['bytes'], $i, $step);
        $r = bk_http('PUT', $url, ['Content-Length: ' . strlen($part), 'Content-Range: bytes ' . $i . '-' . ($i + strlen($part) - 1) . '/' . $n], $part, 600);   // the upload address carries its own access
        if ($r[0] >= 300) bk_json($r, 'Uploading the backup');
    }
    $l = bk_json(bk_http('GET', $api . '/me/drive/special/approot/children?$select=id,name,createdDateTime&$top=200', $H), 'Listing old backups');
    $mine = array_values(array_filter($l['value'] ?? [], fn($f) => str_starts_with((string)($f['name'] ?? ''), 'hidelogic-')));
    usort($mine, fn($a, $b) => strcmp((string)$b['createdDateTime'], (string)$a['createdDateTime']));
    foreach (array_slice($mine, max(1, (int)$t['keep_n'])) as $f) bk_http('DELETE', $api . '/me/drive/items/' . rawurlencode((string)$f['id']), $H);
}
// one backup for one factory now; the result is kept for Settings to show
function bk_run(int $fid): array {
    $t = row('SELECT * FROM backup_targets WHERE factory_id=?', [$fid]); if (!$t) return ['ok' => false, 'error' => 'No drive is connected'];
    q('UPDATE backup_targets SET last_try=? WHERE factory_id=?', [now(), $fid]);
    try {
        $tok = bk_access($t); $b = bk_bundle($fid);
        if ($t['provider'] === 'google') bk_put_google($t, $tok, $b); else bk_put_onedrive($t, $tok, $b);
        q('UPDATE backup_targets SET last_ok=?, last_error=NULL, last_file=?, last_bytes=? WHERE factory_id=?', [now(), $b['name'], strlen($b['bytes']), $fid]);
        return ['ok' => true, 'file' => $b['name'], 'records' => $b['count'], 'bytes' => strlen($b['bytes'])];
    } catch (Throwable $e) {
        $m = mb_substr($e->getMessage(), 0, 290); q('UPDATE backup_targets SET last_error=? WHERE factory_id=?', [$m, $fid]);
        error_log('hidelogic backup f' . $fid . ': ' . $m);
        return ['ok' => false, 'error' => $m];
    }
}
// the nightly job: every factory whose last good backup is older than 20 hours (a failed one is tried again after an hour)
function bk_due(): array {
    $out = [];
    foreach (rows('SELECT factory_id FROM backup_targets WHERE (last_ok IS NULL OR last_ok < ?) AND (last_try IS NULL OR last_try < ?)', [date('Y-m-d H:i:s', time() - 20 * 3600), date('Y-m-d H:i:s', time() - 3600)]) as $r)
        $out[(int)$r['factory_id']] = bk_run((int)$r['factory_id']);
    return $out;
}
