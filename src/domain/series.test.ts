import { describe, expect, it } from 'vitest';
import {
  buildSensorSeries,
  buildSeries,
  deriveGForces,
  downsampleSeries,
  findNearestSample,
  getXAxisAvailability,
  resolveXAxis,
  restrictSeries,
  seriesRuns,
} from './series';
import { makeActivity } from '../test/helpers/activity';
import type { ActivitySensorStream } from './activity';

describe('buildSeries (AV-501)', () => {
  it('builds an elevation series against distance when coordinates exist', () => {
    const series = buildSeries(
      makeActivity([
        { lat: 0, lon: 0.0001, elevationMeters: 10 },
        { lat: 1, lon: 0.0001, elevationMeters: 30 },
      ]),
      'elevation',
      'distance',
    );

    expect(series.xAxis).toBe('distance');
    expect(series.samples).toHaveLength(2);
    expect(series.samples[0]).toMatchObject({ x: 0, y: 10, pointIndex: 0 });
    expect(series.yMin).toBe(10);
    expect(series.yMax).toBe(30);
    expect(series.isEmpty).toBe(false);
  });

  it('plots elapsed seconds on the time axis', () => {
    const series = buildSeries(
      makeActivity([
        { elevationMeters: 10, time: new Date('2024-01-01T10:00:00Z') },
        { elevationMeters: 30, time: new Date('2024-01-01T10:00:30Z') },
        { elevationMeters: 20, time: new Date('2024-01-01T10:02:00Z') },
      ]),
      'elevation',
      'time',
    );

    expect(series.xAxis).toBe('time');
    // Seconds since the activity start, not absolute epoch values.
    expect(series.samples.map((sample) => sample.x)).toEqual([0, 30, 120]);
    expect(series.xMin).toBe(0);
    expect(series.xMax).toBe(120);
  });

  it('skips points that lack a value on the requested axis', () => {
    const series = buildSeries(
      makeActivity([
        { elevationMeters: 10, time: new Date('2024-01-01T10:00:00Z') },
        { elevationMeters: 20 },
        { elevationMeters: 30, time: new Date('2024-01-01T10:01:00Z') },
      ]),
      'elevation',
      'time',
    );

    expect(series.samples.map((sample) => sample.pointIndex)).toEqual([0, 2]);
  });

  it('falls back to the point index only when neither axis is available', () => {
    const activity = makeActivity([
      { elevationMeters: 10 },
      { elevationMeters: 20 },
      { elevationMeters: 15 },
    ]);
    const resolved = resolveXAxis(activity);
    const series = buildSeries(activity, 'elevation', resolved);

    expect(series.xAxis).toBe('index');
    expect(series.samples.map((sample) => sample.x)).toEqual([0, 1, 2]);
  });

  it('skips points that lack the measured field', () => {
    const series = buildSeries(
      makeActivity([
        { lat: 0, lon: 0.0001, elevationMeters: 10 },
        { lat: 0.5, lon: 0.0001 },
        { lat: 1, lon: 0.0001, elevationMeters: 30 },
      ]),
      'elevation',
      'distance',
    );

    expect(series.samples.map((sample) => sample.pointIndex)).toEqual([0, 2]);
  });

  it('reports an empty series when the field is absent everywhere', () => {
    const series = buildSeries(makeActivity([{ lat: 0, lon: 0.0001 }]), 'elevation', 'distance');

    expect(series.isEmpty).toBe(true);
    expect(series.samples).toHaveLength(0);
  });

  it('builds sensor series for FIT-style data (AV-704)', () => {
    const series = buildSeries(
      makeActivity([
        { lat: 0, lon: 0.0001, heartRateBpm: 100 },
        { lat: 1, lon: 0.0001, heartRateBpm: 160 },
      ]),
      'heartRate',
      'distance',
    );

    expect(series.label).toBe('Heart rate');
    expect(series.unit).toBe('bpm');
    expect(series.yMax).toBe(160);
  });
});

