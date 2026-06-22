import type { TrackPoint } from './geo';

/**
 * Build a GPX 1.1 document for a route as a single <trk> of <trkpt> elements
 * with elevation. This format imports cleanly into Garmin Connect's course
 * importer (Training & Planning -> Courses -> Import).
 */
export function buildGpx(points: TrackPoint[], name: string): string {
  const trkpts = points
    .map(
      (p) =>
        `      <trkpt lat="${p.lat.toFixed(6)}" lon="${p.lon.toFixed(6)}">` +
        `<ele>${p.ele.toFixed(1)}</ele></trkpt>`,
    )
    .join('\n');

  const safeName = name.replace(/[<>&]/g, '');

  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="TowpathLoop"
     xmlns="http://www.topografix.com/GPX/1/1"
     xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
     xsi:schemaLocation="http://www.topografix.com/GPX/1/1 http://www.topografix.com/GPX/1/1/gpx.xsd">
  <metadata>
    <name>${safeName}</name>
  </metadata>
  <trk>
    <name>${safeName}</name>
    <trkseg>
${trkpts}
    </trkseg>
  </trk>
</gpx>
`;
}

/** Trigger a browser download of the GPX text as a .gpx file. */
export function downloadGpx(gpx: string, filename: string): void {
  const blob = new Blob([gpx], { type: 'application/gpx+xml' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.gpx') ? filename : `${filename}.gpx`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
