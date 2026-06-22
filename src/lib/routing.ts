// ─────────────────────────────────────────────────────────────────────────
// Round-trip route generation using the free BRouter public API.
//
// All the tunable "magic numbers" live here as named constants so they are
// easy to find and adjust.
// ─────────────────────────────────────────────────────────────────────────

import {
  destinationPoint,
  totalAscentMeters,
  totalDistanceMeters,
  type LatLon,
  type TrackPoint,
} from './geo';
import { riversideFraction, type WaterData } from './water';

/** How the candidate loops are biased and ranked. */
export type RouteStyle = 'balanced' | 'flattest' | 'riverside';

// --- Tunable constants -----------------------------------------------------

/** BRouter routing profile, with ordered fallbacks if one errors out. */
export const BROUTER_PROFILES = ['trekking', 'hiking-beta', 'shortest'] as const;

/** Seed bearings (deg) — one candidate loop is grown around each. */
export const SEED_BEARINGS = [45, 135, 225, 315] as const;

/**
 * In Riverside mode the seeds are aimed at the nearest water instead: a fan of
 * these offsets (deg) around the bearing from the start to the nearest waterway.
 */
export const RIVERSIDE_SEED_SPREAD = [-60, -20, 20, 60] as const;

/**
 * Waypoint bearing offsets (deg) from the seed bearing. Three waypoints placed
 * roughly a quarter / half / three-quarters of the way around a circle make
 * the route close back on itself rather than doubling straight back.
 */
export const WAYPOINT_OFFSETS = [90, 180, 270] as const;

/** Acceptable distance error during the radius binary search (fraction). */
export const DISTANCE_TOLERANCE = 0.06; // ±6%

/** Radius search bounds as multiples of the geometric base radius r0. */
export const RADIUS_MIN_FACTOR = 0.6;
export const RADIUS_MAX_FACTOR = 1.6;

/** Max binary-search iterations per seed bearing. */
export const MAX_ITERATIONS = 6;

/** Base URL for BRouter requests. Dev proxy rewrites /brouter → brouter.de; prod hits it directly. */
export const BROUTER_BASE = import.meta.env.DEV ? '/brouter' : 'https://brouter.de';

// --- Types -----------------------------------------------------------------

export interface RouteCandidate {
  /** Stable id, e.g. the seed bearing it was grown from. */
  id: string;
  /** 'generated' loops come from the algorithm; 'created' from the manual builder. */
  kind: 'generated' | 'created';
  seedBearing: number;
  profile: string;
  points: TrackPoint[];
  /** The waypoints the loop was grown from: [start, ...vias, start]. Seeds editing. */
  controlPoints: LatLon[];
  distanceM: number;
  ascentM: number;
  /** Share of the route running alongside water (0..1); set in Riverside mode. */
  riversideFraction?: number;
}

export interface GenerateOptions {
  start: LatLon;
  targetKm: number;
  style: RouteStyle;
  /** Nearby water, when style is 'riverside' — biases seeds and enables scoring. */
  water?: WaterData | null;
  /** Bearing from start to nearest water; aims the riverside seed fan. */
  waterBearing?: number | null;
  /** Override the BRouter base URL (the Node test script passes the real host). */
  brouterBase?: string;
  /** Optional progress callback for UI feedback. */
  onProgress?: (msg: string) => void;
  signal?: AbortSignal;
}

/** The seed bearings to use for a given style (and water bearing, if riverside). */
export function seedBearingsFor(
  style: RouteStyle,
  waterBearing: number | null | undefined,
): number[] {
  if (style === 'riverside' && waterBearing != null) {
    return RIVERSIDE_SEED_SPREAD.map((o) => (waterBearing + o + 360) % 360);
  }
  return [...SEED_BEARINGS];
}

// --- BRouter access --------------------------------------------------------

/**
 * Request a route through the given ordered waypoints from BRouter and return
 * parsed track points. Tries each profile in BROUTER_PROFILES until one
 * succeeds. Returns null if every profile fails (e.g. dead end / no route).
 */
export async function fetchRoute(
  waypoints: LatLon[],
  brouterBase: string,
  signal?: AbortSignal,
): Promise<{ points: TrackPoint[]; profile: string } | null> {
  const lonlats = waypoints.map((w) => `${w.lon},${w.lat}`).join('|');

  for (const profile of BROUTER_PROFILES) {
    const url =
      `${brouterBase}/brouter?lonlats=${encodeURIComponent(lonlats)}` +
      `&profile=${profile}&alternativeidx=0&format=gpx`;
    try {
      const res = await fetch(url, { signal });
      if (!res.ok) continue;
      const text = await res.text();
      // BRouter returns plain-text error bodies (HTTP 200) on routing failure.
      if (!text.includes('<trkpt')) continue;
      const points = parseGpxTrackPoints(text);
      if (points.length >= 2) return { points, profile };
    } catch (err) {
      if ((err as Error).name === 'AbortError') throw err;
      // try next profile
    }
  }
  return null;
}

