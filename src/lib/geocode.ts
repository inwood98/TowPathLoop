import type { LatLon } from './geo';

/** Base URL for Nominatim requests. Dev proxy rewrites /nominatim → nominatim.openstreetmap.org; prod hits it directly. */
export const NOMINATIM_BASE = import.meta.env.DEV ? '/nominatim' : 'https://nominatim.openstreetmap.org';

export interface GeocodeResult extends LatLon {
  displayName: string;
}

/**
 * Geocode a free-text query (e.g. a UK postcode) via Nominatim.
 * Caller is responsible for debouncing and rate-limiting (max 1 req/sec).
 */
export async function geocode(
  query: string,
  signal?: AbortSignal,
): Promise<GeocodeResult | null> {
  const url =
    `${NOMINATIM_BASE}/search?format=json&limit=1&countrycodes=gb&q=` +
    encodeURIComponent(query);
  const res = await fetch(url, {
    signal,
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) return null;
  const data = (await res.json()) as Array<{
    lat: string;
    lon: string;
    display_name: string;
  }>;
  if (!data.length) return null;
  return {
    lat: parseFloat(data[0].lat),
    lon: parseFloat(data[0].lon),
    displayName: data[0].display_name,
  };
}
