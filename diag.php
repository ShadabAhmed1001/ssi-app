<?php
// Read-only diagnostics, CLI only. Prints facts about photo files; changes nothing.
if (PHP_SAPI !== 'cli') { http_response_code(403); exit; }
$root = dirname(__DIR__);
$base = "$root/assets/img/portfolio/hig-res/Leather";
foreach (['Chrome Tanned/Printed Leathers/CROCODILE LEATHER', 'Vegetable Tanned/Flat Non-Milled Leathers/SLVTF010', 'Vegetable Tanned/Printed Leathers/SLVP022', 'Chrome Tanned/Printed Leathers/SLVP010'] as $d) {
    $dir = "$base/$d";
    echo "DIR $d: is_dir=" . var_export(is_dir($dir), true) . " is_link=" . var_export(is_link($dir), true) . " perms=" . substr(sprintf('%o', @fileperms($dir)), -4) . "\n";
    foreach (@scandir($dir) ?: [] as $f) {
        if ($f === '.' || $f === '..') continue;
        $p = "$dir/$f";
        echo "  " . bin2hex($f) . " '" . $f . "' is_file=" . var_export(is_file($p), true) . " link=" . var_export(is_link($p), true)
           . " size=" . @filesize($p) . " perms=" . substr(sprintf('%o', @fileperms($p)), -4) . " readable=" . var_export(is_readable($p), true) . "\n";
    }
}
foreach (['Chrome Tanned', 'Vegetable Tanned', 'Chrome Tanned/Printed Leathers', 'Vegetable Tanned/Flat Non-Milled Leathers'] as $d) {
    echo "LINK? $d " . var_export(is_link("$base/$d"), true) . " real=" . var_export(realpath("$base/$d"), true) . "\n";
}
// Simulate the style page check for the two URLs.
require "$root/ssi-lib.php";
foreach (['assets/img/portfolio/hig-res/Leather/Chrome Tanned/Printed Leathers/CROCODILE LEATHER/tn_CROCO 1.jpg',
          'assets/img/portfolio/hig-res/Leather/Vegetable Tanned/Flat Non-Milled Leathers/SLVTF010/tn_SLVTF010 1.jpg'] as $u) {
    echo "SAFE $u => " . var_export(ssi_safe_file($u), true) . "\n";
}
echo "error_log files: " . implode(', ', glob("$root/{,*/}error_log", GLOB_BRACE) ?: []) . "\n";
foreach (glob("$root/{,*/}error_log", GLOB_BRACE) ?: [] as $e) { echo "--- $e\n" . implode('', array_slice(file($e), -15)); }
