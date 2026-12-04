<?php
/**
 * LIVE installer for the design update and fixes. Run ONLY after the owner approves.
 * Command line only. Deploy this branch to public_html/_ui-deploy on s-s-international.com, then run once.
 *
 * - Each live file it replaces must match the pre-update staging copy (staging/_ui-backup-20261204),
 *   which is what this update was built and tested on. Otherwise it stops and writes nothing.
 * - Lints PHP, backs up every replaced file to public_html/_ui-backup-live/, then writes.
 * - Patches omega.php in place (the reCAPTCHA secret stays on the server).
 * - Serves /sitemap.xml from sitemap.php (static copy kept in the backup).
 * Undo: restore-live.php.
 */
if (PHP_SAPI !== 'cli') { http_response_code(403); exit; }
@set_time_limit(0);
$src  = __DIR__;
$root = dirname(__DIR__);
$log  = function ($m) { echo date('c') . ' ' . $m . "\n"; };
$fail = function ($m) use ($log) { $log('ABORT: ' . $m); exit(1); };

if (!preg_match('#/domains/s-s-international\.com/public_html$#', $root)) { $fail("not the live site folder: $root"); }
$marker = "$src/INSTALLED-LIVE";
if (file_exists($marker)) { $log('Already installed on live, nothing to do.'); exit(0); }
$stagingBak = "$root/staging/_ui-backup-20261204";
if (!is_dir($stagingBak)) { $fail('staging backup folder not found, cannot verify live files'); }

$norm = fn($s) => rtrim(str_replace("\r\n", "\n", $s));
$replace = ['index.php', 'head.php', 'HeroHeader.php', 'MenuHeader.php', 'about-us.php', 'download-section.php',
            'contactus.php', 'footer.php', 'generateproductsection.php', 'products.php', 'displayImage.php',
            'seo-style-head.php', 'sitemap.php', 'assets/css/style.css'];
$added   = ['ssi-lib.php', 'home-sections.php', 'img.php', 'assets/css/ssi.css', 'assets/js/ssi.js'];

$new = [];
foreach ($replace as $f) {
    if (!is_file("$root/$f")) { $fail("missing $f"); }
    $live = $norm(file_get_contents("$root/$f"));
    $base = "$stagingBak/f_" . str_replace('/', '__', $f);
    $ok = is_file($base) && $live === $norm(file_get_contents($base));
    // The live sitemap.php has a small formatting fix that staging did not get; it is replaced either way.
    if (!$ok && $f === 'sitemap.php' && strpos($live, 'INCLUDE_LEATHER') !== false) { $ok = true; }
    if (!$ok) { $fail("live $f differs from the version this update was tested on, nothing written"); }
    $new[$f] = file_get_contents("$src/files/$f");
}
foreach ($added as $f) {
    if (file_exists("$root/$f")) { $fail("$f already exists on live, nothing written"); }
    $new[$f] = file_get_contents("$src/files/$f");
}

// omega.php: same in-place patch as staging.
$o = file_get_contents("$root/omega.php");
$once = function ($hay, $needle, $repl) use ($fail) {
    $n = substr_count($hay, $needle);
    if ($n !== 1) { $fail("expected 1 match in omega.php, found $n: " . substr($needle, 0, 60)); }
    return str_replace($needle, $repl, $hay);
};
$o = $once($o, "\$recaptchaResponse = (string)(\$_POST['g-recaptcha-response'] ?? '');",
    "\$recaptchaResponse = (string)(\$_POST['g-recaptcha-response'] ?? '');\n"
  . "// Quote form fields (all optional).\n"
  . "\$extra = [];\n"
  . "foreach (['company' => 'Company', 'country' => 'Country', 'phone' => 'Phone/WhatsApp', 'product' => 'Product', 'style' => 'Style code', 'quantity' => 'Quantity', 'page' => 'Sent from'] as \$k => \$label) {\n"
  . "    \$v = clean_line(\$_POST[\$k] ?? '', \$k === 'page' ? 300 : 150);\n"
  . "    if (\$v !== '') { \$extra[\$label] = \$v; }\n"
  . "}");
