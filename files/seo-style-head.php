<?php
/**
 * SEO head tags for style pages (displayImage.php).
 *
 * Install: upload next to displayImage.php, then inside that page's <head>,
 * after its existing <title> and meta description, add:
 *     <?php include __DIR__ . '/seo-style-head.php'; ?>
 *
 * Adds: canonical URL (one clean address per style, so the "./", "//" and
 * "+" variants of the same page stop counting as duplicates), og:url,
 * og:type, og:description, Product and BreadcrumbList structured data.
 * It works only from the image path in the URL, so it does not depend on
 * variable names inside displayImage.php.
 */
(function () {
    $base = 'https://s-s-international.com/';
    $raw  = isset($_GET['image']) ? (string) $_GET['image'] : '';
    // Normalise: drop "./", collapse "//", refuse anything odd.
    $path = preg_replace('#/+#', '/', preg_replace('#^\./#', '', $raw));
    if (strpos($path, 'assets/img/portfolio/hig-res/') !== 0 || strpos($path, '..') !== false) {
        return;
    }
    $parts = explode('/', substr($path, strlen('assets/img/portfolio/hig-res/')));
    if (count($parts) < 3) return;
    $file  = array_pop($parts);
    $code  = array_pop($parts);
    $group = $parts; // e.g. [Clothing-Accessories, Men, Bags]

    $ranges = [
        'Clothing-Accessories/Men/Bags'      => ["Men's bags",      'clothing-accessories-men-bags',      'Men', 'clothing-accessories-men'],
        'Clothing-Accessories/Men/Belts'     => ["Men's belts",     'clothing-accessories-men-belts',     'Men', 'clothing-accessories-men'],
        'Clothing-Accessories/Men/Jackets'   => ["Men's jackets",   'clothing-accessories-men-jackets',   'Men', 'clothing-accessories-men'],
        'Clothing-Accessories/Men/Wallets'   => ["Men's wallets",   'clothing-accessories-men-wallets',   'Men', 'clothing-accessories-men'],
        'Clothing-Accessories/Women/Bags'    => ["Women's bags",    'clothing-accessories-women-bags',    'Women', 'clothing-accessories-women'],
        'Clothing-Accessories/Women/Clutches'=> ["Women's clutches",'clothing-accessories-women-clutches','Women', 'clothing-accessories-women'],
        'Clothing-Accessories/Women/Jackets' => ["Women's jackets", 'clothing-accessories-women-jackets', 'Women', 'clothing-accessories-women'],
        'Leather/Chrome Tanned/Flat Non-Milled Leathers' => ['Chrome tanned flat (non-milled) leather', 'leather-chrome-tanned-flat-leather', 'Chrome tanned leather', 'leather-chrome-tanned'],
        'Leather/Chrome Tanned/Milled Leathers' => ['Chrome tanned milled leather', 'leather-chrome-tanned-milled-leather', 'Chrome tanned leather', 'leather-chrome-tanned'],
        'Leather/Chrome Tanned/Printed Leathers' => ['Chrome tanned printed leather', 'leather-chrome-tanned-printed-leather', 'Chrome tanned leather', 'leather-chrome-tanned'],
        'Leather/Vegetable Tanned/Flat Non-Milled Leathers' => ['Vegetable tanned flat (non-milled) leather', 'leather-vegetable-tanned-flat-leather', 'Vegetable tanned leather', 'leather-vegetable-tanned'],
        'Leather/Vegetable Tanned/Milled Leathers' => ['Vegetable tanned milled leather', 'leather-vegetable-tanned-milled-leather', 'Vegetable tanned leather', 'leather-vegetable-tanned'],
        'Leather/Vegetable Tanned/Printed Leathers' => ['Vegetable tanned printed leather', 'leather-vegetable-tanned-printed-leather', 'Vegetable tanned leather', 'leather-vegetable-tanned'],
    ];
    $key = implode('/', $group);
    if (!isset($ranges[$key])) return;
    [$rangeName, $rangeCat, $parentName, $parentCat] = $ranges[$key];

    $canonical = $base . 'displayImage.php?image=' . rawurlencode($path);
    $imgPath   = implode('/', array_map('rawurlencode', array_merge(
        explode('/', 'assets/img/portfolio/hig-res'), $group, [$code, preg_replace('/^tn_/', '', $file)]
    )));
    $image = $base . $imgPath;
    $isLeather = strpos($key, 'Leather/') === 0;
    $desc  = $isLeather
        ? "Style $code, " . strtolower($rangeName) . " from S S International's tannery in the Kolkata Leather Complex. Colour, finish and thickness can be developed to your requirement."
        : "Style $code from the " . strtolower($rangeName) . " range by S S International, Kolkata. "
          . "Made at our factory in the Kolkata Leather Complex. Leather, colour, lining and branding can be adapted to your requirement.";

    $h = fn($s) => htmlspecialchars($s, ENT_QUOTES, 'UTF-8');
    echo '<link rel="canonical" href="' . $h($canonical) . '">' . "\n";
    echo '<meta property="og:url" content="' . $h($canonical) . '">' . "\n";
    echo '<meta property="og:type" content="product">' . "\n";
    echo '<meta property="og:site_name" content="S S International">' . "\n";
    echo '<meta property="og:description" content="' . $h($desc) . '">' . "\n";
    echo '<meta name="twitter:card" content="summary_large_image">' . "\n";

    $product = [
        '@context'    => 'https://schema.org',
        '@type'       => 'Product',
        'name'        => "Style $code - $rangeName",
        'sku'         => $code,
        'mpn'         => $code,
        'image'       => $image,
        'description' => $desc,
        'category'    => $rangeName,
        'material'    => 'Leather',
        'countryOfOrigin' => 'IN',
        'brand'       => ['@type' => 'Brand', 'name' => 'S S International'],
        'manufacturer'=> ['@id' => $base . '#organization'],
        'url'         => $canonical,
    ];
    $crumbs = [
        '@context' => 'https://schema.org',
        '@type'    => 'BreadcrumbList',
        'itemListElement' => [
            ['@type' => 'ListItem', 'position' => 1, 'name' => 'Home',     'item' => $base],
            ['@type' => 'ListItem', 'position' => 2, 'name' => 'Products', 'item' => $base . 'products.php?category=products'],
            ['@type' => 'ListItem', 'position' => 3, 'name' => $parentName,'item' => $base . 'products.php?category=' . $parentCat],
            ['@type' => 'ListItem', 'position' => 4, 'name' => $rangeName, 'item' => $base . 'products.php?category=' . $rangeCat],
            ['@type' => 'ListItem', 'position' => 5, 'name' => $code],
        ],
    ];
    $flags = JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_HEX_TAG | JSON_HEX_AMP;
    echo '<script type="application/ld+json">' . json_encode($product, $flags) . "</script>\n";
    echo '<script type="application/ld+json">' . json_encode($crumbs, $flags) . "</script>\n";
})();