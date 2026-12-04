<?php
// Check if this file is being included, if not, deny access
if (!defined('INCLUDED')) {
    http_response_code(403); // Set HTTP response code to 403 (Forbidden)
    exit('Access denied');
}
$ssiProducts = ['Finished leather (chrome tanned)', 'Finished leather (vegetable tanned)', "Men's bags", 'Wallets', 'Belts', 'Jackets', "Women's bags", 'Clutches', 'Safety gloves', 'Something else'];
?>
<!-- ======= Contact Section ======= -->
<section id="contact" class="contact section-bg">
  <div class="container">
    <div class="section-title">
      <h2>Request a quote</h2>
      <p>Tell us what you need and we will reply within 24 working hours with price, minimum order and lead time.</p>
    </div>

    <div class="row">
      <!-- Form -->
      <div class="col-lg-7 mb-4 mb-lg-0">
        <form action="omega.php" method="post" class="php-email-form ssi-quote" novalidate>
          <div class="form-row">
            <div class="form-group col-md-6">
              <label for="q-name">Your name</label>
              <input type="text" class="form-control" name="name" id="q-name" autocomplete="name" data-rule="minlen:2" data-msg="Please enter your name" />
              <div class="validate"></div>
            </div>
            <div class="form-group col-md-6">
              <label for="q-company">Company <span class="ssi-opt">(optional)</span></label>
              <input type="text" class="form-control" name="company" id="q-company" autocomplete="organization" />
            </div>
          </div>
          <div class="form-row">
            <div class="form-group col-md-6">
              <label for="q-email">Email</label>
              <input type="email" class="form-control" name="email" id="q-email" autocomplete="email" data-rule="email" data-msg="Please enter a valid email" />
              <div class="validate"></div>
            </div>
            <div class="form-group col-md-6">
              <label for="q-phone">Phone or WhatsApp <span class="ssi-opt">(optional)</span></label>
              <input type="tel" class="form-control" name="phone" id="q-phone" autocomplete="tel" />
            </div>
          </div>
          <div class="form-row">
            <div class="form-group col-md-6">
              <label for="q-country">Country</label>
              <input type="text" class="form-control" name="country" id="q-country" autocomplete="country-name" data-rule="minlen:2" data-msg="Please enter your country" />
              <div class="validate"></div>
            </div>
            <div class="form-group col-md-6">
              <label for="q-product">Product</label>
              <select class="form-control" name="product" id="q-product">
                <?php foreach ($ssiProducts as $p): ?>
                  <option><?= htmlspecialchars($p, ENT_QUOTES) ?></option>
                <?php endforeach; ?>
              </select>
            </div>
          </div>
          <div class="form-row">
            <div class="form-group col-md-6">
              <label for="q-style">Style code <span class="ssi-opt">(if you have one)</span></label>
              <input type="text" class="form-control" name="style" id="q-style" />
            </div>
            <div class="form-group col-md-6">
              <label for="q-qty">Approximate quantity <span class="ssi-opt">(optional)</span></label>
              <input type="text" class="form-control" name="quantity" id="q-qty" placeholder="e.g. 500 pieces or 10,000 sq ft" />
            </div>
          </div>
          <div class="form-group">
            <label for="q-message">Your requirement</label>
            <textarea class="form-control" name="message" id="q-message" rows="4" data-rule="required" data-msg="Please tell us a little about what you need" placeholder="Leather, colour, size, branding, target price, timeline..."></textarea>
            <div class="validate"></div>
          </div>
          <input type="hidden" name="subject" value="Quote request">
          <input type="hidden" name="page" value="">

          <!-- reCAPTCHA widget -->
          <div class="g-recaptcha" data-sitekey="6LeTV78UAAAAABWM1i8WRaVz6Kj9flGkP2FiHLVY"></div>

          <div class="mb-3">
            <div class="loading">Sending</div>
            <div class="error-message"></div>
            <div class="sent-message">Thank you. Your request has reached our sales team and we will reply within 24 working hours.</div>
          </div>
          <button type="submit" class="ssi-submit">Send request</button>
          <p class="ssi-privacy">We use your details only to reply to this request.</p>
        </form>
      </div>

      <!-- Contact details and map -->
      <div class="col-lg-5 ssi-contact-side">
        <div class="info">
          <div class="address">
            <i class="icofont-google-map" aria-hidden="true"></i>
            <h4>Factory</h4>
            <p>Zone 2, Plot 180<br>Kolkata Leather Complex<br>West Bengal 743502, India</p>
          </div>
          <div class="email">
            <i class="icofont-envelope" aria-hidden="true"></i>
            <h4>Email</h4>
            <p><a href="mailto:sales@s-s-international.com">sales@s-s-international.com</a></p>
          </div>
          <div class="phone">
            <i class="icofont-phone" aria-hidden="true"></i>
            <h4>Call</h4>
            <p><a href="tel:+919883464856">+91 98834 64856</a></p>
          </div>
          <div class="phone ssi-wa">
            <i class="icofont-whatsapp" aria-hidden="true"></i>
            <h4>WhatsApp</h4>
            <p><a href="https://wa.me/919883464856" target="_blank" rel="noopener">Chat with our sales team</a></p>
          </div>
        </div>
        <div class="ssi-map" data-src="https://www.google.com/maps/embed?pb=!1m18!1m12!1m3!1d3685.1039373737535!2d88.38582161449843!3d22.53777893992868!2m3!1f0!2f0!3f0!3m2!1i1024!2i768!4f13.1!3m3!1m2!1s0x3a0276bdc9119f6b%3A0x4099e8dd93695d44!2sS%20S%20INTERNATIONAL!5e0!3m2!1sen!2sin!4v1595514498086!5m2!1sen!2sin">
          <button type="button"><i class="icofont-google-map" aria-hidden="true"></i> Show map</button>
        </div>
      </div>
    </div>
  </div>
</section><!-- End contact us section -->
