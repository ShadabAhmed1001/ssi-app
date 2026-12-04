<?php
/*
 * Shared helpers for the product pages, home page and sitemap.
 * Product photos live in assets/img/portfolio/hig-res/<group>/<range>/<STYLE CODE>/.
 */
if (defined('SSI_LIB')) { return; }
define('SSI_LIB', true);

const SSI_IMG_ROOT = 'assets/img/portfolio/hig-res';
const SSI_WHATSAPP = '919883464856';

function ssi_h($v): string { return htmlspecialchars((string)$v, ENT_QUOTES, 'UTF-8'); }

/** URL-encode each part of a relative path. */
function ssi_enc_path(string $rel): string {
    return implode('/', array_map('rawurlencode', explode('/', str_replace('\\', '/', $rel))));
}

/** Relative web path (assets/img/...) for an absolute or ./-relative file path. */
function ssi_rel_path(string $path): string {
    $path = str_replace('\\', '/', $path);
    $root = str_replace('\\', '/', __DIR__) . '/';
    if (strpos($path, $root) === 0) { $path = substr($path, strlen($root)); }
    $path = preg_replace('#/+#', '/', $path);
    return preg_replace('#^\./#', '', $path);
}

/** True when the server can make smaller copies of photos (img.php). */
function ssi_can_resize(): bool {
    static $ok = null;
    if ($ok === null) { $ok = function_exists('imagecreatefromjpeg') && is_file(__DIR__ . '/img.php'); }
    return $ok;
}

/** URL of a photo at a given width, through img.php when possible. */
function ssi_img_url(string $path, int $w): string {
    $rel = ssi_rel_path($path);
    if (!ssi_can_resize()) { return ssi_enc_path($rel); }
    return 'img.php?w=' . $w . '&src=' . rawurlencode($rel);
}

/** All photo files in a folder, natural order. */
function ssi_photos_in(string $dir, bool $thumbs = false): array {
    $out = [];
    foreach (glob($dir . '/*') ?: [] as $f) {
        if (!is_file($f) || !preg_match('/\.(jpe?g|png|gif|webp)$/i', $f)) { continue; }
        $isTn = stripos(basename($f), 'tn_') === 0;
        if ($isTn === $thumbs) { $out[] = $f; }
    }
    natcasesort($out);
    return array_values($out);
}

/**
 * Leather folders are shared between the chrome and vegetable tanned trees.
 * Style codes say which tannage a style is: SLC... = chrome, SLV... = vegetable.
 * Named ranges without a code (Goat Napa, Rambler...) are shown under both.
 * Returns 'chrome', 'vegetable' or null.
 */
function ssi_code_tannage(string $code): ?string {
    if (stripos($code, 'SLC') === 0) { return 'chrome'; }
    if (stripos($code, 'SLV') === 0) { return 'vegetable'; }
    return null;
}
function ssi_folder_tannage(string $path): ?string {
    if (stripos($path, '/Chrome Tanned/') !== false) { return 'chrome'; }
    if (stripos($path, '/Vegetable Tanned/') !== false) { return 'vegetable'; }
    return null;
}
/** Should this style folder be listed where it is? */
function ssi_style_belongs(string $styleDir): bool {
    $folderT = ssi_folder_tannage(str_replace('\\', '/', $styleDir) . '/');
    $codeT   = ssi_code_tannage(basename($styleDir));
    return $folderT === null || $codeT === null || $folderT === $codeT;
}

/** Readable name for a style folder: codes stay as they are, named ranges get title case. */
function ssi_style_label(string $code): string {
    return preg_match('/\d/', $code) ? $code : ucwords(strtolower($code));
}

/**
 * Every style under a folder (any depth up to 5): [code, dir, cover photo, thumbnail].
 * A style is a folder that holds photos. Sorted by code.
 */
function ssi_styles_under(string $root, int $maxDepth = 5): array {
    $styles = [];
    $walk = function (string $dir, int $depth) use (&$walk, &$styles, $maxDepth) {
        foreach (glob(rtrim($dir, '/') . '/*', GLOB_ONLYDIR) ?: [] as $sub) {
            $photos = ssi_photos_in($sub);
            $thumbs = ssi_photos_in($sub, true);
            if ($photos || $thumbs) {
                if (ssi_style_belongs($sub)) {
                    $cover = $photos[0] ?? $thumbs[0];
                    $styles[] = [
                        'code'  => basename($sub),
                        'dir'   => $sub,
                        'cover' => $cover,
                        'thumb' => $thumbs[0] ?? $cover,
                    ];
                }
            } elseif ($depth < $maxDepth) {
                $walk($sub, $depth + 1);
            }
        }
    };
    $walk($root, 0);
    // The same style can sit in two folders (shared leather trees): list it once.
    $seen = [];
    $styles = array_values(array_filter($styles, function ($s) use (&$seen) {
        $k = strtoupper($s['code']);
        if (isset($seen[$k])) { return false; }
        return $seen[$k] = true;
    }));
    usort($styles, fn($a, $b) => strnatcasecmp($a['code'], $b['code']));
    return $styles;
}

