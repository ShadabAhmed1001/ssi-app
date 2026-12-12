<?php
// A stand-in for Google Drive and OneDrive for tests/backup_test.py:  php -S 127.0.0.1:8802 tests/fake_drive.php
// Keeps its files in /tmp/fake-drive. /fake-state shows what it holds; /fake-mode?m=deny makes the next sign-ins fail.
$D = '/tmp/fake-drive'; if (!is_dir($D)) mkdir($D, 0700, true);
$st = is_file("$D/state.json") ? json_decode(file_get_contents("$D/state.json"), true) : ['files' => [], 'n' => 0, 'mode' => '', 'tokens' => [], 'sessions' => [], 'log' => []];
$save = function () use (&$st, $D) { file_put_contents("$D/state.json", json_encode($st)); };
$path = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH); $m = $_SERVER['REQUEST_METHOD']; $in = file_get_contents('php://input');
$J = function ($o, $c = 200, $h = []) { http_response_code($c); header('Content-Type: application/json'); foreach ($h as $x) header($x); echo json_encode($o); exit; };
$st['log'][] = $m . ' ' . $path; $st['log'] = array_slice($st['log'], -60);
$auth = $_SERVER['HTTP_AUTHORIZATION'] ?? '';
$who = function () use (&$st, $auth, $J, $save) { $t = substr($auth, 7); if (!isset($st['tokens'][$t])) { $save(); $J(['error' => ['message' => 'bad token']], 401); } return $st['tokens'][$t]; };
$idt = fn($email) => 'x.' . rtrim(strtr(base64_encode(json_encode(['email' => $email])), '+/', '-_'), '=') . '.y';

if ($path === '/fake-state') { $J($st); }
if ($path === '/fake-reset') { $st = ['files' => [], 'n' => 0, 'mode' => '', 'tokens' => [], 'sessions' => [], 'log' => []]; $save(); $J(['ok' => true]); }
if ($path === '/fake-mode') { $st['mode'] = $_GET['m'] ?? ''; $save(); $J(['ok' => true]); }
if ($path === '/fake-file') { $f = $st['files'][$_GET['id']] ?? null; if (!$f) $J([], 404); header('Content-Type: application/octet-stream'); echo base64_decode($f['b64']); exit; }

