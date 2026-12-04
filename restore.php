<?php
// Puts the backed-up originals back and removes the added SEO files. CLI only, staging only.
if (PHP_SAPI !== 'cli') { http_response_code(403); exit; }
$root = dirname(__DIR__);
if (!preg_match('#/public_html/staging$#', $root)) { echo "ABORT\n"; exit(1); }
$bak = "$root/_seo-backup-20261204";
foreach (['products.php', 'displayImage.php', 'index.php', 'sitemap.xml'] as $f) {
    if (is_file("$bak/$f")) { copy("$bak/$f", "$root/$f"); echo "Restored $f\n"; }
}
foreach (['sitemap.php', 'seo-style-head.php', 'seo-category-head.php'] as $f) { @unlink("$root/$f"); echo "Removed $f\n"; }
@unlink(__DIR__ . '/INSTALLED');
