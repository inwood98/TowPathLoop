// Quick smoke test for the round-trip generator, run outside the browser.
// Hits the real BRouter / Overpass hosts directly (no Vite proxy) and prints
// candidate distances / ascents / riverside fractions so we can confirm the
// algorithm returns valid loops.
//
//   npm run test:route                  # 6.5 km flattest loop
//   npm run test:route 10 balanced      # 10 km, closest-to-target
//   npm run test:route 6.5 riverside    # 6.5 km, prefer water
//
import { generateLoops, type RouteStyle } from '../src/lib/routing.ts';
import { haversineMeters } from '../src/lib/geo.ts';
import { fetchNearbyWater, nearestWaterBearing } from '../src/lib/water.ts';
import { DEFAULT_CENTER, DEFAULT_TARGET_KM } from '../src/config.ts';

async function main() {
  const targetKm = Number(process.argv[2] ?? DEFAULT_TARGET_KM);
  const style = (process.argv[3] ?? 'flattest') as RouteStyle;

  console.log(
    `Generating ${targetKm} km '${style}' loops from ` +
      `${DEFAULT_CENTER.lat},${DEFAULT_CENTER.lon} (Staines-upon-Thames)…\n`,
  );

  let water = null;
  let waterBearing: number | null = null;
  if (style === 'riverside') {
    console.log('  Finding nearby water via Overpass…');
    water = await fetchNearbyWater(DEFAULT_CENTER, targetKm, 'https://overpass-api.de');
    waterBearing = water ? nearestWaterBearing(DEFAULT_CENTER, water) : null;
    console.log(
      water
        ? `  Found ${water.ways.length} waterway(s); nearest bearing ${waterBearing?.toFixed(0)}°\n`
        : '  No water found nearby — falling back to standard seeds.\n',
    );
  }

  const candidates = await generateLoops({
    start: DEFAULT_CENTER,
    targetKm,
    style,
    water,
    waterBearing,
    brouterBase: 'https://brouter.de',
    onProgress: (m) => console.log('  ' + m),
  });

  console.log(`\nGot ${candidates.length} candidate loop(s):\n`);
  const targetM = targetKm * 1000;
  let withinTol = 0;
  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    const km = c.distanceM / 1000;
    const errPct = ((c.distanceM - targetM) / targetM) * 100;
    // Loop closure check: distance from last point back to first.
    const closureM = haversineMeters(c.points[0], c.points[c.points.length - 1]);
    if (Math.abs(errPct) <= 7) withinTol++;
    const river =
      c.riversideFraction != null
        ? `  🌊 ${Math.round(c.riversideFraction * 100)}%`
        : '';
    console.log(
      `  #${i + 1} seed ${Math.round(c.seedBearing)}°  ${km.toFixed(2)} km ` +
        `(${errPct >= 0 ? '+' : ''}${errPct.toFixed(1)}%)  ` +
        `↗ ${Math.round(c.ascentM)} m${river}  via ${c.profile}  ` +
        `closure ${closureM.toFixed(0)} m  (${c.points.length} pts)`,
    );
  }

  console.log(
    `\n${withinTol} of ${candidates.length} within ±7% of target.` +
      `${withinTol >= 2 ? '  ✅ PASS' : '  ⚠️  acceptance needs ≥2'}`,
  );
}

main().catch((err) => {
  console.error('Test failed:', err);
  process.exit(1);
});
