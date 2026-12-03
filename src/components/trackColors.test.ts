import { describe, expect, it } from 'vitest';
import { gapExtent, gapSegments, speedRange, speedSegments } from './trackColors';
import { alignLaps, comparisonLap } from '../domain/laps/compare';
import { timingSamples } from '../domain/laps/crossings';
import { timeLaps } from '../domain/laps/timing';
import { COLOR_BY_PALETTE } from '../mapVideo/style';
import { NORTH_LINE, activityFromSamples, circuitSamples } from '../test/helpers/lapRoute';

/** AV-1401 (TD-115). The map's *Colour by*: stretches of one colour each, from a value along the route. */
const colorsOf = (collection: { features: { properties: { color: string } }[] }) => collection.features.map((f) => f.properties.color);

describe('colouring the route by speed (AV-1401)', () => {
  const activity = activityFromSamples(circuitSamples({ speeds: [20], hz: 10 }));
  // Slow for the first half of the points, fast for the second.
  const speeds = activity.points.map((_, i) => (i < activity.points.length / 2 ? 10 : 30));

  it('finds the slowest and fastest, with a scale even when the speed is level, and none without speed', () => {
    expect(speedRange(speeds)).toEqual({ min: 10, max: 30, top: 30 });
    expect(speedRange([20, 20, undefined])).toEqual({ min: 20, max: 21, top: 20 });
    expect(speedRange([undefined])).toBeUndefined();
  });

  it('draws the slow stretch at the low end of the palette and the fast one at the high end, joined without a hole', () => {
    const range = speedRange(speeds)!;
    const segments = speedSegments(activity.points, speeds, range);
    expect(colorsOf(segments)).toEqual([COLOR_BY_PALETTE[0], COLOR_BY_PALETTE.at(-1)]);
    const [slow, fast] = segments.features;
    // The fast stretch begins where the slow one ended.
    expect(fast!.geometry.coordinates[0]).toEqual(slow!.geometry.coordinates.at(-1));
  });

  it('leaves a stretch out where there is no speed, and breaks the line between recording segments', () => {
    const range = { min: 10, max: 30 };
    const gappy = speeds.map((value, i) => (i === 5 ? undefined : value));
    const withGap = speedSegments(activity.points, gappy, range);
    expect(withGap.features.length).toBeGreaterThan(2);
    const split = activity.points.map((point, i) => ({ ...point, segmentIndex: i < 20 ? 0 : 1 }));
    const first = speedSegments(split, speeds, range).features[0]!;
    expect(first.geometry.coordinates).toHaveLength(20);
  });
});

describe('colouring the compared lap by its gap (AV-1401)', () => {
  const lapOfSpeed = (speed: number) => {
    const activity = activityFromSamples(circuitSamples({ speeds: [speed] }));
    const samples = timingSamples(activity.points);
    const lap = timeLaps(samples, { mode: 'circuit', start: NORTH_LINE, sectors: [] }).laps.find((each) => each.seconds !== undefined)!;
    return comparisonLap(samples, activity.points, lap.startMs, lap.endMs)!;
  };

  it('is blue where the compared lap is ahead and red where it is behind, the extent either way', () => {
    const fast = lapOfSpeed(25);
    const slow = lapOfSpeed(20);
    const slower = alignLaps(fast, slow);
    const extent = gapExtent(slower);
    expect(extent).toBeCloseTo(Math.max(...slower.rows.map((row) => Math.abs(row.deltaSeconds))), 6);
    // Behind the whole way, the gap growing: it ends at the red end.
    expect(colorsOf(gapSegments(slower, slow, extent)).at(-1)).toBe(COLOR_BY_PALETTE.at(-1));
    const ahead = alignLaps(slow, fast);
    expect(colorsOf(gapSegments(ahead, fast, gapExtent(ahead))).at(-1)).toBe(COLOR_BY_PALETTE[0]);
    // Two laps level have a scale, so nothing divides by nothing.
    expect(gapExtent(alignLaps(slow, slow))).toBe(0.01);
  });
});
