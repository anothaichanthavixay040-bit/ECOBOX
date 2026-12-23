-- ECOBOX schema. `npm run db:reset` drops and recreates these tables, then seeds.
-- Material streams are fixed (handover §3), so an ENUM replaces a `materials` table.
SET FOREIGN_KEY_CHECKS = 0;
DROP TABLE IF EXISTS pickups, email_verifications, account_sessions, accounts, push_subscriptions, box_inspections, transfers, partners, machine_readings, collection_details, collections, users, machines, admins;
SET FOREIGN_KEY_CHECKS = 1;

-- Staff phones/browsers that turned on alerts (Web Push). An opaque push-service URL and its keys, nothing personal.
CREATE TABLE push_subscriptions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  endpoint VARCHAR(500) NOT NULL UNIQUE,
  p256dh VARCHAR(200) NOT NULL,
  auth VARCHAR(100) NOT NULL,
  created_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE admins (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  email VARCHAR(255) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL, -- scrypt$salt$hash
  created_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE machines (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  code VARCHAR(255) NOT NULL UNIQUE,
  location VARCHAR(255) NOT NULL,
  latitude DECIMAL(9, 6) NULL,
  longitude DECIMAL(9, 6) NULL,
  api_token_hash CHAR(64) NOT NULL UNIQUE, -- sha256 of the device token; plain token never stored
  last_seen_at TIMESTAMP NULL,
  closed_compartments SET('aluminium_can', 'plastic_bottle') NOT NULL DEFAULT '', -- staff closed it (broken, cleaning)
  alerts VARCHAR(100) NOT NULL DEFAULT '', -- what staff were already told (alerts.ts)
  created_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

-- Points cards (handover phase 3). No name, phone or email: the random code IS the card.
-- Whoever holds the code (QR) can see that card's history, so it must stay unguessable.
CREATE TABLE users (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  code CHAR(22) NOT NULL UNIQUE, -- 16 random bytes, base64url
  created_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE accounts (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  email VARCHAR(254) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  role ENUM('user', 'collector') NOT NULL,
  email_verified_at TIMESTAMP NULL,
  collector_approved_at TIMESTAMP NULL,
  user_id BIGINT UNSIGNED NOT NULL UNIQUE,
  created_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users (id)
);

CREATE TABLE account_sessions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  account_id BIGINT UNSIGNED NOT NULL,
  token_hash CHAR(64) NOT NULL UNIQUE,
  expires_at TIMESTAMP NOT NULL,
  created_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (account_id) REFERENCES accounts (id) ON DELETE CASCADE
);

CREATE TABLE email_verifications (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  account_id BIGINT UNSIGNED NOT NULL,
  token_hash CHAR(64) NOT NULL UNIQUE,
  expires_at TIMESTAMP NOT NULL,
  created_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (account_id) REFERENCES accounts (id) ON DELETE CASCADE
);

CREATE TABLE collections (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  machine_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NULL, -- null = guest (no card scanned)
  points INT UNSIGNED NOT NULL DEFAULT 0, -- fixed when earned, so a later rule change doesn't rewrite history
  event_id CHAR(36) NOT NULL,   -- device-generated uuid; makes retries after network loss idempotent
  collected_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (machine_id, event_id),
  INDEX (collected_at),
  FOREIGN KEY (machine_id) REFERENCES machines (id),
  FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE SET NULL
);

CREATE TABLE collection_details (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  collection_id BIGINT UNSIGNED NOT NULL,
  material ENUM('aluminium_can', 'plastic_bottle') NOT NULL,
  weight_kg DECIMAL(8, 3) NOT NULL,
  FOREIGN KEY (collection_id) REFERENCES collections (id) ON DELETE CASCADE
);

-- Raw sensor telemetry, kept apart from collection records (handover §9).
CREATE TABLE machine_readings (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  machine_id BIGINT UNSIGNED NOT NULL,
  compartment ENUM('aluminium_can', 'plastic_bottle') NOT NULL,
  weight_kg DECIMAL(8, 3) NOT NULL,
  fill_level TINYINT UNSIGNED NOT NULL, -- 0-100 %
  -- Deposits that did not happen since the previous reading (handover §13 collection reliability).
  failed_full SMALLINT UNSIGNED NOT NULL DEFAULT 0,    -- refused: slot >= 95 % full
  failed_closed SMALLINT UNSIGNED NOT NULL DEFAULT 0,  -- refused: staff closed the slot
  failed_nothing SMALLINT UNSIGNED NOT NULL DEFAULT 0, -- button pressed, no weight arrived in time
  failed_lost SMALLINT UNSIGNED NOT NULL DEFAULT 0,    -- weighed but the offline queue was full
  recorded_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX (machine_id, compartment, id),
  FOREIGN KEY (machine_id) REFERENCES machines (id)
);

CREATE TABLE partners (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  contact VARCHAR(255) NULL,
  acceptance_notes TEXT NULL,
  created_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP
);

-- "Transferred" is not "recycled" until the partner confirms a weight.
CREATE TABLE transfers (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  machine_id BIGINT UNSIGNED NOT NULL,
  partner_id BIGINT UNSIGNED NOT NULL,
  material ENUM('aluminium_can', 'plastic_bottle') NOT NULL,
  weight_kg DECIMAL(8, 3) NOT NULL,
  status ENUM('pending', 'confirmed') NOT NULL DEFAULT 'pending',
  confirmed_kg DECIMAL(8, 3) NULL,
  transferred_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  confirmed_at TIMESTAMP NULL,
  FOREIGN KEY (machine_id) REFERENCES machines (id),
  FOREIGN KEY (partner_id) REFERENCES partners (id)
);

CREATE TABLE box_inspections (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  machine_id BIGINT UNSIGNED NOT NULL,
  boxes_inspected INT UNSIGNED NOT NULL,
  boxes_reused INT UNSIGNED NOT NULL,
  inspected_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (boxes_reused <= boxes_inspected),
  FOREIGN KEY (machine_id) REFERENCES machines (id)
);

CREATE TABLE pickups (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  machine_id BIGINT UNSIGNED NOT NULL,
  collector_account_id BIGINT UNSIGNED NOT NULL,
  collected_kg DECIMAL(8, 3) NULL,
  collected_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (machine_id) REFERENCES machines (id),
  FOREIGN KEY (collector_account_id) REFERENCES accounts (id)
);
