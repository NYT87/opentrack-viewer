import { describe, expect, it } from 'vitest';
import { readFixture } from '../../test/helpers/fixtures';
import { suggestColumns, type ColumnMapping } from '../csv/fields';
import { csvRows, parseCsv, readCsvHead, readNumber } from '../csv/parseCsv';
import { parseNmea } from '../nmea/parseNmea';
import { parseVbo } from '../vbo/parseVbo';
import { LogSink } from './sink';
import { readLog } from './readLog';

const mappingFor = (text: string, overrides: Partial<ColumnMapping> = {}): ColumnMapping => {
  const head = readCsvHead(text);
  const header = [...csvRows(head.headText, head.delimiter)][0]!.cells;
  return { delimiter: head.delimiter, decimal: head.decimal, sport: 'motorsport', columns: suggestColumns(header), ...overrides };
};

describe('CSV rows (AV-1302)', () => {
  it('reads quoted fields with delimiters, quotes and line breaks in them', () => {
    const rows = [...csvRows('a,b\n"x, y","say ""hi"""\n"two\nlines",3\n', ',')].map((row) => row.cells);
    expect(rows).toEqual([['a', 'b'], ['x, y', 'say "hi"'], ['two\nlines', '3']]);
  });

  it('reads CRLF, a last line with no end and skips blank lines', () => {
    expect([...csvRows('a;b\r\n\r\n1;2', ';')].map((row) => row.cells)).toEqual([['a', 'b'], ['1', '2']]);
  });

  it('stops at a field that never ends rather than holding it: one endless line, an unclosed quote', () => {
    expect(() => [...csvRows('x'.repeat(50_000), ',')]).toThrowError(/too long/);
    expect(() => [...csvRows('a,b\n"never closed' + 'y'.repeat(50_000), ',')]).toThrowError(/too long/);
    expect(() => [...csvRows(','.repeat(2000), ',')]).toThrowError(/too long/);
  });

  it('reads numbers with a point or a comma and calls text what it is', () => {
    expect(readNumber('12,5', ',')).toBe(12.5);
    expect(readNumber(' -1.5e2 ', '.')).toBe(-150);
    expect(readNumber('', '.')).toBeUndefined();
    expect(readNumber('abc', '.')).toBeNaN();
    expect(readNumber('1,234.5', '.')).toBeNaN();
  });
});

describe('CSV head: delimiter and decimal separator', () => {
  it('finds a comma, a semicolon with decimal commas, and a tab', () => {
    expect(readCsvHead(readFixture('motorsport-log.csv'))).toMatchObject({ delimiter: ',', decimal: '.' });
    expect(readCsvHead(readFixture('motorsport-log-de.csv'))).toMatchObject({ delimiter: ';', decimal: ',' });
    expect(readCsvHead('t\tspeed\n0\t1.5\n1\t2.5\n')).toMatchObject({ delimiter: '\t', decimal: '.' });
  });
});

