import { afterEach, describe, expect, it, vi } from 'vitest';
import { act } from '@testing-library/react';
import { useColumnMappingStore } from '../state/columnMappingStore';
import { suggestColumns } from './csv/fields';
import { parseActivityFile } from './index';
import { binaryFixtureFile, fixtureFile, readBinaryFixture, readFixture as readFixtureText } from '../test/helpers/fixtures';

describe('parseActivityFile (AV-304 pipeline)', () => {
  it('detects, parses and validates a GPX file end to end', async () => {
    const { activity, detection } = await parseActivityFile(fixtureFile('route-with-elevation.gpx'));

    expect(detection.format).toBe('gpx');
    expect(activity.points).toHaveLength(4);
    expect(activity.derived?.distanceMeters).toBeGreaterThan(0);
    expect(activity.derived?.elevationGainMeters).toBeCloseTo(30);
    expect(activity.source.fileName).toBe('route-with-elevation.gpx');
  });

  it('surfaces malformed XML as a typed error', async () => {
    await expect(parseActivityFile(fixtureFile('malformed.gpx'))).rejects.toMatchObject({
      code: 'invalid_gpx_xml',
    });
  });

  it('surfaces an unsupported file as a typed error', async () => {
    await expect(
      parseActivityFile(fixtureFile('not-gpx.txt', 'text/plain')),
    ).rejects.toMatchObject({ code: 'unsupported_format' });
  });

  it('surfaces a point-free track as no_route_points', async () => {
    await expect(parseActivityFile(fixtureFile('no-points.gpx'))).rejects.toMatchObject({
      code: 'no_route_points',
    });
  });

  it('makes no network request while parsing (privacy regression)', async () => {
    const calls: unknown[] = [];
    const originalFetch = globalThis.fetch;
    globalThis.fetch = ((...args: unknown[]) => {
      calls.push(args);
      return Promise.reject(new Error('network access is not allowed during parsing'));
    }) as typeof fetch;

    try {
      await parseActivityFile(fixtureFile('simple-route.gpx'));
    } finally {
      globalThis.fetch = originalFetch;
    }

    expect(calls).toHaveLength(0);
  });
});

describe('FIT intake (AV-702)', () => {
  it('routes a .fit file through the same pipeline as GPX', async () => {
    const { activity, detection } = await parseActivityFile(
      binaryFixtureFile('ride-with-sensors.fit'),
    );

    expect(detection).toMatchObject({ format: 'fit', via: 'signature' });
    expect(activity.source.format).toBe('fit');
    expect(activity.points).toHaveLength(6);
    expect(activity.derived?.distanceMeters).toBeGreaterThan(0);
  });

  it('detects FIT by signature even when the file is misnamed', async () => {
    const bytes = await binaryFixtureFile('ride-with-sensors.fit').arrayBuffer();
    const misnamed = new File([bytes], 'ride.gpx', { type: 'application/gpx+xml' });

    const { activity, detection } = await parseActivityFile(misnamed);

    expect(detection.via).toBe('signature');
    expect(activity.source.format).toBe('fit');
  });

  it('reports a truncated FIT file as a FIT failure, with FIT-specific advice', async () => {
    const bytes = new Uint8Array(await binaryFixtureFile('ride-with-sensors.fit').arrayBuffer());

    await expect(
      parseActivityFile(new File([bytes.slice(0, 60)], 'broken.fit')),
    ).rejects.toMatchObject({ code: 'fit_parse_failed' });
  });

  it('says a FIT file carried no records rather than blaming the format', async () => {
    // Scribbling over the record data leaves a readable file with nothing in it.
    const bytes = new Uint8Array(await binaryFixtureFile('ride-with-sensors.fit').arrayBuffer());
    bytes.set([0xff, 0xff, 0xff, 0xff], 20);

    await expect(
      parseActivityFile(new File([bytes], 'empty.fit')),
    ).rejects.toMatchObject({ code: 'no_route_points' });
  });

  it('keeps an indoor FIT activity usable despite having no route', async () => {
    const { activity } = await parseActivityFile(binaryFixtureFile('treadmill-run.fit'));

    expect(activity.streams.hasLocation).toBe(false);
    expect(activity.points).toHaveLength(5);
    // Validation adds the warning, and must not reject the activity...
    const noGps = activity.warnings.filter((w) => w.code === 'no_location_stream');
    expect(noGps).toHaveLength(1);
    // ...exactly once: the reader should not be told the same thing twice.
    expect(new Set(activity.warnings.map((w) => w.message)).size).toBe(activity.warnings.length);
  });
});

describe('video is not accepted by the generic intake (AV-907)', () => {
  it('refuses a GoPro video here, however well it could be read elsewhere', async () => {
    // `extractGpmf` and `parseGopro` can read this exact file. The refusal is
    // the plan: AV-907 gives video a route of its own, with the progress and
    // cancellation a multi-gigabyte read needs. If this test ever fails
    // because someone added `gopro` to SUPPORTED_FORMATS, check AV-907 first.
    const video = new File([readBinaryFixture('hero8.mp4')], 'GH010042.mp4', {
      type: 'video/mp4',
    });

    await expect(parseActivityFile(video)).rejects.toMatchObject({
      code: 'unsupported_format',
      message: expect.stringMatching(/GoPro video with telemetry, but reading it is not available/i),
    });
  });
});

