# Database and spatial layer

The database package owns the PostGIS schema, migrations, GeoJSON
serialization, and spatial query services.

Prisma handles schema definition and migrations. Runtime spatial queries use
parameterized SQL through a Prisma Client backed by the existing `pg` pool. This
keeps PostGIS operations explicit while still using Prisma for migration
history and the generated client runtime.

## Components

| Component                      | Responsibility                                    |
| ------------------------------ | ------------------------------------------------- |
| `prisma/schema.prisma`         | Models, enums, geometry fields, GiST indexes      |
| `prisma/migrations/`           | PostGIS extension and spatial table migrations    |
| `src/prisma.ts`                | Prisma Client backed by the shared pg pool        |
| `src/spatial/domain.ts`        | Row types and database enum values                |
| `src/spatial/inputs.ts`        | Zod validation for coordinates, radii, filters    |
| `src/spatial/geojson.ts`       | GeoJSON parsing and feature serializers           |
| `src/spatial/query-service.ts` | Radius, nearest, administrative, and risk queries |
| `test/global-setup.ts`         | Test database creation and migration application  |

## Schema

### Spatial columns

| Table                  | Column     | Type                          | SRID | Index |
| ---------------------- | ---------- | ----------------------------- | ---- | ----- |
| `facilities`           | `location` | `geography(Point,4326)`       | 4326 | GiST  |
| `administrative_areas` | `boundary` | `geometry(MultiPolygon,4326)` | 4326 | GiST  |
| `risk_zones`           | `boundary` | `geometry(MultiPolygon,4326)` | 4326 | GiST  |

Facilities use `geography` so radius and nearest-distance calculations return
meters without manual projection. Administrative and risk polygons use
`geometry` because they are compared and intersected in a planar WGS84 space.

All spatial indexes are declared in Prisma and generated into the migrations:

```sql
CREATE INDEX "facilities_location_gist"
  ON "facilities" USING GIST ("location");
CREATE INDEX "administrative_areas_boundary_gist"
  ON "administrative_areas" USING GIST ("boundary");
CREATE INDEX "risk_zones_boundary_gist"
  ON "risk_zones" USING GIST ("boundary");
```

Radius analysis compares `location::geography` and `boundary::geography` against a
geography point. PostgreSQL cannot use a plain geometry GiST index for that
expression, so the performance migration adds expression indexes:

```sql
CREATE INDEX "ingested_events_location_geography_gist"
  ON "ingested_events" USING GIST ((location::geography));
CREATE INDEX "risk_zones_boundary_geography_gist"
  ON "risk_zones" USING GIST ((boundary::geography));
CREATE INDEX "administrative_areas_boundary_geography_gist"
  ON "administrative_areas" USING GIST ((boundary::geography));
```

Free-text event search uses `ILIKE '%term%'`. The same migration enables
`pg_trgm` and adds GIN trigram indexes on `ingested_events.title` and
`ingested_events.description`, plus supporting B-tree indexes for severity,
provider coverage, and facility type filters.

Expression indexes are raw-SQL only because Prisma cannot represent them. Keep
the predicate expression and the index expression identical. The API integration
suite asserts the index names are chosen by `EXPLAIN` for the radius, search, and
facility predicates.

On a large existing table, build new indexes with `CREATE INDEX CONCURRENTLY`
outside a transaction during a maintenance window. Prisma runs a migration inside
a transaction by default, and a plain `CREATE INDEX` blocks writes for its
duration. The shipped migration is safe for the initial deployment because the
tables are empty or small. `CREATE EXTENSION pg_trgm` requires a role with the
required privileges; the Compose bootstrap role is a superuser.

Query planning notes:

- Bbox filters on event geometry and polygon boundaries use the geometry GiST
  indexes.
- Facility bbox filters use `ST_Intersects(location, envelope::geography)` so the
  geography GiST index is used; casting the column to geometry would disable it.
- Every pool sets `statement_timeout` from `DATABASE_STATEMENT_TIMEOUT_MS`.
- Run `ANALYZE` after a bulk import. The planner relies on statistics to choose
  the bitmap index path over a sequential scan.

### Models

`facilities`

- `id`, `code` (unique), `name`, `type`, `status`
- `address`, `capacity`
- `location`
- timestamps

`administrative_areas`

- `id`, `code` (unique), `name`, `level`, `parent_code`
- `boundary`
- timestamps

`risk_zones`