describe('parseCsv (AV-1302)', () => {
  const text = readFixture('motorsport-log.csv');

  it('reads the fixture through its pre-mapped headers, in stored units, with times counted from the start', () => {
    const mapping = mappingFor(text);
    expect(mapping.columns.map((column) => column.field)).toEqual([
      'timeSeconds', 'lat', 'lon', 'speed', 'rpm', 'gear', 'throttle', 'brake', 'lateralG', 'longitudinalG',
    ]);
    const activity = parseCsv(text, mapping, { fileName: 'motorsport-log.csv' });
    expect(activity.source.format).toBe('csv');
    expect(activity.metadata.sport).toBe('motorsport');
    expect(activity.points).toHaveLength(61);
    const point = activity.points[10]!;
    expect(point.speedMetersPerSecond).toBeCloseTo(20, 5);
    expect(point.engineRpm).toBe(4200);
    expect(point.gear).toBe(3);
    expect(point.lateralG).toBeCloseTo(0.82, 2);
    expect(point.time!.getTime() - activity.points[0]!.time!.getTime()).toBe(1000);
    expect(activity.streams).toMatchObject({ hasLocation: true, hasEngineRpm: true, hasLateralG: true, hasTime: true });
    // No date: the times count from the start, and the log says so, with no start time to show.
    expect(activity.warnings.map((warning) => warning.code)).toContain('log_time_relative');
    expect(activity.derived?.startTime).toBeUndefined();
    expect(activity.derived?.durationSeconds).toBeCloseTo(6, 3);
  });

  it('reads semicolons, decimal commas, quoted fields and date-times as UTC', () => {
    const de = readFixture('motorsport-log-de.csv');
    const mapping = mappingFor(de);
    expect(mapping.columns.map((column) => column.field)).toEqual(['timeAbsolute', 'ignore', 'lat', 'lon', 'ignore', 'ignore']);
    const columns = mapping.columns.map((column, index) => (index === 4 ? { field: 'speed' as const, unit: 'kmh' } : index === 5 ? { field: 'rpm' as const } : column));
    const activity = parseCsv(de, { ...mapping, columns });
    expect(activity.points).toHaveLength(21);
    expect(activity.points[0]!.time!.toISOString()).toBe('2026-05-03T10:15:00.000Z');
    expect(activity.metadata.startTime!.toISOString()).toBe('2026-05-03T10:15:00.000Z');
    expect(activity.points[0]!.lat).toBeCloseTo(35, 5);
    expect(activity.points[1]!.speedMetersPerSecond).toBeCloseTo(20, 5);
    expect(activity.warnings.map((warning) => warning.code)).not.toContain('log_time_relative');
  });

  it('converts units: mph, psi, m/s², a 0 to 1 throttle, radians, feet', () => {
    const csv = 't,v,p,g,th,st,alt\n0,10,100,9.80665,0.5,3.141592653589793,100\n1,20,200,0,1,0,0\n';
    const activity = parseCsv(csv, {
      delimiter: ',', decimal: '.', sport: 'motorsport',
      columns: [
        { field: 'timeSeconds', unit: 's' }, { field: 'speed', unit: 'mph' }, { field: 'brake', unit: 'psi' },
        { field: 'lateralG', unit: 'ms2' }, { field: 'throttle', unit: 'fraction' }, { field: 'steering', unit: 'rad' },
        { field: 'elevation', unit: 'ft' },
      ],
    });
    const first = activity.points[0]!;
    expect(first.speedMetersPerSecond).toBeCloseTo(4.4704, 4);
    expect(first.brakeBar).toBeCloseTo(100 / 14.5037738, 4);
    expect(first.lateralG).toBeCloseTo(1, 5);
    expect(first.throttlePercent).toBe(50);
    expect(first.steeringDegrees).toBeCloseTo(180, 5);
    expect(first.elevationMeters).toBeCloseTo(30.48, 4);
  });

  it('drops implausible values and counts each kind once in one warning, a position as a pair', () => {
    const csv = [
      't,lat,lon,v,rpm,thr,g,gear,x',
      '0,35,139,50,5000,50,1,3,1',
      '1,95,139,200,30000,120,12,15,abc',
      '2,35,200,-1,-5,-1,-11,-2,1',
      '3,35,139,50,,,,,',
    ].join('\n');
    const activity = parseCsv(csv, {
      delimiter: ',', decimal: '.', sport: 'motorsport',
      columns: [
        { field: 'timeSeconds', unit: 's' }, { field: 'lat' }, { field: 'lon' }, { field: 'speed', unit: 'ms' },
        { field: 'rpm' }, { field: 'throttle', unit: 'percent' }, { field: 'lateralG', unit: 'g' }, { field: 'gear' }, { field: 'heartRate' },
      ],
    });
    expect(activity.points[1]).not.toHaveProperty('lat');
    expect(activity.points[1]).not.toHaveProperty('lon');
    expect(activity.points[1]).not.toHaveProperty('speedMetersPerSecond');
    expect(activity.points[2]).not.toHaveProperty('lat');
    expect(activity.points[3]!.lat).toBe(35);
    const dropped = activity.warnings.filter((warning) => warning.code === 'log_values_dropped');
    expect(dropped).toHaveLength(1);
    expect(dropped[0]!.message).toBe(
      'Values left out: 2 positions out of range, 2 speeds over 140 m/s or below 0, 2 RPM below 0 or over 25,000, 2 throttle outside 0 to 100%, 2 G beyond ±10, 2 gears outside -1 to 12, 1 cells that are not numbers.',
    );
  });

  it('keeps no more than 250,000 points, thinning evenly and saying so', () => {
    const sink = new LogSink(1000);
    for (let i = 0; i < 4500; i += 1) sink.add({ seconds: i, speedMetersPerSecond: 1 });
    const activity = sink.finish({ format: 'csv', parserVersion: 't', relativeTime: true });
    expect(activity.points.length).toBeLessThan(1000);
    expect(activity.points.length).toBeGreaterThan(500);
    const step = activity.points[1]!.time!.getTime() - activity.points[0]!.time!.getTime();
    expect(activity.points.every((p, i) => i === 0 || p.time!.getTime() - activity.points[i - 1]!.time!.getTime() === step)).toBe(true);
    expect(activity.warnings.map((w) => w.code)).toContain('log_thinned');
  });

  it('refuses a log with no rows', () => {
    expect(() => parseCsv('a,b\n', { delimiter: ',', decimal: '.', sport: 'unknown', columns: [{ field: 'lat' }, { field: 'lon' }] })).toThrowError(/No usable rows/);
  });
});

