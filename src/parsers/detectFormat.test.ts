import { describe, expect, it } from 'vitest';
import { detectFormat, detectSupportedFormat, SUPPORTED_FORMATS } from './detectFormat';
import { ActivityError } from '../domain/errors';
import { fixtureFile, readBinaryFixture, readFixture } from '../test/helpers/fixtures';
import { detectLogFormat, nmeaChecksumOk, sniffDelimiter } from './detectFormat';

const fileOf = (name: string, content: string, type = ''): File =>
  new File([content], name, { type });

describe('detectFormat (AV-103)', () => {
  it('detects GPX from the XML root element', async () => {
    const detection = await detectFormat(fixtureFile('simple-route.gpx'));

    expect(detection).toEqual({ format: 'gpx', via: 'xml-root' });
  });

  it('detects GPX by root element even when the extension is wrong', async () => {
    const detection = await detectFormat(fileOf('route.dat', readFixture('simple-route.gpx')));

    expect(detection.format).toBe('gpx');
    expect(detection.via).toBe('xml-root');
  });

  it('falls back to the file extension', async () => {
    const detection = await detectFormat(fileOf('activity.gpx', 'not yet valid xml'));

    expect(detection).toEqual({ format: 'gpx', via: 'extension' });
  });

  it('detects a FIT file by its ".FIT" header signature', async () => {
    const header = new Uint8Array(16);
    header.set([0x2e, 0x46, 0x49, 0x54], 8); // ".FIT" at byte 8
    const file = new File([header], 'ride.bin');

    expect(await detectFormat(file)).toEqual({ format: 'fit', via: 'signature' });
  });

  it('detects TCX and KML roots', async () => {
    const tcx = fileOf('a.xml', '<?xml version="1.0"?><TrainingCenterDatabase/>');
    const kml = fileOf('b.xml', '<?xml version="1.0"?><kml/>');

    expect((await detectFormat(tcx)).format).toBe('tcx');
    expect((await detectFormat(kml)).format).toBe('kml');
  });

  it('throws a typed error for unknown files', async () => {
    await expect(detectFormat(fixtureFile('not-gpx.txt', 'text/plain'))).rejects.toBeInstanceOf(
      ActivityError,
    );
    await expect(detectFormat(fixtureFile('not-gpx.txt'))).rejects.toMatchObject({
      code: 'unsupported_format',
    });
  });
});

describe('detectSupportedFormat', () => {
  it('passes GPX through', async () => {
    expect((await detectSupportedFormat(fixtureFile('simple-route.gpx'))).format).toBe('gpx');
  });

  it('accepts FIT, which this build now parses (AV-702)', async () => {
    const header = new Uint8Array(16);
    header.set([0x2e, 0x46, 0x49, 0x54], 8);

    await expect(detectSupportedFormat(new File([header], 'ride.fit'))).resolves.toMatchObject({
      format: 'fit',
      via: 'signature',
    });
  });

  it('accepts TCX, which this build now parses (AV-751)', async () => {
    const tcx =
      '<?xml version="1.0"?><TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2" />';

    await expect(detectSupportedFormat(new File([tcx], 'ride.tcx'))).resolves.toMatchObject({
      format: 'tcx',
    });
  });

  it('names every format the build reads when it turns one away', async () => {
    // User-facing text that must not outlive the format list it describes.
    let hint = '';
    try {
      await detectSupportedFormat(new File(['{}'], 'route.geojson'));
    } catch (error) {
      hint = (error as ActivityError).hint;
    }

    expect(hint).not.toBe('');
    for (const format of SUPPORTED_FORMATS) {
      expect(hint).toContain(`.${format}`);
    }
  });

  it('accepts KML, which this build now parses (AV-761)', async () => {
    const kml = '<?xml version="1.0"?><kml xmlns="http://www.opengis.net/kml/2.2" />';

    await expect(detectSupportedFormat(new File([kml], 'route.kml'))).resolves.toMatchObject({
      format: 'kml',
      via: 'xml-root',
    });
  });

  it('rejects recognized-but-unimplemented formats', async () => {
    // GeoJSON is recognized, but is only ever evaluated on user need.
    await expect(
      detectSupportedFormat(new File(['{"type":"FeatureCollection"}'], 'route.geojson')),
    ).rejects.toMatchObject({ code: 'unsupported_format' });
  });
});