// sign-in: an authorization code "code-<email>" becomes a lasting "rt-<email>"; a refresh gives an access token
if (preg_match('#^/(google|onedrive)-token$#', $path, $mm)) {
    parse_str($in, $f); $p = $mm[1];
    if (($f['client_id'] ?? '') !== ($p === 'google' ? 'g-test' : 'm-test') || ($f['client_secret'] ?? '') !== ($p === 'google' ? 'gs-test' : 'ms-test')) $J(['error' => 'invalid_client'], 401);
    if ($st['mode'] === 'deny') { $save(); $J(['error' => 'invalid_grant', 'error_description' => 'Token has been expired or revoked.'], 400); }
    if (($f['grant_type'] ?? '') === 'authorization_code') {
        if (!str_starts_with($f['code'] ?? '', 'code-')) $J(['error' => 'invalid_grant'], 400);
        $email = substr($f['code'], 5); $save();
        $J(['access_token' => 'at-x', 'refresh_token' => 'rt-' . $p . '-' . $email, 'id_token' => $idt($email), 'redirect_seen' => $f['redirect_uri'] ?? '']);
    }
    if (($f['grant_type'] ?? '') === 'refresh_token' && preg_match('/^rt-(google|onedrive)-(.+?)(-v\d+)?$/', $f['refresh_token'] ?? '', $r)) {
        $at = 'at-' . bin2hex(random_bytes(6)); $st['tokens'][$at] = $r[1] . ':' . $r[2]; $st['n']++;
        $o = ['access_token' => $at]; if ($p === 'onedrive') $o['refresh_token'] = 'rt-onedrive-' . $r[2] . '-v' . $st['n'];   // Microsoft rotates it
        $save(); $J($o);
    }
    $save(); $J(['error' => 'invalid_grant'], 400);
}
// Google Drive
if ($path === '/google-api/files' && $m === 'POST') {   // make a folder
    $acc = $who(); $b = json_decode($in, true); $id = 'gf' . (++$st['n']); $st['files'][$id] = ['acc' => $acc, 'name' => $b['name'], 'folder' => true, 'parents' => [], 'at' => microtime(true)]; $save(); $J(['id' => $id]);
}
if ($path === '/google-api/files' && $m === 'GET') {
    $acc = $who(); preg_match("/'([^']+)' in parents/", $_GET['q'] ?? '', $q); $o = [];
    foreach ($st['files'] as $id => $f) if ($f['acc'] === $acc && empty($f['folder']) && in_array($q[1] ?? '', $f['parents'], true)) $o[] = ['id' => $id, 'name' => $f['name'], 'createdTime' => $f['at']];
    usort($o, fn($a, $b) => $b['createdTime'] <=> $a['createdTime']); $save(); $J(['files' => $o]);
}
if (preg_match('#^/google-api/files/([^/]+)$#', $path, $mm)) {
    $acc = $who(); $f = $st['files'][$mm[1]] ?? null; if (!$f || $f['acc'] !== $acc) { $save(); $J(['error' => ['message' => 'not found']], 404); }
    if ($m === 'DELETE') { unset($st['files'][$mm[1]]); $save(); http_response_code(204); exit; }
    $save(); $J(['id' => $mm[1], 'trashed' => false]);
}
if ($path === '/google-upload/files' && $m === 'POST') {
    $acc = $who(); $b = json_decode($in, true); $sid = 'gs' . (++$st['n']); $st['sessions'][$sid] = ['acc' => $acc, 'name' => $b['name'], 'parents' => $b['parents'] ?? []]; $save();
    header('Location: http://127.0.0.1:8802/google-put/' . $sid); http_response_code(200); exit;
}
if (preg_match('#^/google-put/(\w+)$#', $path, $mm) && $m === 'PUT') {
    $acc = $who(); $s = $st['sessions'][$mm[1]] ?? null; if (!$s) $J([], 404);
    $id = 'g' . (++$st['n']); $st['files'][$id] = ['acc' => $acc, 'name' => $s['name'], 'parents' => $s['parents'], 'b64' => base64_encode($in), 'at' => microtime(true)]; unset($st['sessions'][$mm[1]]); $save(); $J(['id' => $id]);
}
// OneDrive (the app folder)
if (preg_match('#^/onedrive-api/me/drive/special/approot:/(.+):/createUploadSession$#', $path, $mm)) {
    $acc = $who(); $sid = 'os' . (++$st['n']); $st['sessions'][$sid] = ['acc' => $acc, 'name' => rawurldecode($mm[1]), 'buf' => '']; $save(); $J(['uploadUrl' => 'http://127.0.0.1:8802/onedrive-put/' . $sid]);
}
if (preg_match('#^/onedrive-put/(\w+)$#', $path, $mm) && $m === 'PUT') {   // pieces come with Content-Range; no Authorization (as on OneDrive)
    $s = &$st['sessions'][$mm[1]]; if (!$s) $J([], 404);
    preg_match('#bytes (\d+)-(\d+)/(\d+)#', $_SERVER['HTTP_CONTENT_RANGE'] ?? '', $r);
    if ((int)$r[1] !== strlen(base64_decode($s['buf']))) $J(['error' => ['message' => 'out of order']], 416);
    $buf = base64_decode($s['buf']) . $in; $s['buf'] = base64_encode($buf);
    if ((int)$r[2] + 1 < (int)$r[3]) { $save(); $J(['nextExpectedRanges' => [((int)$r[2] + 1) . '-']], 202); }
    $id = 'o' . (++$st['n']); $st['files'][$id] = ['acc' => $s['acc'], 'name' => $s['name'], 'parents' => ['approot'], 'b64' => $s['buf'], 'at' => microtime(true)];
    unset($st['sessions'][$mm[1]]); $save(); $J(['id' => $id], 201);
}
if ($path === '/onedrive-api/me/drive/special/approot/children') {
    $acc = $who(); $o = [];
    foreach ($st['files'] as $id => $f) if ($f['acc'] === $acc && in_array('approot', $f['parents'], true)) $o[] = ['id' => $id, 'name' => $f['name'], 'createdDateTime' => sprintf('%.6f', $f['at'])];
    $save(); $J(['value' => $o]);
}
if (preg_match('#^/onedrive-api/me/drive/items/(\w+)$#', $path, $mm) && $m === 'DELETE') {
    $acc = $who(); if (($st['files'][$mm[1]]['acc'] ?? '') === $acc) unset($st['files'][$mm[1]]); $save(); http_response_code(204); exit;
}
$save(); $J(['error' => ['message' => 'fake drive: unknown ' . $m . ' ' . $path]], 404);
