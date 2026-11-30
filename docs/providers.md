# Provider verification and ingestion contracts

Verified on 2026-11-30 before adapter implementation.

This document records the official endpoint, authentication, rate limits, and
response fields used by each adapter. It also records the limits of what each
provider actually publishes.

No provider response is invented. Adapters are implemented against these
documented shapes. Automated tests use synthetic fixtures that carry the
documented field names and are labelled as fixtures, not live captures. Tests
never call external providers.

## Provider classes

The providers do not all publish the same record type:

| Provider      | Class     | Reason                                   |
| ------------- | --------- | ---------------------------------------- |
| BMKG          | Event     | Earthquake bulletins                     |
| BNPB CKAN     | Statistic | Aggregate disaster counts, no event feed |
| NASA FIRMS    | Event     | Satellite fire detections                |
| USGS          | Event     | Earthquake catalog                       |
| GDACS         | Event     | Multi-hazard disaster alerts             |
| OpenStreetMap | Facility  | Emergency facilities                     |

The pipeline therefore has three normalisation targets: events, statistics, and
facilities. Event deduplication applies to the event target.

## BMKG

Official documentation:

- https://data.bmkg.go.id/gempabumi/
- https://github.com/infoBMKG/data-gempabumi

Endpoints:

```text
https://data.bmkg.go.id/DataMKG/TEWS/autogempa.json
https://data.bmkg.go.id/DataMKG/TEWS/gempaterkini.json
```

Verified response shape:

```json
{
  "Infogempa": {
    "gempa": {
      "Tanggal": "30 Nov 2026",
      "Jam": "19:28:04 WIB",
      "DateTime": "2026-11-30T12:28:04+00:00",
      "Coordinates": "-5.34,104.59",
      "Lintang": "5.34 LS",
      "Bujur": "104.59 BT",
      "Magnitude": "4.1",
      "Kedalaman": "4 km",
      "Wilayah": "Pusat gempa berada di darat 19 km barat laut Tanggamus",
      "Potensi": "Gempa ini dirasakan untuk diteruskan pada masyarakat",
      "Dirasakan": "II - III Tanggamus",
      "Shakemap": "20261130192804.mmi.jpg"
    }
  }
}
```

`gempaterkini.json` uses the same item shape under
`Infogempa.gempa[]`.

Operational facts:

- No API key.
- Limit: 60 requests per minute per IP.
- Attribution to BMKG is mandatory.
- `DateTime` is UTC with an offset.
- `Coordinates` is latitude followed by longitude.
- `Kedalaman` is a string with a `km` suffix.
- `Potensi` can contain tsunami language or a felt-report statement.

Adapter mapping:

- Endpoint class: event.
- Two GET requests per run: latest event and recent M5.0+ list.
- 60 second cache TTL, 1 second minimum request interval.
- External ID: BMKG `DateTime` plus coordinates.
- Hazard: earthquake.
- Magnitude and depth parsed from the documented string fields.
- Geometry: point from `Coordinates`.
- Source URL: BMKG earthquake data page.

## BNPB CKAN

Official documentation:

- CKAN Action API: https://docs.ckan.org/en/latest/api/
- Portal: https://data.bnpb.go.id/
- Help page: https://data.bnpb.go.id/bantuan
- Instance package endpoint:
  https://data.bnpb.go.id/api/3/action/package_show?id=data-bencana-indonesia
- Instance data endpoint:
  https://data.bnpb.go.id/api/3/action/datastore_search?resource_id=5dfcae7e-acb3-4548-82b5-61d876ea478a&limit=2

Verified findings:

- The portal exposes the standard CKAN v3 Action API.
- `package_search`, `package_show`, and `datastore_search` return
  `{ "success": true, "result": ... }`.
- CKAN can return HTTP 200 with `"success": false`, so the adapter checks the
  success flag.
- The `data-bencana-indonesia` package contains aggregate annual statistics by
  province or regency. It does not contain event-level date, hazard, and
  coordinate records.
- The province resource `5dfcae7e-acb3-4548-82b5-61d876ea478a` has verified
  fields:
  - `Kode Wilayah Provinsi`
  - `Nama Provinsi`
  - `Latitude`
  - `Longitude`
  - `2010.0` through `2024.0`, each a yearly disaster count
- The package license is ODC-BY.

Adapter mapping:

