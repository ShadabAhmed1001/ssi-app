-- Hidelogic platform core (piece 1, 10-Dec-2026). Every factory's rows carry factory_id; the API scopes every query by it.
CREATE TABLE IF NOT EXISTS plans (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(60) NOT NULL UNIQUE,
  max_users INT NOT NULL DEFAULT 10,
  sections TEXT NOT NULL,                 -- JSON list of section keys this plan allows
  active TINYINT NOT NULL DEFAULT 1
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS factories (
  id INT AUTO_INCREMENT PRIMARY KEY,
  slug VARCHAR(40) NOT NULL UNIQUE,       -- short name used in links (e.g. ssi)
  name VARCHAR(120) NOT NULL,
  plan_id INT NOT NULL,
  active TINYINT NOT NULL DEFAULT 1,      -- switched off: nobody of this factory can sign in
  off_reason VARCHAR(200) NULL,
  created_at DATETIME NOT NULL,
  FOREIGN KEY (plan_id) REFERENCES plans(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  factory_id INT NOT NULL,
  email VARCHAR(190) NOT NULL,
  name VARCHAR(120) NOT NULL DEFAULT '',
  provider VARCHAR(20) NOT NULL DEFAULT '',   -- google | microsoft | dev: how they last signed in
  ms_sub VARCHAR(120) NULL,                   -- Microsoft tenant:object id, fixed at the first sign-in
  g_sub VARCHAR(120) NULL,                    -- Google 'sub', fixed at the first sign-in
  dev_sub VARCHAR(190) NULL,                  -- tests only
  email_ok TINYINT NOT NULL DEFAULT 1,        -- 0: the provider did not vouch for this email (shown to the owner before approving)
  status VARCHAR(12) NOT NULL DEFAULT 'pending', -- pending | active | blocked
  is_owner TINYINT NOT NULL DEFAULT 0,        -- the factory's owner: everything, always
  is_super TINYINT NOT NULL DEFAULT 0,        -- the seller (platform admin): factories and plans
  role VARCHAR(30) NOT NULL DEFAULT '',       -- the template the ticks started from
  perms TEXT NULL,                            -- JSON, see lib/perms.php
  created_at DATETIME NOT NULL,
  approved_by INT NULL, approved_at DATETIME NULL, last_seen DATETIME NULL,
  UNIQUE KEY fe (factory_id, email),
  FOREIGN KEY (factory_id) REFERENCES factories(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS sessions (
  id CHAR(64) PRIMARY KEY,                    -- sha256 of the cookie
  user_id INT NOT NULL,
  created_at DATETIME NOT NULL, last_seen DATETIME NOT NULL, expires_at DATETIME NOT NULL,
  device VARCHAR(160) NOT NULL DEFAULT '', ip VARCHAR(45) NOT NULL DEFAULT '',
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS settings (
  factory_id INT NOT NULL,                    -- 0 = the platform's own settings (brand)
  k VARCHAR(60) NOT NULL,
  v TEXT NOT NULL,                            -- JSON value
  updated_at DATETIME NOT NULL, updated_by INT NULL,
  PRIMARY KEY (factory_id, k)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS login_fails (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, k VARCHAR(200) NOT NULL, at DATETIME NOT NULL, KEY k (k, at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS audit (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  factory_id INT NOT NULL DEFAULT 0, user_id INT NULL, at DATETIME NOT NULL, ip VARCHAR(45) NOT NULL DEFAULT '',
  action VARCHAR(40) NOT NULL, detail VARCHAR(500) NOT NULL DEFAULT '', KEY fa (factory_id, at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- piece 4 (11-Dec-2026): the hub. Each factory's documents (entries, invoices, audits, …) as the app keeps them,
-- with a revision number per factory so a phone fetches only what changed since it last asked.
CREATE TABLE IF NOT EXISTS docs (
  factory_id INT NOT NULL,
  col VARCHAR(20) NOT NULL,                   -- entries, invoices, invset, quotes, payments, audits, people, runs
  id VARCHAR(80) NOT NULL,                    -- made on the phone, so a resend never makes a duplicate
  data MEDIUMTEXT NULL,                       -- JSON; NULL once deleted (kept so other phones learn of the delete)
  made_by INT NULL,                           -- who first sent it (for "only their own entries")
  changed_by INT NULL,
  rev BIGINT NOT NULL,
  changed_at DATETIME NOT NULL,
  PRIMARY KEY (factory_id, col, id),
  KEY fr (factory_id, rev)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS doc_revs (
  factory_id INT PRIMARY KEY, rev BIGINT NOT NULL DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- the base data (the app's SQLite copy that entries are replayed on); the file itself sits outside the web folders
CREATE TABLE IF NOT EXISTS bases (
  id INT AUTO_INCREMENT PRIMARY KEY,
  factory_id INT NOT NULL,
  name VARCHAR(80) NOT NULL,
  bytes INT NOT NULL,
  sha256 CHAR(64) NOT NULL,
  made_at DATETIME NOT NULL, made_by INT NULL,
  is_current TINYINT NOT NULL DEFAULT 1,
  KEY fc (factory_id, is_current)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- piece 5 (12-Dec-2026): change history. Every version of every record the server keeps, so a changed or deleted record can be
-- brought back by the owner. data NULL = the record was deleted at that point.
CREATE TABLE IF NOT EXISTS doc_hist (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  factory_id INT NOT NULL,
  col VARCHAR(20) NOT NULL,
  doc_id VARCHAR(80) NOT NULL,
  data MEDIUMTEXT NULL,
  kind VARCHAR(10) NOT NULL,                  -- add | edit | delete | restore | lost (a phone's change that lost to a newer one) | before (the copy from before history was kept)
  rev BIGINT NOT NULL DEFAULT 0,
  by_user INT NULL,
  at DATETIME NOT NULL,
  KEY fd (factory_id, col, doc_id, id),
  KEY fa (factory_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- step 5 (12-Dec-2026): each factory's own backup place (the owner's Google Drive or OneDrive), and what the nightly backup did
CREATE TABLE IF NOT EXISTS backup_targets (
  factory_id INT PRIMARY KEY,
  provider VARCHAR(10) NOT NULL,              -- google | onedrive
  account VARCHAR(190) NOT NULL DEFAULT '',   -- the account's email, shown in settings
  token TEXT NOT NULL,                        -- the refresh token, sealed with the server's backup key (lib/backup.php)
  folder VARCHAR(200) NOT NULL DEFAULT '',    -- Google: the Hidelogic folder's id; OneDrive: the app's own folder
  keep_n INT NOT NULL DEFAULT 7,
  connected_by INT NULL, connected_at DATETIME NOT NULL,
  last_try DATETIME NULL, last_ok DATETIME NULL, last_error VARCHAR(300) NULL, last_file VARCHAR(120) NULL, last_bytes INT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS backup_states (
  state CHAR(32) PRIMARY KEY,
  factory_id INT NOT NULL,
  user_id INT NOT NULL,
  provider VARCHAR(10) NOT NULL,
  exp DATETIME NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
