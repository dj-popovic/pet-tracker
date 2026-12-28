#!/usr/bin/env bash
# Runs at every start: creates Traccar's user and database when they are missing.
set -euo pipefail
psql -v ON_ERROR_STOP=1 -v password="$TRACCAR_DB_PASSWORD" --quiet <<'SQL'
SELECT 'CREATE ROLE traccar LOGIN' WHERE NOT EXISTS (
  SELECT FROM pg_roles WHERE rolname = 'traccar'
) \gexec
ALTER ROLE traccar PASSWORD :'password';
SELECT 'CREATE DATABASE traccar OWNER traccar' WHERE NOT EXISTS (
  SELECT FROM pg_database WHERE datname = 'traccar'
) \gexec
REVOKE CONNECT ON DATABASE pet_tracker FROM PUBLIC;
SQL