describe('parseVbo (AV-1302)', () => {
  const activity = parseVbo(readFixture('motorsport-log.vbo'), { fileName: 'a.vbo' });

  it('reads minutes as degrees, longitude west-positive negated, km/h as m/s, UTC time on the file date', () => {
    expect(activity.source.format).toBe('vbo');
    expect(activity.points).toHaveLength(31);
    expect(activity.points[0]!.lat).toBeCloseTo(35, 4);
    // 139 degrees east is -8340 minutes in a VBO.
    expect(activity.points[0]!.lon).toBeCloseTo(139, 4);
    expect(activity.points[0]!.speedMetersPerSecond).toBeCloseTo(20, 3);
    expect(activity.points[0]!.time!.toISOString()).toBe('2026-05-03T10:15:00.000Z');
    expect(activity.points[30]!.time!.toISOString()).toBe('2026-05-03T10:15:03.000Z');
    expect(activity.metadata.startTime!.toISOString()).toBe('2026-05-03T10:15:00.000Z');
    expect(activity.metadata.sport).toBe('motorsport');
  });

  it('reads a channel it knows by name, with its unit', () => {
    expect(activity.points[10]!.engineRpm).toBe(4100);
    expect(activity.points[10]!.throttlePercent).toBe(56);
    expect(activity.streams.hasEngineRpm).toBe(true);
  });

  it('counts time from the start when the header states no date, and across midnight', () => {
    const text = [
      '[header]', 'time', 'latitude', 'longitude', '', '[column names]', 'time lat long', '', '[data]',
      '235958.00 +2100.0 -8340.0', '000000.00 +2100.1 -8340.0', '000002.00 +2100.2 -8340.0',
    ].join('\r\n');
    const relative = parseVbo(text);
    expect(relative.points.map((p) => p.time!.getTime() / 1000)).toEqual([0, 2, 4]);
    expect(relative.warnings.map((w) => w.code)).toContain('log_time_relative');
    const dated = parseVbo(`File created on 31/12/2025 @ 23:00:00\n\n${text}`);
    expect(dated.points[1]!.time!.toISOString()).toBe('2026-01-01T00:00:00.000Z');
  });

  it('takes a date whose second number cannot be a month as month-first, drops a short or unreadable row', () => {
    const text = 'File created on 12/31/2025 @ 23:00:00\n\n[header]\ntime\nlatitude\nlongitude\n\n[column names]\ntime lat long\n\n[data]\n120000.00 +2100.0 -8340.0\n120001.00 +2100.1\n120002.00 x -8340.0\n';
    const result = parseVbo(text);
    expect(result.points).toHaveLength(2);
    expect(result.points[0]!.time!.toISOString()).toBe('2025-12-31T12:00:00.000Z');
    expect(result.warnings.find((w) => w.code === 'log_values_dropped')!.message).toContain('2 cells that are not numbers');
  });

  it('refuses a file with no data section, and survives a line with no end', () => {
    expect(() => parseVbo('[header]\ntime\n')).toThrowError(/no \[header\] or no \[data\]/);
    expect(() => parseVbo('x'.repeat(200_000))).toThrowError();
  });
});

