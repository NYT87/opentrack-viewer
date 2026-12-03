import { describe, expect, it } from 'vitest';
import type { ActivityPoint } from '../activity';
import { timingSamples } from './crossings';
import {
  MAX_COMPARISON_ROWS,
  alignLaps,
  lapPoints,
  markersAt,
  metersAtTime,
  nearestRow,
  positionAt,
  positionAtTime,
  secondsAt,
  type ComparisonLap,
} from './compare';
import { lapTrace } from './delta';
import { timeLaps } from './timing';
import { NORTH_LINE, activityFromSamples, circuitSamples, onCircle } from '../../test/helpers/lapRoute';

const CIRCUMFERENCE = 2 * Math.PI * 80;

/** The one timed lap of a drive round the circle, with the channels `channels` gives each point. */
function lapOf(options: { speed: number; speedAt?: (theta: number) => number; channels?: (i: number) => Partial<ActivityPoint> }): ComparisonLap {
  const samples = circuitSamples({ speeds: [options.speed], speedAt: options.speedAt });
  const activity = activityFromSamples(samples);
  const points = activity.points.map((point, i) => ({ ...point, ...options.channels?.(i) }));
  const lap = timeLaps(timingSamples(points), { mode: 'circuit', start: NORTH_LINE, sectors: [] }).laps.find((each) => each.seconds !== undefined)!;
  const trace = lapTrace(timingSamples(points), lap.startMs, lap.endMs)!;
  return { startMs: lap.startMs, trace, points: lapPoints(points, lap.startMs, lap.endMs) };
}

describe('aligning two laps by distance (AV-1305, TD-113)', () => {
  const steady = lapOf({ speed: 20 });
  // 10 m/s through the second quarter of the lap (a corner), 20 elsewhere: about 6.3 s lost there.
  const corner = lapOf({ speed: 20, speedAt: (theta) => (theta >= Math.PI / 2 && theta < Math.PI ? 10 : 20) });

  it('gives a row every metre from the start to the shorter lap, with both times and the delta, compared less reference', () => {
    const { rows } = alignLaps(steady, corner);
    const length = Math.min(steady.trace.meters.at(-1)!, corner.trace.meters.at(-1)!);
    expect(rows[0]).toMatchObject({ meters: 0, referenceSeconds: 0, comparedSeconds: 0, deltaSeconds: 0 });
    expect(rows[1]!.meters).toBe(1);
    expect(rows.at(-1)!.meters).toBeCloseTo(length, 6);
    expect(rows.length).toBe(Math.floor(length) + 2);
    for (const row of rows) expect(row.deltaSeconds).toBeCloseTo(row.comparedSeconds - row.referenceSeconds, 12);
    // At 20 m/s a metre is 0.05 s.
    expect(rows[100]!.referenceSeconds).toBeCloseTo(5, 1);
  });

  it('shows the time lost in one corner as a rise of the delta there and nowhere else', () => {
    const { rows } = alignLaps(steady, corner);
    const at = (meters: number) => rows.find((row) => row.meters >= meters)!.deltaSeconds;
    const quarter = CIRCUMFERENCE / 4;
    // Level before the corner, rising through it, level after at the whole loss: positive, the compared lap is slower.
    expect(Math.abs(at(quarter - 10))).toBeLessThan(0.3);
    expect(at(quarter + (quarter / 2))).toBeGreaterThan(2);
    expect(at(quarter + (quarter / 2))).toBeLessThan(4.5);
    expect(Math.abs(at(2 * quarter + 20) - quarter / 20)).toBeLessThan(0.4);
    expect(Math.abs(at(CIRCUMFERENCE - 10) - at(2 * quarter + 20))).toBeLessThan(0.3);
    // And the other way about, the same curve reversed.
    const back = alignLaps(corner, steady).rows;
    expect(back.at(-1)!.deltaSeconds).toBeCloseTo(-rows.at(-1)!.deltaSeconds, 6);
  });

  it('reads speed, throttle and brake where a lap recorded them, by distance, and leaves out what neither did', () => {
    const recorded = lapOf({ speed: 20, channels: (i) => ({ speedMetersPerSecond: 20, throttlePercent: 50, brakeBar: i < 100 ? 10 : 0 }) });
    const plain = lapOf({ speed: 20 });
    const both = alignLaps(recorded, plain);
    expect(both.has).toEqual({ speed: true, throttle: true, brake: true, rpm: false, gear: false, lateralG: false, longitudinalG: false });
    expect(both.rows[10]!.reference).toEqual({ speed: 20, throttle: 50, brake: 10 });
    expect(both.rows[10]!.compared).toEqual({});
    expect(both.brakeUnit).toBe('bar');
    expect(Object.values(alignLaps(plain, plain).has).some(Boolean)).toBe(false);
  });

  it('reads RPM, gear and G by distance, a gear as the nearer whole one, and says which G is derived (AV-1401)', () => {
    const recorded = lapOf({ speed: 20, channels: (i) => ({ engineRpm: 4000 + i, gear: i < 100 ? 2 : 3, lateralG: 0.5, longitudinalG: -0.25 }) });
    const plain = lapOf({ speed: 20 });
    const aligned = alignLaps(recorded, plain, { derived: { lateralG: true } });
    expect(aligned.has).toMatchObject({ rpm: true, gear: true, lateralG: true, longitudinalG: true });
    expect(aligned.derived).toEqual({ lateralG: true, longitudinalG: false });
    expect(aligned.rows[10]!.reference).toMatchObject({ lateralG: 0.5, longitudinalG: -0.25, gear: 2 });
    expect(aligned.rows[10]!.reference.rpm).toBeGreaterThan(4000);
    expect(Number.isInteger(aligned.rows[30]!.reference.gear)).toBe(true);
    expect(aligned.rows[10]!.compared).toEqual({});
    expect(alignLaps(plain, plain).derived).toEqual({ lateralG: false, longitudinalG: false });
  });

  it('reads the brake switch as 0 or 100, and uses it for both laps when one has only a switch', () => {
    const pressure = lapOf({ speed: 20, channels: () => ({ brakeBar: 12, brakeOn: true }) });
    const pedal = lapOf({ speed: 20, channels: () => ({ brakeOn: true }) });
    const switchOnly = alignLaps(pedal, pedal);
    expect(switchOnly.brakeUnit).toBe('%');
    expect(switchOnly.rows[5]!.reference.brake).toBe(100);
    const mixed = alignLaps(pressure, pedal);
    expect(mixed.brakeUnit).toBe('%');
    expect(mixed.rows[5]!.reference.brake).toBe(100);
  });

  it('steps a long lap wider than a metre so there are at most about five thousand rows', () => {
    const long: ComparisonLap = { startMs: 0, trace: { seconds: [0, 1000], meters: [0, 20_000] }, points: [] };
    const { rows } = alignLaps(long, long);
    expect(rows.length).toBeLessThanOrEqual(MAX_COMPARISON_ROWS + 1);
    expect(rows.at(-1)!.meters).toBe(20_000);
    expect(rows[1]!.meters).toBeGreaterThan(1);
    expect(alignLaps(long, long, { stepMeters: 10_000 }).rows.map((row) => row.meters)).toEqual(expect.arrayContaining([0, 20_000]));
  });
});

