-- PostGIS must exist before spatial columns and indexes can be created.
-- The workspace Postgres image also enables these extensions during first boot,
-- so every statement is idempotent.
CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pgcrypto;
