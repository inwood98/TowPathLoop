# Save Routes & KM Markers Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add localStorage-backed route saving with a star UI and per-km numbered circle overlays on the map.

**Architecture:** Two independent features. Save routes: a `useSavedRoutes` hook owns all read/write to `localStorage`; App wires saved routes into the candidate selection flow; ControlPanel renders a Saved section + star toggles. KM markers: a pure `computeKmPositions` function in `geo.ts` walks the track; a `KmMarkers` React component inside `MapView` renders Leaflet DivIcon circles.

**Tech Stack:** React 18, TypeScript, Leaflet / react-leaflet, Vitest (added here), localStorage

## Global Constraints

- No new runtime dependencies beyond `vitest` (dev-only).
- All new code in TypeScript with strict types — no `any`.
- Follow existing code style: named exports, no default exports from lib files.
- `localStorage` key: `towpathloop:saved` (exact string).
- Star button must not propagate click to the parent candidate `<li>` click handler.

---

## File Map

| File | Action | Responsibility |
|------|--------|----------------|
| `src/lib/savedRoutes.ts` | Create | Pure save/load functions + `useSavedRoutes` hook |
| `src/lib/geo.ts` | Modify | Add `computeKmPositions` pure function |
| `src/lib/savedRoutes.test.ts` | Create | Tests for pure save functions |
| `src/lib/geo.test.ts` | Create | Tests for `computeKmPositions` |
| `src/components/MapView.tsx` | Modify | Add `KmMarkers` component |
| `src/components/ControlPanel.tsx` | Modify | Add saved section + star buttons + 4 new props |
| `src/App.tsx` | Modify | Wire `useSavedRoutes`; pass saved to ControlPanel |
| `src/index.css` | Modify | Add `.km-marker` and `.star` styles |
| `package.json` | Modify | Add `vitest` dev dep + `"test"` script |

---

## Task 1: Vitest setup + `savedRoutes.ts` pure functions + tests

**Files:**
- Modify: `package.json`
- Create: `src/lib/savedRoutes.ts`
- Create: `src/lib/savedRoutes.test.ts`

**Interfaces:**
- Produces:
  - `loadSaved(): RouteCandidate[]`
  - `storeSaved(routes: RouteCandidate[]): void`
  - `addToSaved(routes: RouteCandidate[], candidate: RouteCandidate): RouteCandidate[]`
  - `removeFromSaved(routes: RouteCandidate[], id: string): RouteCandidate[]`
  - `useSavedRoutes(): { saved: RouteCandidate[]; saveRoute(c: RouteCandidate): void; unsaveRoute(id: string): void; isSaved(id: string): boolean }`

- [ ] **Step 1: Install Vitest**

```bash
npm install --save-dev vitest
```

Expected output: `added 1 package` (or similar, no errors).

- [ ] **Step 2: Add test script to `package.json`**

In `package.json`, add `"test": "vitest run"` to the `scripts` block:

```json
"scripts": {
  "dev": "vite",
  "build": "tsc -b && vite build",
  "preview": "vite preview",
  "test": "vitest run",
  "test:route": "node scripts/run-test.mjs"
},
```

- [ ] **Step 3: Write failing tests for pure functions**

Create `src/lib/savedRoutes.test.ts`:

