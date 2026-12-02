import { describe, expect, it } from 'vitest';
import { countedCrossings, rawCrossings, timingSamples, type TimingSample } from './crossings';
import type { Gate } from './gates';
import { NORTH_LINE, T0, circuitSamples } from '../../test/helpers/lapRoute';

const s = (lat: number, lon: number, seconds: number, segment = 0): TimingSample => ({ lat, lon, time: T0 + seconds * 1000, segment });
/** A line across the equator's prime meridian, a hundred metres either side. */
const MERIDIAN: Gate = { a: { lat: -0.0009, lon: 0 }, b: { lat: 0.0009, lon: 0 } };

describe('where the route crosses a line (AV-1303)', () => {
  it('interpolates the time by how far along the pair the crossing falls', () => {
    // From -0.0001 to +0.0003 degrees of longitude: the line is a quarter of the way along.
    const [crossing] = rawCrossings([s(0, -0.0001, 0), s(0, 0.0003, 1)], MERIDIAN);
    expect(crossing).toMatchObject({ time: T0 + 250, sampleIndex: 0 });
  });

  it('takes the direction from the side the route moves to', () => {
    const east = rawCrossings([s(0, -0.0001, 0), s(0, 0.0001, 1)], MERIDIAN)[0];
    const west = rawCrossings([s(0, 0.0001, 0), s(0, -0.0001, 1)], MERIDIAN)[0];
    expect(east!.direction).toBe(-west!.direction);
  });

  it('counts only crossings in the direction of the first one', () => {
    const route = [s(0, -0.0001, 0), s(0, 0.0001, 1), s(0, -0.0001, 2), s(0, 0.0001, 3)];
    expect(rawCrossings(route, MERIDIAN)).toHaveLength(3);
    expect(countedCrossings(route, MERIDIAN).map((c) => c.time)).toEqual([T0 + 500, T0 + 2500]);
  });

  it('does not count a near miss: a route that passes beside the end of the line', () => {
    // North of the line's end (0.0009 degrees is 100 m).
    expect(rawCrossings([s(0.0012, -0.0001, 0), s(0.0012, 0.0001, 1)], MERIDIAN)).toEqual([]);
  });

  it('does not count a touch that goes back', () => {
    expect(rawCrossings([s(0, -0.0002, 0), s(0, 0, 1), s(0, -0.0002, 2)], MERIDIAN)).toHaveLength(0);
  });

  it('does not count a touch from either side, and counts a pass through the line once', () => {
    expect(rawCrossings([s(0, 0.0002, 0), s(0, 0, 1), s(0, 0.0002, 2)], MERIDIAN)).toHaveLength(0);
    const through = rawCrossings([s(0, 0.0002, 0), s(0, 0, 1), s(0, -0.0002, 2)], MERIDIAN);
    expect(through).toHaveLength(1);
    expect(through[0]!.time).toBe(T0 + 1000);
  });

  it('does not cross a line from the far side of the world', () => {
    expect(rawCrossings([s(0.0001, 179.9999, 0), s(0.0001, -179.9999, 1)], MERIDIAN)).toEqual([]);
  });

  it('counts a point exactly on the line once', () => {
    expect(rawCrossings([s(0, -0.0001, 0), s(0, 0, 1), s(0, 0.0001, 2)], MERIDIAN)).toHaveLength(1);
  });

  it('keeps jitter at the line from making laps: crossings inside 10 s of the last are ignored', () => {
    // Over, back, over again within a second or two: one counted crossing.
    const route = [s(0, -0.0001, 0), s(0, 0.0001, 1), s(0, -0.0001, 2), s(0, 0.0001, 3), s(0, 0.0002, 4)];
    expect(countedCrossings(route, MERIDIAN, 10_000)).toHaveLength(1);
    // A real second pass, 20 s later, counts.
    const later = [...route, s(0, -0.0001, 20), s(0, 0.0001, 21)];
    expect(countedCrossings(later, MERIDIAN, 10_000)).toHaveLength(2);
  });

  it('times nothing across a gap over 5 s or a change of segment', () => {
    expect(rawCrossings([s(0, -0.0001, 0), s(0, 0.0001, 6)], MERIDIAN)).toEqual([]);
    expect(rawCrossings([s(0, -0.0001, 0), s(0, 0.0001, 5)], MERIDIAN)).toHaveLength(1);
    expect(rawCrossings([s(0, -0.0001, 0, 0), s(0, 0.0001, 1, 1)], MERIDIAN)).toEqual([]);
  });

  it('finds a line across the antimeridian, and a line near a pole', () => {
    const over: Gate = { a: { lat: -0.0009, lon: 180 }, b: { lat: 0.0009, lon: -180 } };
    expect(rawCrossings([s(0, 179.9999, 0), s(0, -179.9999, 1)], over)[0]?.time).toBe(T0 + 500);
    // At 89.99 degrees north a degree of longitude is 19 m: the flat projection must still be finite.
    const polar: Gate = { a: { lat: 89.99, lon: 60 }, b: { lat: 89.99, lon: 120 } };
    const found = rawCrossings([s(89.9895, 90, 0), s(89.9905, 90, 1)], polar);
    expect(found).toHaveLength(1);
    expect(Number.isFinite(found[0]!.time)).toBe(true);
  });

  it('ignores a gate with no length', () => {
    expect(rawCrossings([s(0, -1, 0), s(0, 1, 1)], { a: { lat: 0, lon: 0 }, b: { lat: 0, lon: 0 } })).toEqual([]);
  });

  it('times the circle: one crossing a lap, going east, to the millisecond', () => {
    const samples = circuitSamples({ speeds: [20, 20] });
    const counted = countedCrossings(samples, NORTH_LINE, 10_000);
    expect(counted).toHaveLength(3);
    expect(counted.every((c) => c.direction === counted[0]!.direction)).toBe(true);
    // 2 pi 80 / 20 = 25.133 s between them.
    expect((counted[1]!.time - counted[0]!.time) / 1000).toBeCloseTo(25.133, 2);
  });
});

describe('the samples timing reads (AV-1303)', () => {
  it('keeps points with a position and a time, in rising time', () => {
    const at = (seconds: number) => new Date(T0 + seconds * 1000);
    const kept = timingSamples([
      { index: 0, lat: 1, lon: 1, time: at(0) },
      { index: 1, lat: 1, lon: 1 },
      { index: 2, time: at(1) },
      { index: 3, lat: 1, lon: 1, time: at(0) },
      { index: 4, lat: 1, lon: 1, time: at(2), segmentIndex: 3 },
    ]);
    expect(kept.map((p) => [p.time - T0, p.segment])).toEqual([[0, 0], [2000, 3]]);
  });
});
