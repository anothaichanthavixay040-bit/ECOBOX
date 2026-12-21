#!/bin/sh
# One-time dev setup: creates ecobox + ecobox_test DBs and the ecobox user, password taken from .env.
set -e
cd "$(dirname "$0")/.."
PW=$(grep '^DB_PASSWORD=' .env | cut -d= -f2)
sudo mariadb <<SQL
CREATE DATABASE IF NOT EXISTS ecobox CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE DATABASE IF NOT EXISTS ecobox_test CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER IF NOT EXISTS 'ecobox'@'localhost' IDENTIFIED BY '$PW';
CREATE USER IF NOT EXISTS 'ecobox'@'127.0.0.1' IDENTIFIED BY '$PW';
GRANT ALL ON ecobox.* TO 'ecobox'@'localhost';
GRANT ALL ON ecobox_test.* TO 'ecobox'@'localhost';
GRANT ALL ON ecobox.* TO 'ecobox'@'127.0.0.1';
GRANT ALL ON ecobox_test.* TO 'ecobox'@'127.0.0.1';
SQL
echo "ECOBOX dev databases ready."