describe('video detection (AV-902)', () => {
  const video = (fixture: string, name = fixture) =>
    new File([readBinaryFixture(fixture)], name, { type: 'video/mp4' });

  it('recognizes a GoPro video by the markers in its tail', async () => {
    // A camera writes `moov` at the end, so the head cannot answer this.
    await expect(detectFormat(video('gopro-with-telemetry.mp4'))).resolves.toEqual({
      format: 'gopro',
      via: 'signature',
    });
  });

  it('recognizes HERO7-style markers near the head', async () => {
    const bytes = new Uint8Array(128);
    bytes.set([0x00, 0x00, 0x00, 0x14, 0x66, 0x74, 0x79, 0x70]); // ftyp
    bytes.set(new TextEncoder().encode('GPRO HERO7 Black GPS5'), 24);

    await expect(detectFormat(new File([bytes], 'hero7-head-markers.mp4'))).resolves.toEqual({
      format: 'gopro',
      via: 'signature',
    });
  });

  it('recognizes a video with no telemetry as just a video', async () => {
    await expect(detectFormat(video('plain-video.mp4'))).resolves.toEqual({
      format: 'video',
      via: 'signature',
    });
  });

  it('trusts the container over the extension, either way', async () => {
    // A GoPro recording renamed `.mov`, and a text file renamed `.mp4`.
    await expect(detectFormat(video('gopro-with-telemetry.mp4', 'GX010042.mov'))).resolves
      .toMatchObject({ format: 'gopro', via: 'signature' });

    const notAVideo = new File(['not a video at all'], 'lies.mp4');
    await expect(detectFormat(notAVideo)).resolves.toEqual({
      format: 'video',
      via: 'extension',
    });
  });

  it('turns a video away for its own reason, not a generic one', async () => {
    await expect(detectSupportedFormat(video('plain-video.mp4'))).rejects.toMatchObject({
      code: 'unsupported_format',
      message: expect.stringMatching(/only GoPro videos carry the telemetry/i),
    });

    // ...and a GoPro file is told it was recognized, which is a different thing.
    await expect(detectSupportedFormat(video('gopro-with-telemetry.mp4'))).rejects.toMatchObject({
      code: 'unsupported_format',
      message: expect.stringMatching(/GoPro video with telemetry, but reading it is not available/i),
    });
  });

  it('reads only the head of a file that is not a video', async () => {
    // The tail sniff is the expensive half, and a GPX must never pay for it.
    const reads: [number, number][] = [];
    const gpx = fixtureFile('simple-route.gpx');
    const original = gpx.slice.bind(gpx);
    gpx.slice = ((start = 0, end = gpx.size) => {
      reads.push([start, end]);
      return original(start, end);
    }) as File['slice'];

    await detectFormat(gpx);

    expect(reads).toEqual([[0, 512]]);
  });

  it('recognizes a file an actual camera wrote', async () => {
    // The generated fixtures above are box shells; this is a real HERO8 clip,
    // with a real moov at the end. The design is only worth anything if it
    // works on that.
    const file = new File([readBinaryFixture('hero8.mp4')], 'GH010042.mp4');

    await expect(detectFormat(file)).resolves.toEqual({ format: 'gopro', via: 'signature' });
  });

  it('never reads a whole video, however large it claims to be', async () => {
    // The point of the whole approach: a multi-gigabyte recording is
    // identified from two small windows, not by loading it.
    const bytes = readBinaryFixture('gopro-with-telemetry.mp4');
    const file = new File([bytes], 'GX010042.mp4');
    const reads: [number, number][] = [];
    const original = file.slice.bind(file);
    file.slice = ((start = 0, end = file.size) => {
      reads.push([start, end === undefined ? file.size : end]);
      return original(start, end);
    }) as File['slice'];

    await detectFormat(file);

    // The head, then the tail — and nothing in between.
    expect(reads).toHaveLength(2);
    expect(reads[0]).toEqual([0, 512]);
    expect(reads[1]![0]).toBeGreaterThanOrEqual(512);
    const readBytes = reads.reduce((sum, [start, end]) => sum + (end - start), 0);
    expect(readBytes).toBeLessThan(file.size + 64 * 1024);
  });
});

