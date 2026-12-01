import { describe, expect, it } from 'vitest';
import { parseGpx, GPX_PARSER_VERSION } from './parseGpx';
import { ActivityError } from '../../domain/errors';
import { readFixture } from '../../test/helpers/fixtures';

const parse = (fixture: string) =>
  parseGpx(readFixture(fixture), { fileName: fixture, idFactory: () => 'fixed-id' });

describe('parseGpx', () => {
  it('extracts track points with coordinates and time', () => {
    const activity = parse('simple-route.gpx');

    expect(activity.points).toHaveLength(4);
    expect(activity.points[0]).toMatchObject({ index: 0, lat: 51.5, lon: 0 });
    expect(activity.points[0]?.time?.toISOString()).toBe('2024-01-01T10:00:00.000Z');
    expect(activity.streams).toMatchObject({
      hasLocation: true,
      hasTime: true,
      hasElevation: false,
    });
  });

  it('records source metadata (AV-202)', () => {
    const activity = parse('simple-route.gpx');

    expect(activity.source).toEqual({
      format: 'gpx',
      fileName: 'simple-route.gpx',
      fileSizeBytes: undefined,
      parserVersion: GPX_PARSER_VERSION,
    });
    expect(activity.metadata.name).toBe('Simple Route');
    expect(activity.metadata.creator).toBe('OpenTrackViewerTestFixture');
    expect(activity.metadata.sport).toBe('running');
  });

  it('reads GPX cadence as strides per minute for a run (AV-515)', () => {
    const activity = parse('run-with-cadence.gpx');

    expect(activity.metadata.sport).toBe('running');
    expect(activity.points.map((point) => point.runningCadenceSpm)).toEqual([
      168, 169, 170, 168, 169, 170, 168, 169, 170, 168,
    ]);
    // Never the generic field for a run.
    expect(activity.points.every((point) => point.cyclingCadenceRpm === undefined)).toBe(true);
    expect(activity.streams.hasRunningCadence).toBe(true);
    expect(activity.streams.hasCyclingCadence).toBe(false);
  });

  it('reads the same GPX cadence as pedal rpm for a ride (AV-515)', () => {
    // GPX states a number, never a unit: the declared sport decides.
    const activity = parse('ride-with-speed.gpx');

    expect(activity.metadata.sport).toBe('cycling');
    expect(activity.points.map((point) => point.cyclingCadenceRpm)).toEqual([85, 88, 90, 87, 86]);
    expect(activity.streams.hasRunningCadence).toBe(false);
    expect(activity.streams.hasCyclingCadence).toBe(true);
  });

  it('drops recorded speeds a device could not have measured (AV-513)', () => {
    const activity = parse('ride-with-faulty-speed.gpx');

    // The faulty readings never enter the model; zero survives, being a real speed.
    expect(activity.points.map((point) => point.speedMetersPerSecond)).toEqual([
      undefined,
      undefined,
      7.9,
      8.1,
      0,
    ]);
    // Plausible readings remain, so the stream is still reported.
    expect(activity.streams.hasSpeed).toBe(true);
  });

  it('drops stroke cadence rather than filing it as strides (AV-515)', () => {
    // A swim's <gpxtpx:cad> is strokes per minute: neither field's unit.
    const activity = parse('swim-with-cadence.gpx');

    expect(activity.metadata.sport).toBe('swimming');
    expect(activity.points.every((point) => point.runningCadenceSpm === undefined)).toBe(true);
    expect(activity.points.every((point) => point.cyclingCadenceRpm === undefined)).toBe(true);
    expect(activity.streams.hasRunningCadence).toBe(false);
    expect(activity.streams.hasCyclingCadence).toBe(false);
  });

  it('does not store Null Island either, matching every other reader of a point', () => {
    const gpx = `<?xml version="1.0"?>
      <gpx version="1.1" creator="Test" xmlns="http://www.topografix.com/GPX/1/1"><trk><trkseg>
        <trkpt lat="51.5" lon="-0.1"><time>2024-01-01T10:00:00Z</time></trkpt>
        <trkpt lat="0" lon="0"><time>2024-01-01T10:00:10Z</time></trkpt>
        <trkpt lat="51.501" lon="-0.1"><time>2024-01-01T10:00:20Z</time></trkpt>
      </trkseg></trk></gpx>`;

    const activity = parseGpx(gpx, { fileName: 'null-island.gpx' });

    // (0, 0) is a device artefact, not a place off the coast of Ghana. The map
    // and the stats have always skipped it; now it never reaches the model.
    expect(activity.points.map((point) => point.lat)).toEqual([51.5, undefined, 51.501]);
    expect(activity.warnings.map((warning) => warning.code)).toContain(
      'points_missing_coordinates',
    );
  });

  it('populates device information from the creator (AV-202)', () => {
    const activity = parse('simple-route.gpx');

    expect(activity.metadata.device).toMatchObject({
      name: 'OpenTrackViewerTestFixture',
      source: 'gpx_creator',
    });
  });

  it('reads structured device fields from extensions (AV-202)', () => {
    const activity = parse('device-metadata.gpx');

    expect(activity.metadata.device).toMatchObject({
      name: 'Garmin Edge 530',
      manufacturer: 'Garmin',
      model: 'Edge 530',
      softwareVersion: '9.75',
      source: 'gpx_extension',
    });
  });

  it('captures a serial number without requiring anyone to show it', () => {
    // Parsed so the model is complete; the UI is what must never render it.
    expect(parse('device-metadata.gpx').metadata.device?.serialNumber).toBe('3939123456');
  });

  it('leaves device information undefined when the file states none', () => {
    const activity = parseGpx('<?xml version="1.0"?><gpx version="1.1"><trk><trkseg>' +
      '<trkpt lat="51.5" lon="0.0"/><trkpt lat="51.6" lon="0.1"/>' +
      '</trkseg></trk></gpx>');

    expect(activity.metadata.device).toBeUndefined();
  });

  it('extracts elevation and Garmin sensor extensions', () => {
    const activity = parse('route-with-elevation.gpx');

    expect(activity.points.map((point) => point.elevationMeters)).toEqual([100, 110, 130, 105]);
    expect(activity.points.map((point) => point.heartRateBpm)).toEqual([120, 130, 150, 140]);
    expect(activity.points.map((point) => point.runningCadenceSpm)).toEqual([80, 82, 84, 78]);
    expect(activity.streams.hasHeartRate).toBe(true);
    expect(activity.streams.hasRunningCadence).toBe(true);
  });

  it('populates derived stats and time metadata', () => {
    const activity = parse('route-with-elevation.gpx');

    expect(activity.derived?.pointCount).toBe(4);
    expect(activity.derived?.durationSeconds).toBe(180);
    expect(activity.metadata.startTime?.toISOString()).toBe('2024-01-01T10:00:00.000Z');
    expect(activity.metadata.endTime?.toISOString()).toBe('2024-01-01T10:03:00.000Z');
  });

  it('warns when optional streams are absent instead of failing', () => {
    const activity = parse('simple-route.gpx');
    const codes = activity.warnings.map((warning) => warning.code);

    expect(codes).toContain('no_elevation_data');
    expect(activity.points).toHaveLength(4);
  });

  it('rejects malformed XML as invalid_gpx_xml', () => {
    expect(() => parse('malformed.gpx')).toThrowError(ActivityError);
    try {
      parse('malformed.gpx');
    } catch (error) {
      expect((error as ActivityError).code).toBe('invalid_gpx_xml');
    }
  });

  it('rejects a non-GPX root element', () => {
    try {
      parseGpx('<kml><Document/></kml>');
      throw new Error('expected a parse failure');
    } catch (error) {
      expect((error as ActivityError).code).toBe('invalid_gpx_xml');
    }
  });

  it('rejects an empty document', () => {
    try {
      parseGpx('   ');
      throw new Error('expected a parse failure');
    } catch (error) {
      expect((error as ActivityError).code).toBe('invalid_gpx_xml');
    }
  });

  it('reports a track with no points as no_route_points', () => {
    try {
      parse('no-points.gpx');
      throw new Error('expected a parse failure');
    } catch (error) {
      expect((error as ActivityError).code).toBe('no_route_points');
    }
  });

  it('skips points with unusable coordinates and warns', () => {
    const xml = `<?xml version="1.0"?><gpx version="1.1"><trk><trkseg>
      <trkpt lat="51.5" lon="0.0"><ele>10</ele></trkpt>
      <trkpt lat="not-a-number" lon="0.0"><ele>11</ele></trkpt>
      <trkpt lat="51.6" lon="0.1"><ele>12</ele></trkpt>
    </trkseg></trk></gpx>`;

    const activity = parseGpx(xml);

    expect(activity.points).toHaveLength(3);
    expect(activity.points[1]?.lat).toBeUndefined();
    expect(activity.points[1]?.elevationMeters).toBe(11);
    expect(activity.warnings.map((warning) => warning.code)).toContain(
      'points_missing_coordinates',
    );
  });

  it('falls back to <rte>/<rtept> when no track is recorded', () => {
    const xml = `<?xml version="1.0"?><gpx version="1.1"><rte>
      <rtept lat="51.5" lon="0.0"/><rtept lat="51.6" lon="0.1"/>
    </rte></gpx>`;

    const activity = parseGpx(xml);

    expect(activity.points).toHaveLength(2);
    expect(activity.warnings.map((warning) => warning.code)).toContain('route_instead_of_track');
  });

  it('reads every track in a multi-track file', () => {
    // Regression: only the first <trk> was read, silently discarding the rest.
    const activity = parse('multi-track.gpx');

    expect(activity.points).toHaveLength(5);
    expect(activity.points.map((point) => point.elevationMeters)).toEqual([
      100, 110, 120, 130, 140,
    ]);
    expect(activity.derived?.endTime?.toISOString()).toBe('2024-01-01T10:04:00.000Z');

    const codes = activity.warnings.map((warning) => warning.code);
    expect(codes).toContain('multiple_tracks');
    expect(codes).toContain('multiple_segments');
  });

  it('describes what actually happens to segment gaps', () => {
    // Regression: the warning claimed segments were "joined into a single
    // route", which stopped being true once gaps were preserved.
    const activity = parse('paused-run.gpx');
    const warning = activity.warnings.find((entry) => entry.code === 'multiple_segments')!;

    expect(warning.message).not.toMatch(/joined/i);
    expect(warning.message).toMatch(/not counted towards the distance/i);
    expect(warning.message).toMatch(/own line/i);
  });

  it('keeps segment identity on every point', () => {
    // Regression: segmentIndex was dropped during normalization, so distance
    // and the drawn route treated discontinuous segments as continuous.
    const activity = parse('multi-track.gpx');

    expect(activity.points.map((point) => point.segmentIndex)).toEqual([0, 0, 1, 1, 2]);
  });

  it('excludes a recording gap from the distance', () => {
    const activity = parse('paused-run.gpx');

    // Two 111 m legs; the ~5.5 km gap between them is not ground covered.
    expect(activity.derived?.distanceMeters).toBeCloseTo(222, 0);
  });

  it('takes activity metadata from the first track', () => {
    const activity = parse('multi-track.gpx');

    expect(activity.metadata.name).toBe('Leg One');
    expect(activity.metadata.sport).toBe('hiking');
  });

  it('reads every route when falling back to <rte>', () => {
    // Regression: only the first <rte> was read.
    const xml = `<?xml version="1.0"?><gpx version="1.1">
      <rte><rtept lat="51.5" lon="0.0"/><rtept lat="51.6" lon="0.1"/></rte>
      <rte><rtept lat="51.7" lon="0.2"/></rte>
    </gpx>`;

    const activity = parseGpx(xml);

    expect(activity.points).toHaveLength(3);
    const codes = activity.warnings.map((warning) => warning.code);
    expect(codes).toContain('route_instead_of_track');
    expect(codes).toContain('multiple_routes');
  });

  it('prefers tracks over routes when both are present', () => {
    const xml = `<?xml version="1.0"?><gpx version="1.1">
      <trk><trkseg><trkpt lat="51.5" lon="0.0"/><trkpt lat="51.6" lon="0.1"/></trkseg></trk>
      <rte><rtept lat="40.0" lon="-3.0"/></rte>
    </gpx>`;

    const activity = parseGpx(xml);

    expect(activity.points).toHaveLength(2);
    expect(activity.points[0]?.lat).toBe(51.5);
    expect(activity.warnings.map((warning) => warning.code)).not.toContain(
      'route_instead_of_track',
    );
  });

  it('joins multiple track segments and notes it', () => {
    const xml = `<?xml version="1.0"?><gpx version="1.1"><trk>
      <trkseg><trkpt lat="51.5" lon="0.0"/></trkseg>
      <trkseg><trkpt lat="51.6" lon="0.1"/></trkseg>
    </trk></gpx>`;

    const activity = parseGpx(xml);

    expect(activity.points.map((point) => point.index)).toEqual([0, 1]);
    expect(activity.warnings.map((warning) => warning.code)).toContain('multiple_segments');
  });
});

