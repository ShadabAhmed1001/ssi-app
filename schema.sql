-- SSI attendance: database schema (MySQL 8 / MariaDB 10.6+). All money in paise-free rupees as DECIMAL(12,2).
SET NAMES utf8mb4;

CREATE TABLE IF NOT EXISTS users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  username VARCHAR(40) NOT NULL UNIQUE,
  display_name VARCHAR(80) NOT NULL,
  role ENUM('owner','supervisor') NOT NULL,
  pass_hash VARCHAR(255) NOT NULL,
  totp_secret VARCHAR(64) NULL,              -- base32; owner must have one
  recovery_hashes TEXT NULL,                 -- JSON list of password_hash()es of one-time recovery codes
  totp_last BIGINT NOT NULL DEFAULT 0,       -- last 30-second step used (a code can't be used twice)
  active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  pass_changed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS sessions (
  id CHAR(64) PRIMARY KEY,                   -- sha256 of the cookie token (the token itself is never stored)
  user_id INT NOT NULL,
  created_at DATETIME NOT NULL,
  last_seen DATETIME NOT NULL,
  expires_at DATETIME NOT NULL,
  device VARCHAR(160) NOT NULL DEFAULT '',
  ip VARCHAR(45) NOT NULL DEFAULT '',
  INDEX (user_id), FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS login_fails (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  k VARCHAR(100) NOT NULL,                   -- 'u:<username>' or 'ip:<address>'
  at DATETIME NOT NULL,
  INDEX (k, at)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS settings (
  k VARCHAR(40) PRIMARY KEY,
  v VARCHAR(255) NOT NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS holidays (
  d DATE PRIMARY KEY,
  name VARCHAR(80) NOT NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS workers (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(80) NOT NULL,
  phone VARCHAR(20) NOT NULL DEFAULT '',
  dept VARCHAR(40) NOT NULL DEFAULT '',
  pay_type ENUM('monthly','weekly','piece') NOT NULL,
  monthly_salary DECIMAL(12,2) NOT NULL DEFAULT 0,
  day_wage DECIMAL(12,2) NOT NULL DEFAULT 0,
  duty_start TIME NULL,                      -- NULL = the factory default from settings
  duty_end TIME NULL,
  joined_on DATE NULL,
  left_on DATE NULL,
  active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS jobs (               -- piece-rate jobs (e.g. setting, trimming)
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(60) NOT NULL UNIQUE,
  active TINYINT(1) NOT NULL DEFAULT 1
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS piece_rates (       -- rate per piece for a worker and job
  worker_id INT NOT NULL, job_id INT NOT NULL, rate DECIMAL(10,3) NOT NULL,
  PRIMARY KEY (worker_id, job_id),
  FOREIGN KEY (worker_id) REFERENCES workers(id) ON DELETE CASCADE,
  FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS marks (              -- one row per worker per day
  worker_id INT NOT NULL,
  d DATE NOT NULL,
  status ENUM('P','A','L') NOT NULL,          -- present, absent, leave (both A and L are unpaid days)
  in_time TIME NULL,
  out_time TIME NULL,
  note VARCHAR(200) NOT NULL DEFAULT '',
  marked_by INT NOT NULL,
  marked_at DATETIME NOT NULL,
  PRIMARY KEY (worker_id, d),
  INDEX (d),
  FOREIGN KEY (worker_id) REFERENCES workers(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS pieces (
  id INT AUTO_INCREMENT PRIMARY KEY,
  worker_id INT NOT NULL, d DATE NOT NULL, job_id INT NOT NULL,
  qty DECIMAL(10,2) NOT NULL,
  marked_by INT NOT NULL, marked_at DATETIME NOT NULL,
  INDEX (worker_id, d),
  FOREIGN KEY (worker_id) REFERENCES workers(id) ON DELETE CASCADE,
  FOREIGN KEY (job_id) REFERENCES jobs(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS advances (
  id INT AUTO_INCREMENT PRIMARY KEY,
  worker_id INT NOT NULL, d DATE NOT NULL,
  amount DECIMAL(12,2) NOT NULL,
  instalment DECIMAL(12,2) NOT NULL DEFAULT 0, -- 0 = take it all back from the next pay
  note VARCHAR(200) NOT NULL DEFAULT '',
  created_by INT NOT NULL, created_at DATETIME NOT NULL,
  INDEX (worker_id),
  FOREIGN KEY (worker_id) REFERENCES workers(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS payments (           -- one per worker per pay period, written by "Mark paid"
  id INT AUTO_INCREMENT PRIMARY KEY,
  worker_id INT NOT NULL,
  period_from DATE NOT NULL, period_to DATE NOT NULL,
  gross DECIMAL(12,2) NOT NULL,
  advance_cut DECIMAL(12,2) NOT NULL DEFAULT 0,
  net DECIMAL(12,2) NOT NULL,
  method ENUM('cash','bank') NOT NULL,
  paid_on DATE NOT NULL,
  detail TEXT NOT NULL,                       -- JSON of the worked-out sheet at the time
  created_by INT NOT NULL, created_at DATETIME NOT NULL,
  UNIQUE KEY (worker_id, period_from, period_to),
  FOREIGN KEY (worker_id) REFERENCES workers(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS push_subs (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  endpoint VARCHAR(600) NOT NULL,
  p256dh VARCHAR(120) NOT NULL,
  auth VARCHAR(60) NOT NULL,
  created_at DATETIME NOT NULL,
  UNIQUE KEY (endpoint(255)),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS audit (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  at DATETIME NOT NULL,
  user_id INT NULL,
  ip VARCHAR(45) NOT NULL DEFAULT '',
  action VARCHAR(40) NOT NULL,
  detail VARCHAR(500) NOT NULL DEFAULT '',
  INDEX (at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT IGNORE INTO settings (k, v) VALUES
 ('duty_start', '09:00'), ('duty_end', '19:00'), ('lunch_minutes', '0'),
 ('weekly_off', '0'),          -- 0 = Sunday (JavaScript/PHP 'w' numbering)
 ('company', 'S. S. International');
