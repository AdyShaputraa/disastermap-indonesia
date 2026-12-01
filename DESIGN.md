# DisasterMap Indonesia: design direction

## Design read

National disaster operations surface for analysts, logistics staff, and duty
officers. The interface is a working instrument, not a marketing site: the map
is the primary surface, the chrome is quiet, and every number is traceable to an
API record.

Dial: **ENERGY 1 / RHYTHM 2 / MOTION 1**

- ENERGY 1: calm, compact, no decorative noise. The map and hazard colors carry
  the visual weight.
- RHYTHM 2: the map workspace is deliberately steady. The analytics page uses
  asymmetric chart rows so it does not repeat the map layout.
- MOTION 1: hover and focus transitions only, plus camera moves on selection.
  `prefers-reduced-motion` turns camera moves into jumps.

## Identity

Field command cartography. The visual language borrows from printed operational
maps: warm paper in light mode, ink panels in dark mode, hairline rules, squared
corners, numbered section labels, and coordinates and timestamps set in
monospace. No glass, no glow, no decorative gradients.

The identity motif is the numbered instrument label (`01 / HAZARDS`,
`02 / WINDOW`) paired with the coordinate readout. It repeats on the filter rail,
the inspector, and the analytics sections, so the interface feels like one
instrument rather than a collection of cards.

## Palette

| Token   | Light     | Dark      | Reason                                                                            |
| ------- | --------- | --------- | --------------------------------------------------------------------------------- |
| paper   | `#F2EEE3` | `#0B1210` | Warm paper for field print, ink for a 24/7 duty room.                             |
| surface | `#FAF7EF` | `#111A17` | Opaque panel surfaces. Map chrome must not look like glass.                       |
| ink     | `#17211C` | `#E9E4D7` | Primary text with a warm, non-clinical cast.                                      |
| muted   | `#59645D` | `#A4AFA8` | Secondary labels, checked for AA contrast.                                        |
| rule    | `#D2CBB9` | `#2B3934` | Hairline separators.                                                              |
| accent  | `#A8431C` | `#F07A43` | Signal orange marks selection and the active control. One accent, used sparingly. |
| petrol  | `#245A53` | `#6FB4A8` | Institutional secondary tone for links and map facilities.                        |

Hazard colors are **data encoding**, not brand chrome. They are grouped into
three response families so the map remains scannable without a rainbow:

| Family        | Hazards                                | Light     | Dark      |
| ------------- | -------------------------------------- | --------- | --------- |
| Seismic       | earthquake, tsunami, volcanic eruption | `#A7772B` | `#D6A44E` |
| Water         | flood, cyclone                         | `#3E718E` | `#6FA3C0` |
| Land and fire | landslide, wildfire, drought           | `#A34E31` | `#D07A58` |
| Other         | other                                  | `#66736B` | `#93A49A` |

Severity is encoded with marker size and a labelled severity meter, never color
alone. Heatmap density uses a single orange ramp derived from the accent.

## Typography

- **Barlow Condensed**: headings, the wordmark, chart totals. Condensed grotesque
  reads as field signage and keeps long Indonesian place names from bloating the
  chrome.
- **Barlow**: body and controls. Wide enough for form labels and table rows.
- **IBM Plex Mono**: coordinates, timestamps, counts, source identifiers. These
  are scanned as values, so tabular figures and a mono rhythm help.

Body copy is 14 to 16px with 1.5 line height. Operational metadata is 11 to 12px
mono with tabular numbers. No display type inside dense panels.

## Layout

- The map workspace is a three-part instrument at large widths: filter rail,
  map, inspector. At smaller widths the rails become drawers so the map holds the
  full viewport.
- The inspector always answers one of two questions: what happened here, or what
  is inside this radius. It does not mix both at once.
- Analytics is a sequence of deliberately unequal chart bands, not a uniform card
  grid: activity (wide), hazard mix (narrow), annual series (half), provinces
  (half), source coverage (full).
- Controls use 44px minimum targets. Panels have 2px corners, never pill shapes.
- Shadows appear only on mobile drawers, where elevation communicates that the
  map is still behind the sheet.

## Interaction

- Selecting a marker or a row in the keyboard-accessible event list opens the
  event inspector and moves the camera with `flyTo` (or `jumpTo` under reduced
  motion).
- The spatial analysis mode is explicit: arm point picking, click the map, then
  inspect the radius. This avoids accidental queries while panning.
- Map layers are toggles with visible state, counts, and honest empty states when
  a layer has no stored records.
- Both themes are first class. The basemap switches with the theme; all custom
  layers reinstall after the style loads.

## Data honesty

All event, statistic, facility, provider health, and spatial-analysis values come
from the API and PostGIS. There are no seeded demo events, invented provinces, or
decorative testimonials. Empty layers say they are empty. Counts are labelled
with their source and time window.
