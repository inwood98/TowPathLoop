# TowpathLoop — Create a new route

Date: 2026-06-22

Adds a way to build a route from scratch (loop or one-way), plus a lightweight
reset. Builds on the existing editing machinery (`reroute`, control points).

## 1. "New" reset

A **New** button (beside Generate) clears generated candidates, selection, and any
edit/create draft back to a clean slate, keeping the start / target / style inputs so
the user can immediately generate or build again.

## 2. Build-from-scratch mode

A **Create route** button enters a builder mode with an empty canvas:

- **Click the map** to append points one at a time; with 2+ points BRouter connects
  them along real paths.
- **Drag** a point to adjust; **click** a point to remove it.
- A **Close loop** checkbox: off = one-way A→B, on = returns to the first point.
- Live distance / ascent / elevation / GPX as the route grows. **Clear** empties it;
  **Done** finishes.

### Data model (`src/lib/editing.ts`)

```
interface DraftRoute { vertices: LatLon[]; closed: boolean }
draftControlPoints(d) = d.closed && vertices>=2 ? [...vertices, vertices[0]] : [...vertices]
appendVertex(d, p) / moveVertex(d, i, p) / deleteVertex(d, i)  // pure
```

The control points feed the existing `reroute()`. Robustness reuses the edit pattern:
if a new/moved point can't be routed to, the change is discarded with a note rather than
drawing a broken line. Fewer than 2 points → markers only, no path.

## 3. Integration

- App's `editMode` boolean becomes `mode: 'idle' | 'edit' | 'create'`.
- **On Done**, the built route is folded into the candidate list as a `kind: 'created'`
  `RouteCandidate` (carrying its control points), then selected — so it is drawn,
  downloadable, and re-editable exactly like a generated loop. Generating again clears it.
- `MapView` markers generalise to a single `{ points, draggable, startIndex }` shape with
  `onMapClick` / `onMarkerDrag` / `onMarkerClick`, covering idle (start pin only), edit
  (vias draggable, click-map inserts), and create (all vertices draggable, click-map
  appends).
- **Map auto-fit** now keys off the selected candidate (`fitKey`), so it fits on
  Generate / selection but no longer jumps on every edit or appended point.

## Architecture impact

- Changed: `editing.ts` (DraftRoute + helpers), `routing.ts` (`kind` on RouteCandidate),
  `App.tsx` (mode union, draft state, create handlers, fold-in on Done), `MapView.tsx`
  (generalised markers, fitKey), `ControlPanel.tsx` (New + Create route buttons, builder
  panel, Created label), `index.css` (builder styles).
- Verify: unit-check the draft helpers and a from-scratch reroute (loop and one-way);
  exercise create + New in the browser preview.

## Decisions

- Finished route folds into the candidate list as **Created** (reuses select/edit/download).
- Loop vs one-way is the **Close loop** checkbox.
- Auto-fit keys off selection, not every reroute (also smooths existing edit mode).
