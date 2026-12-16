-- Fixture: valid first statements, then a SQL error. reset-db.js must exit non-zero.
DROP DATABASE IF EXISTS ecoride;
CREATE DATABASE ecoride CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
USE ecoride;
CREATE TABLE broken ( id INT PRIMARY KEY, );