describe('pace series (AV-505)', () => {
  /** A run at a steady 3 m/s, which is 5:33 per kilometre. */
  const steadyRun = (count = 12) =>
    makeActivity(
      Array.from({ length: count }, (_, index) => ({
        lat: 0 + index * 0.000027 * 10,
        lon: 0.0001,
        time: new Date(Date.UTC(2024, 0, 1, 10, 0, index * 10)),
      })),
    );

  it('keeps a pace a fast runner can hold: a steady 11 m/s is not a gap', () => {
    const fast = makeActivity(
      Array.from({ length: 12 }, (_, index) => ({
        lat: (index * 110) / 111_195,
        lon: 0.0001,
        time: new Date(Date.UTC(2024, 0, 1, 10, 0, index * 10)),
      })),
    );

    expect(buildSeries(fast, 'pace', 'time').samples).toHaveLength(buildSeries(fast, 'speed', 'time').samples.length);
    expect(buildSeries(fast, 'pace', 'time').isEmpty).toBe(false);
  });

  it('gaps a run’s GPS jump in pace, by the running limit, and not a ride’s', () => {
    // A steady 3 m/s with one 300 m jump in 10 s: over the 15 s window, about 16 m/s.
    const at = (sport: 'running' | 'cycling') => {
      const activity = makeActivity(
        Array.from({ length: 12 }, (_, index) => ({
          lat: (index * 30 + (index >= 6 ? 270 : 0)) / 111_195,
          lon: 0.0001,
          time: new Date(Date.UTC(2024, 0, 1, 10, 0, index * 10)),
        })),
      );
      activity.metadata.sport = sport;
      return buildSeries(activity, 'pace', 'time').samples.length;
    };
    expect(at('running')).toBeLessThan(at('cycling'));
  });

  it('gaps that jump in pace on a walk too', () => {
    const activity = makeActivity(
      Array.from({ length: 12 }, (_, index) => ({
        lat: (index * 30 + (index >= 6 ? 270 : 0)) / 111_195,
        lon: 0.0001,
        time: new Date(Date.UTC(2024, 0, 1, 10, 0, index * 10)),
      })),
    );
    activity.metadata.sport = 'walking';
    expect(buildSeries(activity, 'pace', 'time').samples.length).toBeLessThan(buildSeries(activity, 'speed', 'time').samples.length);
  });

  it('derives seconds per kilometre from distance and time', () => {
    const series = buildSeries(steadyRun(), 'pace', 'time');

    expect(series.isEmpty).toBe(false);
    // 3 m/s is 1000/3 = 333 s/km. Allow for the spherical distance model.
    for (const sample of series.samples) {
      expect(sample.y).toBeGreaterThan(320);
      expect(sample.y).toBeLessThan(345);
    }
  });

  it('marks the series inverted so faster pace plots higher', () => {
    expect(buildSeries(steadyRun(), 'pace', 'time').invertY).toBe(true);
  });

  it('gaps stationary stretches instead of plotting an infinite pace', () => {
    const withPause = makeActivity([
      { lat: 0, lon: 0.0001, time: new Date('2024-01-01T10:00:00Z') },
      { lat: 0.00027, lon: 0.0001, time: new Date('2024-01-01T10:00:10Z') },
      // Same position for the next two samples: no distance covered.
      { lat: 0.00027, lon: 0.0001, time: new Date('2024-01-01T10:00:20Z') },
      { lat: 0.00027, lon: 0.0001, time: new Date('2024-01-01T10:00:30Z') },
    ]);

    const series = buildSeries(withPause, 'pace', 'time');
    const plotted = series.samples.map((sample) => sample.pointIndex);

    expect(plotted).not.toContain(3);
    expect(series.samples.every((sample) => Number.isFinite(sample.y))).toBe(true);
  });

  it('ignores a negative recorded speed and derives instead', () => {
    // A speed below zero is meaningless, so the positions are believed instead.
    const faulty = makeActivity([
      { lat: 0, lon: 0.0001, speedMetersPerSecond: -5, time: new Date('2024-01-01T10:00:00Z') },
      {
        lat: 0.00072,
        lon: 0.0001,
        speedMetersPerSecond: -5,
        time: new Date('2024-01-01T10:00:10Z'),
      },
    ]);

    const values = buildSeries(faulty, 'speed', 'time').samples.map((sample) => sample.y);
    expect(values).not.toContain(-5);
    expect(values.every((value) => value >= 0)).toBe(true);
    expect(values.at(-1)).toBeCloseTo(8, 0);
  });

  it('ignores an absurd recorded speed and derives instead', () => {
    // 300 m/s is over 1000 km/h: a sensor fault, not a descent.
    const faulty = makeActivity([
      { lat: 0, lon: 0.0001, speedMetersPerSecond: 300, time: new Date('2024-01-01T10:00:00Z') },
      {
        lat: 0.00072,
        lon: 0.0001,
        speedMetersPerSecond: 300,
        time: new Date('2024-01-01T10:00:10Z'),
      },
    ]);

    const values = buildSeries(faulty, 'speed', 'time').samples.map((sample) => sample.y);
    expect(values).not.toContain(300);
    expect(values.at(-1)).toBeCloseTo(8, 0);
  });

  it('gaps a faulty recorded speed that cannot be derived from positions', () => {
    // Nothing to fall back on: better an empty chart than a fabricated spike.
    const faulty = makeActivity([
      { speedMetersPerSecond: -5 },
      { speedMetersPerSecond: 9000 },
    ]);

    expect(buildSeries(faulty, 'speed', 'distance').isEmpty).toBe(true);
  });

  it('drops implausibly fast intervals', () => {
    // ~1100 m in one second is a GPS glitch, not a sprint.
    const glitch = makeActivity([
      { lat: 0, lon: 0.0001, time: new Date('2024-01-01T10:00:00Z') },
      { lat: 0.01, lon: 0.0001, time: new Date('2024-01-01T10:00:01Z') },
    ]);

    expect(buildSeries(glitch, 'pace', 'time').isEmpty).toBe(true);
  });

  it('is empty without timestamps', () => {
    const noTime = makeActivity([
      { lat: 0, lon: 0.0001 },
      { lat: 0.00027, lon: 0.0001 },
    ]);

    expect(buildSeries(noTime, 'pace', 'distance').isEmpty).toBe(true);
  });
});

