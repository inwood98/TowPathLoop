// ─────────────────────────────────────────────────────────────────────────
// Nearby-water detection for the "Riverside" route style, using the free
// Overpass API (no key). Used to (a) bias loop seeds toward water and
// (b) score how much of a loop runs alongside water.
// ─────────────────────────────────────────────────────────────────────────

import {
  bearingBetween,
  haversineMeters,
  pointToSegmentMeters,
  type LatLon,
  type TrackPoint,
} from './geo';

/** Base URL for Overpass requests. Dev proxy rewrites /overpass → overpass-api.de; prod hits it directly. */
export const OVERPASS_BASE = import.meta.env.DEV ? '/overpass' : 'https://overpass-api.de';

/** A trackpoint counts as "riverside" within this distance of a waterway. */
export const RIVER_PROXIMITY_M = 35;

/** Extra factor on the loop radius when searching for nearby water. */
export const WATER_SEARCH_BUFFER = 1.8;

/** Overpass mirrors are often briefly overloaded (HTTP 429/504); retry a few times. */
export const OVERPASS_RETRIES = 3;
export const OVERPASS_RETRY_DELAY_MS = 1500;

/** Waterway polylines near the start (each an ordered list of points). */
export interface WaterData {
  ways: LatLon[][];
}

function searchRadiusMeters(targetKm: number): number {
  const r0 = (targetKm * 1000) / (2 * Math.PI);
  return Math.max(500, Math.round(r0 * WATER_SEARCH_BUFFER));
}

/**
 * Fetch nearby rivers / canals / streams / water bodies around the start.
 * Returns null on error or when nothing is found, so callers can fall back.
 */
export async function fetchNearbyWater(
  start: LatLon,
  targetKm: number,
  base: string = OVERPASS_BASE,
  signal?: AbortSignal,
): Promise<WaterData | null> {
  const radius = searchRadiusMeters(targetKm);
  const query =
    `[out:json][timeout:25];(` +
    `way(around:${radius},${start.lat},${start.lon})[waterway~"^(river|canal|stream)$"];` +
    `way(around:${radius},${start.lat},${start.lon})[natural=water];` +
    `);out geom;`;

  for (let attempt = 0; attempt < OVERPASS_RETRIES; attempt++) {
    try {
      const res = await fetch(`${base}/api/interpreter`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: '*/*',
          // Overpass returns 406 without a User-Agent. Browsers ignore this
          // forbidden header (the Vite proxy sets one); Node honours it.
          'User-Agent': 'TowpathLoop/0.1 (running route generator; contact: gary@twose.net)',
        },
        body: `data=${encodeURIComponent(query)}`,
        signal,
      });
      // 429 (too many requests) / 504 (gateway timeout) are transient — retry.
      if (res.status === 429 || res.status === 504) {
        await delay(OVERPASS_RETRY_DELAY_MS * (attempt + 1), signal);
        continue;
      }
      if (!res.ok) return null;
      const data = (await res.json()) as {
        elements?: Array<{ geometry?: Array<{ lat: number; lon: number }> }>;
      };
      const ways: LatLon[][] = [];
      for (const el of data.elements ?? []) {
        if (el.geometry && el.geometry.length >= 2) {
          ways.push(el.geometry.map((g) => ({ lat: g.lat, lon: g.lon })));
        }
      }
      return ways.length ? { ways } : null;
    } catch (err) {
      if ((err as Error).name === 'AbortError') throw err;
      // Network hiccup — retry unless this was the last attempt.
      if (attempt === OVERPASS_RETRIES - 1) return null;
      await delay(OVERPASS_RETRY_DELAY_MS * (attempt + 1), signal);
    }
  }
  return null;
}

function delay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(t);
      reject(new DOMException('Aborted', 'AbortError'));
    });
  });
}

/** Bearing from the start to the nearest point of the nearest waterway. */
export function nearestWaterBearing(start: LatLon, water: WaterData): number | null {
  let best: { dist: number; point: LatLon } | null = null;
  for (const way of water.ways) {
    for (const pt of way) {
      const d = haversineMeters(start, pt);
      if (!best || d < best.dist) best = { dist: d, point: pt };
    }
  }
  return best ? bearingBetween(start, best.point) : null;
}

/**
 * Fraction (0..1) of a route's trackpoints that run within RIVER_PROXIMITY_M
 * of any waterway. Used to rank Riverside candidates.
 */
export function riversideFraction(
  points: TrackPoint[],
  water: WaterData,
  thresholdM: number = RIVER_PROXIMITY_M,
): number {
  if (!points.length || !water.ways.length) return 0;
  let near = 0;
  for (const p of points) {
    if (isNearWater(p, water, thresholdM)) near++;
  }
  return near / points.length;
}

function isNearWater(p: LatLon, water: WaterData, thresholdM: number): boolean {
  // Coarse bounding-box reject (~degrees) before the segment maths.
  const degBuffer = thresholdM / 111320 + 0.0005;
  for (const way of water.ways) {
    for (let i = 1; i < way.length; i++) {
      const a = way[i - 1];
      const b = way[i];
      if (
        p.lat < Math.min(a.lat, b.lat) - degBuffer ||
        p.lat > Math.max(a.lat, b.lat) + degBuffer ||
        p.lon < Math.min(a.lon, b.lon) - degBuffer ||
        p.lon > Math.max(a.lon, b.lon) + degBuffer
      ) {
        continue;
      }
      if (pointToSegmentMeters(p, a, b) <= thresholdM) return true;
    }
  }
  return false;
}
