<?php
require_once __DIR__ . '/ssi-lib.php';

/**
 * Prints the grid of styles for a category page: one card per style with its
 * code, in code order, with filter buttons for each sub-range.
 * $directoryLocation is kept for compatibility with products.php and not used.
 */
function generateProductSection($rootDirectory, $sectionTitle, $sectionDescription, $directoryLocation = null) {
    $root   = rtrim($rootDirectory, '/');
    $styles = ssi_styles_under($root);

    // Sub-range of each style = first folder under the root (for the filter buttons).
    $groups = [];
    foreach ($styles as &$s) {
        $rel  = ltrim(substr(str_replace('\\', '/', $s['dir']), strlen($root)), '/');
        $part = explode('/', $rel);
        $s['group'] = count($part) > 1 ? $part[0] : '';
        if ($s['group'] !== '') { $groups[$s['group']] = true; }
    }
    unset($s);
    $groups = array_keys($groups);
    natcasesort($groups);
    $slug = fn($g) => 'filter-' . strtolower(preg_replace('/[^a-z0-9]+/i', '-', $g));

    echo '<section id="portfolio" class="portfolio ssi-grid">';
    echo '<div class="container">';
    echo '<div class="section-title" data-aos="fade-up"><h2>' . ssi_h($sectionTitle) . '</h2>';
    echo '<p>' . ssi_h(count($styles) . ' ' . (count($styles) === 1 ? 'style' : 'styles') . '. Click a style for photos and to enquire.') . '</p></div>';

    if (!$styles) {
        echo '<p class="text-center">New styles for this range are being photographed. <a href="#contact">Ask us</a> for the current collection.</p>';
        echo '</div></section>';
        return;
    }

    if (count($groups) > 1) {
        echo '<div class="row" data-aos="fade-up"><div class="col-lg-12 d-flex justify-content-center"><ul id="portfolio-flters">';
        echo '<li data-filter="*" class="filter-active">All</li>';
        foreach ($groups as $g) {
            echo '<li data-filter=".' . ssi_h($slug($g)) . '">' . ssi_h(preg_replace('/ Leathers?$/i', '', str_replace('Non-Milled', '(non-milled)', $g))) . '</li>';
        }
        echo '</ul></div></div>';
    }

    echo '<div class="row portfolio-container">';
    foreach ($styles as $s) {
        $label = ssi_style_label($s['code']);
        $cls   = $s['group'] !== '' ? ' ' . $slug($s['group']) : '';
        echo '<div class="col-lg-2 col-md-3 col-6 portfolio-item' . ssi_h($cls) . '">';
        echo '<a class="ssi-style-card" href="' . ssi_h(ssi_style_url($s)) . '">';
        echo '<div class="ssi-style-img"><img src="' . ssi_h(ssi_style_card_img($s)) . '" loading="lazy" alt="' . ssi_h($sectionTitle . ', style ' . $label) . '"></div>';
        echo '<div class="ssi-style-code">' . ssi_h($label) . '</div>';
        echo '</a></div>' . PHP_EOL;
    }
    echo '</div></div></section>';
}
