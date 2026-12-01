-- Query performance indexes for the read API and spatial analysis.
--
-- Radius analysis filters with ST_DWithin(location::geography, ...). A plain
-- GiST index on the geometry column cannot serve that expression, so each
-- spatial table gets an expression index that matches the predicate exactly.
-- The production database role needs CREATE privileges on the schema to apply
-- this migration; the Compose bootstrap role is a superuser.

CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Free-text event search uses ILIKE '%term%'. Trigram indexes keep that from
-- degrading into a sequential scan as the event table grows.
CREATE INDEX IF NOT EXISTS "ingested_events_title_trgm_idx"
  ON "ingested_events" USING GIN ("title" gin_trgm_ops);

CREATE INDEX IF NOT EXISTS "ingested_events_description_trgm_idx"
  ON "ingested_events" USING GIN ("description" gin_trgm_ops);

-- Severity and provider filters combine with the occurred_at sort.
CREATE INDEX IF NOT EXISTS "ingested_events_severity_occurred_idx"
  ON "ingested_events" ("severity", "occurred_at");

CREATE INDEX IF NOT EXISTS "event_sources_provider_last_seen_idx"
  ON "event_sources" ("provider", "last_seen_at");

-- Geography expression indexes for radius analysis. These must match the
-- predicate expression used by the API exactly, including the cast.
CREATE INDEX IF NOT EXISTS "ingested_events_location_geography_gist"
  ON "ingested_events" USING GIST ((location::geography));

CREATE INDEX IF NOT EXISTS "risk_zones_boundary_geography_gist"
  ON "risk_zones" USING GIST ((boundary::geography));

CREATE INDEX IF NOT EXISTS "administrative_areas_boundary_geography_gist"
  ON "administrative_areas" USING GIST ((boundary::geography));

-- Facility layer and coverage queries.
CREATE INDEX IF NOT EXISTS "facilities_status_type_idx"
  ON "facilities" ("status", "type");

CREATE INDEX IF NOT EXISTS "facilities_source_idx"
  ON "facilities" ("source");
