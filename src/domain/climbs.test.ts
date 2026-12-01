import { describe, expect, it } from 'vitest';
import { findClimbs } from './climbs';
import { computeDistance } from './stats';
import { makeActivity } from '../test/helpers/activity';

/** One point every 100 m along the way, at the given elevations; `segment` says where a recording gap falls. */
const find = (elevations: (number | undefined)[], segment: (i: number) => number = () => 0) => {
  const { points } = makeActivity(elevations.map((elevationMeters, i) => ({ distanceMeters: i * 100, elevationMeters, segmentIndex: segment(i) })));
  return findClimbs(points, computeDistance(points).cumulativeMeters);
};
const ramp = (from: number, to: number, step: number) => Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => from + i * step);

describe('findClimbs (AV-1036)', () => {
  it('finds nothing on flat ground or rolling hills', () => {
    expect(find(Array(30).fill(100))).toEqual([]);
    expect(find([100, 110, 100, 112, 101, 111, 100, 109, 99, 110])).toEqual([]);
    expect(find([])).toEqual([]);
  });

  it('finds one long climb with its start, top, length, gain and grade', () => {
    const [climb, ...more] = find([100, 100, ...ramp(100, 200, 10), 190, 190]);
    expect(more).toEqual([]);
    expect(climb).toEqual({
      startIndex: 2,
      topIndex: 12,
      startDistance: 200,
      topDistance: 1200,
      startElevation: 100,
      topElevation: 200,
      gainMeters: 100,
      lengthMeters: 1000,
      averageGrade: 0.1,
    });
  });

  it('finds a climb at the very start and one running to the very end', () => {
    expect(find(ramp(100, 150, 10))).toHaveLength(1);
    expect(find(ramp(100, 150, 10))[0]).toMatchObject({ startIndex: 0, topIndex: 5 });
    expect(find([150, ...ramp(100, 140, 10), 150, 150]).map((c) => c.topIndex)).toEqual([6]);
  });

  it('splits two climbs at a real descent', () => {
    const climbs = find([...ramp(100, 150, 10), ...ramp(140, 100, -10), ...ramp(110, 160, 10)]);
    expect(climbs.map(({ startIndex, topIndex }) => [startIndex, topIndex])).toEqual([[0, 5], [10, 16]]);
  });

  it('does not end a climb on a dip under 10 m, and ends it on a fall of exactly 10 m', () => {
    expect(find([100, 110, 120, 111, 121, 131, 141]).map(({ startIndex, topIndex }) => [startIndex, topIndex])).toEqual([[0, 6]]);
    // 130 to 120 is exactly 10 m: over. The second rise (120 to 140) is too small alone.
    expect(find([100, 110, 120, 130, 120, 130, 140]).map(({ topIndex, gainMeters }) => [topIndex, gainMeters])).toEqual([[3, 30]]);
  });

  it('keeps a bump below the start from hiding the real rise, and ignores noise', () => {
    // A dip under 10 m below the start moves the start down: the climb is from the new low.
    expect(find([105, 100, 96, ...ramp(100, 130, 10)])[0]).toMatchObject({ startIndex: 2, startElevation: 96 });
    expect(find(Array.from({ length: 60 }, (_, i) => 100 + (i % 2) * 2))).toEqual([]);
  });

  it('starts a climb where the road first rises at 3 % over 100 m, not at the start of a level or gentle approach', () => {
    // 2 km of level road before a steep 100 m: the climb starts at the foot of the ramp.
    const [climb] = find([100, ...Array(19).fill(100.5), ...ramp(100.5, 200.5, 10)]);
    expect(climb).toMatchObject({ startIndex: 20, topIndex: 30, lengthMeters: 1000, gainMeters: 100 });
    // 10 km of false flat would have pulled the average under 3 % and dropped the climb; trimmed, it stands.
    expect(find([100, ...Array(100).fill(101), ...ramp(101, 201, 10)])).toMatchObject([{ startIndex: 101, gainMeters: 100 }]);
    // A gentle 2 % approach is trimmed as well.
    expect(find([...ramp(100, 110, 2), ...ramp(112, 200, 8)])[0]).toMatchObject({ startIndex: 6, startElevation: 112 });
  });

  it('drops a rise of under 25 m, and a long one gentler than 3 %', () => {
    expect(find(ramp(100, 120, 5))).toEqual([]);
    expect(find(ramp(100, 124, 3))).toEqual([]);
    // 30 m over 2 km is 1.5 %.
    expect(find(ramp(100, 130, 1.5))).toEqual([]);
    // Exactly 25 m is enough.
    expect(find(ramp(100, 125, 5))).toHaveLength(1);
  });

  it('never spans a recording gap', () => {
    // 60 m up, a gap, 60 m up again: two climbs, not 120 m from the first low to the last high.
    const elevations = [...ramp(100, 160, 10), ...ramp(100, 160, 10)];
    const climbs = find(elevations, (i) => (i < 7 ? 0 : 1));
    expect(climbs.map(({ startIndex, topIndex, gainMeters }) => [startIndex, topIndex, gainMeters])).toEqual([[0, 6, 60], [7, 13, 60]]);
    // Climbing into the gap and out of it, neither side makes 25 m by itself.
    expect(find([100, 115, 120, 122, 135, 140], (i) => (i < 3 ? 0 : 1))).toEqual([]);
  });

  it('skips points with no elevation or no distance, as the elevation gain does', () => {
    const climbs = find([100, undefined, 110, 120, undefined, 130, 140]);
    expect(climbs).toHaveLength(1);
    expect(climbs[0]).toMatchObject({ startIndex: 0, topIndex: 6, gainMeters: 40 });
    const { points } = makeActivity([
      { distanceMeters: 0, elevationMeters: 100 },
      { elevationMeters: 150 },
      { distanceMeters: 500, elevationMeters: 140 },
    ]);
    // The point with no distance is skipped; the rest is 40 m over 500 m.
    expect(findClimbs(points, [0, undefined, 500])[0]).toMatchObject({ topIndex: 2, gainMeters: 40 });
  });
});
