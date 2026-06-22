# TowpathLoop — River preference & route editing

Date: 2026-06-22

Two features added together to the existing round-trip generator.

## 1. Route style picker

Replace the boolean **Keep it flat** checkbox with a single mutually-exclusive
**Route style** picker:

- **Balanced** — closest to target distance (today's `keepFlat = false`).
- **Flattest** — lowest ascent among in-tolerance loops (today's `keepFlat = true`).
- **Riverside** — prefer loops that hug nearby water (new).

A `RouteStyle = 'balanced' | 'flattest' | 'riverside'` value flows into generation
and ranking. No existing behaviour is lost.

## 2. Riverside preference

Detect water rather than hardcode the Thames, so it works for any waterside near
the start.

- **`src/lib/water.ts`** queries the free **Overpass API** (`/overpass` Vite proxy)
  for `waterway=river|canal|stream` and `natural=water` within a radius around the
  start sized to the target distance. `out geom;` returns inline geometry, parsed to
  `LatLon[][]` polylines.
- **Seed biasing:** in Riverside mode the four fixed seed bearings are replaced by a
  fan aimed at the nearest water (`waterBearing + RIVERSIDE_SEED_SPREAD`), so loops
  grow toward and along the water.
- **Scoring:** each candidate gets a `riversideFraction` — share of trackpoints within
  `RIVER_PROXIMITY_M` (~35 m) of any fetched waterway vertex.
- **Ranking:** Riverside mode sorts in-tolerance candidates by highest
  `riversideFraction`.
- **Fallback:** if Overpass returns no water or errors, fall back to standard seeds and
  surface a quiet note. Generation never breaks.

New constants: `OVERPASS_BASE`, `RIVER_PROXIMITY_M`, `RIVERSIDE_SEED_SPREAD`,
`WATER_SEARCH_BUFFER`.

## 3. Route editing (drag-to-reshape + via-points)

Both interactions share one model: a route is defined by **control points**
`[start, ...vias, start]`; BRouter fills the path between them.

- Each generated candidate now retains the **control waypoints** it was grown from
  (`controlPoints`), which seed editing.
- **`src/lib/editing.ts`** holds pure control-point ops: `insertVia`, `moveVia`,
  `deleteVia`, and `reroute` (re-route through control points, parse, recompute
  distance/ascent → `EditableRoute`).
- An **Edit route** toggle on the selected route enters edit mode:
  - **Drag** a via pin → re-route on **drag-end** (one BRouter call per drag).
  - **Click the route line** → insert a via at the nearest segment, then re-route.
  - **Click a via pin** → delete it, then re-route.
  - **Reset** → revert to the generated loop.
  - **Done** → keep the edited geometry as the active route.
- Start-setting (map click / postcode) is disabled while editing.
- After any edit, distance / ascent / elevation chart / GPX recompute. A small
  "re-routing…" indicator shows during the BRouter call. Edited routes are labelled
  **Edited** — the original style label no longer applies.

## Architecture impact

- New: `src/lib/water.ts`, `src/lib/editing.ts`; `EditableRoute` type; geo helpers
  `bearingBetween`, point-to-segment distance.
- Changed: `routing.ts` (style-aware seeds, riverside ranking, retain control points),
  `App.tsx` (routeStyle + edit state, active-route selection), `MapView.tsx`
  (draggable via markers, line-click insert), `ControlPanel.tsx` (style picker, edit
  controls, riverside %), `vite.config.ts` (+`/overpass` proxy).
- Verify: extend `npm run test:route` with a riverside run from Staines (prints
  riverside fractions); logic-check editing ops and riverside ranking; exercise edit
  mode in the browser preview.

## Decisions

- Re-route on drag-**end**, not live, to bound BRouter calls.
- Editing detaches a route from its style; it shows as **Edited**.
- Overpass is proxied through Vite like BRouter/Nominatim (CORS + descriptive headers).