```typescript
import { describe, it, expect } from 'vitest';
import { addToSaved, removeFromSaved } from './savedRoutes';
import type { RouteCandidate } from './routing';

function makeRoute(id: string): RouteCandidate {
  return {
    id,
    kind: 'generated',
    seedBearing: 0,
    profile: 'foot',
    points: [{ lat: 51.4, lon: -0.5, ele: 10 }],
    controlPoints: [{ lat: 51.4, lon: -0.5 }],
    distanceM: 5000,
    ascentM: 20,
  };
}

describe('addToSaved', () => {
  it('adds a new route to an empty list', () => {
    const result = addToSaved([], makeRoute('a'));
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe('a');
  });

  it('appends to an existing list', () => {
    const result = addToSaved([makeRoute('a')], makeRoute('b'));
    expect(result).toHaveLength(2);
    expect(result[1].id).toBe('b');
  });

  it('is a no-op when the route id is already present', () => {
    const existing = [makeRoute('a')];
    const result = addToSaved(existing, makeRoute('a'));
    expect(result).toHaveLength(1);
  });

  it('does not mutate the input array', () => {
    const input: RouteCandidate[] = [];
    addToSaved(input, makeRoute('a'));
    expect(input).toHaveLength(0);
  });
});

describe('removeFromSaved', () => {
  it('removes a route by id', () => {
    const routes = [makeRoute('a'), makeRoute('b')];
    const result = removeFromSaved(routes, 'a');
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe('b');
  });

  it('is a no-op when id is not present', () => {
    const routes = [makeRoute('a')];
    const result = removeFromSaved(routes, 'z');
    expect(result).toHaveLength(1);
  });

  it('does not mutate the input array', () => {
    const input = [makeRoute('a')];
    removeFromSaved(input, 'a');
    expect(input).toHaveLength(1);
  });
});
```

- [ ] **Step 4: Run tests — expect them to FAIL**

```bash
npm test
```

Expected: FAIL with `Cannot find module './savedRoutes'`.

- [ ] **Step 5: Create `src/lib/savedRoutes.ts`**

```typescript
import { useState, useCallback } from 'react';
import type { RouteCandidate } from './routing';

const STORAGE_KEY = 'towpathloop:saved';

export function loadSaved(): RouteCandidate[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    return JSON.parse(raw) as RouteCandidate[];
  } catch {
    return [];
  }
}

export function storeSaved(routes: RouteCandidate[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(routes));
  } catch {
    // localStorage full or unavailable — fail silently
  }
}

export function addToSaved(
  routes: RouteCandidate[],
  candidate: RouteCandidate,
): RouteCandidate[] {
  if (routes.some((r) => r.id === candidate.id)) return routes;
  return [...routes, candidate];
}

export function removeFromSaved(routes: RouteCandidate[], id: string): RouteCandidate[] {
  return routes.filter((r) => r.id !== id);
}

export function useSavedRoutes() {
  const [saved, setSaved] = useState<RouteCandidate[]>(() => loadSaved());

  const saveRoute = useCallback((candidate: RouteCandidate) => {
    setSaved((prev) => {
      const next = addToSaved(prev, candidate);
      storeSaved(next);
      return next;
    });
  }, []);

  const unsaveRoute = useCallback((id: string) => {
    setSaved((prev) => {
      const next = removeFromSaved(prev, id);
      storeSaved(next);
      return next;
    });
  }, []);

  const isSaved = useCallback((id: string) => saved.some((r) => r.id === id), [saved]);

  return { saved, saveRoute, unsaveRoute, isSaved };
}
```

- [ ] **Step 6: Run tests — expect them to PASS**

```bash
npm test
```

Expected: all 7 tests pass, 0 failures.

- [ ] **Step 7: Commit**

```bash
git add package.json package-lock.json src/lib/savedRoutes.ts src/lib/savedRoutes.test.ts
git commit -m "feat: add useSavedRoutes hook with localStorage persistence"
```

---

## Task 2: `computeKmPositions` in `geo.ts` + tests

**Files:**
- Modify: `src/lib/geo.ts`
- Create: `src/lib/geo.test.ts`

**Interfaces:**
- Consumes: `haversineMeters(a: LatLon, b: LatLon): number` (already in `geo.ts`)
- Produces: `computeKmPositions(points: TrackPoint[]): Array<{ lat: number; lon: number; km: number }>`

- [ ] **Step 1: Write failing tests**

Create `src/lib/geo.test.ts`:

