<?php
if (!defined('INCLUDED')) { http_response_code(403); exit('Access denied'); }
require_once __DIR__ . '/ssi-lib.php';

$H = './assets/img/portfolio/hig-res/';
$ssiHomeRanges = [
    ['leather', 'Finished leather', 'Chrome and vegetable tanned: flat, milled and printed.', $H . 'Leather'],
    ['clothing-accessories-men-bags', "Men's bags", 'Briefcases, messengers, backpacks and travel bags.', $H . 'Clothing-Accessories/Men/Bags'],
    ['clothing-accessories-men-wallets', 'Wallets', 'Bifolds, card holders and small leather goods.', $H . 'Clothing-Accessories/Men/Wallets'],
    ['clothing-accessories-men-belts', 'Belts', 'Casual and formal belts, custom widths and buckles.', $H . 'Clothing-Accessories/Men/Belts'],
    ['clothing-accessories-men-jackets', 'Jackets', "Men's and women's leather jackets in many cuts.", $H . 'Clothing-Accessories/Men/Jackets'],
    ['clothing-accessories-women', "Women's bags and clutches", 'Handbags, totes, clutches and purses.', $H . 'Clothing-Accessories/Women'],
];
?>
  <!-- ======= Facts strip ======= -->
  <section class="ssi-facts-strip" aria-label="Key facts">
    <div class="container">
      <div class="row">
        <div class="col-6 col-md-3 ssi-fact"><strong>3.5M sq ft</strong><span>finished leather a year</span></div>
        <div class="col-6 col-md-3 ssi-fact"><strong>5-stage</strong><span>quality check on every lot</span></div>
        <div class="col-6 col-md-3 ssi-fact"><strong>Own factory</strong><span>Kolkata Leather Complex</span></div>
        <div class="col-6 col-md-3 ssi-fact"><strong>OEM &amp; private label</strong><span>your design, your brand</span></div>
      </div>
    </div>
  </section>

  <!-- ======= What we make ======= -->
  <section id="ranges" class="ssi-ranges">
    <div class="container">
      <div class="section-title" data-aos="fade-up">
        <h2>What we make</h2>
        <p>Every style can be made in your choice of leather, colour, lining and branding. Click a range to see the styles.</p>
      </div>
      <div class="row">
        <?php foreach ($ssiHomeRanges as [$cat, $name, $line, $dir]):
            $st = ssi_styles_under($dir);
            if (!$st) { continue; }
            $cover = $st[(int)floor(count($st) / 3)]; ?>
          <div class="col-6 col-lg-4" data-aos="fade-up">
            <a class="ssi-range-card" href="products.php?category=<?= ssi_h($cat) ?>">
              <div class="ssi-range-img"><img src="<?= ssi_h(ssi_style_card_img($cover)) ?>" alt="<?= ssi_h($name . ' by S S International') ?>" loading="lazy"></div>
              <div class="ssi-range-body">
                <h3><?= ssi_h($name) ?></h3>
                <p><?= ssi_h($line) ?></p>
                <span class="ssi-range-more"><?= count($st) ?> styles &rsaquo;</span>
              </div>
            </a>
          </div>
        <?php endforeach; ?>
      </div>
    </div>
  </section>

  <!-- ======= How an order works ======= -->
  <section id="process" class="section-bg">
    <div class="container">
      <div class="section-title" data-aos="fade-up">
        <h2>How an order works</h2>
        <p>From first message to shipment, you deal directly with the factory.</p>
      </div>
      <ol class="ssi-steps row">
        <li class="col-md-4" data-aos="fade-up"><div class="ssi-step"><span class="ssi-step-no">1</span><h3>Enquiry</h3><p>Send a style code, a photo or your tech pack, with quantity and target market. We reply within 24 working hours.</p></div></li>
        <li class="col-md-4" data-aos="fade-up"><div class="ssi-step"><span class="ssi-step-no">2</span><h3>Quote and options</h3><p>You get price, minimum order and lead time, with leather, colour and finish options.</p></div></li>
        <li class="col-md-4" data-aos="fade-up"><div class="ssi-step"><span class="ssi-step-no">3</span><h3>Sample</h3><p>We make a sample in your chosen leather and colour, with your logo if you want it.</p></div></li>
        <li class="col-md-4" data-aos="fade-up"><div class="ssi-step"><span class="ssi-step-no">4</span><h3>Approval</h3><p>You approve the sample or ask for changes. Bulk production starts only after your go-ahead.</p></div></li>
        <li class="col-md-4" data-aos="fade-up"><div class="ssi-step"><span class="ssi-step-no">5</span><h3>Production and checks</h3><p>Made in our own factory, with a 5-stage quality check from leather selection to packing.</p></div></li>
        <li class="col-md-4" data-aos="fade-up"><div class="ssi-step"><span class="ssi-step-no">6</span><h3>Shipment</h3><p>Packed to your labelling and carton requirements and shipped from Kolkata.</p></div></li>
      </ol>
    </div>
  </section>
