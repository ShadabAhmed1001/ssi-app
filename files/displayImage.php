<?php
/*
 * Product detail page. Shows one style: photo gallery, details, enquiry
 * buttons and other styles from the same range.
 * Only images inside assets/img/portfolio/hig-res are accepted.
 */
require_once __DIR__ . '/ssi-lib.php';
$ssiBase = __DIR__ . '/assets/img/portfolio/hig-res';
$ssiRaw  = isset($_GET['image']) ? (string)$_GET['image'] : '';
$ssiReal = ssi_safe_file($ssiRaw) ?? false;
if ($ssiReal === false) {
    header('Location: products.php?category=products', true, 302);
    exit;
}

function ssi_rel(string $abs, string $base): string {
    return ltrim(str_replace(DIRECTORY_SEPARATOR, '/', substr($abs, strlen($base))), '/');
}
function ssi_url(string $abs, string $base): string {
    $rel = 'assets/img/portfolio/hig-res/' . ssi_rel($abs, $base);
    return implode('/', array_map('rawurlencode', explode('/', $rel)));
}
function ssi_images(string $dir, string $pattern): array {
    $out = [];
    foreach (['jpg', 'jpeg', 'png', 'gif', 'JPG', 'JPEG', 'PNG'] as $ext) {
        $out = array_merge($out, glob($dir . '/' . $pattern . '.' . $ext) ?: []);
    }
    $out = array_values(array_unique($out));
    natcasesort($out);
    return array_values($out);
}
$h = static fn($v) => htmlspecialchars((string)$v, ENT_QUOTES, 'UTF-8');

$ssiProductDir  = dirname($ssiReal);
if (!ssi_style_belongs($ssiProductDir)) {
    $ssiSwap = strtr(str_replace('\\', '/', $ssiProductDir), ['/Chrome Tanned/' => '/Vegetable Tanned/', '/Vegetable Tanned/' => '/Chrome Tanned/']);
    $ssiSwapTn = is_dir($ssiSwap) ? (ssi_photos_in($ssiSwap, true)[0] ?? ssi_photos_in($ssiSwap)[0] ?? null) : null;
    if ($ssiSwapTn) {
        header('Location: displayImage.php?image=' . rawurlencode(ssi_rel_path($ssiSwapTn)), true, 301);
        exit;
    }
}
$ssiCategoryDir = dirname($ssiProductDir);
$ssiStyle       = basename($ssiProductDir);
$ssiCatKey      = ssi_rel($ssiCategoryDir, $ssiBase);

// Range name, product-list link, parent group and catalogue PDF for each photo folder.
$ssiRanges = [
    'Clothing-Accessories/Men/Wallets'   => ["Men's wallets",   'clothing-accessories-men-wallets',   ['Men', 'clothing-accessories-men'],   'SSIWalletsMen.pdf'],
    'Clothing-Accessories/Men/Belts'     => ["Men's belts",     'clothing-accessories-men-belts',     ['Men', 'clothing-accessories-men'],   'SSIBeltsMen.pdf'],
    'Clothing-Accessories/Men/Bags'      => ["Men's bags",      'clothing-accessories-men-bags',      ['Men', 'clothing-accessories-men'],   'SSIBagsMen.pdf'],
    'Clothing-Accessories/Men/Jackets'   => ["Men's jackets",   'clothing-accessories-men-jackets',   ['Men', 'clothing-accessories-men'],   'SSIJacketsMen.pdf'],
    'Clothing-Accessories/Women/Bags'     => ["Women's bags",     'clothing-accessories-women-bags',     ['Women', 'clothing-accessories-women'], null],
    'Clothing-Accessories/Women/Clutches' => ["Women's clutches", 'clothing-accessories-women-clutches', ['Women', 'clothing-accessories-women'], null],
    'Clothing-Accessories/Women/Jackets'  => ["Women's jackets",  'clothing-accessories-women-jackets',  ['Women', 'clothing-accessories-women'], null],
    'Leather/Chrome Tanned/Flat Non-Milled Leathers'    => ['Flat (non-milled) leather', 'leather-chrome-tanned-flat-leather',        ['Chrome tanned', 'leather-chrome-tanned'],         'SSILeatherSheet.pdf'],
    'Leather/Chrome Tanned/Milled Leathers'             => ['Milled leather',            'leather-chrome-tanned-milled-leather',      ['Chrome tanned', 'leather-chrome-tanned'],         'SSILeatherSheet.pdf'],
    'Leather/Chrome Tanned/Printed Leathers'            => ['Printed leather',           'leather-chrome-tanned-printed-leather',     ['Chrome tanned', 'leather-chrome-tanned'],         'SSILeatherSheet.pdf'],
    'Leather/Vegetable Tanned/Flat Non-Milled Leathers' => ['Flat (non-milled) leather', 'leather-vegetable-tanned-flat-leather',     ['Vegetable tanned', 'leather-vegetable-tanned'],   'SSILeatherSheet.pdf'],
    'Leather/Vegetable Tanned/Milled Leathers'          => ['Milled leather',            'leather-vegetable-tanned-milled-leather',   ['Vegetable tanned', 'leather-vegetable-tanned'],   'SSILeatherSheet.pdf'],
    'Leather/Vegetable Tanned/Printed Leathers'         => ['Printed leather',           'leather-vegetable-tanned-printed-leather',  ['Vegetable tanned', 'leather-vegetable-tanned'],   'SSILeatherSheet.pdf'],
];
$ssiIsLeather = strpos($ssiCatKey, 'Leather/') === 0;
[$ssiRangeName, $ssiRangeSlug, $ssiGroup, $ssiPdf] = $ssiRanges[$ssiCatKey]
    ?? [basename($ssiCategoryDir), 'products', [$ssiIsLeather ? 'Leather' : 'Products', $ssiIsLeather ? 'leather' : 'products'], null];
