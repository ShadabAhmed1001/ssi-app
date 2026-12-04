<?php require __DIR__ . '/seo-category-head.php'; ?>
<?php
require_once __DIR__ . '/ssi-lib.php';
defined('INCLUDED') || define('INCLUDED', true);

$category = strtolower(trim((string)($_GET['category'] ?? 'products')));
$H = './assets/img/portfolio/hig-res/';

// category => [photo folder, grid title, parent category or null, child categories]
$ssiCats = [
    'products'                                => [$H, 'All products', null, ['leather', 'clothing-accessories-men', 'clothing-accessories-women']],
    'clothing-accessories'                    => [$H . 'Clothing-Accessories/', 'Clothing & accessories', 'products', ['clothing-accessories-men', 'clothing-accessories-women']],
    'clothing-accessories-men'                => [$H . 'Clothing-Accessories/Men/', "Men's leather goods", 'products', ['clothing-accessories-men-bags', 'clothing-accessories-men-wallets', 'clothing-accessories-men-belts', 'clothing-accessories-men-jackets']],
    'clothing-accessories-men-bags'           => [$H . 'Clothing-Accessories/Men/Bags/', "Men's bags", 'clothing-accessories-men', []],
    'clothing-accessories-men-belts'          => [$H . 'Clothing-Accessories/Men/Belts/', "Men's belts", 'clothing-accessories-men', []],
    'clothing-accessories-men-wallets'        => [$H . 'Clothing-Accessories/Men/Wallets/', "Men's wallets", 'clothing-accessories-men', []],
    'clothing-accessories-men-jackets'        => [$H . 'Clothing-Accessories/Men/Jackets/', "Men's jackets", 'clothing-accessories-men', []],
    'clothing-accessories-men-gloves'         => [$H . 'Clothing-Accessories/Men/Gloves/', "Men's gloves", 'clothing-accessories-men', []],
    'clothing-accessories-women'              => [$H . 'Clothing-Accessories/Women/', "Women's leather goods", 'products', ['clothing-accessories-women-bags', 'clothing-accessories-women-clutches', 'clothing-accessories-women-jackets']],
    'clothing-accessories-women-bags'         => [$H . 'Clothing-Accessories/Women/Bags/', "Women's bags", 'clothing-accessories-women', []],
    'clothing-accessories-women-belts'        => [$H . 'Clothing-Accessories/Women/Belts/', "Women's belts", 'clothing-accessories-women', []],
    'clothing-accessories-women-clutches'     => [$H . 'Clothing-Accessories/Women/Clutches/', "Women's clutches", 'clothing-accessories-women', []],
    'clothing-accessories-women-gloves'       => [$H . 'Clothing-Accessories/Women/Gloves/', "Women's gloves", 'clothing-accessories-women', []],
    'clothing-accessories-women-jackets'      => [$H . 'Clothing-Accessories/Women/Jackets/', "Women's jackets", 'clothing-accessories-women', []],
    'leather'                                 => [$H . 'Leather/', 'Finished leather', 'products', ['leather-chrome-tanned', 'leather-vegetable-tanned']],
    'leather-chrome-tanned'                   => [$H . 'Leather/Chrome Tanned/', 'Chrome tanned leather', 'leather', ['leather-chrome-tanned-flat-leather', 'leather-chrome-tanned-milled-leather', 'leather-chrome-tanned-printed-leather']],
    'leather-chrome-tanned-flat-leather'      => [$H . 'Leather/Chrome Tanned/Flat Non-Milled Leathers/', 'Chrome tanned flat (non-milled) leather', 'leather-chrome-tanned', []],
    'leather-chrome-tanned-milled-leather'    => [$H . 'Leather/Chrome Tanned/Milled Leathers/', 'Chrome tanned milled leather', 'leather-chrome-tanned', []],
    'leather-chrome-tanned-printed-leather'   => [$H . 'Leather/Chrome Tanned/Printed Leathers/', 'Chrome tanned printed leather', 'leather-chrome-tanned', []],
    'leather-hair-on'                         => [$H . 'Leather/Hair-On Leather/', 'Hair-on leather', 'leather', []],
    'leather-hair-on-natural-leather'         => [$H . 'Leather/Hair-On Leather/Natural/', 'Natural hair-on leather', 'leather-hair-on', []],
    'leather-hair-on-printed-leather'         => [$H . 'Leather/Hair-On Leather/Printed/', 'Printed hair-on leather', 'leather-hair-on', []],
    'leather-vegetable-tanned'                => [$H . 'Leather/Vegetable Tanned/', 'Vegetable tanned leather', 'leather', ['leather-vegetable-tanned-flat-leather', 'leather-vegetable-tanned-milled-leather', 'leather-vegetable-tanned-printed-leather']],
    'leather-vegetable-tanned-flat-leather'   => [$H . 'Leather/Vegetable Tanned/Flat Non-Milled Leathers/', 'Vegetable tanned flat (non-milled) leather', 'leather-vegetable-tanned', []],
    'leather-vegetable-tanned-milled-leather' => [$H . 'Leather/Vegetable Tanned/Milled Leathers/', 'Vegetable tanned milled leather', 'leather-vegetable-tanned', []],
    'leather-vegetable-tanned-printed-leather'=> [$H . 'Leather/Vegetable Tanned/Printed Leathers/', 'Vegetable tanned printed leather', 'leather-vegetable-tanned', []],
    'packaging'                               => [$H . 'Packaging/', 'Packaging', 'products', []],
    'safety'                                  => [$H . 'Safety/', 'Safety', 'products', []],
];
if (!isset($ssiCats[$category])) {
    header('Location: products.php?category=products', true, 302);
    exit;
}
[$ssiDir, $ssiGridTitle, $ssiParent, $ssiChildren] = $ssiCats[$category];

