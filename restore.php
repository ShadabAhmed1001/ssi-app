<?php
// Undo the design update: put the backed-up files back and remove the added files. CLI only, staging only.
if (PHP_SAPI !== 'cli') { http_response_code(403); exit; }
$root = dirname(__DIR__);
if (!preg_match('#/public_html/staging$#', $root)) { echo "ABORT: not staging\n"; exit(1); }
$bak = "$root/_ui-backup-20261204";
if (!is_dir($bak)) { echo "ABORT: no backup folder\n"; exit(1); }
foreach (glob("$bak/f_*") ?: [] as $b) {
    $f = str_replace('__', '/', substr(basename($b), 2));
    if (copy($b, "$root/$f")) { echo "Restored $f\n"; } else { echo "FAILED to restore $f\n"; }
}
foreach (['ssi-lib.php', 'home-sections.php', 'img.php', 'assets/css/ssi.css', 'assets/js/ssi.js'] as $f) {
    if (@unlink("$root/$f")) { echo "Removed $f\n"; }
}
if (is_file("$bak/f_sitemap.xml") && is_file("$root/sitemap.xml")) { echo "sitemap.xml restored, .htaccess restored\n"; }
@unlink(__DIR__ . '/INSTALLED');
echo "DONE\n";
