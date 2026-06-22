// Pure geographic helpers. No DOM / network dependencies so this file is
// equally usable in the browser app and in the Node test script.

export interface LatLon {
  lat: number;
  lon: number;
}

export interface TrackPoint extends LatLon {
  ele: number;
}

const EARTH_RADIUS_M = 6371000;

const toRad = (deg: number) => (deg * Math.PI) / 180;
const toDeg = (rad: number) => (rad * 180) / Math.PI;

/** Great-circle distance between two points, in metres (haversine). */
export function haversineMeters(a: LatLon, b: LatLon): number {
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(h));
}

/**
 * Given a start point, a bearing (degrees clockwise from north) and a
 * distance in metres, return the destination point along the great circle.
 */
export function destinationPoint(
  start: LatLon,
  bearingDeg: number,
  distanceM: number,
): LatLon {
  const angular = distanceM / EARTH_RADIUS_M;
  const bearing = toRad(bearingDeg);
  const lat1 = toRad(start.lat);
  const lon1 = toRad(start.lon);

  const lat2 = Math.asin(
    Math.sin(lat1) * Math.cos(angular) +
      Math.cos(lat1) * Math.sin(angular) * Math.cos(bearing),
  );
  const lon2 =
    lon1 +
    Math.atan2(
      Math.sin(bearing) * Math.sin(angular) * Math.cos(lat1),
      Math.cos(angular) - Math.sin(lat1) * Math.sin(lat2),
    );

  return { lat: toDeg(lat2), lon: toDeg(lon2) };
}

/** Initial bearing (degrees clockwise from north) from point a to point b. */
export function bearingBetween(a: LatLon, b: LatLon): number {
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const dLon = toRad(b.lon - a.lon);
  const y = Math.sin(dLon) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

/**
 * Shortest distance (metres) from point p to the segment a→b. Uses a local
 * equirectangular projection around p, which is accurate at the small scales
 * we care about (tens of metres) and avoids heavy geodesic maths.
 */
export function pointToSegmentMeters(p: LatLon, a: LatLon, b: LatLon): number {
  const mPerDegLat = 111320;
  const mPerDegLon = 111320 * Math.cos(toRad(p.lat));
  const px = 0;
  const py = 0;
  const ax = (a.lon - p.lon) * mPerDegLon;
  const ay = (a.lat - p.lat) * mPerDegLat;
  const bx = (b.lon - p.lon) * mPerDegLon;
  const by = (b.lat - p.lat) * mPerDegLat;
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  let t = lenSq === 0 ? 0 : ((px - ax) * dx + (py - ay) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  const cx = ax + t * dx;
  const cy = ay + t * dy;
  return Math.hypot(px - cx, py - cy);
}

/** Total length of a polyline of track points, in metres. */
export function totalDistanceMeters(points: LatLon[]): number {
  let sum = 0;
  for (let i = 1; i < points.length; i++) {
    sum += haversineMeters(points[i - 1], points[i]);
  }
  return sum;
}

/**
 * Total positive elevation gain (ascent) over a track, in metres. A small
 * threshold filters out GPS/altimeter jitter so flats don't accumulate noise.
 */
export function totalAscentMeters(points: TrackPoint[], thresholdM = 1): number {
  let ascent = 0;
  let lastEle = points.length ? points[0].ele : 0;
  for (let i = 1; i < points.length; i++) {
    const delta = points[i].ele - lastEle;
    if (delta > thresholdM) {
      ascent += delta;
      lastEle = points[i].ele;
    } else if (delta < -thresholdM) {
      lastEle = points[i].ele;
    }
  }
  return ascent;
}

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
