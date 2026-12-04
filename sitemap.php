<?php
/**
 * Dynamic sitemap for s-s-international.com
 *
 * Lists the home page, every category page and every style page by scanning
 * the product image folders, so new styles appear automatically when their
 * folder is uploaded. Upload to the site root (next to index.php).
 *
 * Leather styles are left out until displayImage.php shows a proper style
 * page for them (today those URLs fall back to the generic Products page).
 * Set INCLUDE_LEATHER to true once that is fixed.
 */
const BASE            = 'https://s-s-international.com/';
const IMG_ROOT        = 'assets/img/portfolio/hig-res';
const INCLUDE_LEATHER = false;

$categories = [
    'products',
    'clothing-accessories',
    'clothing-accessories-men',
    'clothing-accessories-men-bags',
    'clothing-accessories-men-belts',
    'clothing-accessories-men-jackets',
    'clothing-accessories-men-wallets',
    'clothing-accessories-women',
    'clothing-accessories-women-bags',
    'clothing-accessories-women-clutches',
    'clothing-accessories-women-jackets',
    'leather',
    'leather-chrome-tanned',
    'leather-chrome-tanned-flat-leather',
    'leather-chrome-tanned-milled-leather',
    'leather-chrome-tanned-printed-leather',
    'leather-vegetable-tanned',
    'leather-vegetable-tanned-flat-leather',
    'leather-vegetable-tanned-milled-leather',
    'leather-vegetable-tanned-printed-leather',
];
$catalogues = ['SSIWalletsMen', 'SSIJacketsMen', 'SSIBeltsMen', 'SSIBagsMen', 'SSISafety'];

function enc_path(string $p): string
{
    return implode('/', array_map('rawurlencode', explode('/', $p)));
}

function x(string $s): string
{
    return htmlspecialchars($s, ENT_XML1 | ENT_QUOTES, 'UTF-8');
}

// Lower score wins when the same style code sits in more than one folder.
function score(string $folder, string $code): int
{
    if (strpos($folder, 'Leather/') === 0) {
        $veg = strpos($folder, 'Vegetable') !== false;
        if (strpos($code, 'SLV') === 0) return $veg ? 0 : 1;
        return $veg ? 1 : 0;
    }
    if (strpos($folder, '/Clutches') !== false && strpos($code, 'SCMW') === 0) return 1;
    return 0;
}

$root   = __DIR__ . '/' . IMG_ROOT;
$styles = []; // code => [score, relDir, thumbFile, mtime]

if (is_dir($root)) {
    $it = new RecursiveIteratorIterator(
        new RecursiveDirectoryIterator($root, FilesystemIterator::SKIP_DOTS)
    );
    $files = [];
    foreach ($it as $f) {
        if ($f->isFile() && preg_match('/^tn_.+ 1\.(jpe?g|png|webp)$/i', $f->getFilename())) {
            $files[] = $f->getPathname();
        }
    }
    sort($files, SORT_STRING);
    foreach ($files as $path) {
        $rel    = ltrim(str_replace('\\', '/', substr($path, strlen($root))), '/'); // Clothing-Accessories/Men/Bags/WB802/tn_WB802 1.JPG
        $parts  = explode('/', $rel);
        if (count($parts) < 3) continue;
        $file   = array_pop($parts);
        $code   = array_pop($parts);
        $folder = implode('/', $parts);
        if (!INCLUDE_LEATHER && strpos($folder, 'Leather') === 0) continue;
        $s = score($folder, $code);
        if (!isset($styles[$code]) || $s < $styles[$code][0]) {
            $styles[$code] = [$s, $folder . '/' . $code, $file, filemtime($path)];
        }
    }
}

header('Content-Type: application/xml; charset=UTF-8');
echo '<?xml version="1.0" encoding="UTF-8"?>' . "\n";
echo '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">' . "\n";

echo "  <url><loc>" . x(BASE) . "</loc><priority>1.0</priority></url>\n";
foreach ($categories as $c) {
    echo "  <url><loc>" . x(BASE . 'products.php?category=' . rawurlencode($c)) . "</loc><priority>0.8</priority></url>\n";
}

uasort($styles, fn($a, $b) => strcmp($a[1], $b[1]));
foreach ($styles as $code => [$s, $dir, $thumb, $mtime]) {
    // Same URL format displayImage.php uses for its own "More ..." links.
    $loc   = BASE . 'displayImage.php?image=' . rawurlencode(IMG_ROOT . '/' . $dir . '/' . $thumb);
    $big   = BASE . enc_path(IMG_ROOT . '/' . $dir . '/' . substr($thumb, 3));
    echo "  <url>\n";
    echo "    <loc>" . x($loc) . "</loc>\n";
    echo "    <lastmod>" . date('Y-m-d', $mtime) . "</lastmod>\n";
    echo "    <priority>0.6</priority>\n";
    echo "    <image:image><image:loc>" . x($big) . "</image:loc></image:image>\n";
    echo "  </url>\n";
}

foreach ($catalogues as $pdf) {
    echo "  <url><loc>" . x(BASE . 'assets/catalogue/' . $pdf . '.pdf') . "</loc><priority>0.5</priority></url>\n";
}
echo "</urlset>\n";
