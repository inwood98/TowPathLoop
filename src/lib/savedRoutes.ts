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
