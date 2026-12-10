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