if ($ssiPdf !== null && !is_file(__DIR__ . '/assets/catalogue/' . $ssiPdf)) { $ssiPdf = null; }
$ssiTypeWord = $ssiIsLeather ? ($ssiGroup[0] . ' leather') : $ssiRangeName;

// Photos of this style (full size, not thumbnails).
$ssiPhotos = array_values(array_filter(ssi_images($ssiProductDir, '*'), fn($f) => stripos(basename($f), 'tn_') !== 0));
if (!$ssiPhotos) { $ssiPhotos = [$ssiReal]; }

// Other styles in the same range: one thumbnail each, up to 12.
$ssiMore = [];
foreach (ssi_styles_under($ssiCategoryDir, 0) as $ssiSt) {
    if (basename($ssiSt['dir']) === $ssiStyle) { continue; }
    $ssiMore[] = $ssiSt;
}
shuffle($ssiMore);
$ssiMore = array_slice($ssiMore, 0, 12);

$ssiStyleName = preg_match('/\d/', $ssiStyle) ? 'Style ' . $ssiStyle : ssi_style_label($ssiStyle);
$ssiTitle   = $ssiStyleName . ' - ' . $ssiRangeName;
$ssiSubject = 'Enquiry: style ' . $ssiStyle . ' (' . $ssiRangeName . ')';
$ssiWa      = 'https://wa.me/919883464856?text=' . rawurlencode('Hello S S International, I am interested in style ' . $ssiStyle . ' (' . $ssiRangeName . ').');
$ssiDesc    = $ssiIsLeather
    ? 'Finished leather from our tannery in the Kolkata Leather Complex. Colour, finish and thickness can be developed to your requirement.'
    : 'Made at our factory in the Kolkata Leather Complex. Leather, colour, lining and branding can be adapted to your requirement.';

