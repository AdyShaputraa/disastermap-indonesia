# Disaster API

The API exposes read-only disaster records from PostgreSQL and PostGIS. The
frontend at `apps/web` consumes these endpoints through `/api` (Nginx in the
compose stack, a Next.js rewrite during host development).

All timestamps are ISO 8601 UTC. Coordinates are WGS84 longitude/latitude.
Responses are JSON, and GeoJSON is used for map layers.

## Endpoints

| Method | Path                                  | Purpose                                           |
| ------ | ------------------------------------- | ------------------------------------------------- |
| GET    | `/api/v1/meta`                        | Service metadata and capabilities                 |
| GET    | `/api/v1/events`                      | Filtered event GeoJSON                            |
| GET    | `/api/v1/events/filters`              | Filter facets for a date window                   |
| GET    | `/api/v1/events/summary`              | Event aggregates and daily counts                 |
| GET    | `/api/v1/events/:id`                  | One event and its source records                  |
| GET    | `/api/v1/analytics`                   | Event, BNPB statistic, and provider coverage data |
| GET    | `/api/v1/layers/facilities`           | Facility GeoJSON                                  |
| GET    | `/api/v1/layers/risk-zones`           | Risk-zone GeoJSON                                 |
| GET    | `/api/v1/layers/administrative-areas` | Administrative boundary GeoJSON                   |
| GET    | `/api/v1/analysis/radius`             | Events, facilities, and risk zones around a point |

## Event filters

`GET /api/v1/events` accepts:

| Parameter    | Format                      | Notes                                                                                                         |
| ------------ | --------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `hazard`     | comma-separated enum        | `earthquake`, `flood`, `tsunami`, `landslide`, `volcanic_eruption`, `wildfire`, `drought`, `cyclone`, `other` |
| `severity`   | comma-separated enum        | `minor`, `moderate`, `severe`, `extreme`, `unknown`                                                           |
| `provider`   | comma-separated enum        | `bmkg`, `bnpb_ckan`, `nasa_firms`, `usgs`, `gdacs`, `osm`                                                     |
| `from`, `to` | ISO date or timestamp       | Inclusive `occurred_at` window                                                                                |
| `bbox`       | `west,south,east,north`     | WGS84 envelope intersection                                                                                   |
| `q`          | string, 1 to 200 characters | Case-insensitive title and description search. `%` and `_` are literal.                                       |
| `limit`      | 1 to 5000, default 3000     | Result cap                                                                                                    |
| `offset`     | 0 to 100000, default 0      | Pagination                                                                                                    |

The response is a GeoJSON `FeatureCollection` of points. Each feature carries
the event id, title, description, hazard, severity, magnitude, timestamps,
country code, and linked provider source records. A `meta` object reports the
match total, returned count, limit, offset, requested window, and generation
time.

`GET /api/v1/events/filters?from=...&to=...` returns facet counts for that
window. Hazard and severity facets include zero counts. The range block reports
the all-time total and earliest/latest event so the UI can distinguish an empty
window from an empty database.

## Analytics

`GET /api/v1/analytics?from=...&to=...` returns:

- an event summary with hazard, severity, provider, and daily aggregates;
- the BNPB CKAN `disaster_count` series by year and the latest ranked provinces;
- provider coverage counts for events, statistics, and facilities, joined with
  the persisted provider health record.

The statistics series comes from `disaster_statistics`; it is not synthesized
from event records or the reverse.

## Layers

Layer responses use the shape `{ data: FeatureCollection, meta: {...} }`.

- Facilities: active rows only. Filters: `bbox`, `types`, `limit`.
- Risk zones: filters `bbox`, `hazard`, `severity`, `limit`. Polygon features.
- Administrative areas: filters `bbox`, `level`, `limit`. Polygon features.

An empty layer is a valid response with `meta.total = 0`. The frontend renders
the empty state instead of inventing geometry.

## Spatial analysis

`GET /api/v1/analysis/radius` requires `lng`, `lat`, and accepts `radiusKm`
(1 to 500, default 50), `hazard`, `from`, and `to`.

It returns the analysis centre and radius, event counts by hazard and severity,
the nearest events, nearby active facilities, intersecting risk zones, and
administrative areas within the radius. Event counts respect the hazard and date
filters; facilities and risk zones are not filtered by hazard.

## Performance and caching

Event lists default to 3000 rows and cap at 5000. Layer endpoints cap at 5000
facilities, 2000 risk zones, and 1000 administrative areas. Prefer a bbox and a
date window over a full national query.

Responses set `Cache-Control`:

| Endpoint           | Max age  | Notes                                  |
| ------------------ | -------- | -------------------------------------- |
| `/events`          | 15 s     | `stale-while-revalidate` at least 30 s |
| `/events/:id`      | 15 s     | Same window                            |
| `/events/summary`  | 30 s     |                                        |
| `/events/filters`  | 60 s     |                                        |
| `/analytics`       | 60 s     | Statistics change only on ingestion    |
| `/layers/*`        | 300 s    | Base map layers change rarely          |
| `/analysis/radius` | 15 s     |                                        |
| `/meta` and health | no-store |                                        |

Nginx also applies an API GET micro-cache (15 seconds minimum, longer for
responses whose `Cache-Control` asks for it) and reports `X-Cache-Status: MISS`,
`HIT`, `BYPASS`, `STALE`, or `UPDATING`. Express emits an ETag, so conditional
requests can receive 304. Clients that need fresh data may send
`Cache-Control: no-cache` to bypass the Nginx cache.

## Rate limits and timeouts

The API allows 300 requests per 60 seconds per client by default. Health
endpoints and `OPTIONS` preflight requests are exempt. The response includes
`RateLimit-Limit`, `RateLimit-Remaining`, and `RateLimit-Reset`. Exceeding the
budget returns HTTP 429 with `code: rate_limited` and `Retry-After`.

The in-process counter is per API replica. Nginx also limits the edge to 20
requests per second with a burst of 40 per source address. Configure
`API_RATE_LIMIT_*` in `.env`; do not disable the limiter in production.

Database statements are capped by `DATABASE_STATEMENT_TIMEOUT_MS` (default 15 s).
Server request, header, and keep-alive timeouts are also bounded. A timeout is
reported as a normal error envelope, and the API does not hold the connection
open.

## Validation and errors

Query values are parsed with Zod before SQL execution. PostgreSQL values are
parameterized with `Prisma.sql`. Invalid parameters return HTTP 400. Unknown
events return HTTP 404. Malformed JSON returns `invalid_json`; an oversized body
returns `payload_too_large`. Other failures return a JSON envelope with `code`,
`message`, and `requestId`. Error responses are `no-store` and include the request
ID in both the body and the `x-request-id` header.

## Data sources

Event records come from BMKG, USGS, GDACS, and NASA FIRMS ingestion, deduplicated
by hazard, time bucket, spatial bucket, and earthquake magnitude. BNPB CKAN
statistics are annual province aggregates. Facilities would come from the OSM
adapter and risk zones and administrative areas require their own import; until
those tables contain rows, the corresponding layer responses are empty.
