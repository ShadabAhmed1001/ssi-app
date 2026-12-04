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