describe('KML intake (AV-761)', () => {
  it('routes a .kml file through the same pipeline as GPX', async () => {
    const { activity, detection } = await parseActivityFile(
      fixtureFile('route-linestring.kml', 'application/vnd.google-earth.kml+xml'),
    );

    expect(detection).toMatchObject({ format: 'kml', via: 'xml-root' });
    expect(activity.source.format).toBe('kml');
    expect(activity.points).toHaveLength(5);
    expect(activity.derived?.distanceMeters).toBeGreaterThan(0);
    // Validation's own note about the missing clock, exactly once.
    expect(activity.warnings.filter((w) => w.code === 'no_time_stream')).toHaveLength(1);
  });

  it('does not trust the MIME type: a KML body is read by its root, whatever it is called', async () => {
    const { detection } = await parseActivityFile(
      fixtureFile('track-timed.kml', 'application/octet-stream'),
    );

    expect(detection).toMatchObject({ format: 'kml', via: 'xml-root' });
  });

  it('reports malformed KML and a DTD as KML failures, with KML-specific advice', async () => {
    await expect(parseActivityFile(fixtureFile('malformed.kml'))).rejects.toMatchObject({
      code: 'invalid_kml_xml',
    });
    await expect(parseActivityFile(fixtureFile('dtd-entity.kml'))).rejects.toMatchObject({
      code: 'invalid_kml_xml',
      hint: expect.stringMatching(/KML/),
    });
  });

  it('turns away a KML file that holds places but no route', async () => {
    await expect(parseActivityFile(fixtureFile('no-route.kml'))).rejects.toMatchObject({
      code: 'no_route_points',
    });
  });

  it('makes no network request for a KML file full of links (privacy regression)', async () => {
    const calls: unknown[] = [];
    const originalFetch = globalThis.fetch;
    globalThis.fetch = ((...args: unknown[]) => {
      calls.push(args);
      return Promise.reject(new Error('network access is not allowed during parsing'));
    }) as typeof fetch;

    try {
      await parseActivityFile(fixtureFile('unsupported-features.kml'));
    } finally {
      globalThis.fetch = originalFetch;
    }

    expect(calls).toHaveLength(0);
  });
});

describe('data logs through the pipeline (AV-1302)', () => {
  afterEach(() => act(() => useColumnMappingStore.getState().cancel()));

  /** Answers the mapping step as the dialog would: the pre-mapped columns. */
  const answerWithSuggestions = async () => {
    await vi.waitFor(() => expect(useColumnMappingStore.getState().pending).toBeDefined());
    const request = useColumnMappingStore.getState().pending!;
    const header = request.headText.split('\n')[0]!.split(request.delimiter);
    useColumnMappingStore.getState().submit({ delimiter: request.delimiter, decimal: request.decimal, sport: 'motorsport', columns: suggestColumns(header) });
  };

  it('opens a CSV after the mapping step, reporting progress', async () => {
    const progress: number[] = [];
    const read = parseActivityFile(fixtureFile('motorsport-log.csv', 'text/csv'), { onProgress: (f) => progress.push(f) });
    await answerWithSuggestions();
    const { activity, detection } = await read;
    expect(detection).toEqual({ format: 'csv', via: 'content' });
    expect(activity.points).toHaveLength(61);
    expect(progress.at(-1)).toBe(1);
  });

  it('ends the parse with "Column mapping cancelled" when the reader cancels', async () => {
    const read = parseActivityFile(fixtureFile('motorsport-log.csv', 'text/csv'));
    await vi.waitFor(() => expect(useColumnMappingStore.getState().pending).toBeDefined());
    useColumnMappingStore.getState().cancel();
    await expect(read).rejects.toMatchObject({ code: 'mapping_cancelled', message: 'Column mapping cancelled.' });
  });

  it('is stopped by its signal, while the mapping is asked and while it is read', async () => {
    const controller = new AbortController();
    const asking = parseActivityFile(fixtureFile('motorsport-log.csv', 'text/csv'), { signal: controller.signal });
    await vi.waitFor(() => expect(useColumnMappingStore.getState().pending).toBeDefined());
    controller.abort();
    await expect(asking).rejects.toMatchObject({ code: 'extraction_cancelled' });
    expect(useColumnMappingStore.getState().pending).toBeUndefined();
  });

  it('opens a VBO and an NMEA file with no mapping step', async () => {
    expect((await parseActivityFile(fixtureFile('motorsport-log.vbo', 'text/plain'))).activity.source.format).toBe('vbo');
    expect((await parseActivityFile(fixtureFile('motorsport-log.nmea', 'text/plain'))).activity.source.format).toBe('nmea');
  });

  it('opens a DriftBox .brd with its laps and no mapping step (AV-1306)', async () => {
    const { activity, detection } = await parseActivityFile(fixtureFile('motorsport-driftbox.brd', 'application/octet-stream'));
    expect(detection).toEqual({ format: 'brd', via: 'content' });
    expect(activity.laps).toHaveLength(3);
    const lapTimer = (await parseActivityFile(fixtureFile('motorsport-driftbox.vbo', 'text/plain'))).activity;
    expect(lapTimer.laps).toHaveLength(3);
  });

  it('names a log it cannot read as a log error', async () => {
    await expect(parseActivityFile(new File(['[header]\ntime\n[data]\n'], 'x.vbo'))).rejects.toMatchObject({ code: 'invalid_log' });
  });

  it('lets a data log be larger than other files, up to 128 MiB (review)', async () => {
    const sized = (file: File, size: number) => Object.defineProperty(file, 'size', { value: size });
    const vbo = readFixtureText('motorsport-log.vbo');
    await expect(parseActivityFile(sized(new File([vbo], 'big.vbo'), 100 * 1024 * 1024))).resolves.toBeDefined();
    await expect(parseActivityFile(sized(new File([vbo], 'huge.vbo'), 200 * 1024 * 1024))).rejects.toMatchObject({ code: 'import_limit_exceeded' });
    await expect(parseActivityFile(sized(fixtureFile('simple-route.gpx'), 40 * 1024 * 1024))).rejects.toMatchObject({ code: 'import_limit_exceeded' });
  });
});
