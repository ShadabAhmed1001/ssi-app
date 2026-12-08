# SSI Attendance (server + app)
- public/ — the web app (document root) and public/api/index.php (the only PHP entry point)
- lib/ — core.php (config, DB, sessions, login protection, TOTP), pay.php (pay rules), push.php (Web Push)
- private/config.php — NOT in git. Keys: dev, origin, db{host,name,user,pass}, setup_code, backup_key, vapid{private_pem,public}, push_contact
- schema.sql — tables
- tests/ — pay_test.php, push_test.py, api_test.py, ui_test.js (local MariaDB + php -S with tests/router.php)
