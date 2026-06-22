# TowpathLoop

A local web app that turns a Garmin session target like **"6.5 km easy"** into a
round-trip running **loop** near Staines-upon-Thames, with a **GPX file** ready to
import into a Garmin Forerunner 970.

- **Round-trip loops** that start and finish at the same point, preferring
  footpaths / towpaths / parks.
- **Route style** picker — **Balanced** (closest to target), **Flattest** (least
  climbing, for easy days), or **Riverside** (hug nearby water).
- **Route editing** — drag pins to reshape a loop, click the map to add a via point,
  or click a pin to remove it; the route re-routes along real paths via BRouter.
- **Build from scratch** — *Create route* lets you click out your own points (loop or
  one-way) along real paths, then save it like any generated loop.
- **Pace → time** — set your pace in min/km and every route shows its estimated run time.
- **Leaflet map** (OpenStreetMap tiles) + **Chart.js elevation profile** (dark theme).
- **No paid APIs, no API keys.** Routing via the free [BRouter](https://brouter.de)
  public API; geocoding via [Nominatim](https://nominatim.openstreetmap.org); nearby
  water for the Riverside style via the [Overpass API](https://overpass-api.de).

## Run it

```bash
npm install
npm run dev
```

Then open the printed URL (default <http://localhost:5173>).

### Quick route smoke-test (no browser)

Confirms the generator returns valid candidate loops by calling BRouter directly:

```bash
npm run test:route                 # 6.5 km flattest loop from the default Staines start
npm run test:route 10 balanced     # 10 km, closest-to-target
npm run test:route 6.5 riverside   # 6.5 km, prefer water (uses Overpass)
```

## How to use

1. **Set a start point** — type a UK postcode (e.g. `TW18 4RH`) into the Start field,
   or click anywhere on the map.
2. **Enter a target distance** in km, your **Pace** in min/km (e.g. `5:30`), and pick a
   **Route style**: Balanced, Flattest (easy days), or Riverside. Each route then shows
   its estimated run time at that pace.
3. Click **Generate loops**. The app grows 2–3 candidate loops, each shown with its
   actual distance, total ascent, and — in Riverside mode — what share of the loop runs
   alongside water. Click one to preview it on the map and see its elevation profile.
4. **Optionally edit it** — click **Edit route**, then drag the pins to reshape, click
   the map to add a "pass through here" point, or click a pin to remove it. The loop
   re-routes along real paths after each change. **Reset** reverts; **Done** keeps your
   edits.
5. Click **Download GPX** to save the selected (or edited) loop.

**Build a route from scratch:** click **Create route**, then click the map to drop
points one at a time (BRouter connects them along real paths). Tick **Close loop** to
return to your first point, or leave it off for a one-way A→B route. Drag points to
adjust, click a point to remove it. Clicked the wrong spot? **Undo** (⌘Z / Ctrl+Z) and
**Redo** (⌘⇧Z / Ctrl+Y) step through your changes. When you're happy, **Done** — your
route joins the list as a **Created** route you can download or edit. **New** clears
everything to start over.

## Import the GPX into Garmin Connect

1. Go to **Garmin Connect** (web) → **Training & Planning → Courses**.
2. Click **Import**, choose the downloaded `.gpx` file, and save the course.
3. Open the course and **Send to Device** to push it to your Forerunner 970.
4. On the watch: **Navigate / Courses → select the course → Do Course**.

## How it works

### Round-trip algorithm (`src/lib/routing.ts`)

- Base radius `r0 = targetKm / (2π)`.
- For several **seed bearings** (45°, 135°, 225°, 315°) it places 3 waypoints on a
  circle of radius `r` around the start (offset bearings +90/+180/+270 from the seed)
  so the route closes back on itself.
- It routes `start → wp1 → wp2 → wp3 → start` through BRouter, measures the returned
  distance, and **binary-searches `r`** within `[0.6·r0, 1.6·r0]` (max ~6 iterations)
  until the total distance is within **±6%** of target. The best candidate per seed
  bearing is kept.
- The BRouter GPX response is parsed for trackpoint lat/lon/elevation to compute total
  distance, total ascent, and to draw the polyline.
- **Ranking** depends on the chosen Route style:
  - *Balanced* — closest to target distance.
  - *Flattest* — among in-tolerance candidates, lowest total ascent first.
  - *Riverside* — among in-tolerance candidates, highest riverside fraction first.
- Candidates that dead-end or fail to route are discarded; whatever valid loops exist
  are still returned.

All tunable values (tolerance, radius bounds, seed bearings, profile name) are named
constants at the top of `src/lib/routing.ts`.

### Riverside style (`src/lib/water.ts`)

When the Riverside style is selected, the app first asks the **Overpass API** for
rivers / canals / streams / water bodies near the start. It then:

- **aims the seed bearings at the nearest water** (instead of the fixed 45/135/225/315°),
  so loops grow toward and along the water; and
- **scores each candidate** by its *riverside fraction* — the share of trackpoints within
  `RIVER_PROXIMITY_M` (~35 m) of a waterway — and ranks the most riverside loop first.

Overpass mirrors are often briefly overloaded (HTTP 429/504), so requests retry a few
times with backoff. If no water is found (or Overpass is unreachable), it falls back to
the standard seeds and says so — generation never breaks.

### Route editing (`src/lib/editing.ts`)

A route is defined by **control points** `[start, …vias, start]`; BRouter fills the path
between them. Each generated loop keeps the control points it was grown from. In edit
mode, dragging a pin (`moveVia`), clicking the map (`insertVia`), or clicking a pin
(`deleteVia`) updates the control points and re-routes through BRouter (on drag-*end*, to
bound API calls). Distance, ascent, the elevation chart, and the GPX all recompute from
the edited path. Once edited, a route is shown as **Edited** — the style label no longer
applies.

**Building from scratch** reuses the same idea: a `DraftRoute = { vertices, closed }`,
where the BRouter control points are `closed ? [...vertices, vertices[0]] : vertices`.
Clicking the map appends a vertex, and the draft re-routes once it has two points. On
**Done**, the built route is folded into the list as a `kind: 'created'` route, so it is
selectable, editable, and downloadable exactly like a generated loop.

### BRouter profile

`BROUTER_PROFILES = ['trekking', 'hiking-beta', 'shortest']` — the app tries `trekking`
first and falls back in order if a profile errors. Edit this one constant to change it.

### CORS — Vite dev proxy

Browser requests to `brouter.de`, Nominatim, and Overpass can be blocked by CORS, so the
dev server proxies them (see `server.proxy` in `vite.config.ts`):

| App request             | Proxied to                                       |
| ----------------------- | ------------------------------------------------ |
| `/brouter/brouter`      | `https://brouter.de/brouter`                     |
| `/nominatim/search`     | `https://nominatim.openstreetmap.org/search`     |
| `/overpass/api/interpreter` | `https://overpass-api.de/api/interpreter`    |

The proxy also attaches a descriptive `User-Agent` (and `Referer` for Nominatim) per each
service's usage policy — Overpass in particular returns `406` without one. Everything
stays same-origin in the browser, so no CORS issues.

## Tech

Vite + React + TypeScript · react-leaflet + Leaflet · Chart.js + react-chartjs-2.