describe('speed series (AV-513)', () => {
  /** A ride at a steady 8 m/s, which is 28.8 km/h. */
  const steadyRide = (count = 12) =>
    makeActivity(
      Array.from({ length: count }, (_, index) => ({
        // 0.00072 degrees of latitude is ~80 m: 8 m/s over a 10 s interval.
        lat: index * 0.00072,
        lon: 0.0001,
        time: new Date(Date.UTC(2024, 0, 1, 10, 0, index * 10)),
      })),
    );

  it('derives metres per second from distance and time', () => {
    const series = buildSeries(steadyRide(), 'speed', 'time');

    expect(series.isEmpty).toBe(false);
    for (const sample of series.samples) {
      expect(sample.y).toBeGreaterThan(7.5);
      expect(sample.y).toBeLessThan(8.5);
    }
  });

  it('trusts a recorded speed over deriving one', () => {
    // Positions say ~8 m/s; the wheel sensor says 3. The sensor wins.
    const ride = makeActivity([
      { lat: 0, lon: 0.0001, speedMetersPerSecond: 3, time: new Date('2024-01-01T10:00:00Z') },
      { lat: 0.00072, lon: 0.0001, speedMetersPerSecond: 3, time: new Date('2024-01-01T10:00:10Z') },
    ]);

    expect(buildSeries(ride, 'speed', 'time').samples.map((s) => s.y)).toEqual([3, 3]);
  });

  it('drops implausibly fast intervals', () => {
    // ~1100 m in a second is a GPS glitch, not a descent.
    const glitch = makeActivity([
      { lat: 0, lon: 0.0001, time: new Date('2024-01-01T10:00:00Z') },
      { lat: 0.01, lon: 0.0001, time: new Date('2024-01-01T10:00:01Z') },
    ]);

    expect(buildSeries(glitch, 'speed', 'time').isEmpty).toBe(true);
  });

  it('plots a stationary stretch as zero rather than gapping it', () => {
    // Standing still is a real speed; standing still is not a pace.
    const paused = makeActivity([
      { lat: 0, lon: 0.0001, time: new Date('2024-01-01T10:00:00Z') },
      { lat: 0, lon: 0.0001, time: new Date('2024-01-01T10:00:10Z') },
    ]);

    expect(buildSeries(paused, 'speed', 'time').samples.map((s) => s.y)).toEqual([0]);
  });

  it('is empty without timestamps or recorded speed', () => {
    const noTime = makeActivity([
      { lat: 0, lon: 0.0001 },
      { lat: 0.00072, lon: 0.0001 },
    ]);

    expect(buildSeries(noTime, 'speed', 'distance').isEmpty).toBe(true);
  });
});

describe('cadence series (AV-506, AV-515)', () => {
  it('reads running cadence and labels it in strides per minute', () => {
    const series = buildSeries(
      makeActivity([
        { lat: 0, lon: 0.0001, runningCadenceSpm: 168, time: new Date('2024-01-01T10:00:00Z') },
        { lat: 0.001, lon: 0.0001, runningCadenceSpm: 174, time: new Date('2024-01-01T10:00:30Z') },
      ]),
      'cadence',
      'time',
    );

    expect(series.samples.map((sample) => sample.y)).toEqual([168, 174]);
    expect(series.yMax).toBe(174);
    // AV-515: never rpm for running cadence.
    expect(series.unit).toBe('spm');
  });

  it('is empty when no point recorded cadence', () => {
    expect(
      buildSeries(makeActivity([{ lat: 0, lon: 0.0001 }]), 'cadence', 'distance').isEmpty,
    ).toBe(true);
  });
});

