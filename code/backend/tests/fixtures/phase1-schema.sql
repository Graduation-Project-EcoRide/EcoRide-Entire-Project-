-- Fixture for the Phase 1 tests of reset-db.js (not the real schema).
-- ecoride is mentioned in this comment on purpose: only the three statements below may be rewritten.
DROP DATABASE IF EXISTS ecoride;
CREATE DATABASE ecoride CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
USE ecoride;
SET time_zone = '+00:00';

CREATE TABLE fixture_item (
    id   INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(20) NOT NULL
) ENGINE=InnoDB;

DELIMITER $$
CREATE TRIGGER trg_fixture_no_delete BEFORE DELETE ON fixture_item
FOR EACH ROW
BEGIN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'fixture is append-only';
END$$
DELIMITER ;
