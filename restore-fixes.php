<?php
// Undo install-fixes.php: put back the files saved as _ui-backup-20261204/fix1_*. CLI only, staging only.
if (PHP_SAPI !== 'cli') { http_response_code(403); exit; }
$root = dirname(__DIR__);
if (!preg_match('#/public_html/staging$#', $root)) { echo "ABORT\n"; exit(1); }
foreach (glob("$root/_ui-backup-20261204/fix1_*") ?: [] as $b) {
    $f = str_replace('__', '/', substr(basename($b), 5));
    echo (copy($b, "$root/$f") ? 'Restored ' : 'FAILED ') . $f . "\n";
}
@unlink(__DIR__ . '/FIXES1');
echo "DONE\n";