// Short names for breadcrumbs and sub-range cards.
$ssiName = function (string $cat) use ($ssiCats): string {
    $n = $ssiCats[$cat][1] ?? $cat;
    return $cat === 'products' ? 'Products' : $n;
};
$ssiCrumbs = [];
for ($c = $ssiParent; $c !== null; $c = $ssiCats[$c][2] ?? null) { array_unshift($ssiCrumbs, $c); }

// Sub-range cards: name, number of styles, cover photo.
$ssiSubCards = [];
foreach ($ssiChildren as $child) {
    $st = ssi_styles_under(rtrim($ssiCats[$child][0], '/'));
    if (!$st) { continue; }
    $ssiSubCards[] = [$child, $ssiName($child), count($st), $st[(int)floor(count($st) / 3)]];
}
$ssiIsLeather = strpos($category, 'leather') === 0;
$ssiQuoteProduct = strpos($category, 'leather-vegetable') === 0 ? 'Finished leather (vegetable tanned)'
    : ($ssiIsLeather ? 'Finished leather (chrome tanned)' : $ssiName($category));
$ssiWa = ssi_whatsapp_url('Hello S S International, I am interested in your ' . strtolower(html_entity_decode($seo_h1, ENT_QUOTES)) . '.');
?>
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta content="width=device-width, initial-scale=1.0" name="viewport">
  <title><?= $seo_title ?></title>
  <meta name="description" content="<?= $seo_desc ?>">
  <?= $seo_head ?>
  <?php include __DIR__ . '/head.php'; ?>
</head>
<body>
<a class="skip-link" href="#main">Skip to content</a>
<?php include __DIR__ . '/MenuHeader.php'; ?>

<main id="main">
  <section class="ssi-cat-intro">
    <div class="container">
      <nav class="ssi-crumbs" aria-label="Breadcrumb">
        <a href="./">Home</a><span>/</span>
        <?php foreach ($ssiCrumbs as $c): ?>
          <a href="products.php?category=<?= ssi_h($c) ?>"><?= ssi_h($ssiName($c)) ?></a><span>/</span>
        <?php endforeach; ?>
        <?= ssi_h($ssiName($category)) ?>
      </nav>
      <h1><?= $seo_h1 ?></h1>
      <p><?= $seo_desc ?></p>
      <div class="ssi-cat-actions">
        <a href="#contact" class="ssi-button ssi-button-solid ssi-quote-link" data-product="<?= ssi_h($ssiQuoteProduct) ?>">Request a quote</a>
        <a href="<?= ssi_h($ssiWa) ?>" class="ssi-button ssi-button-outline" target="_blank" rel="noopener"><i class="icofont-whatsapp"></i> WhatsApp us</a>
        <a href="./#download" class="ssi-button ssi-button-outline"><i class="icofont-download"></i> Catalogues</a>
      </div>
    </div>
  </section>

  <?php if ($ssiSubCards): ?>
  <section class="ssi-subranges">
    <div class="container">
      <div class="row">
        <?php foreach ($ssiSubCards as [$child, $name, $count, $cover]): ?>
          <div class="col-6 col-lg-<?= count($ssiSubCards) >= 4 ? 3 : 4 ?>">
            <a class="ssi-range-card" href="products.php?category=<?= ssi_h($child) ?>">
              <div class="ssi-range-img"><img src="<?= ssi_h(ssi_style_card_img($cover)) ?>" alt="<?= ssi_h($name) ?>" loading="lazy"></div>
              <div class="ssi-range-body">
                <h3><?= ssi_h($name) ?></h3>
                <p><?= (int)$count ?> styles</p>
              </div>
            </a>
          </div>
        <?php endforeach; ?>
      </div>
    </div>
  </section>
  <?php endif; ?>

  <?php
  include __DIR__ . '/generateproductsection.php';
  generateProductSection($ssiDir, $ssiSubCards ? 'All ' . strtolower($ssiGridTitle) : $ssiGridTitle, '', null);

  include __DIR__ . '/download-section.php';
  include __DIR__ . '/contactus.php';
  ?>
</main>

<?php include __DIR__ . '/footer.php'; ?>

<a href="#" class="back-to-top" aria-label="Back to top"><i class="icofont-simple-up"></i></a>

<script src="assets/vendor/jquery/jquery.min.js"></script>
<script src="assets/vendor/bootstrap/js/bootstrap.bundle.min.js"></script>
<script src="assets/vendor/jquery.easing/jquery.easing.min.js"></script>
<script src="assets/vendor/php-email-form/validate.js"></script>
<script src="assets/vendor/jquery-sticky/jquery.sticky.js"></script>
<script src="assets/vendor/venobox/venobox.min.js"></script>
<script src="assets/vendor/isotope-layout/isotope.pkgd.min.js"></script>
<script src="assets/vendor/owl.carousel/owl.carousel.min.js"></script>
<script src="assets/vendor/aos/aos.js"></script>
<script src="assets/js/main.js"></script>
<script src="assets/js/ssi.js?v=2"></script>
</body>
</html>
