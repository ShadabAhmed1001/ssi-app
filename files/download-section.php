<?php
// Check if this file is being included, if not, deny access
if (!defined('INCLUDED')) {
    http_response_code(403); // Set HTTP response code to 403 (Forbidden)
    exit('Access denied');
}
// Catalogue PDF, cover image, title. A card shows only if its PDF is on the server.
$ssiCatalogues = [
    ['SSILeatherSheet.pdf', 'assets/img/Tan-Crunch.jpg',       'Finished leather'],
    ['SSIBagsMen.pdf',      'assets/img/downloads/bags.jpg',    'Leather bags'],
    ['SSIWalletsMen.pdf',   'assets/img/downloads/wallets.jpg', 'Leather wallets'],
    ['SSIBeltsMen.pdf',     'assets/img/downloads/belts.jpg',   'Leather belts'],
    ['SSIJacketsMen.pdf',   'assets/img/downloads/jackets.jpg', 'Leather jackets'],
    ['SSISafety.pdf',       'assets/img/downloads/safety.jpg',  'Safety gloves'],
];
?>
<!-- ======= Download Section ======= -->
    <section id="download" class="ssi-downloads">
      <div class="container">

        <div class="section-title" data-aos="fade-up">
          <h2>Catalogues</h2>
          <p>Download our catalogues as PDF to share with your team. Ask us for styles not shown.</p>
        </div>

        <div class="row justify-content-center">
          <?php foreach ($ssiCatalogues as [$pdf, $img, $title]):
              $file = __DIR__ . '/assets/catalogue/' . $pdf;
              if (!is_file($file)) { continue; }
              $mb = max(1, round(filesize($file) / 1048576)); ?>
          <div class="col-lg-2 col-md-4 col-6">
            <a class="ssi-dl" href="assets/catalogue/<?= htmlspecialchars(rawurlencode($pdf), ENT_QUOTES) ?>" target="_blank" rel="noopener" data-aos="zoom-in">
              <div class="ssi-dl-img"><img src="<?= htmlspecialchars($img, ENT_QUOTES) ?>" alt="" loading="lazy"></div>
              <div class="ssi-dl-body">
                <h3><?= htmlspecialchars($title, ENT_QUOTES) ?></h3>
                <span><i class="icofont-download" aria-hidden="true"></i> PDF, <?= (int)$mb ?> MB</span>
              </div>
            </a>
          </div>
          <?php endforeach; ?>
        </div>

      </div>
    </section><!-- End download Section -->
