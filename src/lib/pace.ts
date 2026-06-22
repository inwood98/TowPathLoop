// Pace ↔ time helpers. Pace is stored internally as seconds per kilometre.

/**
 * Parse a min/km pace string into seconds per km. Accepts "mm:ss" (e.g. "5:30")
 * or a decimal number of minutes (e.g. "5.5"). Returns null if unparseable.
 */
export function parsePaceToSecPerKm(input: string): number | null {
  const s = input.trim();
  if (!s) return null;
  if (s.includes(':')) {
    const [m, sec] = s.split(':');
    const mm = parseInt(m, 10);
    const ss = parseInt(sec, 10);
    if (!Number.isFinite(mm) || !Number.isFinite(ss) || ss >= 60 || ss < 0) return null;
    const total = mm * 60 + ss;
    return total > 0 ? total : null;
  }
  const dec = parseFloat(s);
  if (!Number.isFinite(dec) || dec <= 0) return null;
  return Math.round(dec * 60);
}

/** Estimated time, in seconds, to run `distanceM` metres at the given pace. */
export function estimateSeconds(distanceM: number, paceSecPerKm: number): number {
  return (distanceM / 1000) * paceSecPerKm;
}

/** Format a duration in seconds as "H:MM:SS" (or "M:SS" under an hour). */
export function formatDuration(totalSec: number): string {
  const s = Math.max(0, Math.round(totalSec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(sec)}` : `${m}:${pad(sec)}`;
}