describe('parseNmea (AV-1302)', () => {
  const activity = parseNmea(readFixture('motorsport-log.nmea'), { fileName: 'a.nmea' });

  it('joins GGA altitude to RMC by time, in knots and metres, on the RMC date', () => {
    expect(activity.source.format).toBe('nmea');
    expect(activity.points).toHaveLength(7);
    expect(activity.points[0]!.speedMetersPerSecond).toBeCloseTo(20, 2);
    expect(activity.points.map((p) => p.elevationMeters)).toEqual([43, 44, 45, 46, 47, 48, 49]);
    expect(activity.points[0]!.time!.toISOString()).toBe('2026-05-03T10:15:00.000Z');
    expect(activity.points[0]!.lon).toBeCloseTo(139, 4);
  });

  it('drops a bad checksum and a sentence with no fix, and counts them in one warning', () => {
    const warnings = activity.warnings.filter((warning) => warning.code === 'nmea_sentences_dropped');
    expect(warnings).toHaveLength(1);
    expect(warnings[0]!.message).toBe('Sentences left out: 1 with a bad checksum, 1 with no fix.');
  });

  it('reads south and west as negative, a GGA-only log with relative time, and a fix quality of 0 as no fix', () => {
    const body = (b: string) => {
      let x = 0;
      for (const c of b) x ^= c.charCodeAt(0);
      return `$${b}*${x.toString(16).toUpperCase().padStart(2, '0')}`;
    };
    const text = [
      body('GNGGA,120000.00,3345.0000,S,15112.0000,W,1,08,1.0,10.0,M,0,M,,'),
      body('GNGGA,120001.00,3345.0100,S,15112.0100,W,1,08,1.0,11.0,M,0,M,,'),
      body('GNGGA,120002.00,3345.0200,S,15112.0200,W,0,00,1.0,12.0,M,0,M,,'),
    ].join('\r\n');
    const result = parseNmea(text);
    expect(result.points).toHaveLength(2);
    expect(result.points[0]!.lat).toBeCloseTo(-33.75, 5);
    expect(result.points[0]!.lon).toBeCloseTo(-151.2, 5);
    expect(result.points[1]!.time!.getTime()).toBe(1000);
    expect(result.warnings.map((w) => w.code)).toEqual(expect.arrayContaining(['log_time_relative', 'nmea_sentences_dropped']));
  });

  it('refuses a file with no usable sentence, and binary data', () => {
    expect(() => parseNmea('$GPRMC,1,2*00\n')).toThrowError(/No usable rows/);
    expect(() => parseNmea('\u0000\u0001\u0002'.repeat(10_000))).toThrowError();
  });
});

