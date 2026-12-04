/* S S International: small site-wide behaviours. Needs jQuery. */
(function ($) {
  "use strict";

  $(function () {
    var $form = $('#contact form.ssi-quote');

    // Remember which page the request came from.
    $form.find('input[name="page"]').val(document.title + ' - ' + location.href);

    // Floating WhatsApp: mention the page the visitor is looking at.
    var h1 = $.trim($('main h1').first().text());
    if (h1) {
      $('.ssi-wa-float').attr('href', 'https://wa.me/919883464856?text=' +
        encodeURIComponent('Hello S S International, I am looking at "' + h1 + '" on your website.'));
    }

    // "Request a quote" links: pre-select the product and fill the style code.
    $(document).on('click', '.ssi-quote-link', function () {
      var product = $(this).data('product'), style = $(this).data('style');
      if (style) { $form.find('input[name="style"]').val(style); }
      if (product) {
        var $sel = $form.find('select[name="product"]');
        var match = $sel.find('option').filter(function () {
          return $(this).text().toLowerCase() === String(product).toLowerCase();
        });
        if (!match.length) {
          match = $sel.find('option').filter(function () {
            var t = $(this).text().toLowerCase(), p = String(product).toLowerCase();
            return p.indexOf(t.replace(/\s*\(.*\)$/, '').replace(/^men's |^women's /, '')) !== -1;
          });
        }
        if (match.length) { $sel.val(match.first().text()); }
      }
    });

    // After a request is sent, the form script clears every field, hidden ones too,
    // and the reCAPTCHA answer can be used only once: put both back for a second request.
    var keep = {};
    $form.find('input[type="hidden"]').each(function () { keep[this.name] = this.value; });
    $(document).ajaxComplete(function (e, xhr, settings) {
      if (!settings || settings.url !== $form.attr('action')) { return; }
      $.each(keep, function (name, val) {
        var $i = $form.find('input[type="hidden"][name="' + name + '"]');
        if (!$i.val()) { $i.val(val); }
      });
      if (window.grecaptcha && typeof window.grecaptcha.reset === 'function') {
        try { window.grecaptcha.reset(); } catch (err) {}
      }
    });

    // Menu: highlight Products on product and style pages.
    if (/\/(products|displayImage)\.php$/.test(location.pathname)) {
      $('.nav-menu > ul > li, .mobile-nav > ul > li').removeClass('active');
      $('.nav-menu a[href^="products.php?category=products"], .mobile-nav a[href^="products.php?category=products"]').first().parent('li').addClass('active');
    }

    // Map: load Google Maps only when asked.
    $('.ssi-map button').on('click', function () {
      var $m = $(this).closest('.ssi-map');
      $('<iframe>', { src: $m.data('src'), title: 'Map to S S International, Kolkata Leather Complex', loading: 'lazy', allowfullscreen: '' }).appendTo($m);
      $(this).remove();
    });

    // Phones: tapping a menu group opens it; add a link to the group's own page.
    setTimeout(function () {
      $('.mobile-nav .drop-down').each(function () {
        var $a = $(this).children('a'), href = $a.attr('href');
        if (href && href !== '#' && !$(this).children('ul').children('.ssi-all').length) {
          $(this).children('ul').prepend($('<li class="ssi-all"><a></a></li>').find('a').attr('href', href).text('All ' + $.trim($a.text()).toLowerCase()).end());
        }
      });
    }, 0);
  });
})(jQuery);
