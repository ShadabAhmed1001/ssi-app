<?php
// Undo install-live.php: put back the live files saved in _ui-backup-live/ and remove the added files. CLI only.
if (PHP_SAPI !== 'cli') { http_response_code(403); exit; }
$root = dirname(__DIR__);
if (!preg_match('#/domains/s-s-international\.com/public_html$#', $root)) { echo "ABORT: not the live folder\n"; exit(1); }
$bak = "$root/_ui-backup-live";
if (!is_dir($bak)) { echo "ABORT: no backup folder\n"; exit(1); }
foreach (glob("$bak/f_*") ?: [] as $b) {
    $f = str_replace('__', '/', substr(basename($b), 2));
    echo (copy($b, "$root/$f") ? 'Restored ' : 'FAILED ') . $f . "\n";
}
foreach (['ssi-lib.php', 'home-sections.php', 'img.php', 'assets/css/ssi.css', 'assets/js/ssi.js'] as $f) {
    if (@unlink("$root/$f")) { echo "Removed $f\n"; }
}
@unlink(__DIR__ . '/INSTALLED-LIVE');
echo "DONE\n";
