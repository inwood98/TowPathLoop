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
