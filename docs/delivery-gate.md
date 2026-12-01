# Delivery gate report

Date: 2026-12-01. Scope: DisasterMap Indonesia national map, analytics,
inspector, spatial analysis, disaster read API, and design system.

Result: **PASS**. No FAIL items.

## Hard Gate

| Rule                             | Status | Evidence                                                                                                                                                                                                                                                                                |
| -------------------------------- | ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R-02 em dash                     | PASS   | `grep` over `apps/web/src`, `apps/api/src`, and `packages/shared/src` found no em dash. Copy uses commas, periods, colons, and middle dots.                                                                                                                                             |
| R-03 mobile                      | PASS   | 390px and 320px iframe previews had `scrollWidth === innerWidth`; drawers, filters, charts, and status bar fit without horizontal overflow.                                                                                                                                             |
| R-17 data and numbers            | PASS   | Counts, event totals, annual statistics, provider records, and analysis results all come from `/api/v1` or PostGIS. No hardcoded statistics.                                                                                                                                            |
| R-18 testimonials                | PASS   | No testimonials, avatars, invented names, or fictional reviews exist.                                                                                                                                                                                                                   |
| R-23 visual assets               | PASS   | No generated logo or avatar was added. The wordmark is text. Provider metadata is limited to documented names and URLs.                                                                                                                                                                 |
| R-24 navigation                  | PASS   | National map `/`, analytics `/analytics`, and sources `/analytics#data-sources` all resolve. The sources anchor is in the analytics page.                                                                                                                                               |
| R-25 contrast                    | PASS   | Token contrast checked: ink on paper 14.26:1, muted on paper 5.32:1, accent on paper 5.20:1, on-accent on accent 5.71:1, all dark-theme text pairs above 5.5:1.                                                                                                                         |
| R-26 interactive elements        | PASS   | Theme, filters, date presets, custom dates, search, clear, source checkboxes, layer toggles, event rows, map zoom, reset, cluster expansion, marker selection, inspector tabs, copy, analysis presets, coordinate form, clear actions, retry, and external source links were exercised. |
| R-27 UI states                   | PASS   | Loading, empty, and error states exist for map events, analytics, event index, filter facets, layer requests, and spatial analysis. API-down and no-match states were observed.                                                                                                         |
| R-28 FAQ                         | PASS   | No FAQ section was created.                                                                                                                                                                                                                                                             |
| R-32 keyboard                    | PASS   | Tab order follows header, rail tabs, filters, map controls, and inspector. Focus rings are visible. Escape cancels point picking and closes drawers and selection. Event rows and a coordinate form provide keyboard alternatives to map markers.                                       |
| R-33 no patch scripts            | PASS   | No external script rewrites CSS or source. Features were implemented in source files.                                                                                                                                                                                                   |
| R-34 themes                      | PASS   | Light and dark themes were both loaded in production. Map style, controls, charts, status badges, inputs, and focus states remain usable. Theme choice persists across reload.                                                                                                          |
| R-35 verify before delivery      | PASS   | Web production build, workspace typecheck, workspace tests, API tests, lint, Docker API image, Docker web image, and browser click-through were run. See the verification log below.                                                                                                    |
| R-36 fabricated claims           | PASS   | No security, compliance, performance, or customer claims exist. Provider health errors are shown as recorded.                                                                                                                                                                           |
| R-37 design direction            | PASS   | `DESIGN.md` declares the field command direction and dials ENERGY 1 / RHYTHM 2 / MOTION 1.                                                                                                                                                                                              |
| R-38 real content or placeholder | PASS   | Event and statistic content is sourced from APIs. Empty facility, risk-zone, and administrative layers are explicitly labeled as empty, not simulated.                                                                                                                                  |

## Purpose Gate

| Rule                     | Status | Evidence                                                                                                                                                    |
| ------------------------ | ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R-01 color and gradients | PASS   | The only gradients are the data heatmap and chart area fill. Brand chrome uses solid paper, ink, petrol, and one signal orange. Reasons are in `DESIGN.md`. |
| R-04 icons               | PASS   | Icons are custom 24px glyphs matched to hazards, layers, filters, and actions. No sparkle, star, magic, or generic icon library was used.                   |
| R-06 typography          | PASS   | Barlow Condensed for field-signage headings, Barlow for UI, IBM Plex Mono for coordinates and values. Reasons are in `DESIGN.md`.                           |
| R-07 background          | PASS   | No decorative grid or graph paper. Chart gridlines are functional axes. The map is the only map surface.                                                    |
| R-08 button arrows       | PASS   | No decorative arrows were added. The external-link icon appears only on links that leave the app.                                                           |
| R-09 badges              | PASS   | Status badges are used only for real provider health states. They have a 2px radius and no glow.                                                            |
| R-10 glassmorphism       | PASS   | No backdrop blur or glass panels. Mobile drawers use opaque surfaces.                                                                                       |
| R-12 shadow              | PASS   | No decorative shadows. Surfaces use hairline rules and elevation is conveyed by layout.                                                                     |
| R-13 glow                | PASS   | The heatmap is a data-density layer, not UI glow. No card, button, badge, or border glow.                                                                   |
| R-14 feature cards       | PASS   | Analytics uses unequal chart bands. No repeated feature-card grid.                                                                                          |
| R-19 animation           | PASS   | Motion is limited to hover and focus transitions, drawer slides, and camera moves on selection. `prefers-reduced-motion` removes camera animation.          |
| R-22 illustrations       | PASS   | No stock or generated illustrations. The interface uses real map data and charts.                                                                           |