- `id`, `code` (unique), `name`, `hazard`, `severity`
- `source`, `valid_from`, `valid_to`
- `boundary`
- timestamps

### Enums

Database enum values are lowercase and mapped from Prisma enum names:

- `administrative_level`: `province`, `regency`, `district`, `village`
- `facility_type`: `hospital`, `clinic`, `shelter`, `evacuation_point`,
  `fire_station`, `warehouse`
- `facility_status`: `active`, `inactive`, `planned`
- `risk_hazard`: `flood`, `earthquake`, `tsunami`, `landslide`,
  `volcanic_eruption`, `wildfire`, `drought`
- `risk_severity`: `low`, `moderate`, `high`, `critical`

The raw SQL services return the lowercase database values. The Prisma enum
types use uppercase constants, so the spatial layer defines its own domain
unions in `src/spatial/domain.ts` to match the SQL output.

## Migrations

| Command            | Purpose                                             |
| ------------------ | --------------------------------------------------- |
| `pnpm db:deploy`   | Apply pending migrations to the configured database |
| `pnpm db:migrate`  | Run `prisma migrate dev` for local development      |
| `pnpm db:status`   | Show migration status                               |
| `pnpm db:generate` | Regenerate the Prisma Client                        |
| `pnpm db:studio`   | Open Prisma Studio                                  |

Create a named development migration:

```bash
pnpm --filter @disastermap/database exec prisma migrate dev --name add_feature
```

Migration rules:

1. Commit the generated migration SQL with the schema change.
2. Never edit an applied migration. Add a new migration instead.
3. Run `pnpm db:deploy` before deploying API or worker versions that need the
   new schema.
4. Do not use `prisma migrate reset` against a database with data. Prisma may
   require explicit user consent for destructive commands.
5. Enable PostGIS in migrations or through the infrastructure bootstrap. Both
   paths use `CREATE EXTENSION IF NOT EXISTS postgis`.

The Docker Compose stack runs migrations automatically through the one-shot
`migrate` service. The service must exit successfully before the API and worker
start. It is safe to rerun because `prisma migrate deploy` is idempotent.

The host development flow does not start services automatically:

```bash
docker compose up -d postgres redis
pnpm db:deploy
pnpm dev
```

## Integration tests

The integration suite runs against a real PostGIS database. It does not use a
fake geometry implementation or an in-memory database.

```bash
docker compose up -d postgres
pnpm test:integration
```

The global setup:

1. resolves `TEST_DATABASE_URL`, or derives `disastermap_test` from
   `DATABASE_URL`;
2. waits for PostgreSQL;
3. creates the test database if necessary;
4. applies all Prisma migrations.

The default is:

```text
postgresql://disastermap:disastermap@127.0.0.1:5432/disastermap_test
```

The database user needs the `CREATEDB` privilege for the initial local setup.
The Compose user is a superuser. CI uses a PostGIS service container and
provides an existing test database.

Test data is truncated before the suite. The suite covers:

- PostGIS and `pg_trgm` extension availability;
- GiST indexes on all three spatial columns and the geography expression indexes
  used by radius analysis;
- query plans choose the geography and trigram indexes for hot predicates;
- radius search, distance ordering, type filters, limits, and inactive
  facility exclusion;
- nearest facility, type filtering, and maximum-distance misses;
- administrative intersections, hierarchy ordering, and level filters;
- risk-zone intersections, severity ordering, validity windows, hazard and
  severity filters, and empty results;
- input validation that stops malicious enum values before SQL execution.

The CI job `PostGIS integration tests` runs this suite on every push and pull
request.

## Query service

Create the pool and Prisma client once per process:

```ts
import { createDatabasePool } from '@disastermap/database';
import { createPrismaClient } from '@disastermap/database/prisma';
import { SpatialQueryService } from '@disastermap/database/spatial';

const pool = createDatabasePool({ connectionString: process.env.DATABASE_URL });
const prisma = createPrismaClient(pool);
const spatial = new SpatialQueryService(prisma);
```

The Prisma adapter shares the supplied pool. Close Prisma first, then the pool:

```ts
await prisma.$disconnect();
await pool.end();
```

### Radius search

```ts
const nearbyHospitals = await spatial.findFacilitiesWithinRadius({
  lng: 106.8272,
  lat: -6.1754,
  radiusMeters: 3000,
  type: 'hospital',
  limit: 20,
});
```