describe('getXAxisAvailability (AV-501)', () => {
  const withBoth = makeActivity([
    { lat: 0, lon: 0.0001, elevationMeters: 10, time: new Date('2024-01-01T10:00:00Z') },
    { lat: 1, lon: 0.0001, elevationMeters: 30, time: new Date('2024-01-01T10:10:00Z') },
  ]);

  it('reports both axes for an activity with GPS and timestamps', () => {
    expect(getXAxisAvailability(withBoth)).toEqual([
      { mode: 'distance', available: true },
      { mode: 'time', available: true },
    ]);
  });

  it('explains why distance is unavailable', () => {
    const entries = getXAxisAvailability(
      makeActivity([
        { elevationMeters: 10, time: new Date('2024-01-01T10:00:00Z') },
        { elevationMeters: 30, time: new Date('2024-01-01T10:01:00Z') },
      ]),
    );

    expect(entries[0]).toMatchObject({ mode: 'distance', available: false });
    expect(entries[0]?.reason).toMatch(/no distance or GPS/i);
    expect(entries[1]?.available).toBe(true);
  });

  it('explains why time is unavailable', () => {
    const entries = getXAxisAvailability(
      makeActivity([
        { lat: 0, lon: 0.0001, elevationMeters: 10 },
        { lat: 1, lon: 0.0001, elevationMeters: 30 },
      ]),
    );

    expect(entries[1]).toMatchObject({ mode: 'time', available: false });
    expect(entries[1]?.reason).toMatch(/no usable timestamps/i);
  });

  it('rejects a zero-width time axis', () => {
    // Every point shares one timestamp, so elapsed time never advances.
    const sameInstant = new Date('2024-01-01T10:00:00Z');
    const entries = getXAxisAvailability(
      makeActivity([
        { lat: 0, lon: 0.0001, elevationMeters: 10, time: sameInstant },
        { lat: 1, lon: 0.0001, elevationMeters: 30, time: sameInstant },
      ]),
    );

    expect(entries[1]?.available).toBe(false);
  });
});

describe('resolveXAxis (AV-504)', () => {
  const withBoth = makeActivity([
    { lat: 0, lon: 0.0001, elevationMeters: 10, time: new Date('2024-01-01T10:00:00Z') },
    { lat: 1, lon: 0.0001, elevationMeters: 30, time: new Date('2024-01-01T10:10:00Z') },
  ]);
  const timeOnly = makeActivity([
    { elevationMeters: 10, time: new Date('2024-01-01T10:00:00Z') },
    { elevationMeters: 30, time: new Date('2024-01-01T10:01:00Z') },
  ]);

  it('honours an available preference', () => {
    expect(resolveXAxis(withBoth, 'time')).toEqual({ axis: 'time', requested: 'time' });
  });

  it('defaults to distance when no preference is given', () => {
    expect(resolveXAxis(withBoth).axis).toBe('distance');
  });

  it('falls back to time when distance is unavailable, explaining why', () => {
    const resolved = resolveXAxis(timeOnly, 'distance');

    expect(resolved.axis).toBe('time');
    expect(resolved.requested).toBe('distance');
    expect(resolved.fallbackReason).toMatch(/no distance or GPS/i);
  });

  it('falls back to the index axis when neither is available', () => {
    const resolved = resolveXAxis(makeActivity([{ elevationMeters: 10 }]), 'time');

    expect(resolved.axis).toBe('index');
    expect(resolved.fallbackReason).toBeDefined();
  });

  it('carries the fallback reason onto the series it builds', () => {
    const series = buildSeries(timeOnly, 'elevation', resolveXAxis(timeOnly, 'distance'));

    expect(series.xAxis).toBe('time');
    expect(series.requestedXAxis).toBe('distance');
    expect(series.xAxisFallbackReason).toMatch(/no distance or GPS/i);
  });
});

describe('downsampleSeries', () => {
  const dense = buildSeries(
    makeActivity(
      Array.from({ length: 5000 }, (_, index) => ({
        elevationMeters: index === 2500 ? 9999 : 100 + (index % 5),
      })),
    ),
    'elevation',
    'index',
  );

  it('caps the sample count', () => {
    expect(downsampleSeries(dense, 200).samples.length).toBeLessThanOrEqual(202);
  });

  it('preserves the extreme peak', () => {
    const reduced = downsampleSeries(dense, 200);
    expect(reduced.samples.some((sample) => sample.y === 9999)).toBe(true);
  });

  it('keeps the first and last sample', () => {
    const reduced = downsampleSeries(dense, 200);
    expect(reduced.samples[0]?.pointIndex).toBe(0);
    expect(reduced.samples[reduced.samples.length - 1]?.pointIndex).toBe(4999);
  });

  it('returns the series untouched when it already fits', () => {
    const small = buildSeries(
      makeActivity([{ elevationMeters: 1 }, { elevationMeters: 2 }]),
      'elevation',
      'index',
    );
    expect(downsampleSeries(small, 500)).toBe(small);
  });
});

