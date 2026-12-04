# S S International website: design and visitor-experience update (staging)

This branch is not part of the billing app. It holds a website update that Hostinger's
Git deploy pulls into `public_html/staging/_ui-deploy/`; `install.php` is then run once
from a cron job and copies `files/` into the staging site.

- Checks every replaced file against the version the update was built from; writes nothing if any changed.
- Backs up replaced files to `_ui-backup-20261204/`; `restore.php` undoes the update.
- Patches `omega.php` in place for the new quote form fields.
- Serves `/sitemap.xml` from `sitemap.php` (leather styles included).