```typescript
import { describe, it, expect } from 'vitest';
import { computeKmPositions } from './geo';
import type { TrackPoint } from './geo';

function pt(lat: number, lon = 0, ele = 0): TrackPoint {
  return { lat, lon, ele };
}

describe('computeKmPositions', () => {
  it('returns empty array for 0 points', () => {
    expect(computeKmPositions([])).toEqual([]);
  });

  it('returns empty array for 1 point', () => {
    expect(computeKmPositions([pt(51.0)])).toEqual([]);
  });

  it('returns no markers for a route under 1 km', () => {
    // ~500 m north-south (0.0045° lat ≈ 500 m)
    expect(computeKmPositions([pt(51.0), pt(51.0045)])).toHaveLength(0);
  });

  it('returns 1 marker at km=1 for a ~1.5 km route', () => {
    // 0.0135° lat ≈ 1500 m
    const result = computeKmPositions([pt(51.0), pt(51.0135)]);
    expect(result).toHaveLength(1);
    expect(result[0].km).toBe(1);
  });

  it('returns markers at km 1 and 2 for a ~2.5 km route', () => {
    // 0.0225° lat ≈ 2500 m
    const result = computeKmPositions([pt(51.0), pt(51.0225)]);
    expect(result).toHaveLength(2);
    expect(result[0].km).toBe(1);
    expect(result[1].km).toBe(2);
  });

  it('interpolated position lies between start and end', () => {
    const result = computeKmPositions([pt(51.0), pt(51.0225)]);
    expect(result[0].lat).toBeGreaterThan(51.0);
    expect(result[0].lat).toBeLessThan(51.0225);
  });
});
```

- [ ] **Step 2: Run tests — expect them to FAIL**

```bash
npm test
```

Expected: FAIL with `computeKmPositions is not a function`.

- [ ] **Step 3: Add `computeKmPositions` to `src/lib/geo.ts`**

Append to the end of `src/lib/geo.ts`:

```typescript
/**
 * Walk the track and return the interpolated lat/lon at each 1 km boundary.
 * Returns one entry per km crossed (km=1, km=2, …). Empty if route < 1 km.
 */
export function computeKmPositions(
  points: TrackPoint[],
): Array<{ lat: number; lon: number; km: number }> {
  if (points.length < 2) return [];
  const result: Array<{ lat: number; lon: number; km: number }> = [];
  let accumulated = 0;
  let nextKm = 1;

  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const segLen = haversineMeters(a, b);

    while (nextKm * 1000 <= accumulated + segLen) {
      const target = nextKm * 1000;
      const t = segLen > 0 ? (target - accumulated) / segLen : 0;
      result.push({
        lat: a.lat + t * (b.lat - a.lat),
        lon: a.lon + t * (b.lon - a.lon),
        km: nextKm,
      });
      nextKm++;
    }

    accumulated += segLen;
  }

  return result;
}
```

- [ ] **Step 4: Run tests — expect them to PASS**

```bash
npm test
```

Expected: all 13 tests pass (7 from Task 1 + 6 new).

- [ ] **Step 5: Commit**

```bash
git add src/lib/geo.ts src/lib/geo.test.ts
git commit -m "feat: add computeKmPositions to geo lib"
```

---

## Task 3: `KmMarkers` component + CSS

**Files:**
- Modify: `src/components/MapView.tsx`
- Modify: `src/index.css`

**Interfaces:**
- Consumes: `computeKmPositions` from `../lib/geo`; `routePoints: TrackPoint[] | null` (already a prop on `MapView`)
- Produces: `KmMarkers` component (internal to MapView, not exported)

- [ ] **Step 1: Add `.km-marker` style to `src/index.css`**