/** Extract trackpoint lat/lon/elevation from a BRouter GPX string. */
export function parseGpxTrackPoints(gpx: string): TrackPoint[] {
  const points: TrackPoint[] = [];
  // BRouter emits attributes as lon-then-lat; other tools use lat-then-lon.
  // Parse each <trkpt …> independently of attribute order to be robust.
  const trkptRe = /<trkpt\b([^>]*)>([\s\S]*?)<\/trkpt>/g;
  const attr = (tag: string, name: string) => {
    const m = new RegExp(`${name}="([-\\d.]+)"`).exec(tag);
    return m ? parseFloat(m[1]) : NaN;
  };
  let m: RegExpExecArray | null;
  while ((m = trkptRe.exec(gpx)) !== null) {
    const lat = attr(m[1], 'lat');
    const lon = attr(m[1], 'lon');
    const eleMatch = /<ele>([-\d.]+)<\/ele>/.exec(m[2]);
    const ele = eleMatch ? parseFloat(eleMatch[1]) : 0;
    if (Number.isFinite(lat) && Number.isFinite(lon)) {
      points.push({ lat, lon, ele });
    }
  }
  return points;
}

// --- Round-trip algorithm --------------------------------------------------

/** Build the 3 waypoints on a circle of radius `radiusM` for a seed bearing. */
function waypointsForRadius(
  start: LatLon,
  seedBearing: number,
  radiusM: number,
): LatLon[] {
  return WAYPOINT_OFFSETS.map((offset) =>
    destinationPoint(start, (seedBearing + offset) % 360, radiusM),
  );
}

function makeCandidate(
  id: string,
  seedBearing: number,
  profile: string,
  points: TrackPoint[],
  controlPoints: LatLon[],
): RouteCandidate {
  return {
    id,
    kind: 'generated',
    seedBearing,
    profile,
    points,
    controlPoints,
    distanceM: totalDistanceMeters(points),
    ascentM: totalAscentMeters(points),
  };
}

/**
 * Grow the best loop for a single seed bearing by binary-searching the circle
 * radius until the routed distance is within tolerance of the target.
 */
async function bestCandidateForSeed(
  start: LatLon,
  seedBearing: number,
  targetM: number,
  brouterBase: string,
  signal?: AbortSignal,
): Promise<RouteCandidate | null> {
  const r0 = targetM / (2 * Math.PI);
  let lo = RADIUS_MIN_FACTOR * r0;
  let hi = RADIUS_MAX_FACTOR * r0;

  let best: RouteCandidate | null = null;

  for (let i = 0; i < MAX_ITERATIONS; i++) {
    const r = (lo + hi) / 2;
    const waypoints = [start, ...waypointsForRadius(start, seedBearing, r), start];
    const routed = await fetchRoute(waypoints, brouterBase, signal);

    if (!routed) {
      // Dead end at this radius — nudge smaller and keep trying.
      hi = r;
      continue;
    }

    const candidate = makeCandidate(
      `seed-${seedBearing}`,
      seedBearing,
      routed.profile,
      routed.points,
      waypoints,
    );

    if (
      best === null ||
      Math.abs(candidate.distanceM - targetM) <
        Math.abs(best.distanceM - targetM)
    ) {
      best = candidate;
    }

    const error = (candidate.distanceM - targetM) / targetM;
    if (Math.abs(error) <= DISTANCE_TOLERANCE) break;

    // Routed distance scales with radius: too long -> shrink, too short -> grow.
    if (candidate.distanceM > targetM) {
      hi = r;
    } else {
      lo = r;
    }
  }

  return best;
}

/**
 * Generate 2–3 candidate loops that start and finish at the same point.
 * Seeds are aimed at nearby water in Riverside mode; candidates are then ranked
 * for the chosen style (closest distance / flattest / most riverside).
 */
export async function generateLoops(
  opts: GenerateOptions,
): Promise<RouteCandidate[]> {
  const { start, targetKm, style, water, waterBearing, onProgress, signal } = opts;
  const brouterBase = opts.brouterBase ?? BROUTER_BASE;
  const targetM = targetKm * 1000;

  const seeds = seedBearingsFor(style, waterBearing);
  const candidates: RouteCandidate[] = [];
  for (let i = 0; i < seeds.length; i++) {
    onProgress?.(`Exploring loop ${i + 1} of ${seeds.length}…`);
    const candidate = await bestCandidateForSeed(
      start,
      seeds[i],
      targetM,
      brouterBase,
      signal,
    );
    if (!candidate) continue;
    if (style === 'riverside' && water) {
      candidate.riversideFraction = riversideFraction(candidate.points, water);
    }
    candidates.push(candidate);
  }

  return rankCandidates(candidates, targetM, style);
}

/** Sort candidates for the chosen style; closest-to-target is the default tiebreak. */
export function rankCandidates(
  candidates: RouteCandidate[],
  targetM: number,
  style: RouteStyle,
): RouteCandidate[] {
  const ranked = [...candidates];
  const inTolerance = (c: RouteCandidate) =>
    Math.abs(c.distanceM - targetM) / targetM <= DISTANCE_TOLERANCE + 0.01;
  const byCloseness = (a: RouteCandidate, b: RouteCandidate) =>
    Math.abs(a.distanceM - targetM) - Math.abs(b.distanceM - targetM);

  ranked.sort((a, b) => {
    if (style === 'flattest' || style === 'riverside') {
      const aIn = inTolerance(a);
      const bIn = inTolerance(b);
      if (aIn !== bIn) return aIn ? -1 : 1;
      if (aIn && bIn) {
        // Among in-tolerance candidates, prefer flattest / most riverside.
        if (style === 'flattest') return a.ascentM - b.ascentM;
        return (b.riversideFraction ?? 0) - (a.riversideFraction ?? 0);
      }
    }
    return byCloseness(a, b);
  });
  return ranked;
}
