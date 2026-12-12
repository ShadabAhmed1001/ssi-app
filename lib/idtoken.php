<?php
// Sign-in tokens from Microsoft and Google: the provider's signature is checked on the server (piece 2, 10-Dec-2026; Google 12-Dec-2026).
// RS256 against the provider's published keys, then issuer, audience, expiry and the one-time nonce the sign-in page made.
declare(strict_types=1);

const MS_CONSUMER_TENANT = '9188040d-6c67-4c5b-b112-36a304b66dad';   // personal Microsoft accounts: their email is Microsoft's own, always checked

function b64u(string $s): string { $r = base64_decode(strtr($s, '-_', '+/') . str_repeat('=', (4 - strlen($s) % 4) % 4), true); return $r === false ? '' : $r; }
// an RSA key from its JWK parts (modulus n, exponent e) as PEM, for openssl_verify
function jwk_pem(string $n, string $e): string {
    $len = function (int $l): string { if ($l < 128) return chr($l); $b = ltrim(pack('N', $l), "\0"); return chr(0x80 | strlen($b)) . $b; };
    $int = function (string $x) use ($len): string { if (ord($x[0]) > 0x7f) $x = "\0" . $x; return "\x02" . $len(strlen($x)) . $x; };
    $rsa = $int(b64u($n)) . $int(b64u($e)); $rsa = "\x30" . $len(strlen($rsa)) . $rsa;
    $bit = "\x03" . $len(strlen($rsa) + 1) . "\0" . $rsa;
    $alg = "\x30\x0d\x06\x09\x2a\x86\x48\x86\xf7\x0d\x01\x01\x01\x05\x00";
    $spki = "\x30" . $len(strlen($alg) + strlen($bit)) . $alg . $bit;
    return "-----BEGIN PUBLIC KEY-----\n" . chunk_split(base64_encode($spki), 64, "\n") . "-----END PUBLIC KEY-----\n";
}
// the provider's keys, kept for 6 hours; fetched again at once when a token names a key we don't have (keys are rotated)
function jwks(string $url, bool $fresh = false): array {
    $f = sys_get_temp_dir() . '/hl-jwks-' . md5($url) . '.json';
    if (!$fresh && is_file($f) && filemtime($f) > time() - 6 * 3600) { $k = json_decode((string)file_get_contents($f), true); if (is_array($k)) return $k; }
    $ctx = stream_context_create(['http' => ['timeout' => 8, 'ignore_errors' => true], 'ssl' => ['verify_peer' => true, 'verify_peer_name' => true]]);
    $raw = @file_get_contents($url, false, $ctx); $j = $raw ? json_decode($raw, true) : null;
    if (!is_array($j) || !isset($j['keys'])) fail('Could not reach the sign-in service. Try again.', 502);
    $k = []; foreach ($j['keys'] as $x) if (($x['kty'] ?? '') === 'RSA' && isset($x['kid'], $x['n'], $x['e'])) $k[$x['kid']] = ['n' => $x['n'], 'e' => $x['e']];
    @file_put_contents($f, json_encode($k)); return $k;
}
// a JWT's claims, or fail(): signature by one of the provider's keys, RS256 only (never "none" or HMAC)
function jwt_claims(string $jwt, string $jwksUrl): array {
    $p = explode('.', $jwt); if (count($p) !== 3) fail('Bad sign-in token', 401);
    $h = json_decode(b64u($p[0]), true); $c = json_decode(b64u($p[1]), true); $sig = b64u($p[2]);
    if (!is_array($h) || !is_array($c) || ($h['alg'] ?? '') !== 'RS256' || !isset($h['kid']) || $sig === '') fail('Bad sign-in token', 401);
    $keys = jwks($jwksUrl);
    // a key we haven't seen: the provider may have rolled its keys; fetch again, at most every 5 minutes
    if (!isset($keys[$h['kid']]) && @filemtime(sys_get_temp_dir() . '/hl-jwks-' . md5($jwksUrl) . '.json') < time() - 300) $keys = jwks($jwksUrl, true);
    $k = $keys[$h['kid']] ?? null; if (!$k) fail('Bad sign-in token', 401);
    if (openssl_verify($p[0] . '.' . $p[1], $sig, jwk_pem($k['n'], $k['e']), OPENSSL_ALGO_SHA256) !== 1) fail('Bad sign-in token', 401);
    $now = time();
    if (!isset($c['exp']) || $c['exp'] < $now - 60) fail('The sign-in has expired. Sign in again.', 401);
    if (isset($c['nbf']) && $c['nbf'] > $now + 60) fail('Bad sign-in token', 401);
    if (isset($c['iat']) && $c['iat'] < $now - 3600) fail('The sign-in is too old. Sign in again.', 401);
    return $c;
}
// the one-time number the sign-in page asks for first; the token must carry it, so a token caught elsewhere can't be replayed here
function nonce_new(): string {
    $n = bin2hex(random_bytes(16)); $exp = time() + 600;
    setcookie((cfg()['dev'] ?? false) ? 'hl_nonce' : '__Host-hl-nonce', hash_hmac('sha256', $n . '|' . $exp, (string)cfg()['secret']) . '.' . $exp,
        ['expires' => $exp, 'path' => '/', 'secure' => !(cfg()['dev'] ?? false), 'httponly' => true, 'samesite' => 'Strict']);
    return $n;
}
function nonce_ok(string $n): bool {
    $ck = (string)($_COOKIE[(cfg()['dev'] ?? false) ? 'hl_nonce' : '__Host-hl-nonce'] ?? ''); $pp = explode('.', $ck);
    if (count($pp) !== 2 || (int)$pp[1] < time()) return false;
    setcookie((cfg()['dev'] ?? false) ? 'hl_nonce' : '__Host-hl-nonce', '', ['expires' => time() - 3600, 'path' => '/', 'secure' => !(cfg()['dev'] ?? false), 'httponly' => true, 'samesite' => 'Strict']);
    return hash_equals(hash_hmac('sha256', $n . '|' . $pp[1], (string)cfg()['secret']), $pp[0]);
}
// Microsoft: work, school or personal account. Returns [email, name, subject, email_verified].
// The email of a work account is set by that organisation's own admins, so it is trusted only when Microsoft says the domain
// is verified (xms_edov) or for personal accounts; otherwise it may only start a request for access, never open an existing account.
function ms_identity(string $idToken): array {
    $m = cfg()['microsoft'] ?? []; if (empty($m['client_id'])) fail('Microsoft sign-in is not set up', 503);
    $c = jwt_claims($idToken, $m['jwks'] ?? 'https://login.microsoftonline.com/common/discovery/v2.0/keys');
    $tid = (string)($c['tid'] ?? ''); $oid = (string)($c['oid'] ?? '');
    if (($c['aud'] ?? '') !== $m['client_id']) fail('Bad sign-in token', 401);
    if (!preg_match('/^[0-9a-f-]{36}$/', $tid) || $oid === '' || ($c['iss'] ?? '') !== 'https://login.microsoftonline.com/' . $tid . '/v2.0') fail('Bad sign-in token', 401);
    if (!nonce_ok((string)($c['nonce'] ?? ''))) fail('The sign-in was not started here. Try again.', 401);
    $email = strtolower((string)($c['email'] ?? '')); if ($email === '' && $tid === MS_CONSUMER_TENANT) $email = strtolower((string)($c['preferred_username'] ?? ''));
    $verified = $tid === MS_CONSUMER_TENANT || !empty($c['xms_edov']);
    return [$email, (string)($c['name'] ?? ''), $tid . ':' . $oid, $verified];
}
// Google: a Gmail or Google Workspace account (12-Dec-2026). Returns [email, name, subject, email_verified].
// Google signs the token; it must be for our Client ID, from Google's own issuer, carry our nonce, and Google must say the email is confirmed
// (email_verified). An email Google does not vouch for may only ask for access, never open an existing person (same as Microsoft).
// The Google Client ID is public (it is in every sign-in link), so the Hidelogic one is kept here; a server's config may set its own.
const HL_GOOGLE_CLIENT_ID = '737495392579-m92vh00mekn0v135our4lu31khiouehf.apps.googleusercontent.com';   // Google Cloud project Hidelogic, client "Hidelogic web"
function g_client_id(): ?string { $id = (string)(cfg()['google']['client_id'] ?? ''); return $id !== '' ? $id : (HL_GOOGLE_CLIENT_ID ?: null); }
function g_identity(string $idToken): array {
    $g = cfg()['google'] ?? []; $g['client_id'] = g_client_id(); if (!$g['client_id']) fail('Google sign-in is not set up', 503);
    $c = jwt_claims($idToken, $g['jwks'] ?? 'https://www.googleapis.com/oauth2/v3/certs');
    $aud = $c['aud'] ?? ''; if (!(is_string($aud) ? $aud === $g['client_id'] : (is_array($aud) && in_array($g['client_id'], $aud, true)))) fail('Bad sign-in token', 401);
    if (isset($c['azp']) && $c['azp'] !== $g['client_id']) fail('Bad sign-in token', 401);
    if (!in_array($c['iss'] ?? '', ['https://accounts.google.com', 'accounts.google.com'], true)) fail('Bad sign-in token', 401);
    $sub = (string)($c['sub'] ?? ''); if (!preg_match('/^[0-9A-Za-z_-]{1,64}$/', $sub)) fail('Bad sign-in token', 401);
    if (!nonce_ok((string)($c['nonce'] ?? ''))) fail('The sign-in was not started here. Try again.', 401);
    $verified = ($c['email_verified'] ?? false) === true || ($c['email_verified'] ?? '') === 'true';
    return [strtolower((string)($c['email'] ?? '')), (string)($c['name'] ?? ''), $sub, $verified];
}
