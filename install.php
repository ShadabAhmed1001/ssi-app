<?php
/**
 * One-time installer for the design and visitor-experience update.
 * Command line only (run once by a Hostinger cron job), staging folder only.
 *
 * - Refuses to touch a file that has changed since this update was prepared
 *   (each replaced file is checked against the fingerprint it was built from).
 * - Lints every PHP file first and writes nothing unless all checks pass.
 * - Backs up every file it replaces to _ui-backup-20261204/ (web access denied).
 * - Patches omega.php in place (its reCAPTCHA secret never leaves the server).
 * - Rebuilds sitemap.xml from sitemap.php and makes small copies of product photos.
 * Undo: run restore.php the same way.
 */
if (PHP_SAPI !== 'cli') { http_response_code(403); exit; }
@set_time_limit(0);
$src  = __DIR__;
$root = dirname(__DIR__);
$log  = function ($m) { echo date('c') . ' ' . $m . "\n"; };
$fail = function ($m) use ($log) { $log('ABORT: ' . $m); exit(1); };

if (!preg_match('#/public_html/staging$#', $root)) { $fail("not the staging folder: $root"); }
$marker = "$src/INSTALLED";
if (file_exists($marker)) { $log('Already installed, nothing to do.'); exit(0); }

$norm = fn($s) => rtrim(str_replace("\r\n", "\n", $s));

// Files replaced whole => fingerprint of the staging copy they were built from.
$replace = [
    'index.php'                  => '31b34ffdb5b65572293d3b84a16268155b43ce28',
    'head.php'                   => 'f115b36184f2a8a7e92a46ca9fef58b07ed8c210',
    'HeroHeader.php'             => 'c0b3d16f1f50dfe5e3ee8ee842ea1474e6d03c20',
    'MenuHeader.php'             => 'cb0feaedff3bda702e5e1844b2bbecf02413ed6c',
    'about-us.php'               => 'b376f9a92d1124c0de3cd9a72b9f5db676654b60',
    'download-section.php'       => 'a60948c08e930a53be42b4ba31447c8983c83552',
    'contactus.php'              => 'b3fcacbc3dd7f9dc9edc20023c9f86a68c3a1357',
    'footer.php'                 => 'cfb877f1f525acfaa0b8a24f7ff602b9f07b4e30',
    'generateproductsection.php' => 'f8fe24e57f1325dbf8a3eacb97bf1b176fe30a63',
    'products.php'               => 'eb5f2089b9329e91910d3882fc426362b2a9646f',
    'displayImage.php'           => '1c763bd9da7785e3dc577436cc23e9c7e6f9b23e',
    'seo-style-head.php'         => '22bad376be2b144e4e131031a2d43b68385d903f',
    'sitemap.php'                => '0a6ebd1fcb6a5a308e8d22d74eb594bdc79aaafb',
    'assets/css/style.css'       => '403059f92105e6d036803fbbd1edc0b5ba706dd6',
];
// New files (must not exist yet).
$added = ['ssi-lib.php', 'home-sections.php', 'img.php', 'assets/css/ssi.css', 'assets/js/ssi.js'];

$new = [];
foreach ($replace as $f => $sha) {
    if (!is_file("$root/$f")) { $fail("missing $f"); }
    $cur = sha1($norm(file_get_contents("$root/$f")));
    if ($cur !== $sha) { $fail("$f has changed since this update was prepared (found $cur), nothing written"); }
    $new[$f] = file_get_contents("$src/files/$f");
}
foreach ($added as $f) {
    if (file_exists("$root/$f")) { $fail("$f already exists, nothing written"); }
    $new[$f] = file_get_contents("$src/files/$f");
}

// omega.php: accept the new quote form fields. Patched in place.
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

// Lint every PHP file before touching the site.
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
} else {
    $log('NOTE: exec() unavailable, PHP lint skipped');
}

// Back up.
$bak = "$root/_ui-backup-20261204";
if (!is_dir($bak) && !mkdir($bak, 0755)) { $fail('cannot create backup folder'); }
file_put_contents("$bak/.htaccess", "Require all denied\n");
foreach (array_merge(array_keys($replace), ['omega.php', 'sitemap.xml', '.htaccess']) as $f) {
    if (!is_file("$root/$f")) { continue; }
    $dst = "$bak/f_" . str_replace('/', '__', $f);
    if (!copy("$root/$f", $dst)) { $fail("backup failed for $f"); }
}
$log('Backed up originals to _ui-backup-20261204/');