- Endpoint class: statistic.
- Default package: `data-bencana-indonesia`.
- Default resource: `5dfcae7e-acb3-4548-82b5-61d876ea478a`.
- Fetches package metadata, then paginated `datastore_search` records.
- Metric: `disaster_count`.
- One statistic row per region and year.
- Geometry: province centroid from the documented latitude and longitude.
- Statistics are idempotent by provider, resource, region, metric, and year.
- No synthetic disaster events are created from aggregate statistics.

## NASA FIRMS

Official documentation:

- Area API: https://firms.modaps.eosdis.nasa.gov/api/area/
- API index: https://firms.modaps.eosdis.nasa.gov/api/
- MODIS and VIIRS attribute fields:
  https://www.earthdata.nasa.gov/data/tools/firms/active-fire-data-attributes-modis-viirs
- FIRMS FAQ: https://www.earthdata.nasa.gov/data/tools/firms/faq

Endpoint:

```text
https://firms.modaps.eosdis.nasa.gov/api/area/csv/{MAP_KEY}/{SOURCE}/{AREA}/{DAY_RANGE}/{DATE}
```

Verified parameters:

- `MAP_KEY`: free API key from FIRMS.
- `SOURCE`: `VIIRS_NOAA20_NRT`, `VIIRS_NOAA21_NRT`, `MODIS_NRT`,
  `VIIRS_SNPP_NRT`, or a standard-processing variant.
- `AREA`: `west,south,east,north` bounding box or `world`.
- `DAY_RANGE`: 1 through 5.
- `DATE`: optional `YYYY-MM-DD`; omitted means the most recent data.

Operational facts:

- MAP_KEY limit: 5000 transactions per 10 minute interval.
- FIRMS documentation notes that Suomi NPP production ceased on 2026-11-02.
  The default source is therefore `VIIRS_NOAA20_NRT`.
- CSV is returned directly, not JSON.
- FIRMS NRT data is a fire pixel centre, not an exact fire location.

Verified VIIRS fields:

```text
latitude, longitude, bright_ti4, scan, track, acq_date, acq_time,
satellite, instrument, confidence, version, bright_ti5, frp, daynight
```

MODIS uses `brightness`, `bright_t31`, and optionally `type` instead of the
VIIRS brightness columns. The adapter accepts both variants and requires
latitude, longitude, acquisition date, and acquisition time.

Adapter mapping:

- Endpoint class: event.
- Default bounding box: Indonesia `95,-11,141,6`.
- Default source: `VIIRS_NOAA20_NRT`.
- No MAP_KEY means the adapter is `unconfigured` and makes no request.
- Hazard: wildfire.
- Occurred time: UTC date plus `acq_time` (`HHMM`).
- External ID: source, acquisition date, acquisition time, satellite, and
  rounded coordinates.
- Severity from documented FRP value, with the thresholds recorded in code.
- Geometry: point at the documented pixel centre.

## USGS

Official documentation:

- FDSN event service:
  https://earthquake.usgs.gov/fdsnws/event/1/
- GeoJSON summary schema:
  https://earthquake.usgs.gov/earthquakes/feed/v1.0/geojson.php

Endpoint:

```text
https://earthquake.usgs.gov/fdsnws/event/1/query
```

Verified parameters:

- `format=geojson`
- `starttime`, `endtime` in ISO8601 UTC
- `minlatitude`, `maxlatitude`, `minlongitude`, `maxlongitude`
- `minmagnitude`
- `orderby=time`
- `limit` up to 20000

Verified response fields include:

```text
properties.mag, place, time, updated, url, alert, tsunami, sig,
status, magType, type, title
geometry.coordinates = [longitude, latitude, depth]
id
```

Operational facts:

- No API key.
- USGS recommends the real-time GeoJSON feeds for automated applications.
- The FDSN query endpoint is used here because it supports an Indonesia
  bounding box, magnitude threshold, and time window in one request.

Adapter mapping:

- Endpoint class: event.
- Default bbox: Indonesia `-11,95,6,141` as
  `minlatitude,minlongitude,maxlatitude,maxlongitude`.
- Default minimum magnitude: 4.5.
- Hazard: earthquake.
- External ID: USGS event id.
- Severity from the PAGER alert when present, otherwise magnitude.
- Geometry: point from the first two coordinates.
- Source URL: the USGS event page URL.
- Tsunami flag is available in the raw payload.

## GDACS

Official documentation:

- OpenAPI document:
  https://www.gdacs.org/gdacsapi/swagger/v1/swagger.json
