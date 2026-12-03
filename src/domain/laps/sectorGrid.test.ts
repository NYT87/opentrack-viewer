import { describe, expect, it } from 'vitest';
import { sectorGrid } from './sectorGrid';
import { timeLaps, type TimedLap, type TimingResult } from './timing';
import { EAST_LINE, NORTH_LINE, circuitSamples } from '../../test/helpers/lapRoute';

const lap = (number: number, seconds: number | undefined, sectors: (number | undefined)[]): TimedLap => ({ number, kind: 'lap', startMs: 0, endMs: 0, seconds, sectors });

describe('the sector grid (AV-1402, TD-120)', () => {
  // Out lap, then three laps: lap 3 has no sector times (a line not crossed in order).
  const result: TimingResult = {
    laps: [{ kind: 'out', startMs: 0, endMs: 0, sectors: [] }, lap(1, 60, [20, 21, 19]), lap(2, 60, [19.5, 22, 18.5]), lap(3, 61, [])],
    bestLap: 1,
    bestSectors: [
      { seconds: 19.5, lap: 2 },
      { seconds: 21, lap: 1 },
      { seconds: 18.5, lap: 2 },
    ],
    theoreticalBest: 59,
  };

  it('lists the timed laps with each sector\'s gap to the column best, the best marked, and the gap to the theoretical best', () => {
    const grid = sectorGrid(result)!;
    expect(grid.rows.map((row) => row.name)).toEqual(['Lap 1', 'Lap 2', 'Lap 3']);
    expect(grid.rows[0]!.sectors).toEqual([
      { seconds: 20, gap: 0.5, best: false },
      { seconds: 21, gap: 0, best: true },
      { seconds: 19, gap: 0.5, best: false },
    ]);
    expect(grid.rows[1]!.sectors.map((cell) => cell.best)).toEqual([true, false, true]);
    expect(grid.rows[1]!.sectors[1]!.gap).toBe(1);
    expect(grid.rows.map((row) => row.gapToTheoretical)).toEqual([1, 1, 2]);
    expect(grid.theoretical).toEqual({ sectors: [19.5, 21, 18.5], seconds: 59 });
  });

  it('reads a missing sector as no time and no gap, and never makes it a best', () => {
    const missing = sectorGrid(result)!.rows[2]!;
    expect(missing.sectors).toEqual([{ best: false }, { best: false }, { best: false }].map((cell) => ({ ...cell, seconds: undefined })));
    expect(missing.sectors.every((cell) => cell.gap === undefined)).toBe(true);
  });

  it('has no theoretical best where a sector has no time at all, and none at all without sector lines', () => {
    const partial = sectorGrid({ ...result, bestSectors: [result.bestSectors[0], undefined, result.bestSectors[2]], theoreticalBest: undefined })!;
    expect(partial.theoretical.seconds).toBeUndefined();
    expect(partial.theoretical.sectors).toEqual([19.5, undefined, 18.5]);
    expect(partial.rows[0]!.gapToTheoretical).toBeUndefined();
    expect(partial.rows[0]!.sectors[1]).toEqual({ seconds: 21, best: false });
    expect(sectorGrid({ ...result, bestSectors: [], theoreticalBest: undefined })).toBeUndefined();
  });

  it('follows a real timing: the laps of a circuit by two sector lines', () => {
    const timing = timeLaps(circuitSamples({ speeds: [20, 21, 19.2] }), { mode: 'circuit', start: NORTH_LINE, sectors: [EAST_LINE, { a: { lat: 40, lon: -3 }, b: { lat: 39.9988, lon: -3 } }] });
    const grid = sectorGrid(timing)!;
    expect(grid.sectorCount).toBe(3);
    expect(grid.rows).toHaveLength(3);
    // Lap 2 (the second row) is quickest in every sector, so it is every column's best and has no gap to the theoretical best.
    expect(grid.rows[1]!.sectors.every((cell) => cell.best)).toBe(true);
    expect(grid.rows[1]!.gapToTheoretical).toBe(0);
    expect(grid.rows[0]!.gapToTheoretical).toBeGreaterThan(0);
    expect(sectorGrid(timeLaps(circuitSamples({ speeds: [20] }), { mode: 'circuit', start: NORTH_LINE, sectors: [] }))).toBeUndefined();
  });
});
