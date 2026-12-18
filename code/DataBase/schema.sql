-- ============================================================================
-- EcoRide schema (MySQL 8.0.46, also checked on 8.4 LTS before deployment)
--
-- Source of truth: "Schema diagram.md" (12 tables). This file adds keys, NULL
-- rules, enums, CHECK constraints and indexes (roadmap Phase 2).
-- Three STORED generated helper columns exist here only, not in the diagram:
-- booking.live_ride_passenger and wallet_transaction.commission_ride_id (owner
-- decision O4), and wallet_transaction.live_cliq_reference (O14). They back three
-- UNIQUE rules.
--
-- Every DATETIME is UTC. Money is DECIMAL. All geometry is SRID 4326 (write and
-- read it with 'axis-order=long-lat').
--
-- Rebuild:  npm run db:reset -- ecoride_test      (ecoride needs --confirm-drop)
-- reset-db.js rewrites only the DROP DATABASE / CREATE DATABASE / USE lines
-- below, so keep each of them on one line starting at column 1.
-- ============================================================================

DROP DATABASE IF EXISTS ecoride;
CREATE DATABASE ecoride CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
USE ecoride;
SET time_zone = '+00:00';

-- ---------------------------------------------------------------------------
CREATE TABLE `admin` (
  id            INT AUTO_INCREMENT NOT NULL,
  full_name     VARCHAR(100) NOT NULL,
  username      VARCHAR(50)  NOT NULL,
  password_hash CHAR(60)     NOT NULL,
  role          ENUM('super_admin','support','finance','verification') NOT NULL,
  is_active     BOOLEAN      NOT NULL DEFAULT TRUE,
  token_version INT          NOT NULL DEFAULT 0,
  PRIMARY KEY (id),
  CONSTRAINT uq_admin_username UNIQUE (username)
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------------
CREATE TABLE `user` (
  id             INT AUTO_INCREMENT NOT NULL,
  full_name      VARCHAR(100) NULL,
  phone          VARCHAR(20)  NULL,
  password_hash  CHAR(60)     NOT NULL,
  photo_path     VARCHAR(255) NULL,
  status         ENUM('inactive','active','suspended','banned','deleted') NOT NULL DEFAULT 'inactive',
  last_mode      ENUM('passenger','driver') NOT NULL DEFAULT 'passenger',
  wallet_balance DECIMAL(10,2) NOT NULL DEFAULT 0,   -- may be negative (debt)
  held_balance   DECIMAL(10,2) NOT NULL DEFAULT 0,
  failed_logins  TINYINT UNSIGNED NOT NULL DEFAULT 0,
  token_version  INT          NOT NULL DEFAULT 0,
  device_token   VARCHAR(255) NULL,
  created_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  CONSTRAINT uq_user_phone UNIQUE (phone),
  CONSTRAINT chk_user_held CHECK (held_balance >= 0),
  CONSTRAINT chk_user_identity CHECK (status = 'deleted' OR (full_name IS NOT NULL AND phone IS NOT NULL)),
  CONSTRAINT chk_user_deleted CHECK (status <> 'deleted' OR (full_name IS NULL AND phone IS NULL AND photo_path IS NULL)),
  CONSTRAINT chk_user_phone CHECK (phone IS NULL OR REGEXP_LIKE(phone, '^\\+9627[789][0-9]{7}$'))
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------------
-- No foreign key on purpose: OTP codes are used before a user exists.
CREATE TABLE otp_code (
  id         INT AUTO_INCREMENT NOT NULL,
  phone      VARCHAR(20) NOT NULL,
  purpose    ENUM('register','password_reset','phone_change','account_deletion','login_unlock') NOT NULL,
  code_hash  CHAR(60)    NOT NULL,
  attempts   TINYINT UNSIGNED NOT NULL DEFAULT 0,
  expires_at DATETIME    NOT NULL,
  created_at DATETIME    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  INDEX idx_otp_phone (phone, created_at),
  CONSTRAINT chk_otp_attempts CHECK (attempts <= 5),
  CONSTRAINT chk_otp_expiry CHECK (expires_at >= created_at)
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------------
CREATE TABLE driver_profile (
  user_id             INT NOT NULL,
  driver_status       ENUM('pending','approved','rejected','suspended') NOT NULL DEFAULT 'pending',
  plate_number        VARCHAR(15) NOT NULL,
  vehicle_model       VARCHAR(60) NOT NULL,
  vehicle_color       VARCHAR(30) NOT NULL,
  vehicle_type        ENUM('electric','hybrid') NOT NULL,
  seat_capacity       TINYINT UNSIGNED NOT NULL,
  reverification_date DATE NULL,
  pending_vehicle     JSON NULL,
  PRIMARY KEY (user_id),
  CONSTRAINT fk_driver_user FOREIGN KEY (user_id) REFERENCES `user` (id),
  CONSTRAINT uq_driver_plate UNIQUE (plate_number),
  CONSTRAINT chk_driver_seats CHECK (seat_capacity >= 2),
  CONSTRAINT chk_driver_reverification CHECK (driver_status <> 'approved' OR reverification_date IS NOT NULL),
  CONSTRAINT chk_driver_pending_vehicle CHECK (pending_vehicle IS NULL OR JSON_SCHEMA_VALID('{"type":"object","required":["plate_number","vehicle_model","vehicle_color","vehicle_type","seat_capacity"],"properties":{"plate_number":{"type":"string","maxLength":15},"vehicle_model":{"type":"string","maxLength":60},"vehicle_color":{"type":"string","maxLength":30},"vehicle_type":{"enum":["electric","hybrid"]},"seat_capacity":{"type":"integer","minimum":2}},"additionalProperties":false}', pending_vehicle))
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------------
CREATE TABLE driver_document (
  id            INT AUTO_INCREMENT NOT NULL,
  driver_id     INT NOT NULL,
  type          ENUM('driving_licence','vehicle_licence','insurance') NOT NULL,
  file_path     VARCHAR(255) NOT NULL,            -- private storage
  expiry_date   DATE NULL,
  status        ENUM('pending','approved','rejected') NOT NULL DEFAULT 'pending',
  reviewed_by   INT NULL,
  reject_reason VARCHAR(255) NULL,
  submitted_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  INDEX idx_doc_driver (driver_id),
  INDEX idx_doc_queue (status, submitted_at),
  CONSTRAINT fk_doc_driver   FOREIGN KEY (driver_id)   REFERENCES driver_profile (user_id),
  CONSTRAINT fk_doc_reviewer FOREIGN KEY (reviewed_by) REFERENCES `admin` (id),
  CONSTRAINT chk_doc_expiry   CHECK ((type = 'insurance') = (expiry_date IS NULL)),
  CONSTRAINT chk_doc_reviewed CHECK (status = 'pending' OR reviewed_by IS NOT NULL),
  CONSTRAINT chk_doc_reject   CHECK (status <> 'rejected' OR reject_reason IS NOT NULL)
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------------
CREATE TABLE ride (
  id               INT AUTO_INCREMENT NOT NULL,
  driver_id        INT NOT NULL,
  start_address    VARCHAR(255) NOT NULL,
  start_point      POINT NOT NULL SRID 4326,
  end_address      VARCHAR(255) NOT NULL,
  end_point        POINT NOT NULL SRID 4326,
  route            LINESTRING NOT NULL SRID 4326,   -- OSRM geometry, passes through the stops
  stops            JSON NULL,
  departure_at     DATETIME NOT NULL,
  est_duration_min SMALLINT UNSIGNED NOT NULL,
  rate_per_km      DECIMAL(6,3) NOT NULL,           -- copy of the setting at creation
  vehicle_type     ENUM('electric','hybrid') NOT NULL, -- copy of driver_profile.vehicle_type at creation
  seats_total      TINYINT UNSIGNED NOT NULL,
  seats_available  TINYINT UNSIGNED NOT NULL,
  actual_km        DECIMAL(6,2) NULL,
  status           ENUM('available','full','in_progress','completed','cancelled','expired') NOT NULL DEFAULT 'available',
  started_at       DATETIME NULL,
  ended_at         DATETIME NULL,
  ended_by         ENUM('driver','system') NULL,
  cancelled_by     ENUM('driver','support','system') NULL,
  cancel_reason    VARCHAR(100) NULL,
  cancelled_at     DATETIME NULL,
  PRIMARY KEY (id),
  INDEX idx_ride_driver (driver_id, status),
  INDEX idx_ride_search (status, departure_at),
  SPATIAL INDEX sp_ride_route (route),
  SPATIAL INDEX sp_ride_start (start_point),
  SPATIAL INDEX sp_ride_end (end_point),
  CONSTRAINT fk_ride_driver FOREIGN KEY (driver_id) REFERENCES driver_profile (user_id),
  CONSTRAINT chk_ride_seats_total CHECK (seats_total >= 1),
  CONSTRAINT chk_ride_seats_avail CHECK (seats_available BETWEEN 0 AND seats_total),
  CONSTRAINT chk_ride_positive CHECK (rate_per_km > 0 AND est_duration_min > 0),
  CONSTRAINT chk_ride_cancel CHECK ((status = 'cancelled') = (cancelled_by IS NOT NULL AND cancelled_at IS NOT NULL)),
  CONSTRAINT chk_ride_end CHECK ((ended_at IS NULL) = (ended_by IS NULL) AND (ended_at IS NULL OR (started_at IS NOT NULL AND ended_at >= started_at))),
  CONSTRAINT chk_ride_completed CHECK (status <> 'completed' OR (ended_at IS NOT NULL AND actual_km IS NOT NULL)),
  CONSTRAINT chk_ride_stops CHECK (stops IS NULL OR JSON_SCHEMA_VALID('{"type":"array","items":{"type":"object","required":["seq","address","lng","lat"],"properties":{"seq":{"type":"integer","minimum":1},"address":{"type":"string","maxLength":255},"lng":{"type":"number"},"lat":{"type":"number"}},"additionalProperties":false}}', stops))
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------------
CREATE TABLE booking (
  id                          INT AUTO_INCREMENT NOT NULL,
  ride_id                     INT NOT NULL,
  passenger_id                INT NOT NULL,
  pickup_address              VARCHAR(255) NOT NULL,
  pickup_point                POINT NOT NULL SRID 4326,
  dropoff_address             VARCHAR(255) NOT NULL,
  dropoff_point               POINT NOT NULL SRID 4326,
  planned_km                  DECIMAL(6,2) NOT NULL,
  payment_method              ENUM('wallet','cash') NOT NULL,
  status                      ENUM('pending','accepted','rejected','expired','cancelled','on_board','no_show','completed') NOT NULL DEFAULT 'pending',
  cancelled_by                ENUM('passenger','driver','support','system') NULL,
  reason_code                 VARCHAR(100) NULL,
  requested_at                DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  accepted_at                 DATETIME NULL,
  cancelled_at                DATETIME NULL,
  arrived_at                  DATETIME NULL,
  arrived_point               POINT NULL SRID 4326,
  km_at_pickup                DECIMAL(6,2) NULL,
  km_at_dropoff               DECIMAL(6,2) NULL,
  completed_at                DATETIME NULL,
  fare                        DECIMAL(6,2) NULL,
  payment_status              ENUM('unpaid','paid','disputed','defaulted') NULL,
  passenger_cash_confirmed_at DATETIME NULL,
  driver_cash_confirmed_at    DATETIME NULL,
  rating_for_driver           TINYINT UNSIGNED NULL,
  review_for_driver           VARCHAR(500) NULL,
  rating_for_passenger        TINYINT UNSIGNED NULL,
  review_for_passenger        VARCHAR(500) NULL,
  -- O4 helper (not in the diagram): one live booking per passenger per ride.
  live_ride_passenger         INT GENERATED ALWAYS AS (IF(status IN ('pending','accepted','on_board'), ride_id, NULL)) STORED,
  PRIMARY KEY (id),
  INDEX idx_booking_ride (ride_id, status),
  INDEX idx_booking_passenger (passenger_id, status),
  CONSTRAINT uq_booking_live UNIQUE (live_ride_passenger, passenger_id),
  CONSTRAINT fk_booking_ride      FOREIGN KEY (ride_id)      REFERENCES ride (id),
  CONSTRAINT fk_booking_passenger FOREIGN KEY (passenger_id) REFERENCES `user` (id),
  CONSTRAINT chk_booking_rating_driver    CHECK (rating_for_driver IS NULL OR rating_for_driver BETWEEN 1 AND 5),
  CONSTRAINT chk_booking_rating_passenger CHECK (rating_for_passenger IS NULL OR rating_for_passenger BETWEEN 1 AND 5),
  CONSTRAINT chk_booking_rating_state     CHECK ((rating_for_driver IS NULL AND rating_for_passenger IS NULL) OR status = 'completed'),
  CONSTRAINT chk_booking_km        CHECK (planned_km > 0 AND (km_at_pickup IS NULL OR km_at_dropoff IS NULL OR km_at_dropoff >= km_at_pickup)),
  CONSTRAINT chk_booking_fare      CHECK (fare IS NULL OR fare >= 0),
  CONSTRAINT chk_booking_payment   CHECK ((status = 'completed') = (payment_status IS NOT NULL)),
  CONSTRAINT chk_booking_completed CHECK (status <> 'completed' OR (completed_at IS NOT NULL AND fare IS NOT NULL)),
  CONSTRAINT chk_booking_accepted  CHECK (status NOT IN ('accepted','on_board','no_show','completed') OR accepted_at IS NOT NULL),
  CONSTRAINT chk_booking_cancel    CHECK ((status = 'cancelled') = (cancelled_by IS NOT NULL AND cancelled_at IS NOT NULL)),
  CONSTRAINT chk_booking_cash      CHECK (payment_method = 'cash' OR (passenger_cash_confirmed_at IS NULL AND driver_cash_confirmed_at IS NULL))
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------------
CREATE TABLE message (
  id         INT AUTO_INCREMENT NOT NULL,
  booking_id INT NOT NULL,
  sender_id  INT NOT NULL,
  body       VARCHAR(1000) NOT NULL,
  sent_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  INDEX idx_message_booking (booking_id, sent_at),
  INDEX idx_message_sent (sent_at),
  CONSTRAINT fk_message_booking FOREIGN KEY (booking_id) REFERENCES booking (id),
  CONSTRAINT fk_message_sender  FOREIGN KEY (sender_id)  REFERENCES `user` (id),
  CONSTRAINT chk_message_body CHECK (CHAR_LENGTH(body) BETWEEN 1 AND 1000)
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------------
CREATE TABLE wallet_transaction (
  id               INT AUTO_INCREMENT NOT NULL,
  user_id          INT NOT NULL,
  ride_id          INT NULL,
  booking_id       INT NULL,
  type             ENUM('topup','withdrawal','fare','deposit_forfeit','compensation','commission','debt_recovery','reversal') NOT NULL,
  amount           DECIMAL(10,2) NOT NULL,         -- signed: + credit, - debit
  status           ENUM('pending','completed','rejected') NOT NULL,
  cliq_reference   VARCHAR(50)  NULL,
  cliq_transfer_at DATETIME NULL,
  proof_path       VARCHAR(255) NULL,
  payout_name      VARCHAR(150) NULL,
  payout_alias     VARCHAR(50)  NULL,
  reverses_id      INT NULL,
  processed_by     INT NULL,
  note             VARCHAR(255) NULL,
  created_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  -- O4 helper (not in the diagram): at most one commission row per ride.
  commission_ride_id INT GENERATED ALWAYS AS (IF(type = 'commission', ride_id, NULL)) STORED,
  -- O14 helper (not in the diagram): a CliQ reference is "used" only while its top-up is pending or completed (F7).
  live_cliq_reference VARCHAR(50) GENERATED ALWAYS AS (IF(status <> 'rejected', cliq_reference, NULL)) STORED,
  PRIMARY KEY (id),
  INDEX idx_wt_user (user_id, created_at),
  INDEX idx_wt_booking (booking_id),
  INDEX idx_wt_ride (ride_id),
  INDEX idx_wt_queue (status, type, created_at),
  CONSTRAINT uq_wt_live_cliq_reference UNIQUE (live_cliq_reference),
  CONSTRAINT uq_wt_reverses UNIQUE (reverses_id),
  CONSTRAINT uq_wt_commission_ride UNIQUE (commission_ride_id),
  CONSTRAINT fk_wt_user      FOREIGN KEY (user_id)      REFERENCES `user` (id),
  CONSTRAINT fk_wt_ride      FOREIGN KEY (ride_id)      REFERENCES ride (id),
  CONSTRAINT fk_wt_booking   FOREIGN KEY (booking_id)   REFERENCES booking (id),
  CONSTRAINT fk_wt_reverses  FOREIGN KEY (reverses_id)  REFERENCES wallet_transaction (id),
  CONSTRAINT fk_wt_processor FOREIGN KEY (processed_by) REFERENCES `admin` (id),
  CONSTRAINT chk_wt_nonzero    CHECK (amount <> 0),
  CONSTRAINT chk_wt_topup      CHECK (type <> 'topup' OR (amount > 0 AND cliq_reference IS NOT NULL AND cliq_transfer_at IS NOT NULL AND proof_path IS NOT NULL)),
  CONSTRAINT chk_wt_withdrawal CHECK (type <> 'withdrawal' OR (amount < 0 AND payout_name IS NOT NULL AND payout_alias IS NOT NULL)),
  CONSTRAINT chk_wt_commission CHECK (type <> 'commission' OR (amount < 0 AND ride_id IS NOT NULL)),
  CONSTRAINT chk_wt_reversal   CHECK ((type = 'reversal') = (reverses_id IS NOT NULL)),
  CONSTRAINT chk_wt_pending    CHECK (status <> 'pending' OR type IN ('topup','withdrawal')),
  CONSTRAINT chk_wt_processed  CHECK (type NOT IN ('topup','withdrawal') OR status = 'pending' OR processed_by IS NOT NULL),
  CONSTRAINT chk_wt_rejected   CHECK (status <> 'rejected' OR note IS NOT NULL)
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------------
CREATE TABLE support_ticket (
  id             INT AUTO_INCREMENT NOT NULL,      -- also the reference number
  user_id        INT NOT NULL,
  ride_id        INT NULL,
  booking_id     INT NULL,
  category       ENUM('ride_dispute','payment_issue','cash_dispute','no_show_dispute','account_problem','system_review') NOT NULL,
  priority       ENUM('normal','high') NOT NULL DEFAULT 'normal',
  description    TEXT NOT NULL,
  evidence_path  VARCHAR(255) NULL,
  status         ENUM('open','on_hold','escalated','resolved','merged') NOT NULL DEFAULT 'open',
  merged_into_id INT NULL,
  resolved_by    INT NULL,
  resolution     VARCHAR(1000) NULL,
  created_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  INDEX idx_ticket_user (user_id),
  INDEX idx_ticket_queue (status, priority, created_at),
  CONSTRAINT fk_ticket_user     FOREIGN KEY (user_id)        REFERENCES `user` (id),
  CONSTRAINT fk_ticket_ride     FOREIGN KEY (ride_id)        REFERENCES ride (id),
  CONSTRAINT fk_ticket_booking  FOREIGN KEY (booking_id)     REFERENCES booking (id),
  CONSTRAINT fk_ticket_merged   FOREIGN KEY (merged_into_id) REFERENCES support_ticket (id),
  CONSTRAINT fk_ticket_resolver FOREIGN KEY (resolved_by)    REFERENCES `admin` (id),
  CONSTRAINT chk_ticket_merged   CHECK ((status = 'merged') = (merged_into_id IS NOT NULL)),
  CONSTRAINT chk_ticket_resolved CHECK (status <> 'resolved' OR (resolved_by IS NOT NULL AND resolution IS NOT NULL))
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------------
CREATE TABLE audit_log (
  id          BIGINT AUTO_INCREMENT NOT NULL,
  admin_id    INT NOT NULL,
  action      VARCHAR(50)  NOT NULL,
  target_type VARCHAR(30)  NOT NULL,
  target_id   INT NULL,
  reason      VARCHAR(500) NULL,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  INDEX idx_audit_admin (admin_id, created_at),
  INDEX idx_audit_target (target_type, target_id),
  CONSTRAINT fk_audit_admin FOREIGN KEY (admin_id) REFERENCES `admin` (id)
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------------
CREATE TABLE setting (
  setting_key   VARCHAR(50)  NOT NULL,
  setting_value VARCHAR(100) NOT NULL,
  PRIMARY KEY (setting_key),
  CONSTRAINT chk_setting_key CHECK (setting_key IN ('rate_per_km_electric','rate_per_km_hybrid','ef_petrol','ef_hybrid','ef_electric','commission_per_ride','driver_min_balance','match_radius_km')),
  CONSTRAINT chk_setting_number CHECK (REGEXP_LIKE(setting_value, '^[0-9]+(\\.[0-9]+)?$'))
) ENGINE=InnoDB;

-- Starting estimates. The admin can change every value below.
-- The 1 JOD deposit is NOT a setting: it is the backend constant DEPOSIT_JOD.
-- Rates (F56, energy cost, December 2026): electric about 18 kWh/100 km from the wall x about 0.14 JOD/kWh (EMRC EV tariffs: home
-- 0.108-0.160, public about 0.17 with the station fee) = 0.025; hybrid about 5 L/100 km x JD 1.030 (90 octane) = 0.050.
INSERT INTO setting (setting_key, setting_value) VALUES
  ('rate_per_km_electric', '0.025'),
  ('rate_per_km_hybrid',   '0.050'),
  ('ef_petrol',            '0.170'),
  ('ef_hybrid',            '0.110'),
  ('ef_electric',          '0.080'),
  ('commission_per_ride',  '0.10'),
  ('driver_min_balance',   '5.00'),
  ('match_radius_km',      '1');

-- ============================================================================
-- Integrity triggers (Phase 3). History cannot be edited, only reversed.
-- ============================================================================
DELIMITER $$

CREATE TRIGGER trg_audit_no_update BEFORE UPDATE ON audit_log FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'audit_log is append-only';
END$$

CREATE TRIGGER trg_audit_no_delete BEFORE DELETE ON audit_log FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'audit_log is append-only';
END$$

CREATE TRIGGER trg_wt_no_delete BEFORE DELETE ON wallet_transaction FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'wallet_transaction is append-only';
END$$

-- Only a pending top-up/withdrawal may change, and only its status, processed_by and note.
CREATE TRIGGER trg_wt_guard_update BEFORE UPDATE ON wallet_transaction FOR EACH ROW
BEGIN
  IF NOT (OLD.user_id     <=> NEW.user_id)
     OR NOT (OLD.ride_id     <=> NEW.ride_id)
     OR NOT (OLD.booking_id  <=> NEW.booking_id)
     OR NOT (OLD.type        <=> NEW.type)
     OR NOT (OLD.amount      <=> NEW.amount)
     OR NOT (OLD.reverses_id <=> NEW.reverses_id)
     OR NOT (OLD.created_at  <=> NEW.created_at) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'wallet_transaction rows cannot be edited, only reversed';
  END IF;
  IF OLD.status <> 'pending' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'only a pending wallet_transaction can change';
  END IF;
END$$

CREATE TRIGGER trg_ticket_no_self_merge BEFORE UPDATE ON support_ticket FOR EACH ROW
BEGIN
  IF NEW.merged_into_id = NEW.id THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'a ticket cannot be merged into itself';
  END IF;
END$$

DELIMITER ;
