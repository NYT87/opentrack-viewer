// Writes motorsport-driftbox.vbo (a lap timer) and motorsport-driftbox.brd (AV-1306, TD-114): three laps of a
// synthetic 30 m circle driven at 20, 21 and 19.2 m/s near 37.0 N 127.0 E, in the layouts a DriftBox writes.
// Nothing here is taken from a real session. Run: node src/test/fixtures/make-driftbox-fixtures.mjs
import { writeFileSync } from 'node:fs';

const R = 30;
const speeds = [20, 21, 19.2];
const dt = 0.06;
const rows = [];
for (const [lap, v] of speeds.entries()) {
  const lapSeconds = (2 * Math.PI * R) / v;
  // The lap timer counts from 0 at the line, which is the circle's north point.
  for (let t = lap === 0 ? 0.6 : 0.04; t <= lapSeconds; t += dt) {
    const theta = (v / R) * t;
    rows.push({
      lap: lap + 1,
      t,
      lat: 37 + (R * Math.cos(theta)) / 111320,
      lon: 127 + (R * Math.sin(theta)) / (111320 * Math.cos((37 * Math.PI) / 180)),
      kmh: v * 3.6,
      latG: (v * v) / R / 9.80665,
    });
  }
}
const mmss = (t) => {
  const c = Math.round(t * 100);
  return `${String(Math.floor(c / 6000)).padStart(2, '0')}:${((c % 6000) / 100).toFixed(2).padStart(5, '0')}`;
};
// `mmss.s`, one decimal: neighbouring rows share a time, as a real one does.
const timer = (t) => {
  const d = Math.floor(t * 10);
  return `${String(Math.floor(d / 600)).padStart(2, '0')}${((d % 600) / 10).toFixed(1).padStart(4, '0')}`;
};

const vbo = [
  '2024-01-01 at synthetic 10:00:00',
  '[header]',
  ...['satellites', 'time', 'latitude', 'longitude', 'velocity kmh', 'heading', 'height'],
  '[channel units]',
  '[comments]',
  'Log Rate (Hz) : 10 / Synthetic file written for the AV-1306 tests',
  '[column names]',
  'sats time lat long velocity heading height',
  '[data]',
  ...rows.map((r) => ['9', timer(r.t), (r.lat * 60).toFixed(5), (-r.lon * 60).toFixed(5), r.kmh.toFixed(2), '0', '40'].join('\t')),
];
writeFileSync(new URL('./motorsport-driftbox.vbo', import.meta.url), vbo.join('\r\n') + '\r\n');

const brd = rows.map((r) =>
  [
    r.lap, mmss(r.t), '0.01', r.latG.toFixed(2), r.kmh.toFixed(2), '0.00', '0.00', r.lat.toFixed(6), r.lon.toFixed(6), '40.00',
    ...Array(9).fill('0'), ...Array(5).fill('00:00.00'), '0',
  ].join('\t'),
);
writeFileSync(new URL('./motorsport-driftbox.brd', import.meta.url), brd.join('\r\n') + '\r\n');
