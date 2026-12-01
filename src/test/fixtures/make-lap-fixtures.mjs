// Writes motorsport-laps.gpx: a synthetic 80 m circle driven clockwise at 10 Hz, centred on 40.0, -3.0.
// The car starts a quarter lap before the north point (an out lap), then drives three laps over the
// north point at 20, 21 and 19.2 m/s (25.133 s, 23.936 s, 26.178 s), then a quarter lap more (an in lap).
// Run: node src/test/fixtures/make-lap-fixtures.mjs
import { writeFileSync } from 'node:fs';

const R = 80;
const dt = 0.1;
const t0 = Date.parse('2024-01-01T10:00:00Z');
const speedAt = (turn) => (turn < 0 ? 20 : [20, 21, 19.2][turn] ?? 20);
const end = 6 * Math.PI + Math.PI / 2;
const points = [];
let theta = -Math.PI / 2;
for (let i = 0; theta <= end; i += 1) {
  const north = R * Math.cos(theta);
  const east = R * Math.sin(theta);
  const lat = 40 + north / 111320;
  const lon = -3 + east / (111320 * Math.cos((40 * Math.PI) / 180));
  points.push(`      <trkpt lat="${lat.toFixed(7)}" lon="${lon.toFixed(7)}"><time>${new Date(t0 + i * dt * 1000).toISOString()}</time></trkpt>`);
  theta += (speedAt(Math.floor(theta / (2 * Math.PI))) / R) * dt;
}
writeFileSync(
  new URL('./motorsport-laps.gpx', import.meta.url),
  `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="opentrack-viewer fixtures" xmlns="http://www.topografix.com/GPX/1/1">
  <metadata><name>Synthetic laps</name></metadata>
  <trk>
    <name>Laps</name>
    <trkseg>
${points.join('\n')}
    </trkseg>
  </trk>
</gpx>
`,
);
