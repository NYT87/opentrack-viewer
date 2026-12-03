import { describe, expect, it } from 'vitest';
import type { ComparisonRow, LapChannels } from './compare';
import { BRAKE_G, CORNER_EXIT_METERS, cornerFigures, findCorners, hasSpeed } from './corners';

/** Rows every metre to `length`, the reference lap with `reference(m)` and the compared with `compared(m)`. */
function rows(length: number, reference: (m: number) => LapChannels, compared: (m: number) => LapChannels = () => ({})): ComparisonRow[] {
  return Array.from({ length: length + 1 }, (_, m) => ({ meters: m, referenceSeconds: m / 30, comparedSeconds: m / 30, deltaSeconds: 0, reference: reference(m), compared: compared(m) }));
}
/** 40 m/s with a triangular dip of `depth` m/s to either side of `at`, `width` metres each way. */
const dip = (at: number, depth: number, width: number) => (m: number) => depth * Math.max(0, 1 - Math.abs(m - at) / width);
const speedWith = (...dips: ((m: number) => number)[]) => (m: number) => 40 - Math.max(0, ...dips.map((d) => d(m)));

describe('finding corners (AV-1402, TD-120)', () => {
  // Corners near 200 and 700 (the second a pair of dips 40 m apart, merged), a shallow dip at 450 that is not one.
  const speed = speedWith(dip(200, 20, 60), dip(450, 2, 30), dip(700, 22, 30), dip(740, 15, 30));
  const lap = rows(1000, (m) => ({ speed: speed(m) }));

  it('finds a corner at each deep minimum, numbered along the lap, and skips a dip shallower than the drop', () => {
    const corners = findCorners(lap);
    expect(corners.map((corner) => corner.number)).toEqual([1, 2]);
    expect(corners[0]!.apexMeters).toBeGreaterThan(197);
    expect(corners[0]!.apexMeters).toBeLessThan(203);
  });

  it('merges two minima closer than 60 m into the slower', () => {
    const corners = findCorners(lap);
    expect(corners).toHaveLength(2);
    expect(corners[1]!.apexMeters).toBeGreaterThan(695);
    expect(corners[1]!.apexMeters).toBeLessThan(705);
  });

  it('puts a corner\'s start at the speed maximum before it and its end at the one after, and its exit within 100 m', () => {
    const [first, second] = findCorners(lap);
    expect(first!.startMeters).toBeGreaterThan(120);
    expect(first!.startMeters).toBeLessThanOrEqual(150);
    expect(first!.endMeters).toBeGreaterThanOrEqual(250);
    expect(first!.endMeters).toBeLessThan(300);
    expect(first!.exitMeters).toBeCloseTo(first!.apexMeters + CORNER_EXIT_METERS, 6);
    // The lap's end is where the speed is last, past the second corner.
    expect(second!.endMeters).toBeGreaterThan(740);
  });

  it('takes the exit at the next corner\'s start when that is sooner', () => {
    const close = findCorners(rows(600, (m) => ({ speed: speedWith(dip(200, 20, 40), dip(320, 20, 40))(m) })));
    expect(close).toHaveLength(2);
    expect(close[0]!.exitMeters).toBeCloseTo(close[1]!.startMeters, 6);
    expect(close[0]!.exitMeters).toBeLessThan(close[0]!.apexMeters + CORNER_EXIT_METERS);
  });

  it('finds none without a speed, on a level lap, and on a lap that only slows down', () => {
    expect(findCorners(rows(500, () => ({})))).toEqual([]);
    expect(hasSpeed(rows(500, () => ({})))).toBe(false);
    expect(hasSpeed(lap)).toBe(true);
    expect(findCorners(rows(500, () => ({ speed: 30 })))).toEqual([]);
    expect(findCorners(rows(500, (m) => ({ speed: 40 - m / 50 })))).toEqual([]);
  });

  it('makes a corner of a dip that falls and comes back by exactly the drop, and not of one a little less', () => {
    const drop = 10 / 3.6;
    // The smoothing flattens a narrow dip's point, so a wide flat-bottomed one states the depth exactly.
    const shape = (depth: number) => rows(600, (m) => ({ speed: 40 - (m >= 280 && m <= 320 ? depth : 0) }));
    expect(findCorners(shape(drop + 0.1))).toHaveLength(1);
    expect(findCorners(shape(drop - 0.1))).toHaveLength(0);
  });
});

