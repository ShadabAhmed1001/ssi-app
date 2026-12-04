<?php
/*
 * Serves a smaller copy of a product photo, e.g. img.php?w=400&src=assets/img/portfolio/hig-res/...
 * Product photos are up to 4 MB each; this sends a resized JPEG (cached in _img-cache/)
 * so pages load fast. Falls back to the original photo when resizing is not possible.
 * Only images inside assets/img are accepted, and only the widths listed below.
 */
require __DIR__ . '/ssi-lib.php';
const SSI_WIDTHS = [160, 400, 800, 1400];

$src  = isset($_GET['src']) ? (string)$_GET['src'] : '';
$w    = (int)($_GET['w'] ?? 0);
$real = ssi_safe_file($src, 'assets/img');

if ($real === null || !preg_match('/\.(jpe?g|png)$/i', $real)) {
    http_response_code(404);
    exit;
}
if (!in_array($w, SSI_WIDTHS, true)) { $w = 800; }

$cached = ssi_resized($real, $w);
if ($cached === null) {
    // Send the visitor to the original photo instead.
    header('Location: ' . ssi_enc_path(ssi_rel_path($real)), true, 302);
    exit;
}
$etag = '"' . basename($cached, '.jpg') . '"';
header('Cache-Control: public, max-age=2592000');
header('ETag: ' . $etag);
if (trim($_SERVER['HTTP_IF_NONE_MATCH'] ?? '') === $etag) { http_response_code(304); exit; }
header('Content-Type: image/jpeg');
header('Content-Length: ' . filesize($cached));
readfile($cached);