Append to the end of `src/index.css`:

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
  pointer-events: none;
}
```

- [ ] **Step 2: Add `KmMarkers` component inside `src/components/MapView.tsx`**

Add this import at the top of `MapView.tsx`, after the existing imports:

```typescript
import { computeKmPositions } from '../lib/geo';
```

Add the `KmMarkers` component function after the `FitToRoute` function and before the `Props` interface:

```typescript
function KmMarkers({ points }: { points: TrackPoint[] | null }) {
  if (!points || points.length < 2) return null;
  const positions = computeKmPositions(points);
  return (
    <>
      {positions.map(({ lat, lon, km }) => (
        <Marker
          key={km}
          position={[lat, lon]}
          icon={L.divIcon({
            className: '',
            html: `<div class="km-marker">${km}</div>`,
            iconSize: [20, 20],
            iconAnchor: [10, 10],
          })}
          interactive={false}
        />
      ))}
    </>
  );
}
```

- [ ] **Step 3: Use `KmMarkers` inside `MapView`'s `<MapContainer>`**

In the `MapView` function's return, add `<KmMarkers points={routePoints} />` directly after the `<Polyline>` element:

```tsx
{polyline.length > 1 && (
  <Polyline positions={polyline} pathOptions={{ color: '#38bdf8', weight: 5, opacity: 0.9 }} />
)}
<KmMarkers points={routePoints} />
```

- [ ] **Step 4: Verify TypeScript compiles**

```bash
npm run build
```

Expected: build succeeds with no TypeScript errors.

- [ ] **Step 5: Commit**

```bash
git add src/components/MapView.tsx src/index.css
git commit -m "feat: add km markers to map view"
```

---

## Task 4: Wire saved routes into `App.tsx` + `ControlPanel` UI

**Files:**
- Modify: `src/App.tsx`
- Modify: `src/components/ControlPanel.tsx`
- Modify: `src/index.css`

**Interfaces:**
- Consumes: `useSavedRoutes` from `../lib/savedRoutes`
- New props on `ControlPanel`:
  - `saved: RouteCandidate[]`
  - `isSaved: (id: string) => boolean`
  - `onSave: (c: RouteCandidate) => void`
  - `onUnsave: (id: string) => void`

- [ ] **Step 1: Add star + saved styles to `src/index.css`**

Append to the end of `src/index.css`:

```css
.star {
  background: none;
  border: none;
  font-size: 16px;
  cursor: pointer;
  padding: 0 4px;
  color: #94a3b8;
  line-height: 1;
  flex-shrink: 0;
}
.star.starred {
  color: #f59e0b;
}
.candidate-header {
  display: flex;
  align-items: flex-start;
  gap: 4px;
}
.saved-section {
  margin-bottom: 0.5rem;
}
```

- [ ] **Step 2: Add 4 new props to `ControlPanel`'s `Props` interface**

In `src/components/ControlPanel.tsx`, add these four lines to the `Props` interface after the existing props (before the closing `}`):

```typescript
  saved: RouteCandidate[];
  isSaved: (id: string) => boolean;
  onSave: (c: RouteCandidate) => void;
  onUnsave: (id: string) => void;
```

Also add `RouteCandidate` to the import at the top of ControlPanel. The existing import is:

```typescript
import type { RouteCandidate, RouteStyle } from '../lib/routing';
```

That already includes `RouteCandidate` — no change needed.

- [ ] **Step 3: Destructure the 4 new props in `ControlPanel`**

In the `ControlPanel` function body, add `saved`, `isSaved`, `onSave`, `onUnsave` to the destructuring block (after `canRedo`):

```typescript
  saved,
  isSaved,
  onSave,
  onUnsave,
