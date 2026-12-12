<?php
// The nightly backups (lib/backup.php): run by a cron job on the hosting, for example every hour:  php <this folder>/backup.php
// Only factories whose last good backup is older than 20 hours are backed up, so running it often does no harm.
declare(strict_types=1);
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
require __DIR__ . '/../lib/core.php';
require __DIR__ . '/../lib/perms.php';
require __DIR__ . '/../lib/settings.php';
require __DIR__ . '/../lib/idtoken.php';
require __DIR__ . '/../lib/sync.php';
require __DIR__ . '/../lib/backup.php';
date_default_timezone_set('Asia/Kolkata');
db();
foreach (bk_due() as $fid => $r) echo date('Y-m-d H:i') . ' factory ' . $fid . ': ' . ($r['ok'] ? 'ok ' . $r['file'] . ' (' . $r['records'] . ' records)' : 'FAILED ' . $r['error']) . "\n";