describe('findNearestSample', () => {
  const series = buildSeries(
    makeActivity([{ elevationMeters: 10 }, { elevationMeters: 20 }, { elevationMeters: 30 }]),
    'elevation',
    'index',
  );

  it('returns the closest sample to an x value', () => {
    expect(findNearestSample(series, 1.4)?.pointIndex).toBe(1);
    expect(findNearestSample(series, 100)?.pointIndex).toBe(2);
  });

  it('returns undefined for an empty series', () => {
    const empty = buildSeries(makeActivity([{ lat: 1, lon: 1 }]), 'elevation', 'index');
    expect(findNearestSample(empty, 0)).toBeUndefined();
  });
});

describe('series built from a sensor stream (AV-905)', () => {
  const activity = makeActivity([
    { lat: 0, lon: 0, elevationMeters: 10, time: new Date('2024-01-01T10:00:00Z') },
    { lat: 0.001, lon: 0, elevationMeters: 12, time: new Date('2024-01-01T10:00:10Z') },
    { lat: 0.002, lon: 0, elevationMeters: 14, time: new Date('2024-01-01T10:00:20Z') },
  ]);

  const stream: ActivitySensorStream = {
    key: 'GYRO',
    label: 'Rotation rate',
    unit: 'rad/s',
    display: 'chart',
    sourceSampleCount: 600,
    valuesByPoint: [0.2, undefined, 1.4],
  };

  it('plots against the same axis as every other series', () => {
    const series = buildSensorSeries(activity, stream, 'time');

    expect(series.key).toBe('sensor:GYRO');
    expect(series.label).toBe('Rotation rate');
    expect(series.unit).toBe('rad/s');
    expect(series.xAxis).toBe('time');
    expect(series.samples.map((sample) => sample.x)).toEqual([0, 20]);
  });

  it('carries the point index, so a hover still reaches the map', () => {
    const series = buildSensorSeries(activity, stream, 'time');

    // The point with no value is skipped rather than plotted as zero, and the
    // ones that remain keep their own indices (AV-601).
    expect(series.samples.map((sample) => sample.pointIndex)).toEqual([0, 2]);
    expect(series.yMin).toBe(0.2);
    expect(series.yMax).toBe(1.4);
  });

  it('is empty, not broken, when the stream covers no point', () => {
    const series = buildSensorSeries(activity, { ...stream, valuesByPoint: undefined });

    expect(series.isEmpty).toBe(true);
    expect(series.samples).toEqual([]);
  });

  it('narrows to a focused range like any other series (AV-511)', () => {
    const series = buildSensorSeries(activity, stream, 'time');

    expect(restrictSeries(series, { startIndex: 1, endIndex: 2 }).samples).toHaveLength(1);
  });
});

describe('the rolling window and a recording gap (AV-505, AV-513)', () => {
  /**
   * A ride stopped for ten seconds and restarted 200 m further on. The gap is
   * shorter than the window, so the trailing edge would otherwise still be in
   * the previous segment — and the 200 m travelled while stopped was never
   * accumulated, by design.
   *
   * 0.0000089932 degrees of latitude is about a metre.
   */
  const METRE = 0.0000089932;
  const pausedRide = () => {
    const activity = makeActivity([
      { lat: 0, lon: 0.0001, segmentIndex: 0, time: new Date('2024-01-01T10:00:00Z') },
      { lat: 100 * METRE, lon: 0.0001, segmentIndex: 0, time: new Date('2024-01-01T10:00:10Z') },
      // Recording restarts 200 m further along, ten seconds later.
      { lat: 300 * METRE, lon: 0.0001, segmentIndex: 1, time: new Date('2024-01-01T10:00:20Z') },
      // Then 40 m in 5 s: 8 m/s, which is the speed actually ridden here.
      { lat: 340 * METRE, lon: 0.0001, segmentIndex: 1, time: new Date('2024-01-01T10:00:25Z') },
    ]);
    return activity;
  };

  const sampleAt = (key: 'speed' | 'pace', pointIndex: number) =>
    buildSeries(pausedRide(), key, 'time').samples.find(
      (sample) => sample.pointIndex === pointIndex,
    );

  it('measures speed within the segment, not across the pause', () => {
    // Across the boundary the window sees 40 m over 15 s — 2.7 m/s — because
    // the 200 m covered while stopped is deliberately not counted.
    expect(sampleAt('speed', 3)?.y).toBeCloseTo(8, 0);
  });

  it('measures pace within the segment too', () => {
    // 5 s for 40 m is 125 s/km. Reaching back over the gap gives 375.
    expect(sampleAt('pace', 3)?.y).toBeCloseTo(125, -1);
  });

  it('gives the first point after a restart no value rather than zero', () => {
    // Its only window would reach into the previous segment, where the
    // cumulative distance is identical — a speed of exactly zero, invented.
    expect(sampleAt('speed', 2)).toBeUndefined();
    expect(sampleAt('pace', 2)).toBeUndefined();
  });
});

