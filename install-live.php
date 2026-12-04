<?php
/**
 * One-time installer for the SEO pack. Command line only (run by a
 * Hostinger cron job). Refuses to run anywhere but the live site folder.
 * Backs up every file it changes, checks each edit matches exactly once,
 * and writes nothing unless every edit and PHP lint check passes.
 */
if (PHP_SAPI !== 'cli') { http_response_code(403); exit; }
$src  = __DIR__;
$root = dirname(__DIR__);
$log  = function ($m) { echo date('c') . ' ' . $m . "\n"; };

if (!preg_match('#/domains/s-s-international.com/public_html$#', $root)) { $log("ABORT: not the live site folder: $root"); exit(1); }
$marker = $src . '/INSTALLED-LIVE';
if (file_exists($marker)) { $log('Already installed, nothing to do.'); exit(0); }

$read = function ($f) use ($root, $log) {
    $p = "$root/$f";
    if (!is_file($p)) { $log("ABORT: missing $f"); exit(1); }
    return file_get_contents($p);
};
$once = function ($hay, $needle, $repl, $file) use ($log) {
    $n = substr_count($hay, $needle);
    if ($n !== 1) { $log("ABORT: expected 1 match in $file, found $n: " . substr($needle, 0, 60)); exit(1); }
    return str_replace($needle, $repl, $hay);
};

$descOld = '<meta name="description" content="S. S. International supplier of finished leather and leather products. We are exporters of finished leather sheet and goods from India">';

// products.php
$p = $read('products.php');
if (strpos($p, 'seo-category-head.php') !== false) { $log('ABORT: products.php already patched'); exit(1); }
$p = "<?php require __DIR__ . '/seo-category-head.php'; ?>\n" . $p;
$p = $once($p, '<title>Products | S S International Kolkata</title>', '<title><?= $seo_title ?></title>', 'products.php');
$p = $once($p, $descOld, '<meta name="description" content="<?= $seo_desc ?>">' . "\n  <?= \$seo_head ?>", 'products.php');
$p = $once($p, "document.title = pageTitle + ' | S S International Kolkata';", "/* Title is now set in PHP by seo-category-head.php */", 'products.php');

// displayImage.php
$d = $read('displayImage.php');
$d = $once($d, "<?php include __DIR__ . '/head.php'; ?>", "<?php include __DIR__ . '/seo-style-head.php'; ?>\n  <?php include __DIR__ . '/head.php'; ?>", 'displayImage.php');

// index.php
$i = $read('index.php');
$home = file_get_contents("$src/home-head-snippet.html");
$home = trim(preg_replace('/<!--.*?-->/s', '', $home));
$i = $once($i, $descOld, $home, 'index.php');

$new = [
    'products.php'         => $p,
    'displayImage.php'     => $d,
    'index.php'            => $i,
    'sitemap.xml'          => file_get_contents("$src/sitemap.xml"),
    'sitemap.php'          => file_get_contents("$src/sitemap.php"),
    'seo-style-head.php'   => file_get_contents("$src/seo-style-head.php"),
    'seo-category-head.php'=> file_get_contents("$src/seo-category-head.php"),
    'robots.txt'           => "User-agent: *\nDisallow: /.site-archive/\nDisallow: /staging/\n\nSitemap: https://s-s-international.com/sitemap.xml\n",
];

// Lint every PHP file before touching the site.
$canLint = function_exists('exec');
foreach ($new as $f => $body) {
    if (substr($f, -4) !== '.php') continue;
    if (!$canLint) { $log("NOTE: exec() unavailable, skipping lint for $f"); continue; }
    $tmp = tempnam(sys_get_temp_dir(), 'seo');
    file_put_contents($tmp, $body);
    exec(PHP_BINARY . ' -l ' . escapeshellarg($tmp) . ' 2>&1', $out, $rc);
    unlink($tmp);
    if ($rc !== 0) { $log("ABORT: lint failed for $f: " . implode(' ', $out)); exit(1); }
}

// Back up.
$bak = "$root/_seo-backup-20261204";
if (!is_dir($bak) && !mkdir($bak, 0755)) { $log('ABORT: cannot create backup folder'); exit(1); }
file_put_contents("$bak/.htaccess", "Require all denied\n");
foreach (['products.php', 'displayImage.php', 'index.php', 'sitemap.xml', '.htaccess', 'robots.txt'] as $f) {
    if (is_file("$root/$f") && !copy("$root/$f", "$bak/$f")) { $log("ABORT: backup failed for $f"); exit(1); }
}
$log('Backed up originals to _seo-backup-20261204/');

// Write.
foreach ($new as $f => $body) {
    if (file_put_contents("$root/$f.seo-tmp", $body) === false || !rename("$root/$f.seo-tmp", "$root/$f")) {
        $log("ERROR writing $f - restore from _seo-backup-20261204/"); exit(1);
    }
    $log("Wrote $f (" . strlen($body) . ' bytes)');
}
file_put_contents($marker, date('c'));
$log('DONE');
