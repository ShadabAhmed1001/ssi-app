<?php
// Check if this file is being included, if not, deny access
if (!defined('INCLUDED')) {
    http_response_code(403); // Set HTTP response code to 403 (Forbidden)
    exit('Access denied');
}
?>
 <!-- ======= Footer ======= -->
  <footer id="footer" class="ssi-footer">
    <div class="ssi-footer-top">
      <div class="container">
        <div class="row">
          <div class="col-lg-4 col-md-12 mb-3">
            <img src="assets/img/logo.png" alt="S S International" class="ssi-footer-logo">
            <p>Manufacturer and exporter of finished leather and leather goods from the Kolkata Leather Complex, India. OEM and private label for brands and importers.</p>
          </div>
          <div class="col-lg-2 col-md-4 col-6">
            <h4>Leather</h4>
            <ul>
              <li><a href="products.php?category=leather-chrome-tanned">Chrome tanned</a></li>
              <li><a href="products.php?category=leather-vegetable-tanned">Vegetable tanned</a></li>
              <li><a href="products.php?category=leather">All leather</a></li>
            </ul>
          </div>
          <div class="col-lg-2 col-md-4 col-6">
            <h4>Leather goods</h4>
            <ul>
              <li><a href="products.php?category=clothing-accessories-men-bags">Bags</a></li>
              <li><a href="products.php?category=clothing-accessories-men-wallets">Wallets</a></li>
              <li><a href="products.php?category=clothing-accessories-men-belts">Belts</a></li>
              <li><a href="products.php?category=clothing-accessories-men-jackets">Jackets</a></li>
              <li><a href="products.php?category=clothing-accessories-women">For women</a></li>
            </ul>
          </div>
          <div class="col-lg-4 col-md-4">
            <h4>Contact</h4>
            <ul>
              <li>Zone 2, Plot 180, Kolkata Leather Complex, West Bengal 743502, India</li>
              <li><a href="mailto:sales@s-s-international.com">sales@s-s-international.com</a></li>
              <li><a href="tel:+919883464856">+91 98834 64856</a> (phone and WhatsApp)</li>
              <li><a href="./#download">Download catalogues</a></li>
            </ul>
          </div>
        </div>
      </div>
    </div>
    <div class="ssi-footer-bottom">
      <div class="container">
        &copy; <?= date('Y') ?> S S International, Kolkata. All rights reserved.
      </div>
    </div>
  </footer><!-- End Footer -->

  <a class="ssi-wa-float" href="https://wa.me/919883464856?text=<?= rawurlencode('Hello S S International, I found you on your website.') ?>" target="_blank" rel="noopener" aria-label="Chat on WhatsApp">
    <i class="icofont-whatsapp" aria-hidden="true"></i><span>WhatsApp</span>
  </a>