describe('data log detection (AV-1302)', () => {
  const log = (name: string) => fileOf(name.replace(/^/, 'renamed-'), readFixture(name));

  it('tells a VBO, NMEA and CSV by what they hold, whatever they are called', async () => {
    await expect(detectFormat(fileOf('a.dat', readFixture('motorsport-log.vbo')))).resolves.toEqual({ format: 'vbo', via: 'content' });
    await expect(detectFormat(fileOf('a.txt', readFixture('motorsport-log.nmea')))).resolves.toEqual({ format: 'nmea', via: 'content' });
    await expect(detectFormat(log('motorsport-log.csv'))).resolves.toEqual({ format: 'csv', via: 'content' });
    await expect(detectFormat(fileOf('a.log', readFixture('motorsport-log-de.csv')))).resolves.toEqual({ format: 'csv', via: 'content' });
    await expect(detectFormat(fileOf('a.tsv', 'time\tspeed\n0\t1\n1\t2\n'))).resolves.toEqual({ format: 'csv', via: 'content' });
  });

  it('falls back to the extension: .vbo, .nmea, .csv and .tsv, but not a plain .txt or .log', async () => {
    await expect(detectFormat(fileOf('a.vbo', 'garbled'))).resolves.toEqual({ format: 'vbo', via: 'extension' });
    await expect(detectFormat(fileOf('a.nmea', 'garbled'))).resolves.toEqual({ format: 'nmea', via: 'extension' });
    await expect(detectFormat(fileOf('a.csv', 'one column'))).resolves.toEqual({ format: 'csv', via: 'extension' });
    await expect(detectFormat(fileOf('a.tsv', 'one column'))).resolves.toEqual({ format: 'csv', via: 'extension' });
    await expect(detectFormat(fileOf('a.txt', 'one line of prose'))).rejects.toMatchObject({ code: 'unsupported_format' });
    await expect(detectFormat(fileOf('a.log', 'one line of prose'))).rejects.toMatchObject({ code: 'unsupported_format' });
  });

  it('wants valid checksums for NMEA, a header row for CSV, and the same field count in every row', () => {
    const good = '$GPGGA,101500.00,3500.0000,N,13900.0000,E,1,09,0.9,43.0,M,39.0,M,,*59';
    expect(nmeaChecksumOk(good)).toBe(true);
    expect(nmeaChecksumOk(good.replace('*59', '*58'))).toBe(false);
    expect(detectLogFormat(`${good}\n`)).toBe('nmea');
    expect(detectLogFormat(`${good.replace('*59', '*58')}\n`)).toBeUndefined();
    expect(detectLogFormat('1,2\n3,4\n5,6\n')).toBeUndefined();
    expect(detectLogFormat('a,b\n1,2\n3\n')).toBeUndefined();
    expect(detectLogFormat('a,b\n1,2\n3,4\n')).toBe('csv');
    expect(detectLogFormat('[header]\ntime\n[column names]\ntime\n')).toBe('vbo');
    expect(detectLogFormat('[header]\ntime\n')).toBeUndefined();
  });

  it('tells a DriftBox .brd by its rows, before the CSV sniffer, and by its extension (AV-1306)', async () => {
    const brd = readFixture('motorsport-driftbox.brd');
    await expect(detectFormat(fileOf('a.brd', brd))).resolves.toEqual({ format: 'brd', via: 'content' });
    await expect(detectFormat(fileOf('a.txt', brd))).resolves.toEqual({ format: 'brd', via: 'content' });
    await expect(detectFormat(fileOf('a.brd', 'garbled'))).resolves.toEqual({ format: 'brd', via: 'extension' });
    expect(detectLogFormat(brd)).toBe('brd');
    // A tab table with a header row, or with rows of another shape, is not one.
    expect(detectLogFormat(`lap\ttime\n${brd}`)).not.toBe('brd');
    const cells = brd.split('\r\n')[0]!.split('\t');
    const without = (at: number, value: string) => cells.map((c, i) => (i === at ? value : c)).join('\t');
    expect(detectLogFormat(without(0, '0'))).not.toBe('brd');
    expect(detectLogFormat(without(1, '0.6'))).not.toBe('brd');
    expect(detectLogFormat(without(7, '91'))).not.toBe('brd');
    expect(detectLogFormat(cells.slice(0, 19).join('\t'))).not.toBe('brd');
    expect(detectLogFormat('time\tspeed\n0\t1\n1\t2\n')).toBe('csv');
  });

  it('says what a file looks like when it is none of them', async () => {
    await expect(detectFormat(fileOf('x.bin', 'plain prose\nwith lines'))).rejects.toThrowError(/looks like text that is not a table/);
    await expect(detectFormat(fileOf('x.bin', new Uint8Array([1, 0, 2, 0, 3]) as unknown as string))).rejects.toThrowError(/looks like binary data/);
    await expect(detectFormat(fileOf('x.bin', ''))).rejects.toThrowError(/an empty file/);
  });

  it('refuses MoTeC .ld and AiM .xrk with how to export CSV', async () => {
    await expect(detectFormat(fileOf('a.ld', 'x'))).rejects.toThrowError(/MoTeC i2.*export the session as CSV/);
    await expect(detectFormat(fileOf('a.xrk', 'x'))).rejects.toThrowError(/AiM Race Studio.*export the session as CSV/);
  });

  it('is supported now', async () => {
    for (const format of ['csv', 'vbo', 'nmea', 'brd']) expect(SUPPORTED_FORMATS).toContain(format);
  });

  it('does not take prose, JSON lines, a binary or empty .csv, or a spreadsheet for a table (review)', async () => {
    expect(detectLogFormat('Hello, world\nDear John, thanks\n')).toBeUndefined();
    expect(detectLogFormat('{"a":1,"b":2}\n{"a":3,"b":4}\n')).toBeUndefined();
    await expect(detectFormat(fileOf('a.csv', new Uint8Array([80, 75, 0, 3]) as unknown as string))).rejects.toThrowError(/looks like binary data/);
    await expect(detectFormat(fileOf('a.csv', ''))).rejects.toThrowError(/an empty file/);
  });

  it('takes a fully quoted table for one', () => {
    expect(detectLogFormat('"time","lat"\n"1.0","48.1"\n"2.0","48.2"\n')).toBe('csv');
  });

  it('takes the delimiter that splits most where a comma is only a decimal (review)', () => {
    expect(detectLogFormat('Zeit, s;Tempo, km/h;x\n1,5;2,5;3\n2,5;3,5;4\n')).toBe('csv');
    expect(sniffDelimiter(['a;b;c', '1,5;2;3'])).toBe(';');
  });
});