describe('a recording stopped and started again (TD-060)', () => {
  const at = (minute: number) => new Date(Date.UTC(2024, 0, 1, 10, minute));
  // Two recordings an hour apart, as a merge makes them.
  const merged = makeActivity([
    ...Array.from({ length: 3000 }, (_, i) => ({ elevationMeters: 100 + (i % 7), segmentIndex: 0, time: at(i / 100) })),
    ...Array.from({ length: 3000 }, (_, i) => ({ elevationMeters: 120 + (i % 5), segmentIndex: 1, time: at(90 + i / 100) })),
  ]);

  it('marks the first sample after the stop, and only that one', () => {
    const series = buildSeries(merged, 'elevation', 'time');
    const breaks = series.samples.filter((sample) => sample.breakBefore);
    expect(breaks.map((sample) => sample.pointIndex)).toEqual([3000]);
    expect(seriesRuns(series.samples).map((run) => run.length)).toEqual([3000, 3000]);
  });

  it('thins each recorded stretch on its own, keeping where each starts and ends', () => {
    const series = buildSeries(merged, 'elevation', 'time');
    const reduced = downsampleSeries(series, 200);
    expect(reduced.samples.length).toBeLessThanOrEqual(204);
    const runs = seriesRuns(reduced.samples);
    expect(runs).toHaveLength(2);
    expect(runs.map((run) => [run[0]!.pointIndex, run.at(-1)!.pointIndex])).toEqual([
      [0, 2999],
      [3000, 5999],
    ]);
  });

  it('is one stretch when nothing was stopped', () => {
    const series = buildSeries(makeActivity([{ elevationMeters: 1 }, { elevationMeters: 2 }]), 'elevation', 'index');
    expect(series.samples.some((sample) => sample.breakBefore)).toBe(false);
    expect(seriesRuns(series.samples)).toHaveLength(1);
  });
});

/** AV-1301 (TD-109). A synthetic drive: a point every `step` seconds, positions from the formulae below. */
const R_EARTH = 6_371_008.8;
const metres = (north: number, east: number, lat0 = 40) => ({
  lat: lat0 + (north / R_EARTH) * (180 / Math.PI),
  lon: -3 + (east / (R_EARTH * Math.cos((lat0 * Math.PI) / 180))) * (180 / Math.PI),
});
const at = (seconds: number) => new Date(Date.UTC(2024, 0, 1, 10, 0, 0) + seconds * 1000);
const driven = (points: Parameters<typeof makeActivity>[0]) => {
  const activity = makeActivity(points);
  activity.metadata.sport = 'motorsport';
  return activity;
};

