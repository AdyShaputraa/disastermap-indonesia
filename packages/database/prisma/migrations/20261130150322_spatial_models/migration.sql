-- CreateEnum
CREATE TYPE "administrative_level" AS ENUM ('province', 'regency', 'district', 'village');

-- CreateEnum
CREATE TYPE "facility_type" AS ENUM ('hospital', 'clinic', 'shelter', 'evacuation_point', 'fire_station', 'warehouse');

-- CreateEnum
CREATE TYPE "facility_status" AS ENUM ('active', 'inactive', 'planned');

-- CreateEnum
CREATE TYPE "risk_hazard" AS ENUM ('flood', 'earthquake', 'tsunami', 'landslide', 'volcanic_eruption', 'wildfire', 'drought');

-- CreateEnum
CREATE TYPE "risk_severity" AS ENUM ('low', 'moderate', 'high', 'critical');

-- CreateTable
CREATE TABLE "administrative_areas" (
    "id" UUID NOT NULL,
    "code" VARCHAR(32) NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "level" "administrative_level" NOT NULL,
    "parent_code" VARCHAR(32),
    "boundary" geometry(MultiPolygon,4326) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "administrative_areas_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "facilities" (
    "id" UUID NOT NULL,
    "code" VARCHAR(64) NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "type" "facility_type" NOT NULL,
    "status" "facility_status" NOT NULL DEFAULT 'active',
    "address" TEXT,
    "capacity" INTEGER,
    "location" geography(Point,4326) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "facilities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "risk_zones" (
    "id" UUID NOT NULL,
    "code" VARCHAR(64) NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "hazard" "risk_hazard" NOT NULL,
    "severity" "risk_severity" NOT NULL,
    "source" VARCHAR(200),
    "valid_from" TIMESTAMPTZ(3),
    "valid_to" TIMESTAMPTZ(3),
    "boundary" geometry(MultiPolygon,4326) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "risk_zones_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "administrative_areas_code_key" ON "administrative_areas"("code");

-- CreateIndex
CREATE INDEX "administrative_areas_level_idx" ON "administrative_areas"("level");

-- CreateIndex
CREATE INDEX "administrative_areas_parent_code_idx" ON "administrative_areas"("parent_code");

-- CreateIndex
CREATE INDEX "administrative_areas_boundary_gist" ON "administrative_areas" USING GIST ("boundary");

-- CreateIndex
CREATE UNIQUE INDEX "facilities_code_key" ON "facilities"("code");

-- CreateIndex
CREATE INDEX "facilities_type_idx" ON "facilities"("type");

-- CreateIndex
CREATE INDEX "facilities_status_idx" ON "facilities"("status");

-- CreateIndex
CREATE INDEX "facilities_location_gist" ON "facilities" USING GIST ("location");

-- CreateIndex
CREATE UNIQUE INDEX "risk_zones_code_key" ON "risk_zones"("code");

-- CreateIndex
CREATE INDEX "risk_zones_hazard_idx" ON "risk_zones"("hazard");

-- CreateIndex
CREATE INDEX "risk_zones_severity_idx" ON "risk_zones"("severity");

-- CreateIndex
CREATE INDEX "risk_zones_validity_idx" ON "risk_zones"("valid_from", "valid_to");

-- CreateIndex
CREATE INDEX "risk_zones_boundary_gist" ON "risk_zones" USING GIST ("boundary");
