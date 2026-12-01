import { describe, expect, it } from 'vitest';
import { buildGpx } from './gpx/buildGpx';
import { buildTcx } from './tcx/buildTcx';
import { buildFit } from './fit/buildFit';
import { exportActivity } from './index';
import { parseGpx } from '../parsers/gpx/parseGpx';
import { parseFit } from '../parsers/fit/parseFit';
import { makeActivity } from '../test/helpers/activity';

const drive = (channels: Record<string, unknown> = {}) => {
  const activity = makeActivity(
    [0, 1, 2].map((second) => ({
      time: new Date(Date.UTC(2024, 0, 1, 10, 0, second)),
      lat: 40 + second * 0.0001,
      lon: -3,
      ...channels,
    })),
  );
  activity.metadata.sport = 'motorsport';
  return activity;
};

const channels = { engineRpm: 5000, gear: 3, throttlePercent: 80, brakeBar: 10, brakeOn: true, steeringDegrees: 12, lateralG: 0.4, longitudinalG: -0.8 };
const dropped = (warnings: { code: string; message: string }[]) => warnings.find((warning) => warning.code === 'export_motorsport_channels_dropped');

describe('exporting motorsport channels (AV-1301)', () => {
  it('names every channel each export drops, for GPX, TCX and FIT', () => {
    const activity = drive(channels);
    const all = /engine RPM, gear, throttle, brake pressure, brake switch, steering angle, lateral G, longitudinal G/;
    expect(dropped(buildGpx(activity).warnings)?.message).toMatch(/^GPX has no standard field for /);
    expect(dropped(buildGpx(activity).warnings)?.message).toMatch(all);
    expect(dropped(buildTcx(activity).warnings)?.message).toMatch(/^TCX has no standard field for .*not written/);
    expect(dropped(buildTcx(activity).warnings)?.message).toMatch(all);
    expect(dropped(buildFit(activity).warnings)?.message).toMatch(/^FIT has no standard field for /);
    expect(dropped(buildFit(activity).warnings)?.message).toMatch(all);
  });

  it('names only what the activity has, in the singular for one', () => {
    const only = drive({ engineRpm: 4000 });
    expect(dropped(buildGpx(only).warnings)?.message).toMatch(/^GPX has no standard field for engine RPM, so it is not written\./);
  });

  it('says nothing when the activity records none, and derived G is not a loss', () => {
    for (const build of [buildGpx, buildTcx, buildFit]) expect(dropped(build(drive()).warnings)).toBeUndefined();
  });

  it('carries the warning through exportActivity, and a section of the activity keeps it', async () => {
    const result = await exportActivity(drive(channels), { format: 'gpx' });
    expect(dropped(result.warnings)).toBeDefined();
    const section = await exportActivity(drive(channels), { format: 'fit', range: { startIndex: 0, endIndex: 1 } });
    expect(dropped(section.warnings)).toBeDefined();
  });

  it('keeps the sport itself through GPX and FIT, and TCX says it is approximated', async () => {
    const activity = drive();
    const gpx = parseGpx(buildGpx(activity).xml, { fileName: 'drive.gpx' });
    expect(gpx.metadata.sport).toBe('motorsport');
    const fit = await parseFit(await (await exportActivity(activity, { format: 'fit' })).blob.arrayBuffer(), { fileName: 'drive.fit' });
    expect(fit.metadata.sport).toBe('motorsport');
    expect(buildTcx(activity).warnings.map((warning) => warning.code)).toContain('export_sport_approximated');
  });
});

describe('racing speeds through GPX and FIT (AV-1301)', () => {
  it('reads and writes a recorded 60 m/s on a motorsport activity, so the message about speed is true', async () => {
    const activity = drive({ speedMetersPerSecond: 60 });
    const gpx = buildGpx(activity);
    expect(gpx.xml).toContain('<gpxtpx:speed>60</gpxtpx:speed>');
    const back = parseGpx(gpx.xml, { fileName: 'drive.gpx' });
    expect(back.metadata.sport).toBe('motorsport');
    expect(back.points[0]?.speedMetersPerSecond).toBe(60);
    const fit = await parseFit(await (await exportActivity(activity, { format: 'fit' })).blob.arrayBuffer(), { fileName: 'drive.fit' });
    expect(fit.points[0]?.speedMetersPerSecond).toBeCloseTo(60, 2);
    expect(buildTcx(activity).xml).toContain('<ns3:Speed>60</ns3:Speed>');
  });
});

describe('the speed written is held to the activity’s own sport (TD-109)', () => {
  const withSpeed = (sport: 'running' | 'motorsport', speedMetersPerSecond: number) => {
    const activity = drive({ speedMetersPerSecond });
    activity.metadata.sport = sport;
    return activity;
  };

  it('leaves a 50 m/s glitch out of a run’s GPX, TCX and FIT, and keeps 60 m/s on a motorsport activity', async () => {
    expect(buildGpx(withSpeed('running', 50)).xml).not.toContain('<gpxtpx:speed>');
    expect(buildTcx(withSpeed('running', 50)).xml).not.toContain('<ns3:Speed>');
    const run = await parseFit(await (await exportActivity(withSpeed('running', 50), { format: 'fit' })).blob.arrayBuffer(), { fileName: 'run.fit' });
    expect(run.points.every((point) => point.speedMetersPerSecond === undefined)).toBe(true);

    expect(buildGpx(withSpeed('motorsport', 60)).xml).toContain('<gpxtpx:speed>60</gpxtpx:speed>');
    expect(buildTcx(withSpeed('motorsport', 60)).xml).toContain('<ns3:Speed>60</ns3:Speed>');
  });
});

describe('exporting a log that states no date (AV-1302, TD-110)', () => {
  const sentence = (body: string) => {
    let sum = 0;
    for (const char of body) sum ^= char.charCodeAt(0);
    return `$${body}*${sum.toString(16).toUpperCase().padStart(2, '0')}`;
  };
  const gga = (second: number, minutes: string) => sentence(`GPGGA,12000${second}.00,4000.${minutes},N,00300.0000,W,1,08,1.0,600.0,M,0.0,M,,`);
  const dateless = async () => {
    const { parseActivityFile } = await import('../parsers');
    const file = new File([[gga(0, '0000'), gga(1, '0100'), gga(2, '0200')].join('\r\n')], 'gga.nmea');
    return (await parseActivityFile(file)).activity;
  };
  const relative = (warnings: { code: string; message: string }[]) => warnings.find((warning) => warning.code === 'export_time_relative');

  it('says in GPX and TCX that the 1970 times are not real dates, and FIT refuses with that reason', async () => {
    const activity = await dateless();
    for (const format of ['gpx', 'tcx'] as const) {
      const result = await exportActivity(activity, { format });
      expect(await result.blob.text()).toContain('1970-01-01T00:00:00');
      expect(relative(result.warnings)?.message).toMatch(/states no date.*1 January 1970/);
    }
    await expect(exportActivity(activity, { format: 'fit' })).rejects.toThrow(/this log states no date/);
  });

  it('adds no such note to a dated activity', async () => {
    const result = await exportActivity(drive({}), { format: 'gpx' });
    expect(relative(result.warnings)).toBeUndefined();
  });
});