/** Link to the style page for a style found by ssi_styles_under(). */
function ssi_style_url(array $style): string {
    return 'displayImage.php?image=' . rawurlencode(ssi_rel_path($style['thumb']));
}

/** Card image for a style: a 400px copy of the first photo, or the small thumbnail. */
function ssi_style_card_img(array $style): string {
    return ssi_can_resize() ? ssi_img_url($style['cover'], 400) : ssi_enc_path(ssi_rel_path($style['thumb']));
}

/** WhatsApp link with a pre-filled message. */
function ssi_whatsapp_url(string $text): string {
    return 'https://wa.me/' . SSI_WHATSAPP . '?text=' . rawurlencode($text);
}

/**
 * Makes (once) a JPEG copy of a photo at width $w in _img-cache/ and returns its path,
 * or null when it cannot (no GD, photo already small, not enough memory).
 */
function ssi_resized(string $real, int $w): ?string {
    if (!function_exists('imagecreatefromjpeg') || !function_exists('getimagesize')) { return null; }
    $cacheDir = __DIR__ . '/_img-cache';
    $cached   = $cacheDir . '/' . sha1($real . '|' . filemtime($real) . '|' . $w) . '.jpg';
    if (is_file($cached)) { return $cached; }
    $info = @getimagesize($real);
    if (!$info || $info[0] <= $w) { return null; }
    [$ow, $oh] = $info;
    @ini_set('memory_limit', '512M');
    $img = $info[2] === IMAGETYPE_PNG ? @imagecreatefrompng($real) : ($info[2] === IMAGETYPE_JPEG ? @imagecreatefromjpeg($real) : false);
    if (!$img) { return null; }
    if ($info[2] === IMAGETYPE_JPEG && function_exists('exif_read_data')) {
        $o = (@exif_read_data($real))['Orientation'] ?? 1;
        if ($o == 3) { $img = imagerotate($img, 180, 0); }
        if ($o == 6) { $img = imagerotate($img, -90, 0); }
        if ($o == 8) { $img = imagerotate($img, 90, 0); }
        $ow = imagesx($img); $oh = imagesy($img);
        if ($ow <= $w) { imagedestroy($img); return null; }
    }
    $nh  = max(1, (int)round($oh * $w / $ow));
    $out = imagecreatetruecolor($w, $nh);
    imagefill($out, 0, 0, imagecolorallocate($out, 255, 255, 255));
    imagecopyresampled($out, $img, 0, 0, 0, 0, $w, $nh, $ow, $oh);
    imagedestroy($img);
    if (!is_dir($cacheDir)) { @mkdir($cacheDir, 0755); @file_put_contents($cacheDir . '/.htaccess', "Require all denied\n"); }
    imageinterlace($out, true);
    $tmp = $cached . '.' . getmypid() . '.tmp';
    $ok  = @imagejpeg($out, $tmp, 82) && @rename($tmp, $cached);
    imagedestroy($out);
    if (!$ok) { @unlink($tmp); return null; }
    return $cached;
}

/**
 * Checks a photo path from a URL and returns its full path, or null.
 * Accepts only paths under $prefix with no "." or ".." parts. Unlike realpath(),
 * this keeps working when a photo folder on the server is a symbolic link.
 */
function ssi_safe_file(string $raw, string $prefix = SSI_IMG_ROOT): ?string {
    if ($raw === '' || strpos($raw, "\0") !== false) { return null; }
    $p = preg_replace('#/+#', '/', str_replace('\\', '/', $raw));
    $p = preg_replace('#^(\./|/)+#', '', $p);
    foreach (explode('/', $p) as $seg) {
        if ($seg === '' || $seg === '.' || $seg === '..') { return null; }
    }
    if (strpos($p, rtrim($prefix, '/') . '/') !== 0) { return null; }
    $full = __DIR__ . '/' . $p;
    return is_file($full) ? $full : null;
}
