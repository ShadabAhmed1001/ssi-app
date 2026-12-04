<?php
/**
 * Applies bug fixes on top of the installed design update (staging only, CLI only).
 * Each file is replaced only if it is still exactly the version installed earlier;
 * files already updated are skipped. Backups go to _ui-backup-20261204/fix1_*.
 * Undo: run restore-fixes.php.
 */
if (PHP_SAPI !== 'cli') { http_response_code(403); exit; }
$src = __DIR__; $root = dirname(__DIR__);
$log = function ($m) { echo date('c') . ' ' . $m . "\n"; };
if (!preg_match('#/public_html/staging$#', $root)) { $log('ABORT: not staging'); exit(1); }
$marker = "$src/FIXES1";
if (file_exists($marker)) { $log('Fixes already applied.'); exit(0); }
$norm = fn($s) => sha1(rtrim(str_replace("\r\n", "\n", $s)));
// file => [installed version, fixed version]
$files = [
    'assets/css/ssi.css' => ['ef9a543adc33479595f0d437e8b130ce83ab2618', 'f63e3389fdb47008e6469980c023318f31323aa2'],
    'assets/js/ssi.js' => ['e051ee463585dd78be6e374d166e3bc7fc8abe3c', 'bb375ced3ed3b0245afc1ac4bc7aaa0b9c955055'],
    'displayImage.php' => ['f4a2765a34b735a8b20175a1764ed9addacda67c', '580fdb52ebc40728955d239c557bfa0aaf0d901e'],
    'head.php' => ['4ad7e9ffe16dddd83bdf62c3a9c15a3203605c63', 'a06d0f618f7a12ab40a334b8b88da728eea691e0'],
    'index.php' => ['db836fae64eba67d8178a1987ce4e7e7806a9945', 'aa879c407e138789b9e531cb7c4a11848cc1acc6'],
    'products.php' => ['d54d1edaf78180b65adc9989ecb9c3836e9f3944', '61dce9e74651d9c3f92126006376e2fc58542be4'],
];
$todo = [];
foreach ($files as $f => [$old, $new]) {
    $cur = $norm((string)@file_get_contents("$root/$f"));
    if ($cur === $new) { $log("$f already fixed"); continue; }
    if ($cur !== $old) { $log("ABORT: $f was changed by someone else ($cur), nothing written"); exit(1); }
    if ($norm(file_get_contents("$src/files/$f")) !== $new) { $log("ABORT: package copy of $f is not the expected version"); exit(1); }
    $todo[] = $f;
}
foreach ($todo as $f) {
    if (substr($f, -4) === '.php' && function_exists('exec')) {
        exec(escapeshellarg(PHP_BINARY) . ' -l ' . escapeshellarg("$src/files/$f") . ' 2>&1', $out, $rc);
        if ($rc !== 0) { $log("ABORT: lint failed for $f"); exit(1); }
    }
}
$bak = "$root/_ui-backup-20261204";
foreach ($todo as $f) {
    if (!copy("$root/$f", "$bak/fix1_" . str_replace('/', '__', $f))) { $log("ABORT: backup failed for $f"); exit(1); }
}
foreach ($todo as $f) {
    if (!copy("$src/files/$f", "$root/$f.ui-tmp") || !rename("$root/$f.ui-tmp", "$root/$f")) { $log("ERROR writing $f - run restore-fixes.php"); exit(1); }
    $log("Updated $f");
}
file_put_contents($marker, date('c'));
$log('DONE');