## Liveliness

| Check                  | Status | Evidence                                                                                                                  |
| ---------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------- |
| Dials explicit         | PASS   | `DESIGN.md`: ENERGY 1 / RHYTHM 2 / MOTION 1.                                                                              |
| Output matches dials   | PASS   | Calm map chrome; analytics uses asymmetric 8/4 and 6/6 bands; motion is restrained.                                       |
| Focal point per screen | PASS   | Map cohorts and selected marker on the map; headline and KPI band on analytics.                                           |
| Structural whitespace  | PASS   | Rails, map edges, and unequal chart bands use space to separate functions rather than fill it.                            |
| One deliberate accent  | PASS   | Signal orange marks active controls, selected markers, and heat density. Hazard families are data encoding.               |
| Identity motif         | PASS   | Numbered instrument labels (`01 / SEARCH`) plus mono coordinates, timestamps, and counts repeat across map and analytics. |
| Design Read declared   | PASS   | `DESIGN.md` opens with the read: national operations surface for analysts and duty officers.                              |

## Craftsmanship and Quality Locks

| Rule                           | Status | Evidence                                                                                                                                  |
| ------------------------------ | ------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| C-1 intentionality             | PASS   | One-line reasons for palette, type, layout, motion, panels, and map encoding are in `DESIGN.md`.                                          |
| C-2 functional completeness    | PASS   | No dead control remains. Empty data layers are labeled; copy failure is reported; retry buttons call real query refetches.                |
| C-3 content-driven composition | PASS   | Sections serve the map workflow, analytics evidence, provider coverage, and caveats. No template marketing sections.                      |
| C-4 resilience                 | PASS   | Empty, loading, error, both themes, 320px and 390px widths, reduced motion, and keyboard flows were exercised.                            |
| C-5 evidence over claims       | PASS   | All claims are links to provider sources or values queried from the API.                                                                  |
| R-05 layout                    | PASS   | Map-focused three-part workspace; analytics uses varied bands. No hero, pricing, bento, or three-step template.                           |
| R-11 radius                    | PASS   | 2px panel and control radius, 4px drawer shadow only. No pill buttons, cards, inputs, or badges.                                          |
| R-15 CTA                       | PASS   | Actions are specific: Apply dates, Analyze this radius, Pick point on map, Open source record, Retry request.                             |
| R-16 buzzwords                 | PASS   | No AI, seamless, revolutionary, cutting-edge, or similar marketing language.                                                              |
| R-20 identity                  | PASS   | Field command cartography with paper and ink, numbered instrument labels, and hazard-family encoding.                                     |
| R-21 dark mode                 | PASS   | Dark default is justified for 24/7 duty use. A working light theme is shipped and verified.                                               |
| R-29 palette                   | PASS   | Ink, paper, and petrol are core colors plus signal orange. Hazard colors are a separate categorical data scale documented in `DESIGN.md`. |
| R-30 originality               | PASS   | No product clone. The composition follows an operations map with a filter rail and inspector.                                             |
| R-31 reasons                   | PASS   | `DESIGN.md` records the design read, dials, palette, typography, layout, interaction, and data honesty reasons.                           |

## Verification log

- `pnpm typecheck`: all 9 workspaces passed.
- `pnpm test`: 12 API tests, 39 ingestion tests, 11 database tests, 6 shared tests, 8 config tests, 3 Redis tests, 7 worker tests passed.
- `pnpm --filter @disastermap/web build`: production build passed, routes `/`, `/analytics`, and `/healthz` emitted.
- `docker compose build web api`: both images built successfully. Web build copied the MapLibre worker through `prebuild`.
- `pnpm lint`: exit 0. Remaining warnings are intentional CSS overrides of MapLibre controls, reduced-motion overrides, and selector specificity warnings.
- API readiness: PostgreSQL 17.11, PostGIS 3.6, and Redis all up.
- Live data at verification time: 137 stored events, 130 in the last 30 days, 570 BNPB province-year statistics.
- Browser click-through: theme persistence, filter presets, custom date range, hazard filter, severity filter, source filter, layer toggles, event index selection, marker selection, cluster expansion, map zoom and reset, inspector tabs, copy failure state, radius presets, coordinate entry, point-picking cancel, analysis clear, analytics windows, data tables, source deep link, API-down map error, API-down analytics error, retry recovery, external BMKG source link, mobile drawers, and mobile focus restoration.
- Known data limitation: facilities, risk zones, and administrative boundaries are empty in the current database. The OSM adapter was attempted and the recorded provider health shows an Overpass HTTP 502. The UI labels these layers as empty rather than creating geometry.