describe('deriveGForces (AV-1301)', () => {
  /** A clockwise circle: the radius and speed fix the lateral G at v squared over r over g. */
  const circle = (radius: number, speed: number, seconds: number, step = 0.1, clockwise = true) =>
    Array.from({ length: Math.round(seconds / step) + 1 }, (_, i) => {
      const angle = ((speed / radius) * i * step) * (clockwise ? 1 : -1);
      return { ...metres(radius * Math.cos(angle) - radius, radius * Math.sin(angle)), time: at(i * step) };
    });

  it('derives lateral G on a circle as v squared over r, positive for a right-hand turn', () => {
    const forces = deriveGForces(driven(circle(100, 20, 30)));
    const expected = 20 ** 2 / 100 / 9.80665;
    const middle = forces.lateral.slice(20, -20).filter((value): value is number => value !== undefined);
    expect(middle.length).toBeGreaterThan(200);
    for (const value of middle) expect(value).toBeCloseTo(expected, 1);
    expect(forces.derived).toEqual({ lateral: true, longitudinal: true });
  });

  it('reads a left-hand turn as negative and carries on across north without a jump', () => {
    // The circle starts heading east and goes through north (heading 0/360) in the first half-turn.
    const left = deriveGForces(driven(circle(100, 20, 40, 0.1, false))).lateral.filter((v): v is number => v !== undefined);
    expect(Math.max(...left)).toBeLessThan(-0.35);
    expect(Math.min(...left)).toBeGreaterThan(-0.5);
  });

  it('derives longitudinal G from a straight-line brake: dv/dt over g', () => {
    // 30 m/s braking at 1 g (9.80665 m/s2) due north, 10 Hz, for two seconds.
    const points = Array.from({ length: 21 }, (_, i) => {
      const t = i / 10;
      return { ...metres(30 * t - 0.5 * 9.80665 * t * t, 0), time: at(t), speedMetersPerSecond: 30 - 9.80665 * t };
    });
    const longitudinal = deriveGForces(driven(points)).longitudinal.slice(2, -2) as number[];
    for (const value of longitudinal) expect(value).toBeCloseTo(-1, 1);
  });

  it('uses recorded G as it is and flags it recorded, whatever the track says', () => {
    const points = circle(100, 20, 5).map((point, i) => ({ ...point, lateralG: i % 2 ? 1.5 : -1.5 }));
    const forces = deriveGForces(driven(points));
    expect(forces.lateral[1]).toBe(1.5);
    expect(forces.lateral[2]).toBe(-1.5);
    expect(forces.derived.lateral).toBe(false);
    // The channel not recorded is still derived.
    expect(forces.derived.longitudinal).toBe(true);
  });

  it('holds derived G to 5 g', () => {
    // 80 m/s becoming 0 in a tenth of a second is 800 m/s2; a GPS jump, not a crash.
    const forces = deriveGForces(
      driven([
        { ...metres(0, 0), time: at(0), speedMetersPerSecond: 80 },
        { ...metres(8, 0), time: at(0.1), speedMetersPerSecond: 0 },
        { ...metres(8, 0), time: at(0.2), speedMetersPerSecond: 0 },
      ]),
    );
    expect(Math.min(...(forces.longitudinal.filter((v) => v !== undefined) as number[]))).toBeGreaterThanOrEqual(-5);
  });

  it('derives nothing across a recording gap: a straight segment after a circle reads straight', () => {
    const turning = circle(100, 20, 3, 0.5);
    const straight = Array.from({ length: 7 }, (_, i) => ({ ...metres(0, 500 + 10 * i), time: at(10 + i * 0.5) }));
    const lateral = deriveGForces(driven([...turning.map((p) => ({ ...p, segmentIndex: 0 })), ...straight.map((p) => ({ ...p, segmentIndex: 1 }))])).lateral;
    expect(lateral[turning.length - 1]).toBeCloseTo(20 ** 2 / 100 / 9.80665, 1);
    for (const value of lateral.slice(turning.length)) expect(Math.abs(value ?? 0)).toBeLessThan(0.05);
  });

  it('derives nothing across a time gap over 2 s', () => {
    const base = circle(100, 20, 3, 0.5);
    const gapped = base.map((point, i) => ({ ...point, time: at(i < 3 ? i * 0.5 : i * 0.5 + 5) }));
    const lateral = deriveGForces(driven(gapped)).lateral;
    // Point 3 has no neighbour within 2 s behind it; its own side of the gap is what it averages.
    expect(lateral[3]).toBeCloseTo(20 ** 2 / 100 / 9.80665, 1);
    // A pair of points 3 s apart has no rate at all.
    const pair = deriveGForces(driven([{ ...metres(0, 0), time: at(0) }, { ...metres(30, 5), time: at(3) }, { ...metres(60, 20), time: at(6) }])).lateral;
    expect(pair.every((value) => value === undefined)).toBe(true);
  });

  it('is right on a 1 Hz log, an uneven one, a 100 Hz one and one that repeats its positions', () => {
    const expected = 20 ** 2 / 100 / 9.80665;
    const lateralOf = (points: Parameters<typeof driven>[0]) => deriveGForces(driven(points)).lateral.slice(6, -6) as number[];
    for (const value of lateralOf(circle(100, 20, 40, 1))) expect(value).toBeCloseTo(expected, 1);
    // Alternately 0.5 s and 1.5 s apart: the heading change is divided by the time it took.
    const uneven = Array.from({ length: 60 }, (_, i) => {
      const t = Math.floor(i / 2) * 2 + (i % 2) * 0.5;
      const angle = (20 / 100) * t;
      return { ...metres(100 * Math.cos(angle) - 100, 100 * Math.sin(angle)), time: at(t) };
    });
    for (const value of lateralOf(uneven)) expect(value).toBeCloseTo(expected, 1);
    // 100 Hz at 30 m/s is 0.3 m a row: below the bearing's floor row to row, found against an earlier row.
    const fast = deriveGForces(driven(circle(300, 30, 20, 0.01))).lateral.slice(300, -300) as number[];
    for (const value of fast) expect(value).toBeCloseTo(30 ** 2 / 300 / 9.80665, 1);
    // A 1 Hz fix repeated across ten rows a second.
    const repeated = circle(100, 20, 40, 1).flatMap((point, i) => Array.from({ length: 10 }, (_, k) => ({ ...point, time: at(i + k / 10), speedMetersPerSecond: 20 })));
    const known = lateralOf(repeated).filter((value) => value !== undefined);
    expect(known.length).toBeGreaterThan(300);
    const mean = known.reduce((sum, value) => sum + value, 0) / known.length;
    expect(mean).toBeCloseTo(expected, 1);
  });

  it('reads a repeated 1 Hz fix with no speed channel right, and dates the turn by the fix', () => {
    for (const speed of [10, 20]) {
      const repeated = circle(100, speed, 40, 1).flatMap((point, i) => Array.from({ length: 10 }, (_, k) => ({ ...point, time: at(i + k / 10) })));
      const forces = deriveGForces(driven(repeated));
      const known = (forces.lateral.slice(60, -60) as number[]).filter((value) => value !== undefined);
      expect(known.length).toBeGreaterThan(200);
      for (const value of known) expect(value).toBeCloseTo(speed ** 2 / 100 / 9.80665, 1);
      for (const value of (forces.longitudinal.slice(60, -60) as number[]).filter((v) => v !== undefined)) expect(Math.abs(value)).toBeLessThan(0.1);
    }
  });

  it('reads segments whose times run back, and derives no corner from a parked car\'s noise', () => {
    const first = circle(100, 20, 20, 1).map((p) => ({ ...p, segmentIndex: 0 }));
    const second = circle(100, 20, 20, 1).map((p, i) => ({ ...p, time: at(i - 15), segmentIndex: 1 }));
    const lateral = deriveGForces(driven([...first, ...second])).lateral;
    expect(lateral.slice(first.length + 3, -3).every((value) => value !== undefined)).toBe(true);
    const parked = Array.from({ length: 100 }, (_, i) => ({ ...metres(((i * 7) % 5) * 0.05, ((i * 3) % 5) * 0.05), time: at(i / 10) }));
    expect(deriveGForces(driven(parked)).lateral.every((value) => value === undefined)).toBe(true);
  });

  it('averages a 1 Hz log over the steps either side, so a jittery straight does not read half a g', () => {
    const jitter = Array.from({ length: 30 }, (_, i) => ({ ...metres(30 * i + (i % 2 ? 1.5 : -1.5), 0), time: at(i) }));
    const forces = deriveGForces(driven(jitter));
    for (const g of [...forces.longitudinal.slice(3, -3), ...forces.lateral.slice(3, -3)]) expect(Math.abs(g ?? 0)).toBeLessThan(0.25);
  });

  it('places a turn at the time it happened: the g peaks at the sample in the turn, not one after', () => {
    // Straight north for 10 s, one right-angle turn between t=10 and t=11, then straight east. 10 Hz.
    const points = Array.from({ length: 201 }, (_, i) => {
      const t = i / 10;
      const north = t <= 10 ? 20 * t : 200 + 0 * t;
      const east = t <= 10 ? 0 : 20 * (t - 10);
      return { ...metres(north, east), time: at(t) };
    });
    const lateral = deriveGForces(driven(points)).lateral as number[];
    // The centre of the g, by time: the turn is at t = 10, not a sample after.
    let weight = 0;
    let moment = 0;
    lateral.forEach((g, i) => {
      if (g === undefined) return;
      weight += Math.abs(g);
      moment += (Math.abs(g) * i) / 10;
    });
    expect(moment / weight).toBeCloseTo(10, 1);
  });

  it('gives no G for points that never moved', () => {
    const still = Array.from({ length: 6 }, (_, i) => ({ ...metres(0, 0), time: at(i) }));
    expect(deriveGForces(driven(still)).lateral.every((value) => value === undefined)).toBe(true);
  });

  it('derives G only for motorsport: another sport gets none', () => {
    const ride = makeActivity(circle(100, 20, 10));
    ride.metadata.sport = 'cycling';
    expect(deriveGForces(ride).lateral.every((value) => value === undefined)).toBe(true);
  });
});