```

- [ ] **Step 4: Add saved section above the generated candidates section**

In the `ControlPanel` return JSX, locate the block `{mode !== 'create' && candidates.length > 0 && (` and add a new saved section **immediately before** it:

```tsx
{saved.length > 0 && mode !== 'create' && (
  <div className="candidates saved-section">
    <h2>Saved</h2>
    <ul>
      {saved.map((c) => (
        <li
          key={c.id}
          className={`candidate${c.id === selectedId ? ' selected' : ''}`}
          onClick={() => onSelect(c.id)}
        >
          <div className="candidate-rank">★</div>
          <div className="candidate-stats">
            <div className="dist">{(c.distanceM / 1000).toFixed(2)} km</div>
            <div className="ascent">↗ {Math.round(c.ascentM)} m ascent</div>
            {routeTime(c.distanceM) && (
              <div className="time">⏱ {routeTime(c.distanceM)} at {paceInput}/km</div>
            )}
            {c.riversideFraction != null && (
              <div className="riverside">🌊 {Math.round(c.riversideFraction * 100)}% riverside</div>
            )}
          </div>
          <button
            className="star starred"
            title="Remove from saved"
            onClick={(e) => {
              e.stopPropagation();
              onUnsave(c.id);
            }}
          >
            ★
          </button>
        </li>
      ))}
    </ul>
  </div>
)}
```

- [ ] **Step 5: Add star toggle to each generated candidate card**

Inside the existing `{candidates.map((c, i) => (` block, wrap the existing `<div className="candidate-rank">` and `<div className="candidate-stats">` in a `<div className="candidate-header">` and append a star button:

```tsx
<li
  key={c.id}
  className={`candidate${c.id === selectedId ? ' selected' : ''}`}
  onClick={() => onSelect(c.id)}
>
  <div className="candidate-header">
    <div className="candidate-rank">{c.kind === 'created' ? '✏️' : `#${i + 1}`}</div>
    <div className="candidate-stats">
      <div className="dist">
        {(c.distanceM / 1000).toFixed(2)} km
        {c.kind === 'created' && <span className="tag"> created</span>}
        {c.kind !== 'created' && !inTolerance(c) && <span className="off"> (off target)</span>}
      </div>
      <div className="ascent">↗ {Math.round(c.ascentM)} m ascent</div>
      {routeTime(c.distanceM) && (
        <div className="time">⏱ {routeTime(c.distanceM)} at {paceInput}/km</div>
      )}
      {c.riversideFraction != null && (
        <div className="riverside">🌊 {Math.round(c.riversideFraction * 100)}% riverside</div>
      )}
      <div className="profile">via {c.profile}</div>
    </div>
    <button
      className={`star${isSaved(c.id) ? ' starred' : ''}`}
      title={isSaved(c.id) ? 'Remove from saved' : 'Save route'}
      onClick={(e) => {
        e.stopPropagation();
        isSaved(c.id) ? onUnsave(c.id) : onSave(c);
      }}
    >
      {isSaved(c.id) ? '★' : '☆'}
    </button>
  </div>
</li>
```

- [ ] **Step 6: Wire `useSavedRoutes` in `src/App.tsx`**

Add the import at the top of `App.tsx` alongside existing lib imports:

```typescript
import { useSavedRoutes } from './lib/savedRoutes';
```

In the `App` function body, after the existing `useState` declarations, add:

```typescript
const { saved, saveRoute, unsaveRoute, isSaved } = useSavedRoutes();
```

Replace the existing `selectedCandidate` useMemo so it searches both session candidates and saved routes:

```typescript
const selectedCandidate = useMemo(() => {
  const all = [...candidates, ...saved.filter((s) => !candidates.some((c) => c.id === s.id))];
  return all.find((c) => c.id === selectedId) ?? null;
}, [candidates, saved, selectedId]);
```

- [ ] **Step 7: Pass the 4 new props to `<ControlPanel>`**

In the `<ControlPanel ...>` JSX in App.tsx, add these four props:

```tsx
saved={saved}
isSaved={isSaved}
onSave={saveRoute}
onUnsave={unsaveRoute}
```

- [ ] **Step 8: Verify TypeScript compiles**

```bash
npm run build
```

Expected: build succeeds with no TypeScript errors.

- [ ] **Step 9: Commit**

```bash
git add src/App.tsx src/components/ControlPanel.tsx src/index.css
git commit -m "feat: wire saved routes into App and ControlPanel UI"
```

---

## Task 5: Build, test & deploy

**Files:** none new

- [ ] **Step 1: Run the full test suite**

```bash
npm test
```

Expected: all 13 tests pass.

- [ ] **Step 2: Build for production**

```bash
npm run build
```

Expected: `dist/` rebuilt with no errors.

- [ ] **Step 3: Commit the new dist**

```bash
git add dist/
git commit -m "build: update dist for save routes and km markers"
```

- [ ] **Step 4: Push main and deploy to gh-pages**

```bash
git push origin main
git subtree push --prefix dist origin gh-pages
```

Expected: both pushes succeed. Site live at https://inwood98.github.io/TowPathLoop/

- [ ] **Step 5: Smoke-test the live site**

1. Open https://inwood98.github.io/TowPathLoop/
2. Enter postcode `TW18 4RH`, set target to 5 km, click **Generate loops**.
3. Confirm km markers (numbered circles) appear on the route at 1 km, 2 km, etc.
4. Click ☆ on a route — confirm it becomes ★ and the route appears in the **Saved** section.
5. Refresh the page — confirm the saved route still appears in the Saved section (localStorage persisted).
6. Click ★ in the Saved section to unsave — confirm it disappears.