- Swagger UI:
  https://www.gdacs.org/gdacsapi/swagger/index.html
- Official quick start:
  https://www.gdacs.org/Documents/2025/GDACS_API_quickstart_v1.pdf

Endpoint:

```text
https://www.gdacs.org/gdacsapi/api/Events/geteventlist/search
```

Verified parameters:

- `eventlist`: comma-separated event types. A live request with `EQ,TC`
  returned both types.
- `alertlevel`
- `fromDate`, `toDate`
- `country`
- `severity`
- `pageSize` with a maximum of 100
- `pageNumber`
- `caller`

Verified response is a GeoJSON FeatureCollection. Feature properties include:

```text
eventtype, eventid, episodeid, eventname, name, description,
htmldescription, alertlevel, alertscore, episodealertlevel,
episodealertscore, istemporary, iscurrent, country, iso3,
fromdate, todate, datemodified, source, sourceid,
severitydata.severity, severitydata.severitytext, severitydata.severityunit,
url.report, url.details, url.geometry, affectedcountries
```

Operational facts:

- No API key.
- At most 100 records per request; use `pageNumber` for more.
- Event types include `EQ`, `TC`, `FL`, `VO`, `DR`, and `WF`.
- Records are ordered by `todate` descending.

Adapter mapping:

- Endpoint class: event.
- Requests `EQ,TC,FL,VO,DR,WF` with page size 100.
- Filters to `iso3 === IDN` locally. The `country` parameter is not used
  because its matching semantics are not defined in the OpenAPI document.
- Hazard mapped from the GDACS event type.
- External ID: event type, event id, and episode id.
- Severity from alert level and severity data.
- Geometry: point from the feature geometry.
- Source URL: official GDACS report link.

## OpenStreetMap

Official documentation:

- Overpass API:
  https://wiki.openstreetmap.org/wiki/Overpass_API
- Overpass QL:
  https://wiki.openstreetmap.org/wiki/Overpass_API/Overpass_QL
- Emergency key:
  https://wiki.openstreetmap.org/wiki/Key:emergency
- Hospital tag:
  https://wiki.openstreetmap.org/wiki/Tag:amenity%3Dhospital
- Copyright and attribution:
  https://www.openstreetmap.org/copyright

Endpoint:

```text
https://overpass-api.de/api/interpreter
```

Request:

- `POST` with form field `data` containing an Overpass QL query.
- No API key.
- The response is JSON with `version`, `generator`, `osm3s`, and `elements`.
- Nodes carry `lat` and `lon`.
- Ways and relations can carry a `center` when queried with `out center`.

Usage policy for the main public instance:

- No more than 10,000 queries per day.
- No more than 1 GB downloaded per day.
- No more than 10 minutes total processing time per day.
- Regular applications are expected to stay below 100 queries and 10 MB per
  day.
- A unique `User-Agent` or `Referer` is required.
- No parallel scripts.
- Pause for 30 seconds after HTTP 429 or 406.
- Cache and rate-limit requests.
- ODbL attribution to OpenStreetMap contributors is required.

Facility tags used:

- `amenity=hospital`
- `amenity=clinic`
- `amenity=fire_station`

These are documented facility tags. OSM does not provide a national, stable
list of disaster shelters through this endpoint, so the adapter does not infer
shelter records.

Adapter mapping:

- Endpoint class: facility.
- Disabled by default to respect the public instance usage policy.
- When enabled, one query for the configured Indonesia bounding box.
- Minimum request interval: 60 seconds.
- Cache TTL: 24 hours.
- Facility upsert is idempotent by provider `osm` and OSM element type/id.
- Source URL points to the OSM element.
- Attribution remains with OpenStreetMap contributors under ODbL.

## Implementation constraints

- All outbound requests use a descriptive User-Agent.
- Retries use exponential backoff with jitter and honour `Retry-After`.
- Rate limits are per provider and run before every attempt.
- Cached responses are keyed by method, URL, and request body.
- Provider responses are schema-validated with Zod before normalisation.
- Ingestion runs, counts, errors, and provider health are persisted.
- Event sources are unique by provider and external ID.
- Events are deduplicated by hazard, time bucket, spatial bucket, and a
  magnitude bucket for earthquakes.
- Re-running the same batch does not create duplicate events or sources.
- Integration tests use a real PostGIS database and Redis, but a fake HTTP
  transport. External providers are not called from CI.