describe('review findings (AV-1302)', () => {
  const nmeaBody = (b: string) => {
    let x = 0;
    for (const c of b) x ^= c.charCodeAt(0);
    return `$${b}*${x.toString(16).toUpperCase().padStart(2, '0')}`;
  };
  const rmc = (time: string, date: string, lat: string) => nmeaBody(`GPRMC,${time},A,${lat},N,01100.0000,E,10.0,0.0,${date},,,A`);

  it('NMEA: the same times on two days are two sets of points, each on its own date', () => {
    const text = [
      rmc('100000.00', '010524', '4800.0000'), rmc('100001.00', '010524', '4800.0100'),
      rmc('100000.00', '020524', '5000.0000'), rmc('100001.00', '020524', '5000.0100'),
    ].join('\n');
    const activity = parseNmea(text);
    expect(activity.points).toHaveLength(4);
    expect(activity.points.map((p) => p.time!.toISOString())).toEqual([
      '2024-05-01T10:00:00.000Z', '2024-05-01T10:00:01.000Z', '2024-05-02T10:00:00.000Z', '2024-05-02T10:00:01.000Z',
    ]);
    expect(activity.points[2]!.lat).toBeCloseTo(50, 5);
  });

  it('NMEA: a GGA that comes before its RMC joins it, also past midnight', () => {
    const gga = (time: string) => nmeaBody(`GPGGA,${time},4800.0000,N,01100.0000,E,1,09,0.9,50.0,M,0,M,,`);
    const text = [
      gga('235959.00'), rmc('235959.00', '010524', '4800.0000'),
      gga('000000.00'), rmc('000000.00', '020524', '4800.0000'),
    ].join('\n');
    const activity = parseNmea(text);
    expect(activity.points).toHaveLength(2);
    expect(activity.points.map((p) => p.time!.toISOString())).toEqual(['2024-05-01T23:59:59.000Z', '2024-05-02T00:00:00.000Z']);
    expect(activity.points.every((p) => p.elevationMeters === 50 && p.speedMetersPerSecond !== undefined)).toBe(true);
  });

  it('NMEA: a receiver with no fix and no time yet is counted as no fix', () => {
    const text = [nmeaBody('GPRMC,,V,,,,,,,,,,N'), nmeaBody('GPGGA,,,,,,0,00,99.99,,,,,,'), rmc('100000.00', '010524', '4800.0000')].join('\n');
    const activity = parseNmea(text);
    expect(activity.warnings.find((w) => w.code === 'nmea_sentences_dropped')!.message).toBe('Sentences left out: 0 with a bad checksum, 2 with no fix.');
  });

  it('VBO: an empty line in [channel units] is a channel with no unit and keeps the others in place', () => {
    const text = [
      '[header]', 'time', 'latitude', 'longitude', 'brake', 'gear', '', '[channel units]', 'psi', '', '',
      '[column names]', 'time lat long brake gear', '', '[data]', '120000.00 +2100.0 -8340.0 145.037738 3',
    ].join('\n');
    const point = parseVbo(text).points[0]!;
    expect(point.brakeBar).toBeCloseTo(10, 4);
    expect(point.gear).toBe(3);
  });

  it('CSV: a date-time with a spaced zone is read, an epoch that is no date is counted, not stored', () => {
    const csv = 't,lat,lon\n2024-05-01 12:00:00 +02:00,1,1\n1714560000000000000,1,1\n1714560000,1,1\n';
    const activity = parseCsv(csv, { delimiter: ',', decimal: '.', sport: 'unknown', columns: [{ field: 'timeAbsolute' }, { field: 'lat' }, { field: 'lon' }] });
    expect(activity.points[0]!.time!.toISOString()).toBe('2024-05-01T10:00:00.000Z');
    expect(activity.points[1]!.time).toBeUndefined();
    expect(activity.points[2]!.time!.toISOString()).toBe('2024-05-01T10:40:00.000Z');
    const withT = parseCsv('t,lat,lon\n2024-05-01T12:00:00 +02:00,1,1\n', { delimiter: ',', decimal: '.', sport: 'unknown', columns: [{ field: 'timeAbsolute' }, { field: 'lat' }, { field: 'lon' }] });
    expect(withT.points[0]!.time!.toISOString()).toBe('2024-05-01T10:00:00.000Z');
    expect(activity.warnings.find((w) => w.code === 'log_values_dropped')!.message).toContain('1 cells that are not numbers');
  });
});

describe('readLog (AV-1302)', () => {
  const big = () => {
    const rows = ['t,speed'];
    for (let i = 0; i < 300_000; i += 1) rows.push(`${i / 100},${(i % 50) + 10}`);
    return new File([rows.join('\n')], 'big.csv');
  };
  const mapping: ColumnMapping = { delimiter: ',', decimal: '.', sport: 'motorsport', columns: [{ field: 'timeSeconds', unit: 's' }, { field: 'speed', unit: 'kmh' }] };

  it('reads a 300,000-row log with progress ending at 1 and thins it under the point cap', async () => {
    const seen: number[] = [];
    const activity = await readLog({ kind: 'csv', file: big(), mapping }, { onProgress: (f) => seen.push(f) });
    expect(seen[0]).toBe(0);
    expect(seen.at(-1)).toBe(1);
    expect(seen.every((f, i) => i === 0 || f >= seen[i - 1]!)).toBe(true);
    expect(activity.points.length).toBeLessThan(250_000);
    expect(activity.warnings.map((w) => w.code)).toContain('log_thinned');
  });

  it('stops when the signal aborts, as a stopped read', async () => {
    const controller = new AbortController();
    const read = readLog({ kind: 'csv', file: big(), mapping }, { signal: controller.signal, onProgress: (f) => f > 0 && controller.abort() });
    await expect(read).rejects.toMatchObject({ code: 'extraction_cancelled' });
    await expect(readLog({ kind: 'vbo', file: new File([''], 'x.vbo') }, { signal: controller.signal })).rejects.toMatchObject({ code: 'extraction_cancelled' });
  });
});
