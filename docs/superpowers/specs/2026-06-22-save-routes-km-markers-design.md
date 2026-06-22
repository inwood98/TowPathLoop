# Save Routes & KM Markers — Design Spec

**Date:** 2026-06-22
**Status:** Approved

---

## Overview

Two independent features added to TowPathLoop:

1. **Save routes** — persist favourite `RouteCandidate` objects to `localStorage` so they survive page refresh and appear in a dedicated panel section.
2. **KM markers** — numbered circle overlays on the map at every 1 km along the active route.

---

## Feature 1: Save Routes

### Data storage

- Key: `towpathloop:saved`
- Format: `JSON.stringify(RouteCandidate[])`
- `RouteCandidate` is fully JSON-serialisable (all fields are plain numbers, strings, or arrays thereof — no class instances or Dates).
- Max realistic payload: ~50 routes × ~500 track points × 3 numbers ≈ ~300 KB. Well within localStorage limits.

### New file: `src/lib/savedRoutes.ts`

Exports a single hook:

```ts
useSavedRoutes(): {
  saved: RouteCandidate[];
  saveRoute: (c: RouteCandidate) => void;
  unsaveRoute: (id: string) => void;
  isSaved: (id: string) => boolean;
}
```

- Initialises state from `localStorage` on mount.
- Writes back to `localStorage` on every mutation.
- Deduplicates by `id` on save (re-saving is a no-op).

### UI changes — `ControlPanel`

- Each candidate card gets a ⭐ toggle button (right-aligned in the card header).
  - Outlined star = not saved; filled star = saved.
  - Clicking calls `saveRoute` or `unsaveRoute`.
- A **"Saved"** section appears above the generated candidates list whenever `saved.length > 0`.
  - Visible on fresh page load even with no generated routes.
  - Each saved route card is identical in layout to a generated candidate card (distance, ascent, time, riverside %) plus the filled ⭐ to unsave.
  - Clicking a saved route card selects it exactly like a generated candidate — it becomes the `activeRoute` for editing and download.

### Changes to `App.tsx`

- Call `useSavedRoutes()` at the top level.
- Pass `saved`, `saveRoute`, `unsaveRoute`, `isSaved` down to `ControlPanel` as props.
- When a saved route is selected via `onSelect`, it must be present in `candidates`. Saved routes that are not in the current session's generated candidates are injected into the candidates array on load so selection, editing, and download work without special-casing.

### No changes to routing, editing, or GPX logic.

---

## Feature 2: KM Markers

### New component: `KmMarkers` (inside `MapView.tsx`)

```ts
function KmMarkers({ points }: { points: TrackPoint[] | null })
```

**Algorithm:**

1. Walk `points` accumulating haversine distance between consecutive points.
2. Each time cumulative distance crosses a 1000 m boundary (1 km, 2 km, …), interpolate the exact position on the segment and record it with its km label.
3. Render a Leaflet `Marker` at each position using a `DivIcon` with CSS class `km-marker`.

**Interpolation:** linear between the two track points that straddle the boundary — accurate enough given GPS point density.

**Rendering:**

```html
<div class="km-marker">2</div>
```

Styled in `index.css`:

```css
.km-marker {
  width: 20px;
  height: 20px;
  border-radius: 50%;
  background: #1e293b;
  color: #fff;
  font-size: 10px;
  font-weight: 600;
  display: flex;
  align-items: center;
  justify-content: center;
}
```

**Placement in `MapView`:**

```tsx
<KmMarkers points={routePoints} />
```

Added directly inside `<MapContainer>`, after the `<Polyline>`. No new props on `MapView` or `App`.

**Edge cases:**

- Routes under 1 km: no markers rendered (first boundary never crossed).
- `routePoints` is `null` or empty: component returns `null` immediately.
- Markers do not render during loading (no `routePoints` yet).

---

## File change summary

| File | Change |
|------|--------|
| `src/lib/savedRoutes.ts` | New — `useSavedRoutes` hook |
| `src/components/MapView.tsx` | Add `KmMarkers` component |
| `src/components/ControlPanel.tsx` | Add saved section + star buttons; new props |
| `src/App.tsx` | Wire `useSavedRoutes`; inject saved into candidates |
| `src/index.css` | Add `.km-marker` style |

---

## Out of scope

- Cloud sync or cross-device persistence.
- Route naming / renaming.
- KM marker toggle (always shown when route is active).
- Marker customisation (colour, size).