$o = $once($o, "\$mailSubject = '=?UTF-8?B?' . base64_encode('Website enquiry: ' . \$subject) . '?=';",
    "\$subjectLine = 'Website enquiry: ' . \$subject;\n"
  . "if (isset(\$extra['Product'])) { \$subjectLine .= ' - ' . \$extra['Product']; }\n"
  . "if (isset(\$extra['Style code'])) { \$subjectLine .= ' ' . \$extra['Style code']; }\n"
  . "if (isset(\$extra['Country'])) { \$subjectLine .= ' (' . \$extra['Country'] . ')'; }\n"
  . "\$mailSubject = '=?UTF-8?B?' . base64_encode(\$subjectLine) . '?=';");
$o = $once($o, "\$mailBody = \"Name: {\$name}\\nEmail: {\$email}\\nSubject: {\$subject}\\n\\n{\$message}\\n\";",
    "\$mailBody = \"Name: {\$name}\\nEmail: {\$email}\\nSubject: {\$subject}\\n\";\n"
  . "foreach (\$extra as \$label => \$v) { \$mailBody .= \"{\$label}: {\$v}\\n\"; }\n"
  . "\$mailBody .= \"\\n{\$message}\\n\";");
$new['omega.php'] = $o;

if (function_exists('exec')) {
    foreach ($new as $f => $body) {
        if (substr($f, -4) !== '.php') { continue; }
        $tmp = tempnam(sys_get_temp_dir(), 'ui');
        file_put_contents($tmp, $body);
        $out = [];
        exec(escapeshellarg(PHP_BINARY) . ' -l ' . escapeshellarg($tmp) . ' 2>&1', $out, $rc);
        unlink($tmp);
        if ($rc !== 0) { $fail("lint failed for $f: " . implode(' ', $out)); }
    }
    $log('Lint passed for all PHP files');
}

$bak = "$root/_ui-backup-live";
if (!is_dir($bak) && !mkdir($bak, 0755)) { $fail('cannot create backup folder'); }
file_put_contents("$bak/.htaccess", "Require all denied\n");
foreach (array_merge($replace, ['omega.php', 'sitemap.xml', '.htaccess']) as $f) {
    if (is_file("$root/$f") && !copy("$root/$f", "$bak/f_" . str_replace('/', '__', $f))) { $fail("backup failed for $f"); }
}
$log('Backed up live files to _ui-backup-live/');

foreach ($new as $f => $body) {
    $dir = dirname("$root/$f");
    if (!is_dir($dir) && !mkdir($dir, 0755, true)) { $log("ERROR creating $dir - run restore-live.php"); exit(1); }
    if (file_put_contents("$root/$f.ui-tmp", $body) === false || !rename("$root/$f.ui-tmp", "$root/$f")) {
        $log("ERROR writing $f - run restore-live.php"); exit(1);
    }
    $log("Wrote $f");
}
file_put_contents($marker, date('c'));

$ht = file_get_contents("$root/.htaccess");
if (strpos($ht, 'sitemap.php') === false) {
    $anchor = "  RewriteRule ^index\\.(html|php)$ / [L,R=301]\n";
    $htN = str_replace("\r\n", "\n", $ht);
    if (substr_count($htN, $anchor) === 1) {
        $htN = str_replace($anchor, $anchor . "\n  # Sitemap is built live from the product folders\n  RewriteRule ^sitemap\\.xml$ sitemap.php [L]\n", $htN);
        file_put_contents("$root/.htaccess.ui-tmp", $htN);
        rename("$root/.htaccess.ui-tmp", "$root/.htaccess");
        if (is_file("$root/sitemap.xml")) { unlink("$root/sitemap.xml"); }
        $log('sitemap.xml now served by sitemap.php');
    } else {
        $log('NOTE: .htaccess anchor not found, static sitemap.xml kept');
    }
}

$cwd = getcwd();
require_once "$root/ssi-lib.php";
if (function_exists('imagecreatefromjpeg')) {
    chdir($root);
    $start = time(); $made = 0;
    foreach (['', 'Leather/Chrome Tanned', 'Leather/Vegetable Tanned'] as $t) {
        foreach (ssi_styles_under('./assets/img/portfolio/hig-res/' . $t) as $st) {
            if (time() - $start > 600) { break 2; }
            $real = ssi_safe_file(ssi_rel_path($st['cover']));
            if ($real && ssi_resized($real, 400)) { $made++; }
        }
    }
    chdir($cwd);
    $log("Photo copies ready: $made");
}
$log('DONE');