describe('a distance carried in an extension (AV-1109)', () => {
  it('reads GPXDATA’s distance from the start as the recorded distance, and ignores a negative one', () => {
    const xml =
      '<gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1" xmlns:gpxdata="http://www.cluetrust.com/XML/GPXDATA/1/0"><trk><trkseg>' +
      '<trkpt lat="46" lon="7"><time>2026-09-24T08:00:00Z</time><extensions><gpxdata:distance>0</gpxdata:distance></extensions></trkpt>' +
      '<trkpt lat="46.00001" lon="7"><time>2026-09-24T08:00:01Z</time><extensions><gpxdata:distance>9.5</gpxdata:distance></extensions></trkpt>' +
      '<trkpt lat="46.00002" lon="7"><time>2026-09-24T08:00:02Z</time><extensions><gpxdata:distance>-4</gpxdata:distance></extensions></trkpt>' +
      '</trkseg></trk></gpx>';
    const activity = parseGpx(xml, { fileName: 'odometer.gpx' });
    expect(activity.points.map((point) => point.distanceMeters)).toEqual([0, 9.5, undefined]);
    // The ignored reading leaves a located point without one, so the total comes from GPS instead (#52).
    expect(activity.derived!.distanceMeters).toBeCloseTo(2.22, 2);
  });
});

describe('motorsport sport names (AV-1301)', () => {
  const typed = (type: string) =>
    parseGpx(
      `<gpx version="1.1" creator="t" xmlns="http://www.topografix.com/GPX/1/1"><trk><type>${type}</type><trkseg><trkpt lat="40" lon="-3"/><trkpt lat="40.001" lon="-3"/></trkseg></trk></gpx>`,
      { fileName: 'drive.gpx' },
    ).metadata.sport;

  it('reads motorsport, motorcycling and driving as motorsport, and still cycling as cycling', () => {
    expect(typed('motorsport')).toBe('motorsport');
    expect(typed('Motorcycling')).toBe('motorsport');
    expect(typed('driving')).toBe('motorsport');
    expect(typed('cycling')).toBe('cycling');
  });
});
