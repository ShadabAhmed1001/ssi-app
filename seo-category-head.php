<?php
/**
 * SEO head tags for category pages (products.php?category=...).
 *
 * Install: upload next to products.php. In products.php, put this line
 * BEFORE the <head> is printed:
 *     <?php require __DIR__ . '/seo-category-head.php'; ?>
 * then replace the page's current <title> and meta description with:
 *     <title><?= $seo_title ?></title>
 *     <meta name="description" content="<?= $seo_desc ?>">
 *     <?= $seo_head ?>
 * and, where the category heading is shown, use one H1:
 *     <h1><?= $seo_h1 ?></h1>
 *
 * Today every category page shares the title "Products | S S International
 * Kolkata" and has no H1, so Google sees 20 near-identical pages.
 */
$seo_pages = [
    'products' => ['Leather goods and finished leather manufacturer, Kolkata', 'Leather products',
        'Explore S S International\'s range: leather bags, belts, wallets, jackets and clutches, plus chrome and vegetable tanned finished leather. Made in Kolkata, India.'],
    'clothing-accessories' => ['Leather bags, wallets, belts and jackets manufacturer', 'Leather accessories and clothing',
        'Leather bags, wallets, belts, clutches and jackets for men and women, made to order at our Kolkata Leather Complex factory. OEM and private label welcome.'],
    'clothing-accessories-men' => ["Men's leather bags, wallets, belts and jackets", "Men's leather goods",
        "Men's leather bags, wallets, belts and jackets manufactured in Kolkata, India. Custom leather, colour and branding for importers and brands."],
    'clothing-accessories-men-bags' => ["Men's leather bags manufacturer and exporter", "Men's leather bags",
        "Men's leather bags for work, travel and everyday use, made in Kolkata, India. Choose leather, colour, lining and branding. Price and MOQ on request."],
    'clothing-accessories-men-belts' => ["Men's leather belts manufacturer and exporter", "Men's leather belts",
        "Genuine leather belts for men, made in Kolkata, India. Custom widths, buckles, finishes and private label branding. Ask for price and MOQ."],
    'clothing-accessories-men-jackets' => ["Men's leather jackets manufacturer and exporter", "Men's leather jackets",
        "Men's genuine leather jackets in a range of styles, made in Kolkata, India. Custom leather, colour, lining and labels for wholesale buyers."],
    'clothing-accessories-men-wallets' => ["Men's leather wallets manufacturer and exporter", "Men's leather wallets",
        "Men's leather wallets, card holders and bifolds made in Kolkata, India. Custom leather, colour and logo for importers and private label brands."],
    'clothing-accessories-women' => ["Women's leather bags, clutches and jackets", "Women's leather goods",
        "Women's leather handbags, clutches and jackets manufactured in Kolkata, India. OEM and private label production with custom colours and finishes."],
    'clothing-accessories-women-bags' => ["Women's leather handbags manufacturer and exporter", "Women's leather handbags",
        "Women's leather handbags in a range of styles, made in Kolkata, India. Custom leather, colour, hardware and branding. Price and MOQ on request."],
    'clothing-accessories-women-clutches' => ["Women's leather clutches and purses manufacturer", "Women's leather clutches",
        "Women's leather clutches, purses and wallets made in Kolkata, India. Custom leather, colours and private label branding for wholesale buyers."],
    'clothing-accessories-women-jackets' => ["Women's leather jackets manufacturer and exporter", "Women's leather jackets",
        "Women's leather jackets made in Kolkata, India, in a range of cuts and finishes. Custom leather, colour, lining and labels for brands and importers."],
    'leather' => ['Finished leather supplier: chrome and vegetable tanned', 'Finished leather',
        'Finished leather from Kolkata: chrome and vegetable tanned, flat, milled and printed. Over 3.5 million sq ft a year for leather goods and shoe makers.'],
    'leather-chrome-tanned' => ['Chrome tanned leather supplier and exporter', 'Chrome tanned leather',
        'Chrome tanned finished leather from our Kolkata tannery: flat, milled and printed articles for bags, wallets, footwear and garments.'],
    'leather-chrome-tanned-flat-leather' => ['Chrome tanned flat (non-milled) leather', 'Chrome tanned flat leather',
        'Chrome tanned flat, non-milled finished leather in a range of colours and finishes, supplied from Kolkata for leather goods and footwear.'],
    'leather-chrome-tanned-milled-leather' => ['Chrome tanned milled leather supplier', 'Chrome tanned milled leather',
        'Chrome tanned milled leather with a soft, natural grain, supplied from Kolkata for bags, wallets and footwear. Colours and finishes on request.'],
    'leather-chrome-tanned-printed-leather' => ['Chrome tanned printed leather, including croco', 'Chrome tanned printed leather',
        'Chrome tanned printed leather including crocodile and other embossed patterns, supplied from Kolkata for bags, belts and accessories.'],
    'leather-vegetable-tanned' => ['Vegetable tanned leather supplier and exporter', 'Vegetable tanned leather',
        'Vegetable tanned finished leather from Kolkata: flat, milled and printed articles for premium bags, belts and leather goods.'],
    'leather-vegetable-tanned-flat-leather' => ['Vegetable tanned flat (non-milled) leather', 'Vegetable tanned flat leather',
        'Vegetable tanned flat, non-milled leather in natural and coloured finishes, supplied from Kolkata for belts, bags and small leather goods.'],
    'leather-vegetable-tanned-milled-leather' => ['Vegetable tanned milled leather supplier', 'Vegetable tanned milled leather',
        'Vegetable tanned milled leather with a soft, pebbled grain, supplied from Kolkata for bags and leather goods. Colours on request.'],
    'leather-vegetable-tanned-printed-leather' => ['Vegetable tanned printed and embossed leather', 'Vegetable tanned printed leather',
        'Vegetable tanned printed and embossed leather, including croco patterns, supplied from Kolkata for bags, belts and accessories.'],
    'leather-hair-on' => ['Hair-on leather supplier and exporter', 'Hair-on leather',
        'Hair-on leather (natural and printed) supplied from Kolkata, India, for bags, footwear and accessories. Colours and patterns on request.'],
    'leather-hair-on-natural-leather' => ['Natural hair-on leather supplier', 'Natural hair-on leather',
        'Natural hair-on leather supplied from Kolkata, India, for bags, footwear and accessories. Ask for available colours and sizes.'],
    'leather-hair-on-printed-leather' => ['Printed hair-on leather supplier', 'Printed hair-on leather',
        'Printed hair-on leather in animal and custom prints, supplied from Kolkata, India, for bags, footwear and accessories.'],
    'packaging' => ['Packaging for leather goods', 'Packaging',
        'Packaging options for leather goods orders from S S International, Kolkata: boxes, dust bags and branded packaging on request.'],
    'safety' => ['Leather safety products manufacturer', 'Safety products',
        'Leather safety products made in Kolkata, India, by S S International. Download the safety catalogue or ask us for price and MOQ.'],
];

$seo_cat = strtolower(trim(isset($_GET['category']) ? (string) $_GET['category'] : 'products'));
if (!isset($seo_pages[$seo_cat])) $seo_cat = 'products';
[$t, $h1, $d] = $seo_pages[$seo_cat];

$seo_esc   = fn($s) => htmlspecialchars($s, ENT_QUOTES, 'UTF-8');
$seo_url   = 'https://s-s-international.com/products.php?category=' . rawurlencode($seo_cat);
$seo_title = $seo_esc($t . ' | S S International');
$seo_desc  = $seo_esc($d);
$seo_h1    = $seo_esc($h1);
$seo_head  = '<link rel="canonical" href="' . $seo_esc($seo_url) . '">' . "\n"
           . '<meta property="og:url" content="' . $seo_esc($seo_url) . '">' . "\n"
           . '<meta property="og:title" content="' . $seo_title . '">' . "\n"
           . '<meta property="og:description" content="' . $seo_desc . '">' . "\n"
           . '<meta property="og:type" content="website">' . "\n"
           . '<meta property="og:image" content="https://s-s-international.com/assets/img/logo.png">' . "\n";
