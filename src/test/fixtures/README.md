# Fixture provenance

All fixtures in this directory are **synthetic**, hand-authored for tests. None
originate from a real recorded activity, so no personal route, timestamp, or
device identifier is committed here (plan §13, Fixture Policy).

| File | Purpose |
| --- | --- |
| `simple-route.gpx` | Four points, coordinates + timestamps, no elevation. |
| `route-with-elevation.gpx` | Climb/descent profile plus HR and cadence extensions. |
| `flat-route.gpx` | Elevation jitter under the noise threshold; gain must stay ~0. |
| `device-metadata.gpx` | Device manufacturer, model, software version **and a serial number**, so tests can prove the serial is never rendered. |
| `paused-run.gpx` | Two segments ~5.5 km apart, so distance must not span the gap and no line may be drawn across it. |
| `multi-track.gpx` | Two `<trk>` elements (three segments total), which must all be read into one activity. |
| `ride-with-speed.gpx` | A cycling activity at ~8 m/s with pedal cadence, for the speed chart and the running/cycling cadence split. |
| `run-with-cadence.gpx` | A running activity with time, distance, cadence, and a stationary stretch that must appear as a pace gap. |
| `simple-route-no-time.gpx` | Coordinates and elevation but no timestamps, so the time x-axis is unavailable. |
| `motorsport-skidpan.gpx` | **A circle driven at 20 m/s**: thirty seconds, one point a second, on a made-up 80 m radius clockwise from 40.0, -3.0, with positions and times only and no sport stated, so the viewer's *Sport* choice turns derived G on. Lateral G is 20² / 80 / 9.80665 = 0.51 g to the right (`AV-1301`). |
| `motorsport-laps.gpx` | **A circle driven for three laps**: an 80 m radius clockwise at 10 Hz (`make-lap-fixtures.mjs`), a quarter lap in to the north point (an out lap), laps of 25.133 s, 23.936 s and 26.178 s over it, and a quarter lap out (an in lap), so a start/finish line drawn from the centre of the circle up across the north point times them (`AV-1303`). |
| `no-location.gpx` | Track points with elevation and time but no coordinates (an indoor session). |
| `no-points.gpx` | Valid GPX with an empty track segment. |
| `malformed.gpx` | Unclosed tag; must fail as `invalid_gpx_xml`. |
| `not-gpx.txt` | Plain text; must fail as `unsupported_format`. |
| `ride-with-sensors.fit` | A cycling FIT file with GPS, elevation, HR, pedal cadence, power, temperature **and a device serial number**, so tests can prove the serial is never rendered. |
| `treadmill-run.fit` | A running FIT file with **no GPS at all**: timestamps, a recorded distance stream, HR and stride cadence. |
| `run-with-laps.fit` | A running FIT file with **three lap messages** (starts at 0, 50 and 90 s; 200, 200 and 90 m) over thirteen points at 4, 5 and 3 m/s, so the laps differ in pace: the one FIT fixture with laps, for splits (`AV-1021`). Synthetic, due north from a made-up place. |
| `run-with-laps.tcx` | Two laps with HR, run cadence and calories. The second lap holds **two `<Track>` elements**, which is how TCX records a pause, and a `UnitId` **serial number** tests can prove is never shown. |
| `ride-minimal.tcx` | The sparse end of TCX: positions and times only, no `Creator`, and a bare `<Cadence>` the schema defines as pedal revolutions. |
| `laps-without-distance.tcx` | Two continuous laps with **no per-point `DistanceMeters`**, so distance must come from the positions — which is what makes an invented break at the lap boundary visible. |
| `impossible-coordinates.fit` | A latitude past the pole and Null Island, on points that still carry a time and a heart rate. FIT cannot express an out-of-range *longitude* at all: 181 degrees overflows its signed semicircle field, so latitude carries that case. |
| `impossible-coordinates.tcx` | A latitude past the pole, a longitude past the antimeridian, and Null Island — each on a point that still carries a time and a heart rate, so the position can be dropped without the point being dropped with it. |
| `hero7.raw` | A raw GPMF payload from a HERO7, 75 KB: **GPS5** with a real 3D fix and DOP around 1.4, recorded outdoors in Galicia. From [`gopro-telemetry/samples`](https://github.com/JuanIrache/gopro-telemetry/tree/master/samples), MIT. Interpretation is tested from the payload rather than a video, which costs kilobytes instead of megabytes. |
| `hero11.raw` | The same, from a HERO11: **GPS9**, whose fix and DOP live inside each sample rather than in `sticky`. The only fixture covering the newer layout, since GoPro ships no HERO9+ video sample. |
| `hero8.mp4` | **A real GoPro HERO8 clip, 4.2 MB.** Taken from [`gopro/gpmf-parser/samples`](https://github.com/gopro/gpmf-parser/tree/main/samples), which is licensed Apache-2.0 or MIT — © GoPro, Inc. The only fixture here that is not generated, because no synthetic file can stand in for a real `moov`, a real `gpmd` track and real GPMF payloads. Its size is the price of testing extraction against something a camera actually wrote. It was also recorded **indoors**: all 231 of its GPS samples report no fix and land in the North Pacific at nine kilometres altitude, which makes it the fixture for rejecting a track that never had a lock. |
| `gopro-with-telemetry.mp4` | An MP4 container whose tail carries GoPro's `gpmd` and `GoPro` markers, where a camera actually writes them. Generated: detection reads boxes, not pictures, so it holds no video. |
| `plain-video.mp4` | The same container with no telemetry track — the "recognized, but not for us" case. |
| `hero7-synthetic.mp4` | **The one video fixture with a satellite fix.** The `hero7.raw` payload inside a container generated by `../helpers/goproMp4.mjs`: a real `gpmd` track whose samples are the payload's `DEVC` chunks, a video track of 510 zero-byte frames for duration and frame rate, 4 KB of zero picture, and the `moov` at the end where a camera writes it. 82 KB. The browser test opens it through the telemetry page and sees a route (`AV-906`). |
| `overlay-ride.gpx` | **The overlay's reference ride.** A synthetic minute of cycling at one point a second, from 2024-01-01T10:00:00Z, carrying every channel the overlay can show: recorded speed, heart rate, elevation, power and pedal cadence, with positions that move due north at the stated speed so distance derived from them agrees. Every value is a formula of the second (documented in `make-overlay-fixtures.mjs`: speed `4 + 0.2t` m/s, heart rate `100 + t`, elevation `100 + t`, power `150 + 2t`, cadence `80 + t mod 5`), so a test says what it expects instead of copying what the code drew, and `overlayFixtures.test.ts` checks the file against its formulae. Generated by `make-overlay-fixtures.mjs`. (`AV-1008`) |
| `overlay-test-clip.mp4` | **A 60 KB synthetic video a browser can play.** Six seconds, 256×144, 15 fps, VP9 in an MP4: a moving gradient, a bar that sweeps once a second and a frame counter, so the picture visibly changes. No GoPro telemetry track and no clock — "a video that needs an activity from elsewhere", and its first frame is the first point of whatever activity is chosen. VP9 rather than H.264 because Playwright's Chromium has no H.264 *playback*, and this is the one fixture that lets a browser test play, pause and seek a real video. Made in a headless Chromium with Mediabunny by `make-overlay-fixtures.mjs`; regenerate with `node src/test/fixtures/make-overlay-fixtures.mjs` (needs Playwright's Chromium) and commit the result. (`AV-1008`) |
| `make-overlay-fixtures.mjs` | The generator for the two files above. The GPX half needs only Node (`--gpx-only`). |
| `malformed.tcx` | Unclosed elements; must fail as `invalid_tcx_xml`. |
| `route-linestring.kml` | An untimed `LineString` with altitudes, a `Style`, and a CDATA description holding `<b>`, `<img>` and `<script>` — which must come out as plain text with the script's body gone. |
| `elevation-two-lines.kml` | Two untimed `LineString`s with altitudes that join end to start (100, 130, 120 m then 120, 160, 140 m): the KML elevation chart and the hand-over to the Route Builder. |
| `elevation-zeros.kml` | One `LineString` whose every altitude is 0, as Google My Maps writes it: no elevation. |
| `track-timed.kml` | A `gx:Track` with five `<when>`/`<gx:coord>` pairs and `gx:SimpleArrayData` heart rate, cadence and power, as Google Earth and Garmin write them. The timed fixture, so FIT and TCX conversion can be tested. |
| `paused-track.kml` | A `gx:MultiTrack` holding two tracks 3.5 km apart: two segments, and the gap is not distance. |
| `multi-segment.kml` | A `Folder` with a dated `LineString` placemark, a `MultiGeometry` of two `LineString`s and a `Point`, and a point-only placemark: three segments, two declined points, one ignored placemark date, and a document name that wins over the first leg's. |
| `unsupported-features.kml` | Hostile: a `NetworkLink`, a `GroundOverlay`, a `gx:Tour`, a `Polygon`, a `Model`, an icon style and a description with `<script src>` and `<iframe>` — four `<href>`s pointing at `example.invalid` — around one three-point route. Tests assert nothing is requested and no URL reaches the page. |
| `invalid-coordinates.kml` | A `LineString` with non-numeric, out-of-range, Null Island, one-value and `NaN`-altitude tuples, and a `gx:Track` with four `<when>` to three `<gx:coord>` (one empty) and a one-value heart-rate array. |
| `no-route.kml` | Two `Point` placemarks, a `Polygon` and a `LineString` with no readable tuple; must fail as `no_route_points`, naming what it held. |
| `dtd-entity.kml` | A `<!DOCTYPE` with nested `<!ENTITY>` declarations; must be refused as `invalid_kml_xml` before the parser expands anything. |
| `malformed.kml` | Unclosed `LineString`; must fail as `invalid_kml_xml`. |
| `route-linestring.kmz` | `route-linestring.kml` as `doc.kml`, deflated, beside a `files/icon.png` that is not a picture, in a hand-built ZIP: the deflated KMZ, with another file to say is not kept (`AV-1501`). Generated by `make-kmz-fixtures.mjs`. |
| `route-linestring-stored.kmz` | The same KML stored (method 0), alone in the archive (`AV-1501`). |
| `make-kmz-fixtures.mjs` | The generator for the two KMZ files; `node src/test/fixtures/make-kmz-fixtures.mjs`. |

## The `.mp4` fixtures are generated too

`make-video-fixtures.mjs` writes the three small containers, and
`../helpers/goproMp4.mjs` is the MP4 writer it and the large-video simulation
share. The writer is hand-written for the same reason the FIT encoder is: a
container built by `mp4box` would agree with `mp4box`'s reading of it.

## The `.fit` fixtures are generated

FIT is a binary format, so its fixtures cannot be read or reviewed in a diff the
way the GPX ones can. `make-fit-fixtures.mjs` is the readable source of truth:
run `node src/test/fixtures/make-fit-fixtures.mjs` after changing it, and commit
the regenerated files.

Its encoder — the header, definition and data records, and the FIT protocol's
nibble-wise CRC-16 — is written by hand rather than taken from the parsing
library. That is deliberate: a fixture generated by the same code that reads it
would agree with a bug in that code. Two independent implementations agreeing on
semicircles, scaled altitude and enum names is worth something; one
implementation agreeing with itself is not.

Coordinates are placed near (0.0, 51.5) in open water/neutral areas and are not
derived from anyone's activity history.

## Long recordings are made, never committed (`AV-1008`)

A ten-hour ride, or a six-hour one at a camera's 10 Hz, is two hundred thousand points. Nothing that long is in this directory and nothing needs to be: `../helpers/syntheticTelemetry.ts` makes a deterministic activity of any length in memory (every value a pure function of the point's index, so there is no random number generator to seed), and `e2e/helpers/overlayFixtures.ts` writes a long GPX into a test's own output directory. The performance checks (`src/overlay/performance.test.ts`) and the browser's long-activity test use those, so a long timeline is exercised without a long video — or any large file — in the repository.