describe('a corner\'s figures (AV-1402, TD-120)', () => {
  const speed = speedWith(dip(200, 20, 60));
  const corner = findCorners(rows(500, (m) => ({ speed: speed(m) })))[0]!;

  it('reads the braking point from the brake channel: the start of the run above 2 bar, in bar', () => {
    const lap = rows(500, (m) => ({ speed: speed(m), brake: m >= 160 && m <= 198 ? 30 : 0 }));
    const figures = cornerFigures(lap, corner, 'reference', 'bar');
    expect(figures.brakingMeters).toBe(160);
    // Entry is the speed at the braking point, minimum the dip's floor, exit 100 m on.
    expect(figures.entrySpeed).toBeCloseTo(speed(160), 6);
    expect(figures.minSpeed).toBeCloseTo(20, 0);
    expect(figures.exitSpeed).toBeCloseTo(speed(Math.round(corner.exitMeters)), 6);
    expect(figures.exitSpeed).toBeCloseTo(40, 6);
  });

  it('reads a brake switch in percent: on from 10 %, not below it', () => {
    const on = rows(500, (m) => ({ speed: speed(m), brake: m >= 150 && m <= 195 ? 100 : 0 }));
    expect(cornerFigures(on, corner, 'reference', '%').brakingMeters).toBe(150);
    const faint = rows(500, (m) => ({ speed: speed(m), brake: m >= 150 && m <= 195 ? 5 : 0 }));
    expect(cornerFigures(faint, corner, 'reference', '%').brakingMeters).toBeUndefined();
    // The same 5 reads as pressure above nothing in bar only from 2.
    expect(cornerFigures(faint, corner, 'reference', 'bar').brakingMeters).toBe(150);
  });

  it('falls back to the longitudinal G below -0.2 g when the lap has no brake reading, and says none with neither', () => {
    const g = rows(500, (m) => ({ speed: speed(m), longitudinalG: m >= 170 && m <= 198 ? -0.5 : m === 180 ? -BRAKE_G : 0 }));
    expect(cornerFigures(g, corner, 'reference', '%').brakingMeters).toBe(170);
    // Exactly -0.2 g is not braking.
    const edge = rows(500, (m) => ({ speed: speed(m), longitudinalG: -BRAKE_G }));
    expect(cornerFigures(edge, corner, 'reference', '%').brakingMeters).toBeUndefined();
    const none = rows(500, (m) => ({ speed: speed(m) }));
    const figures = cornerFigures(none, corner, 'reference', '%');
    expect(figures.brakingMeters).toBeUndefined();
    // With no braking point the entry is the highest speed before the corner.
    expect(figures.entrySpeed).toBeCloseTo(40, 6);
  });

  it('does not use the G where the brake channel is there and was never on (a lift, not braking)', () => {
    const lap = rows(500, (m) => ({ speed: speed(m), brake: 0, longitudinalG: -0.8 }));
    expect(cornerFigures(lap, corner, 'reference', 'bar').brakingMeters).toBeUndefined();
  });

  it('counts a run still on at the search\'s start (the lap\'s start here) from there, and ignores braking after the apex', () => {
    const lap = rows(500, (m) => ({ speed: speed(m), brake: m <= 198 || m >= 230 ? 30 : 0 }));
    expect(cornerFigures(lap, corner, 'reference', 'bar').brakingMeters).toBe(corner.brakeFromMeters);
  });

  it('finds a compared lap\'s earlier braking, before the reference corner\'s start, and the longer of two runs', () => {
    const early = rows(500, (m) => ({ speed: speed(m), brake: m >= 160 && m <= 198 ? 30 : 0 }), (m) => ({ speed: speed(m), brake: m >= 110 && m <= 198 ? 30 : 0 }));
    expect(cornerFigures(early, corner, 'compared', 'bar').brakingMeters).toBe(110);
    // A one-row dab at the apex does not beat the real zone.
    const dab = rows(500, (m) => ({ speed: speed(m), brake: (m >= 150 && m <= 190) || m === 198 ? 30 : 0 }));
    expect(cornerFigures(dab, corner, 'reference', 'bar').brakingMeters).toBe(150);
  });

  it('skips the previous corner\'s trail braking and a longer, lighter brake on the straight', () => {
    const two = speedWith(dip(200, 20, 40), dip(400, 20, 40));
    const trail = rows(600, (m) => ({ speed: two(m), brake: (m >= 150 && m <= 240) || (m >= 372 && m <= 397) ? 30 : 0 }));
    const [, second] = findCorners(trail);
    expect(second!.brakeFromMeters).toBeGreaterThan(190);
    expect(cornerFigures(trail, second!, 'reference', 'bar').brakingMeters).toBe(372);
    // Trail braking only, nothing of its own: none.
    const only = rows(600, (m) => ({ speed: two(m), brake: m >= 150 && m <= 240 ? 30 : 0 }));
    expect(cornerFigures(only, findCorners(only)[1]!, 'reference', 'bar').brakingMeters).toBeUndefined();
    const light = rows(500, (m) => ({ speed: speed(m), brake: m >= 60 && m <= 120 ? 5 : m >= 170 && m <= 198 ? 60 : 0 }));
    expect(cornerFigures(light, corner, 'reference', 'bar').brakingMeters).toBe(170);
  });

  it('says which channel gave the braking point', () => {
    const brake = rows(500, (m) => ({ speed: speed(m), brake: m >= 160 && m <= 198 ? 30 : 0 }));
    const g = rows(500, (m) => ({ speed: speed(m), longitudinalG: m >= 160 && m <= 198 ? -0.5 : 0 }));
    expect(cornerFigures(brake, corner, 'reference', 'bar').brakingBy).toBe('brake');
    expect(cornerFigures(g, corner, 'reference', 'bar').brakingBy).toBe('g');
  });

  it('reads the compared lap at the same stretch, with its own braking and speeds', () => {
    const slow = (m: number) => 38 - dip(205, 16, 60)(m);
    const lap = rows(500, (m) => ({ speed: speed(m), brake: m >= 160 && m <= 198 ? 30 : 0 }), (m) => ({ speed: slow(m), brake: m >= 170 && m <= 200 ? 30 : 0 }));
    const other = cornerFigures(lap, corner, 'compared', 'bar');
    expect(other.brakingMeters).toBe(170);
    expect(other.minSpeed).toBeCloseTo(22, 0);
    expect(other.exitSpeed).toBeCloseTo(38, 6);
  });
});