define('INCLUDED', true);
?>
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta content="width=device-width, initial-scale=1.0" name="viewport">
  <title><?= $h($ssiTitle) ?> | S S International Kolkata</title>
  <meta name="description" content="<?= $h('Style ' . $ssiStyle . ' from the ' . strtolower($ssiRangeName) . ' range by S S International, Kolkata. ' . $ssiDesc) ?>">
  <meta property="og:title" content="<?= $h($ssiTitle) ?> | S S International">
  <meta property="og:image" content="https://s-s-international.com/<?= $h(ssi_url($ssiPhotos[0], $ssiBase)) ?>">
  <?php include __DIR__ . '/seo-style-head.php'; ?>
  <?php include __DIR__ . '/head.php'; ?>
  <style>
    .ssi-product { padding: 30px 0 60px; }
    .ssi-crumbs { font-size: 13px; color: #959595; margin-bottom: 25px; }
    .ssi-crumbs a { color: #555; }
    .ssi-crumbs a:hover { color: #9a5b2e; }
    .ssi-crumbs span { margin: 0 6px; color: #ccc; }

    .ssi-stage { position: relative; background: #fff; border: 1px solid #eee; border-radius: 4px; overflow: hidden; }
    .ssi-stage a.venobox { display: flex; align-items: center; justify-content: center; aspect-ratio: 4 / 3; cursor: zoom-in; }
    .ssi-stage a.venobox[hidden] { display: none; }
    .ssi-stage img { max-width: 100%; max-height: 100%; object-fit: contain; }
    .ssi-arrow { position: absolute; top: 50%; transform: translateY(-50%); width: 40px; height: 40px; border-radius: 50%;
      border: 0; background: rgba(255,255,255,.9); box-shadow: 0 2px 8px rgba(0,0,0,.15); color: #151515; font-size: 22px;
      line-height: 40px; text-align: center; padding: 0; z-index: 2; }
    .ssi-arrow:hover { background: #9a5b2e; color: #fff; }
    .ssi-arrow.prev { left: 12px; } .ssi-arrow.next { right: 12px; }
    .ssi-count { position: absolute; right: 12px; bottom: 10px; background: rgba(21,21,21,.6); color: #fff; font-size: 12px;
      padding: 2px 8px; border-radius: 10px; z-index: 2; }
    .ssi-zoomhint { position: absolute; left: 12px; bottom: 10px; font-size: 12px; color: #959595; z-index: 2; }
    .ssi-thumbs { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 12px; }
    .ssi-thumbs button { width: 76px; height: 76px; padding: 3px; border: 2px solid #eee; border-radius: 4px; background: #fff; }
    .ssi-thumbs button img { width: 100%; height: 100%; object-fit: cover; }
    .ssi-thumbs button.active, .ssi-thumbs button:hover { border-color: #9a5b2e; }

    .ssi-info { padding-left: 15px; }
    .ssi-eyebrow { font-family: "Montserrat", sans-serif; font-size: 13px; font-weight: 600; letter-spacing: 1px;
      text-transform: uppercase; color: #9a5b2e; margin-bottom: 6px; }
    .ssi-info h1 { font-family: "Montserrat", sans-serif; font-size: 32px; font-weight: 700; color: #151515; margin-bottom: 15px; }
    .ssi-info p.lead-text { color: #555; font-size: 15px; line-height: 1.7; }
    .ssi-facts { list-style: none; padding: 0; margin: 20px 0 25px; border-top: 1px solid #eee; }
    .ssi-facts li { display: flex; justify-content: space-between; padding: 10px 0; border-bottom: 1px solid #eee; font-size: 14px; }
    .ssi-facts li strong { font-family: "Montserrat", sans-serif; font-weight: 600; color: #151515; }
    .ssi-facts li span { color: #555; text-align: right; }
    .ssi-btn { display: block; width: 100%; text-align: center; font-family: "Montserrat", sans-serif; font-size: 14px; font-weight: 600;
      letter-spacing: .5px; text-transform: uppercase; padding: 13px 20px; border-radius: 3px; margin-bottom: 10px; transition: .3s; }
    .ssi-btn-primary { background: #9a5b2e; color: #fff; border: 2px solid #9a5b2e; }
    .ssi-btn-primary:hover { background: #7d4824; border-color: #7d4824; color: #fff; }
    .ssi-btn-outline { background: #fff; color: #151515; border: 2px solid #ddd; }
    .ssi-btn-outline:hover { border-color: #9a5b2e; color: #9a5b2e; }
    .ssi-btn i { margin-right: 6px; font-size: 16px; vertical-align: -2px; }
    .ssi-links { margin-top: 15px; font-size: 14px; }
    .ssi-links a { color: #555; display: inline-block; margin-right: 18px; }
    .ssi-links a:hover { color: #9a5b2e; }

    .ssi-more { padding: 50px 0 60px; }
    .ssi-more .section-title { padding-bottom: 25px; }
    .ssi-card { display: block; background: #fff; border: 1px solid #eee; border-radius: 4px; margin-bottom: 24px; transition: .3s; color: #151515; }
    .ssi-card:hover { border-color: #9a5b2e; box-shadow: 0 6px 18px rgba(0,0,0,.07); color: #151515; }
    .ssi-card .ssi-card-img { aspect-ratio: 1 / 1; display: flex; align-items: center; justify-content: center; padding: 10px; }
    .ssi-card img { max-width: 100%; max-height: 100%; object-fit: contain; }
    .ssi-card .ssi-card-code { border-top: 1px solid #eee; padding: 8px 10px; font-family: "Montserrat", sans-serif; font-size: 13px; font-weight: 600; text-align: center; }

    @media (max-width: 991px) {
      .ssi-info { padding-left: 0; margin-top: 30px; }
      .ssi-info h1 { font-size: 26px; }
    }
    @media (max-width: 575px) {
      .ssi-thumbs button { width: 60px; height: 60px; }
      .ssi-product { padding-top: 15px; }
    }
  </style>
</head>
<body>
<a class="skip-link" href="#main">Skip to content</a>
<?php include __DIR__ . '/MenuHeader.php'; ?>

<main id="main">
  <section class="ssi-product">
    <div class="container">

      <nav class="ssi-crumbs" aria-label="Breadcrumb">
        <a href="./">Home</a><span>/</span>
        <a href="products.php?category=products">Products</a><span>/</span>
        <a href="products.php?category=<?= $h($ssiGroup[1]) ?>"><?= $h($ssiGroup[0]) ?></a><span>/</span>
        <a href="products.php?category=<?= $h($ssiRangeSlug) ?>"><?= $h($ssiRangeName) ?></a><span>/</span>
        <?= $h($ssiStyle) ?>
      </nav>

      <div class="row">
        <!-- Gallery -->
        <div class="col-lg-7">
          <div class="ssi-stage">
            <?php foreach ($ssiPhotos as $i => $p): $u = $h(ssi_url($p, $ssiBase)); ?>
              <a href="<?= $u ?>" class="venobox" data-gall="style-photos" data-index="<?= $i ?>"<?= $i ? ' hidden' : '' ?>>
                <img src="<?= $h(ssi_img_url($p, 1400)) ?>" alt="<?= $h($ssiRangeName . ' style ' . $ssiStyle . ', photo ' . ($i + 1)) ?>"<?= $i ? ' loading="lazy"' : ' fetchpriority="high"' ?>>
              </a>
            <?php endforeach; ?>
            <?php if (count($ssiPhotos) > 1): ?>
              <button type="button" class="ssi-arrow prev" aria-label="Previous photo"><i class="icofont-rounded-left"></i></button>
              <button type="button" class="ssi-arrow next" aria-label="Next photo"><i class="icofont-rounded-right"></i></button>
              <span class="ssi-count"><span class="ssi-current">1</span> / <?= count($ssiPhotos) ?></span>
            <?php endif; ?>
            <span class="ssi-zoomhint"><i class="icofont-search-1"></i> Click to enlarge</span>
          </div>
          <?php if (count($ssiPhotos) > 1): ?>
            <div class="ssi-thumbs">
              <?php foreach ($ssiPhotos as $i => $p): ?>
                <button type="button" data-index="<?= $i ?>" class="<?= $i ? '' : 'active' ?>" aria-label="Show photo <?= $i + 1 ?>">
                  <img src="<?= $h(ssi_img_url($p, 160)) ?>" alt="" loading="lazy">
                </button>
              <?php endforeach; ?>
            </div>
          <?php endif; ?>
        </div>

        <!-- Details -->
        <div class="col-lg-5">
          <div class="ssi-info">
            <div class="ssi-eyebrow"><?= $h($ssiGroup[0]) ?> &middot; <?= $h($ssiRangeName) ?></div>
            <h1><?= $h($ssiStyleName) ?></h1>
            <p class="lead-text"><?= $h($ssiDesc) ?></p>

            <ul class="ssi-facts">
              <li><strong>Style code</strong><span><?= $h($ssiStyle) ?></span></li>
              <?php if (!$ssiIsLeather): ?><li><strong>Range</strong><span><?= $h($ssiTypeWord) ?></span></li><?php endif; ?>
              <li><strong>Made in</strong><span>Kolkata, India</span></li>
              <?php if ($ssiIsLeather): ?>
              <li><strong>Tannage</strong><span><?= $h($ssiGroup[0]) ?></span></li>
              <li><strong>Article</strong><span><?= $h($ssiRangeName) ?></span></li>
              <li><strong>Colours and finish</strong><span>Developed to your sample or colour card</span></li>
              <?php else: ?>
              <li><strong>Customisation</strong><span>Leather, colour, lining, hardware and logo</span></li>
              <li><strong>Private label</strong><span>Your brand on product and packaging</span></li>
              <?php endif; ?>
              <li><strong>Samples</strong><span>Available before bulk order</span></li>
              <li><strong>Price &amp; minimum order</strong><span>On request, usually within 24 working hours</span></li>
            </ul>

            <a href="#contact" class="ssi-btn ssi-btn-primary ssi-enquire ssi-quote-link" data-style="<?= $h($ssiStyle) ?>" data-product="<?= $h($ssiIsLeather ? 'Finished leather (' . strtolower($ssiGroup[0]) . ')' : $ssiRangeName) ?>"><i class="icofont-envelope"></i> Request a quote for this style</a>
            <a href="<?= $h($ssiWa) ?>" class="ssi-btn ssi-btn-outline" target="_blank" rel="noopener"><i class="icofont-whatsapp"></i> Ask on WhatsApp</a>
            <?php if ($ssiPdf): ?>
              <a href="assets/catalogue/<?= $h(rawurlencode($ssiPdf)) ?>" class="ssi-btn ssi-btn-outline" target="_blank" rel="noopener"><i class="icofont-download"></i> Download catalogue (PDF)</a>
            <?php endif; ?>

            <div class="ssi-links">
              <a href="products.php?category=<?= $h($ssiRangeSlug) ?>"><i class="icofont-rounded-left"></i> All <?= $h(strtolower($ssiRangeName)) ?></a>
              <a href="mailto:sales@s-s-international.com?subject=<?= $h(rawurlencode($ssiSubject)) ?>"><i class="icofont-envelope"></i> sales@s-s-international.com</a>
            </div>
          </div>
        </div>
      </div>
    </div>
  </section>

  <?php if ($ssiMore): ?>
  <section class="ssi-more section-bg">
    <div class="container">
      <div class="section-title">
        <h2>More <?= $h(strtolower($ssiRangeName)) ?></h2>
        <p><a href="products.php?category=<?= $h($ssiRangeSlug) ?>">View the full range <i class="icofont-rounded-right"></i></a></p>
      </div>
      <div class="row">
        <?php foreach ($ssiMore as $st): $code = ssi_style_label($st['code']); ?>
          <div class="col-6 col-md-4 col-lg-2">
            <a class="ssi-card" href="<?= $h(ssi_style_url($st)) ?>">
              <div class="ssi-card-img"><img src="<?= $h(ssi_style_card_img($st)) ?>" alt="<?= $h($ssiRangeName . ' style ' . $code) ?>" loading="lazy"></div>
              <div class="ssi-card-code"><?= $h($code) ?></div>
            </a>
          </div>
        <?php endforeach; ?>
      </div>
    </div>
  </section>
  <?php endif; ?>

  <?php include __DIR__ . '/contactus.php'; ?>
</main>

<?php include __DIR__ . '/footer.php'; ?>

<a href="#" class="back-to-top"><i class="icofont-simple-up"></i></a>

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
<script>
$(function () {
  // Gallery: arrows, thumbnails and keyboard switch the main photo.
  var $slides = $('.ssi-stage a.venobox'), $thumbs = $('.ssi-thumbs button'), current = 0;
  function show(i) {
    current = (i + $slides.length) % $slides.length;
    $slides.attr('hidden', true).eq(current).removeAttr('hidden');
    $thumbs.removeClass('active').eq(current).addClass('active');
    $('.ssi-current').text(current + 1);
  }
  $('.ssi-arrow.prev').on('click', function () { show(current - 1); });
  $('.ssi-arrow.next').on('click', function () { show(current + 1); });
  $thumbs.on('click', function () { show(+$(this).data('index')); });
  $(document).on('keydown', function (e) {
    if ($('.vbox-overlay').length || $(e.target).is('input, textarea, select')) { return; }
    if (e.key === 'ArrowLeft') { show(current - 1); }
    if (e.key === 'ArrowRight') { show(current + 1); }
  });

  // Enquiry button: fill in the subject and jump to the contact form.
  $('.ssi-enquire').on('click', function (e) {
    e.preventDefault();
    var $f = $('#contact form');
    $f.find('input[name="subject"]').val(<?= json_encode($ssiSubject, JSON_HEX_TAG | JSON_HEX_APOS | JSON_HEX_QUOT | JSON_HEX_AMP) ?>);
    $('html, body').animate({ scrollTop: $('#contact').offset().top - ($('#header').outerHeight() || 0) }, 600, function () {
      $f.find('input[name="name"]').trigger('focus');
    });
  });
});
</script>
</body>
</html>