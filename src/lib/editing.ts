// ─────────────────────────────────────────────────────────────────────────
// Manual route editing. A route is defined by an ordered list of control
// points [start, ...vias, start]; BRouter fills in the path between them.
// These helpers are pure (except `reroute`, which calls BRouter) so the
// control-point operations can be unit-tested in isolation.
// ─────────────────────────────────────────────────────────────────────────

import { pointToSegmentMeters, totalAscentMeters, totalDistanceMeters } from './geo';
import type { LatLon, TrackPoint } from './geo';
import { fetchRoute, BROUTER_BASE } from './routing';

export interface EditableRoute {
  controlPoints: LatLon[];
  points: TrackPoint[];
  profile: string;
  distanceM: number;
  ascentM: number;
}

// --- Building a route from scratch -----------------------------------------

/** A route under construction: ordered vertices, optionally closed into a loop. */
export interface DraftRoute {
  vertices: LatLon[];
  closed: boolean;
}

/** Control points to send to BRouter for a draft (appends the start if closed). */
export function draftControlPoints(d: DraftRoute): LatLon[] {
  if (d.closed && d.vertices.length >= 2) return [...d.vertices, d.vertices[0]];
  return [...d.vertices];
}

/** Append a vertex to the end of the draft. */
export function appendVertex(d: DraftRoute, p: LatLon): DraftRoute {
  return { ...d, vertices: [...d.vertices, p] };
}

/** Move the vertex at `index` to a new position. */
export function moveVertex(d: DraftRoute, index: number, p: LatLon): DraftRoute {
  if (index < 0 || index >= d.vertices.length) return d;
  return { ...d, vertices: d.vertices.map((v, i) => (i === index ? p : v)) };
}

/** Remove the vertex at `index`. */
export function deleteVertex(d: DraftRoute, index: number): DraftRoute {
  if (index < 0 || index >= d.vertices.length) return d;
  return { ...d, vertices: d.vertices.filter((_, i) => i !== index) };
}

/** Indices of the editable vias within a [start, ...vias, start] control list. */
export function viaIndices(controlPoints: LatLon[]): number[] {
  // First point is the start; last is the same start again. Everything between
  // is an editable via.
  const idx: number[] = [];
  for (let i = 1; i < controlPoints.length - 1; i++) idx.push(i);
  return idx;
}

/**
 * Insert a new via at `point`, placed into the segment of the control polyline
 * it lies closest to (keeping the loop's ordering sensible).
 */
export function insertVia(controlPoints: LatLon[], point: LatLon): LatLon[] {
  let bestSeg = 0;
  let bestDist = Infinity;
  for (let i = 0; i < controlPoints.length - 1; i++) {
    const d = pointToSegmentMeters(point, controlPoints[i], controlPoints[i + 1]);
    if (d < bestDist) {
      bestDist = d;
      bestSeg = i;
    }
  }
  const next = [...controlPoints];
  next.splice(bestSeg + 1, 0, point);
  return next;
}

/** Move the via at `index` to a new position. */
export function moveVia(controlPoints: LatLon[], index: number, point: LatLon): LatLon[] {
  if (index <= 0 || index >= controlPoints.length - 1) return controlPoints;
  const next = [...controlPoints];
  next[index] = point;
  return next;
}

/** Remove the via at `index` (start/end are never removed). */
export function deleteVia(controlPoints: LatLon[], index: number): LatLon[] {
  if (index <= 0 || index >= controlPoints.length - 1) return controlPoints;
  const next = [...controlPoints];
  next.splice(index, 1);
  return next;
}

/**
 * Re-route through the given control points via BRouter and return the rebuilt
 * editable route. Returns null if BRouter can't connect the points (so the
 * caller can keep the previous geometry rather than render a broken line).
 */
export async function reroute(
  controlPoints: LatLon[],
  brouterBase: string = BROUTER_BASE,
  signal?: AbortSignal,
): Promise<EditableRoute | null> {
  const routed = await fetchRoute(controlPoints, brouterBase, signal);
  if (!routed) return null;
  return {
    controlPoints,
    points: routed.points,
    profile: routed.profile,
    distanceM: totalDistanceMeters(routed.points),
    ascentM: totalAscentMeters(routed.points),
  };
}
