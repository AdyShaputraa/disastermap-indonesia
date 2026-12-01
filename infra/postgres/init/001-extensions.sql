-- Runs once, when the PostgreSQL data volume is first initialized.
-- PostGIS must be available before application queries touch geometry types.
CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
