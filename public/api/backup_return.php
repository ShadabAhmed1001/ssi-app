<?php
// Google and Microsoft send the owner back to this address after "Connect Google Drive" / "Connect OneDrive" (lib/backup.php).
// The same address must be written in the Google Cloud and Microsoft Entra app settings (no ?a= in it: Microsoft does not take one).
$_GET['a'] = 'backup_return';
require __DIR__ . '/index.php';