## Goldens

`src/overlay/export/__golden__/` and `src/components/__golden__/` hold the committed goldens for the deterministic render tests: the canvas display list and the preview's markup at fixed timestamps of `overlay-ride.gpx`. They are generated by the tests themselves; after an *intended* change to the drawing, run `npx vitest run -u` and review the diff.

## Motorsport logs (AV-1302, TD-110)

`motorsport-log.csv`, `motorsport-log-de.csv` (semicolons, decimal commas, a quoted field with a delimiter and a quote in it, date-times), `motorsport-log.vbo` (Racelogic layout: minutes, west-positive longitude, a date line) and `motorsport-log.nmea` (RMC and GGA, one bad checksum, one sentence with no fix) are written for these tests: a 50 m circle at 20 m/s near 35 N 139 E, so the lateral G of the CSV is v²/r. They are synthetic; no real log is kept here until its owner allows it (TD-110).

## DriftBox logs (AV-1306, TD-114)

`motorsport-driftbox.vbo` (a lap timer: `mmss.s`, resetting to 0 at each line crossing, tab separated) and `motorsport-driftbox.brd` (no header, 25 tab separated fields) are written by `make-driftbox-fixtures.mjs`: three laps of a 30 m circle near 37.0 N 127.0 E. Synthetic; nothing from a real session is kept here.