// Write.
foreach ($new as $f => $body) {
    $dir = dirname("$root/$f");
    if (!is_dir($dir) && !mkdir($dir, 0755, true)) { $log("ERROR creating $dir - run restore.php"); exit(1); }
    if (file_put_contents("$root/$f.ui-tmp", $body) === false || !rename("$root/$f.ui-tmp", "$root/$f")) {
        $log("ERROR writing $f - run restore.php"); exit(1);
    }
    $log("Wrote $f (" . strlen($body) . ' bytes)');
}
file_put_contents($marker, date('c'));

// Serve /sitemap.xml from sitemap.php, so it always lists the styles that are on the server.
$ht = file_get_contents("$root/.htaccess");
if (strpos($ht, 'sitemap.php') === false) {
    $anchor = "  RewriteRule ^index\\.(html|php)$ / [L,R=301]\n";
    if (substr_count($ht, $anchor) === 1) {
        $ht = str_replace($anchor, $anchor . "\n  # Sitemap is built live from the product folders\n  RewriteRule ^sitemap\\.xml$ sitemap.php [L]\n", $ht);
        file_put_contents("$root/.htaccess.ui-tmp", $ht);
        rename("$root/.htaccess.ui-tmp", "$root/.htaccess");
        if (is_file("$root/sitemap.xml")) { unlink("$root/sitemap.xml"); }
        $log('sitemap.xml now served by sitemap.php (static copy is in the backup)');
    } else {
        $log('NOTE: .htaccess anchor not found, sitemap.xml left as it was');
    }
}

// Diagnostics for leather style pages that used to fall back to the Products page.
foreach (['assets/img/portfolio/hig-res/Leather/Chrome Tanned/Printed Leathers/CROCODILE LEATHER/tn_CROCO 1.jpg',
          'assets/img/portfolio/hig-res/Leather/Vegetable Tanned/Flat Non-Milled Leathers/SLVTF010/tn_SLVTF010 1.jpg',
          'assets/img/portfolio/hig-res/Leather/Vegetable Tanned/Printed Leathers/SLVP022/tn_SLVP022 1.jpg'] as $p) {
    $links = [];
    $acc = $root;
    foreach (explode('/', $p) as $seg) { $acc .= '/' . $seg; if (is_link($acc)) { $links[] = $seg . ' -> ' . readlink($acc); } }
    $log('CHECK ' . $p . ': is_file=' . (is_file("$root/$p") ? 'yes' : 'no') . ' realpath=' . var_export(realpath("$root/$p"), true)
        . ' links=' . ($links ? implode('; ', $links) : 'none'));
}

// Make small copies of every style's cover photo, so category pages are fast from the first visit.
$cwd = getcwd();
require_once "$root/ssi-lib.php";
$log('GD image library: ' . (function_exists('imagecreatefromjpeg') ? 'available' : 'NOT available, pages will use the original photos'));
if (function_exists('imagecreatefromjpeg')) {
    chdir($root);
    $start = time(); $made = 0; $skipped = 0;
    foreach (ssi_styles_under('./assets/img/portfolio/hig-res') as $st) {
        if (time() - $start > 600) { $log('Stopped warming photos after 10 minutes; the rest are made on first view'); break; }
        $real = ssi_safe_file(ssi_rel_path($st['cover']));
        if ($real && ssi_resized($real, 400)) { $made++; } else { $skipped++; }
    }
    // Leather trees hold the same codes twice; warm the other copies too.
    foreach (['Leather/Chrome Tanned', 'Leather/Vegetable Tanned'] as $t) {
        foreach (ssi_styles_under('./assets/img/portfolio/hig-res/' . $t) as $st) {
            if (time() - $start > 600) { break 2; }
            $real = ssi_safe_file(ssi_rel_path($st['cover']));
            if ($real && ssi_resized($real, 400)) { $made++; }
        }
    }
    chdir($cwd);
    $log("Photo copies ready: $made (skipped $skipped)");
}
$log('DONE');
