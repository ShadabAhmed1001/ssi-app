# Hidelogic platform (server)
Multi-factory server for the Hidelogic leather-factory app. PHP 8 + MySQL (Hostinger shared hosting).
- lib/core.php: config, database (tables made on first run from lib/schema.sql), requests, sessions, sign-in limits, audit.
- lib/perms.php: sections, actions, money, Tally rights, role templates; can()/sees_money()/can_tally().
- lib/settings.php: every factory setting with type and default (nothing factory-specific in code); platform brand settings.
- public/api/index.php: me, setup, approval queue, per-person access, settings, seller tools.
- tests/api_test.py: end-to-end tests (php -S on 127.0.0.1:8801, local MariaDB database hl).
Piece 1 of the server move (see the project doc claude/server-move-plan-10dec.md). Piece 2: real Google/Microsoft sign-in.
- Sign-in: Microsoft (signin_ms) and Google (signin_g, 12-Dec-2026) id_tokens checked in lib/idtoken.php; config google.client_id is the
  Google OAuth Web client (project Hidelogic); tests/ms_test.py, tests/g_test.py, tests/g_page_test.js.
