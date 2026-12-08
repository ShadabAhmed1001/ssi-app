<?php
// Web Push without outside libraries: VAPID (RFC 8292) signing and aes128gcm payload encryption (RFC 8291 / 8188).
declare(strict_types=1);

function b64u(string $b): string { return rtrim(strtr(base64_encode($b), '+/', '-_'), '='); }
function b64u_dec(string $s): string { $s = strtr($s, '-_', '+/'); return (string)base64_decode($s . str_repeat('=', (4 - strlen($s) % 4) % 4)); }

const P256_SPKI_PREFIX = '3059301306072a8648ce3d020106082a8648ce3d030107034200';

function ec_point($key): string {
    $d = openssl_pkey_get_details($key)['ec'];
    return "\x04" . str_pad($d['x'], 32, "\0", STR_PAD_LEFT) . str_pad($d['y'], 32, "\0", STR_PAD_LEFT);
}
function ec_public_from_point(string $pt) {
    $pem = "-----BEGIN PUBLIC KEY-----\n" . chunk_split(base64_encode(hex2bin(P256_SPKI_PREFIX) . $pt), 64, "\n") . "-----END PUBLIC KEY-----\n";
    return openssl_pkey_get_public($pem);
}
// DER ECDSA signature -> 64-byte r||s (what JWT ES256 wants)
function der_to_raw(string $der): string {
    $p = 2; if (ord($der[1]) & 0x80) $p += ord($der[1]) & 0x7f;
    $out = '';
    for ($i = 0; $i < 2; $i++) { $p++; $len = ord($der[$p]); $p++; $v = substr($der, $p, $len); $p += $len; $out .= str_pad(ltrim($v, "\0"), 32, "\0", STR_PAD_LEFT); }
    return $out;
}
function vapid_make_keys(): array {
    $k = openssl_pkey_new(['curve_name' => 'prime256v1', 'private_key_type' => OPENSSL_KEYTYPE_EC]);
    openssl_pkey_export($k, $pem);
    return ['private_pem' => $pem, 'public' => b64u(ec_point($k))];
}
function vapid_public(array $v): string { return b64u(ec_point(openssl_pkey_get_private($v['private_pem']))); }

function push_encrypt(string $payload, string $p256dh, string $auth): string {
    $ua = b64u_dec($p256dh); $authSecret = b64u_dec($auth);
    if (strlen($ua) !== 65 || strlen($authSecret) < 16) throw new RuntimeException('bad subscription keys');
    $as = openssl_pkey_new(['curve_name' => 'prime256v1', 'private_key_type' => OPENSSL_KEYTYPE_EC]);
    $asPub = ec_point($as);
    $shared = openssl_pkey_derive(ec_public_from_point($ua), $as, 32);
    if ($shared === false) throw new RuntimeException('key agreement failed');
    $ikm = hash_hkdf('sha256', $shared, 32, "WebPush: info\0" . $ua . $asPub, $authSecret);
    $salt = random_bytes(16);
    $cek = hash_hkdf('sha256', $ikm, 16, "Content-Encoding: aes128gcm\0", $salt);
    $nonce = hash_hkdf('sha256', $ikm, 12, "Content-Encoding: nonce\0", $salt);
    $tag = '';
    $ct = openssl_encrypt($payload . "\x02", 'aes-128-gcm', $cek, OPENSSL_RAW_DATA, $nonce, $tag, '', 16);
    return $salt . pack('N', 4096) . chr(65) . $asPub . $ct . $tag;
}

// send one notification; returns the HTTP status (404/410 = the subscription is gone)
function push_send(array $sub, array $msg, array $vapid, string $contact): int {
    $u = parse_url($sub['endpoint']);
    if (($u['scheme'] ?? '') !== 'https' || empty($u['host'])) return 0;
    $aud = 'https://' . $u['host'];
    $hdr = b64u(json_encode(['typ' => 'JWT', 'alg' => 'ES256']));
    $clm = b64u(json_encode(['aud' => $aud, 'exp' => time() + 12 * 3600, 'sub' => $contact]));
    openssl_sign("$hdr.$clm", $sig, openssl_pkey_get_private($vapid['private_pem']), OPENSSL_ALGO_SHA256);
    $jwt = "$hdr.$clm." . b64u(der_to_raw($sig));
    $body = push_encrypt(json_encode($msg, JSON_UNESCAPED_UNICODE), $sub['p256dh'], $sub['auth']);
    $ch = curl_init($sub['endpoint']);
    curl_setopt_array($ch, [CURLOPT_PROTOCOLS => CURLPROTO_HTTPS, CURLOPT_REDIR_PROTOCOLS => CURLPROTO_HTTPS, CURLOPT_FOLLOWLOCATION => false, CURLOPT_POST => true, CURLOPT_POSTFIELDS => $body, CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 10,
        CURLOPT_HTTPHEADER => ['Content-Type: application/octet-stream', 'Content-Encoding: aes128gcm', 'TTL: 86400', 'Urgency: high',
            'Authorization: vapid t=' . $jwt . ', k=' . vapid_public($vapid)]]);
    curl_exec($ch); $code = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE); curl_close($ch);
    return $code;
}

// tell every owner phone; drop subscriptions the push service says are gone
function push_owners(array $msg): void {
    $c = cfg(); if (empty($c['vapid']['private_pem'])) return;
    foreach (rows("SELECT p.* FROM push_subs p JOIN users u ON u.id=p.user_id WHERE u.role='owner' AND u.active=1") as $s) {
        try { $code = push_send($s, $msg, $c['vapid'], $c['push_contact'] ?? 'mailto:admin@example.com'); }
        catch (Throwable $e) { $code = 0; }
        if ($code === 404 || $code === 410) q('DELETE FROM push_subs WHERE id=?', [$s['id']]);
    }
}
