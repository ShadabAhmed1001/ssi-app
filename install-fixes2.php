<?php
/**
 * Applies bug fixes on top of the installed design update (staging only, CLI only).
 * Each file is replaced only if it is still exactly the version installed earlier;
 * files already updated are skipped. Backups go to _ui-backup-20261204/fix2_*.
 * Undo: copy _ui-backup-20261204/fix2_sitemap.php back to sitemap.php.
 */
if (PHP_SAPI !== 'cli') { http_response_code(403); exit; }
$src = __DIR__; $root = dirname(__DIR__);
$log = function ($m) { echo date('c') . ' ' . $m . "\n"; };
if (!preg_match('#/public_html/staging$#', $root)) { $log('ABORT: not staging'); exit(1); }
$marker = "$src/FIXES2";
if (file_exists($marker)) { $log('Fixes already applied.'); exit(0); }
$norm = fn($s) => sha1(rtrim(str_replace("\r\n", "\n", $s)));
// file => [installed version, fixed version]
$files = [
    'sitemap.php' => ['c252d2adb89a408984e9574704f53e670ce21b7e', '6fc047827dd66a97d39e25a897ab7855e380bd18'],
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
    if (!copy("$root/$f", "$bak/fix2_" . str_replace('/', '__', $f))) { $log("ABORT: backup failed for $f"); exit(1); }
}
foreach ($todo as $f) {
    if (!copy("$src/files/$f", "$root/$f.ui-tmp") || !rename("$root/$f.ui-tmp", "$root/$f")) { $log("ERROR writing $f - run restore-fixes.php"); exit(1); }
    $log("Updated $f");
}
file_put_contents($marker, date('c'));
$log('DONE');
