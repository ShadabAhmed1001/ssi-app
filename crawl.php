<?php
// Read-only site check, CLI only: fetches staging pages over HTTP and reports problems.
if (PHP_SAPI !== 'cli') { http_response_code(403); exit; }
@set_time_limit(0);
$lock = fopen(__DIR__ . '/crawl.lock', 'c');
if (!flock($lock, LOCK_EX | LOCK_NB)) { exit; }
ob_start();
$base = $argv[2] ?? 'https://staging.s-s-international.com/';
$ctx = stream_context_create(['http' => ['timeout' => 30, 'ignore_errors' => true, 'follow_location' => 0, 'header' => "User-Agent: ssi-site-check\r\n"],
                              'ssl' => ['verify_peer' => false, 'verify_peer_name' => false]]);
function get($url, $ctx) {
    $body = @file_get_contents($url, false, $ctx);
    $code = 0; $loc = '';
    foreach ($http_response_header ?? [] as $h) {
        if (preg_match('#^HTTP/\S+ (\d+)#', $h, $m)) { $code = (int)$m[1]; }
        if (stripos($h, 'Location:') === 0) { $loc = trim(substr($h, 9)); }
    }
    return [$code, $loc, (string)$body];
}
$abs = function ($href) use ($base) { $href = html_entity_decode($href, ENT_QUOTES); return preg_match('#^https?://#', $href) ? $href : $base . ltrim($href, './'); };
$seen = []; $queue = [$base]; $pages = 0; $problems = []; $imgs = []; $styles = 0; $mode = $argv[1] ?? 'all';
while ($queue && $pages < 700) {
    $url = array_shift($queue);
    if (isset($seen[$url])) continue; $seen[$url] = true;
    [$code, $loc, $body] = get($url, $ctx); $pages++;
    $h1 = preg_match('#<h1[^>]*>(.*?)</h1>#s', $body, $m) ? trim(strip_tags($m[1])) : '';
    if ($code >= 300 && $code < 400) { $problems[] = "REDIRECT $code $url -> $loc"; if ($loc && strpos($loc, parse_url($base, PHP_URL_HOST)) !== false && !isset($seen[$loc])) $queue[] = $loc; continue; }
    if ($code !== 200) { $problems[] = "HTTP $code $url"; continue; }
    if (preg_match('#(Warning|Notice|Fatal error|Deprecated|Parse error)</b>:|\b(Warning|Notice|Deprecated): .* in /home/#', $body, $m)) { $problems[] = "PHP {$m[0]} on $url"; }
    if (strpos($url, 'displayImage.php') !== false) { $styles++; if (stripos($h1, 'products') !== false) $problems[] = "STYLE PAGE NOT SHOWN ($h1) $url"; }
    if (!$h1) $problems[] = "NO H1 $url";
    preg_match_all('#href="([^"]+)"#', $body, $mm);
    foreach ($mm[1] as $href) {
        if (preg_match('#^(mailto:|tel:|https://wa\.me|\#|javascript:)#', $href)) continue;
        $u = $abs($href);
        if (strpos($u, $base) !== 0) continue;
        $u = preg_replace('/#.*$/', '', $u);
        if (preg_match('#\.(pdf|jpe?g|png|css|js)$#i', (string)parse_url($u, PHP_URL_PATH))) { $imgs[$u] = $url; continue; }
        if ($mode === 'quick' && strpos($u, 'displayImage.php') !== false && $styles > 40) continue;
        if (!isset($seen[$u])) $queue[] = $u;
    }
    preg_match_all('#<img[^>]+src="([^"]+)"#', $body, $mm);
    foreach ($mm[1] as $s) { $u = $abs($s); if (strpos($u, $base) === 0) $imgs[$u] = $url; }
}
// Check images and files (HEAD-like: fetch first bytes).
$bad = 0; $checked = 0; $ctxH = stream_context_create(['http' => ['method' => 'HEAD', 'timeout' => 60, 'ignore_errors' => true, 'follow_location' => 1], 'ssl' => ['verify_peer' => false, 'verify_peer_name' => false]]);
foreach ($imgs as $u => $from) {
    if ($checked >= 1500) break; $checked++;
    @file_get_contents($u, false, $ctxH); $code = 0;
    foreach ($http_response_header ?? [] as $h) if (preg_match('#^HTTP/\S+ (\d+)#', $h, $m)) $code = (int)$m[1];
    if ($code !== 200) { $bad++; if ($bad <= 40) $problems[] = "ASSET $code $u (on $from)"; }
}
[$sc, , $sx] = get($base . 'sitemap.xml', $ctx);
preg_match_all('#<loc>([^<]+)</loc>#', $sx, $lm);
$smBad = 0; $smLeather = 0;
foreach ($lm[1] as $loc) {
    $u = str_replace('https://s-s-international.com/', $base, html_entity_decode($loc));
    if (strpos($u, 'Leather') !== false) $smLeather++;
    if (strpos($u, 'displayImage.php') === false) continue;
    [$c2, $l2, $b2] = get($u, $ctx);
    $h = preg_match('#<h1[^>]*>(.*?)</h1>#s', $b2, $m2) ? trim(strip_tags($m2[1])) : '';
    if ($c2 !== 200 || stripos($h, 'Products') !== false) { $smBad++; if ($smBad <= 10) $problems[] = "SITEMAP URL BAD $c2 $l2 $u"; }
}
echo "Sitemap: HTTP $sc, " . count($lm[1]) . " URLs ($smLeather leather), bad style URLs: $smBad\n";
echo "Pages fetched: $pages, style pages: $styles, assets checked: $checked, bad assets: $bad\n";
foreach (array_unique($problems) as $p) echo $p . "\n";
echo "DONE " . date('c') . "\n";
file_put_contents(__DIR__ . '/crawl-result.txt', ob_get_clean());