- Only `active` facilities are returned.
- Results are ordered by distance from the supplied point.
- `distanceMeters` is included in feature properties, rounded to centimeters.
- `radiusMeters` is capped at 500 km by input validation.

### Nearest facility

```ts
const nearestShelter = await spatial.findNearestFacility({
  lng: 106.8272,
  lat: -6.1754,
  type: 'shelter',
  maxDistanceMeters: 10_000,
});
```

Returns one GeoJSON feature or `null`. Inactive facilities are excluded. The
query uses the PostGIS `<->` distance operator so the GiST index can provide
ordered nearest-neighbor access.

### Administrative intersection

```ts
const areas = await spatial.findAdministrativeAreasAtPoint({
  lng: 106.8272,
  lat: -6.1754,
});

const overlapping = await spatial.findAdministrativeAreas({
  geometry: {
    type: 'Point',
    coordinates: [106.8272, -6.1754],
  },
  level: 'district',
});
```

Results are ordered from the most granular level to the least: district,
regency, province. A `limit` protects callers from loading every overlapping
area.

### Risk-zone intersection

```ts
const risks = await spatial.findRiskZonesAtPoint({
  lng: 106.8272,
  lat: -6.1754,
  activeAt: new Date(),
  hazard: 'flood',
});

const overlapping = await spatial.findRiskZones({
  geometry: {
    type: 'MultiPolygon',
    coordinates: [
      [
        [
          [106.8, -6.2],
          [106.85, -6.2],
          [106.85, -6.15],
          [106.8, -6.15],
          [106.8, -6.2],
        ],
      ],
    ],
  },
  severity: 'high',
});
```

`activeAt` applies `valid_from` and `valid_to` windows when provided. Without
it, historic and current zones can both be returned. Results are ordered by
severity, from critical to low.

## Parameterized SQL

Every user-supplied value is a query parameter. Table names, column names, and
SQL keywords are static strings.

```ts
const point = Prisma.sql`ST_SetSRID(ST_MakePoint(${lng}, ${lat}), 4326)::geography`;
const typeFilter = type ? Prisma.sql`AND f.type = ${type}::facility_type` : Prisma.empty;

await prisma.$queryRaw(Prisma.sql`
  SELECT ...
  FROM facilities f
  WHERE ST_DWithin(f.location, ${point}, ${radiusMeters})
    ${typeFilter}
  ORDER BY f.location <-> ${point}
  LIMIT ${limit}
`);
```

Rules:

- Never interpolate strings into SQL text.
- Use `Prisma.sql` or `pg` parameter placeholders for values.
- Cast enum parameters explicitly, for example `${hazard}::risk_hazard`.
- Pass GeoJSON as a parameter and parse it with
  `ST_SetSRID(ST_GeomFromGeoJSON(${json}), 4326)`.
- Validate coordinates, radii, enum values, and limits before building SQL.
- Keep geometry type and SRID fixed in the SQL and schema.

`$queryRawUnsafe` and `pool.query` with concatenated SQL are not used in this
package.

## GeoJSON

Rows from PostGIS include `ST_AsGeoJSON(...) AS geometry`. The serializers:

- parse and validate the GeoJSON geometry;
- enforce the expected geometry type (`Point` or `MultiPolygon`);
- attach stable feature IDs;
- expose only domain properties, not internal database columns;
- convert `Date` values to ISO strings;
- round distances to two decimal places.

Example output:

```json
{
  "type": "Feature",
  "id": "7f8b4e5c-9f6a-4f0c-a1e3-4f2f2a7e9b61",
  "geometry": {
    "type": "Point",
    "coordinates": [106.8272, -6.1754]
  },
  "properties": {
    "code": "FAC-HOSPITAL",
    "name": "RS Jakarta Pusat",
    "type": "hospital",
    "status": "active",
    "address": null,
    "capacity": 400,
    "distanceMeters": 424.12
  }
}
```

Malformed or unexpected geometries throw instead of returning partial data.

## Operational notes

- Migrations run as a one-shot Compose service before the API and worker.
- The migration image contains the Prisma CLI and migration files, not the
  application runtime.
- Extension creation can require elevated database privileges. Use a dedicated
  migration role with the required rights in production.
- There is no write API. The ingestion CLI is the only write path for provider
  records.
- Read HTTP endpoints for events, layers, analytics, and radius analysis are
  wired in `apps/api/src/routes/disaster.ts`.
