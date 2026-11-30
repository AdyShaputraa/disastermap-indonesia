-- CreateEnum
CREATE TYPE "source_provider" AS ENUM ('bmkg', 'bnpb_ckan', 'nasa_firms', 'usgs', 'gdacs', 'osm');

-- CreateEnum
CREATE TYPE "hazard_type" AS ENUM ('earthquake', 'flood', 'tsunami', 'landslide', 'volcanic_eruption', 'wildfire', 'drought', 'cyclone', 'other');

-- CreateEnum
CREATE TYPE "event_severity" AS ENUM ('minor', 'moderate', 'severe', 'extreme', 'unknown');

-- CreateEnum
CREATE TYPE "ingestion_status" AS ENUM ('running', 'succeeded', 'partial', 'failed', 'skipped');

-- CreateEnum
CREATE TYPE "provider_health_status" AS ENUM ('healthy', 'degraded', 'unhealthy', 'unconfigured', 'unknown');

-- AlterTable
ALTER TABLE "facilities" ADD COLUMN     "last_synced_at" TIMESTAMPTZ(3),
ADD COLUMN     "raw_payload" JSONB,
ADD COLUMN     "source" "source_provider",
ADD COLUMN     "source_id" VARCHAR(200),
ADD COLUMN     "source_url" TEXT;

-- CreateTable
CREATE TABLE "ingested_events" (
    "id" UUID NOT NULL,
    "dedup_key" VARCHAR(64) NOT NULL,
    "hazard" "hazard_type" NOT NULL,
    "title" VARCHAR(300) NOT NULL,
    "description" TEXT,
    "severity" "event_severity" NOT NULL DEFAULT 'unknown',
    "magnitude" DOUBLE PRECISION,
    "occurred_at" TIMESTAMPTZ(3) NOT NULL,
    "country_code" VARCHAR(3),
    "location" geometry(Geometry,4326) NOT NULL,
    "first_seen_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_seen_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ingested_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "event_sources" (
    "id" UUID NOT NULL,
    "event_id" UUID NOT NULL,
    "provider" "source_provider" NOT NULL,
    "external_id" VARCHAR(200) NOT NULL,
    "source_url" TEXT,
    "raw_payload" JSONB NOT NULL,
    "fetched_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_seen_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "event_sources_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ingestion_runs" (
    "id" UUID NOT NULL,
    "provider" "source_provider" NOT NULL,
    "status" "ingestion_status" NOT NULL DEFAULT 'running',
    "started_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMPTZ(3),
    "fetched" INTEGER NOT NULL DEFAULT 0,
    "normalized" INTEGER NOT NULL DEFAULT 0,
    "inserted" INTEGER NOT NULL DEFAULT 0,
    "updated" INTEGER NOT NULL DEFAULT 0,
    "skipped" INTEGER NOT NULL DEFAULT 0,
    "failed" INTEGER NOT NULL DEFAULT 0,
    "error_message" TEXT,
    "metadata" JSONB,

    CONSTRAINT "ingestion_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "provider_health" (
    "provider" "source_provider" NOT NULL,
    "status" "provider_health_status" NOT NULL DEFAULT 'unknown',
    "checked_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_success_at" TIMESTAMPTZ(3),
    "last_failure_at" TIMESTAMPTZ(3),
    "last_error" TEXT,
    "consecutive_failures" INTEGER NOT NULL DEFAULT 0,
    "latency_ms" INTEGER,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "provider_health_pkey" PRIMARY KEY ("provider")
);

-- CreateTable
CREATE TABLE "disaster_statistics" (
    "id" UUID NOT NULL,
    "provider" "source_provider" NOT NULL,
    "dataset_id" VARCHAR(120) NOT NULL,
    "dataset_name" VARCHAR(240) NOT NULL,
    "resource_id" VARCHAR(120) NOT NULL,
    "resource_name" VARCHAR(240) NOT NULL,
    "region_code" VARCHAR(32) NOT NULL,
    "region_name" VARCHAR(160) NOT NULL,
    "metric" VARCHAR(64) NOT NULL,
    "year" INTEGER NOT NULL,
    "value" DOUBLE PRECISION NOT NULL,
    "location" geometry(Point,4326),
    "source_url" TEXT,
    "raw_payload" JSONB NOT NULL,
    "fetched_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "disaster_statistics_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ingested_events_dedup_key_key" ON "ingested_events"("dedup_key");

-- CreateIndex
CREATE INDEX "ingested_events_hazard_occurred_idx" ON "ingested_events"("hazard", "occurred_at");

-- CreateIndex
CREATE INDEX "ingested_events_occurred_idx" ON "ingested_events"("occurred_at");

-- CreateIndex
CREATE INDEX "ingested_events_location_gist" ON "ingested_events" USING GIST ("location");

-- CreateIndex
CREATE INDEX "event_sources_event_id_idx" ON "event_sources"("event_id");

-- CreateIndex
CREATE UNIQUE INDEX "event_sources_provider_external_id_key" ON "event_sources"("provider", "external_id");

-- CreateIndex
CREATE INDEX "ingestion_runs_provider_started_idx" ON "ingestion_runs"("provider", "started_at");

-- CreateIndex
CREATE INDEX "disaster_statistics_metric_year_idx" ON "disaster_statistics"("metric", "year");

-- CreateIndex
CREATE INDEX "disaster_statistics_location_gist" ON "disaster_statistics" USING GIST ("location");

-- CreateIndex
CREATE UNIQUE INDEX "disaster_statistics_key" ON "disaster_statistics"("provider", "resource_id", "region_code", "metric", "year");

-- CreateIndex
CREATE UNIQUE INDEX "facilities_source_source_id_key" ON "facilities"("source", "source_id");

-- AddForeignKey
ALTER TABLE "event_sources" ADD CONSTRAINT "event_sources_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "ingested_events"("id") ON DELETE CASCADE ON UPDATE CASCADE;