describe('how far along a lap a moment is (AV-1401)', () => {
  it('reads the distance at a time inside the lap and nothing outside it', () => {
    const lap = lapOf({ speed: 20 });
    expect(metersAtTime(lap, lap.startMs)).toBeCloseTo(0, 6);
    expect(metersAtTime(lap, lap.startMs + 5000)).toBeCloseTo(100, 0);
    expect(metersAtTime(lap, lap.startMs - 1)).toBeUndefined();
    expect(metersAtTime(lap, lap.startMs + lap.trace.seconds.at(-1)! * 1000 + 1)).toBeUndefined();
    expect(metersAtTime(lap, NaN)).toBeUndefined();
  });
});

describe('where the two markers are at a cursor (AV-1305, TD-113)', () => {
  const fast = lapOf({ speed: 25 });
  const slow = lapOf({ speed: 20 });
  const near = (a: { lat: number; lon: number } | undefined, b: { lat: number; lon: number }) => {
    expect(a).toBeDefined();
    expect(Math.hypot((a!.lat - b.lat) * 111_320, (a!.lon - b.lon) * 111_320 * Math.cos((40 * Math.PI) / 180))).toBeLessThan(1);
  };

  it('places a lap at a distance, and at a time, on the circle', () => {
    // A quarter lap round from the north line is the east point.
    near(positionAt(slow, CIRCUMFERENCE / 4), onCircle(Math.PI / 2));
    near(positionAtTime(slow, CIRCUMFERENCE / 4 / 20), onCircle(Math.PI / 2));
    expect(secondsAt(slow, CIRCUMFERENCE / 4)).toBeCloseTo(CIRCUMFERENCE / 4 / 20, 1);
  });

  it('moves both markers to the same place by distance, and to the same moment by time', () => {
    const quarter = CIRCUMFERENCE / 4;
    const byDistance = markersAt(fast, slow, quarter, 'distance');
    near(byDistance.reference, onCircle(Math.PI / 2));
    near(byDistance.compared, onCircle(Math.PI / 2));
    // By time the slower lap is where the faster had got to: it has gone 80 % as far.
    const byTime = markersAt(fast, slow, quarter, 'time');
    near(byTime.reference, onCircle(Math.PI / 2));
    near(byTime.compared, onCircle((Math.PI / 2) * 0.8));
    // The cursor moving moves both.
    near(markersAt(fast, slow, 2 * quarter, 'time').compared, onCircle(Math.PI * 0.8));
  });
});

describe('the row nearest a distance (AV-1402)', () => {
  const { rows } = alignLaps(lapOf({ speed: 20 }), lapOf({ speed: 20 }));
  it('is the row at or either side of the distance, held at the ends, and nothing with no rows', () => {
    expect(nearestRow(rows, 10.4)!.meters).toBe(10);
    expect(nearestRow(rows, 10.6)!.meters).toBe(11);
    expect(nearestRow(rows, -5)!.meters).toBe(0);
    expect(nearestRow(rows, 1e9)).toBe(rows.at(-1));
    expect(nearestRow([], 3)).toBeUndefined();
  });
});
