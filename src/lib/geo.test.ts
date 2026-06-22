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