describe('buildSeries of the motorsport channels (AV-1301)', () => {
  it('reads each channel as recorded, and the switch as 0 or 1', () => {
    const activity = driven([
      { time: at(0), engineRpm: 3000, gear: 2, throttlePercent: 40, brakeBar: 12, brakeOn: true, steeringDegrees: -15 },
      { time: at(1), engineRpm: 4200, gear: 3, throttlePercent: 80, brakeBar: 0, brakeOn: false, steeringDegrees: 20 },
    ]);
    const y = (key: Parameters<typeof buildSeries>[1]) => buildSeries(activity, key, 'time').samples.map((sample) => sample.y);
    expect(y('engineRpm')).toEqual([3000, 4200]);
    expect(y('gear')).toEqual([2, 3]);
    expect(y('throttle')).toEqual([40, 80]);
    expect(y('brakePressure')).toEqual([12, 0]);
    expect(y('brakeSwitch')).toEqual([1, 0]);
    expect(y('steering')).toEqual([-15, 20]);
  });

  it('names a derived G derived and a recorded one plainly', () => {
    const derivedSeries = buildSeries(driven(Array.from({ length: 8 }, (_, i) => ({ ...metres(0, 20 * i), time: at(i), speedMetersPerSecond: 20 }))), 'lateralG', 'time');
    expect(derivedSeries.label).toBe('Lateral G (derived)');
    const recorded = buildSeries(driven([{ time: at(0), lateralG: 0.5 }, { time: at(1), lateralG: 0.7 }]), 'lateralG', 'time');
    expect(recorded.label).toBe('Lateral G');
    expect(recorded.samples.map((sample) => sample.y)).toEqual([0.5, 0.7]);
  });
});
