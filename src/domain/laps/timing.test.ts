import { describe, expect, it } from 'vitest';
import { predictiveDelta, lapTrace, type LapTrace } from './delta';
import type { TimingSample } from './crossings';
import { fileLaps, timeFileLaps, timeLaps, timingPrecision } from './timing';
import { EAST_LINE, NORTH_LINE, SOUTH_LINE, T0, activityFromSamples, circuitSamples } from '../../test/helpers/lapRoute';

const SPEEDS = [20, 21, 19.2];
const LAP_SECONDS = SPEEDS.map((v) => (2 * Math.PI * 80) / v);

describe('timing a circuit (AV-1303)', () => {
  const samples = circuitSamples({ speeds: SPEEDS });

  it('times a lap between each two start/finish crossings, an out lap before and an in lap after, both untimed', () => {
    const { laps, bestLap } = timeLaps(samples, { mode: 'circuit', start: NORTH_LINE, sectors: [] });
    expect(laps.map((lap) => lap.kind)).toEqual(['out', 'lap', 'lap', 'lap', 'in']);
    expect(laps[0]!.seconds).toBeUndefined();
    expect(laps[4]!.seconds).toBeUndefined();
    LAP_SECONDS.forEach((seconds, k) => expect(laps[k + 1]!.seconds).toBeCloseTo(seconds, 1));
    expect(laps.filter((lap) => lap.kind === 'lap').map((lap) => lap.number)).toEqual([1, 2, 3]);
    expect(bestLap).toBe(2);
  });

  it('says the precision: half the median interval', () => {
    expect(timingPrecision(samples)).toEqual({ seconds: 0.05, hz: 10 });
    expect(timeLaps(samples, { mode: 'circuit', start: NORTH_LINE, sectors: [] }).precision).toEqual({ seconds: 0.05, hz: 10 });
  });

  it('times sectors between the lines in order, which add up to the lap, and finds the theoretical best', () => {
    // Sector 1: north to east (a quarter lap); sector 2: east to south; sector 3: south to north.
    const result = timeLaps(samples, { mode: 'circuit', start: NORTH_LINE, sectors: [EAST_LINE, SOUTH_LINE] });
    const lap = result.laps[1]!;
    expect(lap.sectors).toHaveLength(3);
    expect(lap.sectors.reduce((sum: number, s) => sum + s!, 0)).toBeCloseTo(lap.seconds!, 9);
    expect(lap.sectors[0]).toBeCloseTo(LAP_SECONDS[0]! / 4, 1);
    expect(lap.sectors[2]).toBeCloseTo(LAP_SECONDS[0]! / 2, 1);
    // Lap 2 is quickest everywhere, so the theoretical best is its time; lap 3 is slowest.
    expect(result.bestSectors.map((best) => best!.lap)).toEqual([2, 2, 2]);
    expect(result.theoreticalBest).toBeCloseTo(result.laps[2]!.seconds!, 9);
  });

  it('puts the best of each sector in its own lap: the theoretical best beats the best lap', () => {
    // Lap 1 is quick to the south line and slow back; lap 2 the other way about.
    const trading = circuitSamples({
      speeds: [20, 20],
      speedAt: (theta) => ((theta % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI) < Math.PI === (theta < 2 * Math.PI) ? 25 : 15,
    });
    const result = timeLaps(trading, { mode: 'circuit', start: NORTH_LINE, sectors: [SOUTH_LINE] });
    const [, one, two] = result.laps;
    // (The speed changes between points, so the laps differ by a tenth or so.)
    expect(Math.abs(one!.seconds! - two!.seconds!)).toBeLessThan(0.3);
    expect(result.bestSectors.map((best) => best!.lap)).toEqual([1, 2]);
    expect(Math.abs(result.theoreticalBest! - ((Math.PI * 80) / 25) * 2)).toBeLessThan(0.3);
    expect(result.theoreticalBest!).toBeLessThan(result.laps[result.bestLap!]!.seconds! - 5);
  });

  it('keeps the lap time of a lap that missed a sector line, and gives it no sectors', () => {
    // A line the route never crosses.
    const away = { a: { lat: 40.01, lon: -3 }, b: { lat: 40.011, lon: -3 } };
    const result = timeLaps(samples, { mode: 'circuit', start: NORTH_LINE, sectors: [away] });
    expect(result.laps[1]!.seconds).toBeCloseTo(LAP_SECONDS[0]!, 1);
    expect(result.laps[1]!.sectors).toEqual([]);
    expect(result.theoreticalBest).toBeUndefined();
  });

  it('counts sector lines in order: a line crossed before the one ahead of it is not that sector', () => {
    const result = timeLaps(samples, { mode: 'circuit', start: NORTH_LINE, sectors: [SOUTH_LINE, EAST_LINE] });
    // East comes before south in a lap, so south then east is crossed in order only across laps: no lap has both.
    expect(result.laps[1]!.sectors).toEqual([]);
  });

  it('does not make a lap from jitter at the line', () => {
    // Extra crossings a second after each true one.
    const jittery: TimingSample[] = [...samples];
    const crossingAt = timeLaps(samples, { mode: 'circuit', start: NORTH_LINE, sectors: [] }).laps[1]!.startMs;
    expect(jittery.length).toBeGreaterThan(0);
    const wobble = samples.map((sample) => (Math.abs(sample.time - crossingAt - 1000) < 60 ? { ...sample, lon: sample.lon - 0.0005 } : sample));
    const result = timeLaps(wobble, { mode: 'circuit', start: NORTH_LINE, sectors: [] });
    expect(result.laps.filter((lap) => lap.kind === 'lap')).toHaveLength(3);
  });

  it('does not time a lap with a recording gap in it, and leaves it out of the best', () => {
    const gapped = samples.filter((sample) => !(sample.time > T0 + 40_000 && sample.time < T0 + 48_000));
    const { laps, bestLap } = timeLaps(gapped, { mode: 'circuit', start: NORTH_LINE, sectors: [] });
    const lap2 = laps.find((lap) => lap.number === 2)!;
    expect(lap2.seconds).toBeUndefined();
    expect(lap2.note).toMatch(/gap/);
    expect(laps[bestLap!]!.number).toBe(1);
  });

  it('times nothing before a line is drawn, or when the route never crosses it', () => {
    expect(timeLaps(samples, { mode: 'circuit', sectors: [] }).laps).toEqual([]);
    expect(timeLaps(samples, { mode: 'circuit', start: { a: { lat: 41, lon: 0 }, b: { lat: 41.001, lon: 0 } }, sectors: [] }).laps).toEqual([]);
  });
});

describe('point to point (AV-1303)', () => {
  const samples = circuitSamples({ speeds: [20, 20, 20] });
  it('times one run from the start line to the finish line, with an out lap and an in lap', () => {
    const { laps } = timeLaps(samples, { mode: 'pointToPoint', start: NORTH_LINE, finish: SOUTH_LINE, sectors: [EAST_LINE] });
    expect(laps.map((lap) => lap.kind)).toEqual(['out', 'run', 'in']);
    expect(laps[1]!.seconds).toBeCloseTo((Math.PI * 80) / 20, 1);
    expect(laps[1]!.sectors).toHaveLength(2);
  });

  it('times nothing without a finish line, or a finish that comes before the start', () => {
    expect(timeLaps(samples, { mode: 'pointToPoint', start: NORTH_LINE, sectors: [] }).laps).toEqual([]);
    const result = timeLaps(circuitSamples({ speeds: [20], endAngle: Math.PI / 2 }), { mode: 'pointToPoint', start: SOUTH_LINE, finish: EAST_LINE, sectors: [] });
    expect(result.laps).toEqual([]);
  });
});

describe('the logger’s laps (AV-1303)', () => {
  const samples = circuitSamples({ speeds: [20, 20] });
  const laps = [
    { index: 0, startTime: new Date(T0), endTime: new Date(T0 + 30_000) },
    { index: 1, startTime: new Date(T0 + 30_000), endTime: new Date(T0 + 52_500) },
    { index: 2, durationSeconds: 5 },
  ];

  it('takes the file laps that state both ends', () => {
    expect(fileLaps(activityFromSamples(samples, 'motorsport', laps)).map((lap) => lap.index)).toEqual([0, 1]);
  });

  it('times by them, marks the best, and has no sectors', () => {
    const result = timeFileLaps(samples, fileLaps(activityFromSamples(samples, 'motorsport', laps)));
    expect(result.laps.map((lap) => lap.seconds)).toEqual([30, 22.5]);
    expect(result.bestLap).toBe(1);
    expect(result.theoreticalBest).toBeUndefined();
    expect(result.lapIndexes).toEqual([0, 1]);
  });
});

describe('the predictive delta (AV-1303)', () => {
  // Best: 100 m in 10 s, evenly. This lap: 100 m in 12 s, evenly.
  const best: LapTrace = { seconds: [0, 5, 10], meters: [0, 50, 100] };
  const lap: LapTrace = { seconds: [0, 6, 12], meters: [0, 50, 100] };

  it('gives the distance, the gap at that distance and the predicted lap time', () => {
    expect(predictiveDelta(lap, 6, best)).toEqual({ meters: 50, gapSeconds: 1, predictedSeconds: 11 });
    expect(predictiveDelta(lap, 3, best)).toEqual({ meters: 25, gapSeconds: 0.5, predictedSeconds: 10.5 });
  });

  it('is no gap at the start, and the whole difference at the end', () => {
    expect(predictiveDelta(lap, 0, best)).toEqual({ meters: 0, gapSeconds: 0, predictedSeconds: 10 });
    expect(predictiveDelta(lap, 12, best)).toEqual({ meters: 100, gapSeconds: 2, predictedSeconds: 12 });
    // Held at the lap's edges.
    expect(predictiveDelta(lap, -4, best)?.gapSeconds).toBe(0);
    expect(predictiveDelta(lap, 99, best)?.predictedSeconds).toBe(12);
  });

  it('holds the best lap at its finish when this lap has gone further', () => {
    const long: LapTrace = { seconds: [0, 11], meters: [0, 110] };
    expect(predictiveDelta(long, 11, best)).toEqual({ meters: 110, gapSeconds: 1, predictedSeconds: 11 });
  });

  it('gives the lap time at the finish even when this lap measured fewer metres than the best', () => {
    const shorter: LapTrace = { seconds: [0, 60], meters: [0, 995] };
    const quickest: LapTrace = { seconds: [0, 59], meters: [0, 1000] };
    expect(predictiveDelta(shorter, 60, quickest)).toEqual({ meters: 995, gapSeconds: 1, predictedSeconds: 60 });
  });

  it('traces a file lap whose bounds run past the recording, over what was recorded', () => {
    const samples = circuitSamples({ speeds: [20] });
    const trace = lapTrace(samples, T0 - 1000, samples.at(-1)!.time + 1000);
    expect(trace?.seconds[0]).toBe(0);
    expect(trace!.seconds.at(-1)!).toBeCloseTo((samples.at(-1)!.time - T0) / 1000, 6);
  });

  it('is zero against itself, and nothing for a trace with no span', () => {
    expect(predictiveDelta(best, 7, best)?.gapSeconds).toBeCloseTo(0, 12);
    expect(predictiveDelta({ seconds: [0], meters: [0] }, 0, best)).toBeUndefined();
    expect(predictiveDelta(lap, Number.NaN, best)).toBeUndefined();
  });

  it('is read from the route: a lap against the best on the circle', () => {
    const samples = circuitSamples({ speeds: SPEEDS });
    const result = timeLaps(samples, { mode: 'circuit', start: NORTH_LINE, sectors: [] });
    const [, a, b] = result.laps;
    const slow = lapTrace(samples, a!.startMs, a!.endMs)!;
    const quick = lapTrace(samples, b!.startMs, b!.endMs)!;
    const end = predictiveDelta(slow, slow.seconds.at(-1)!, quick)!;
    expect(end.gapSeconds).toBeCloseTo(a!.seconds! - b!.seconds!, 1);
    // The points are chords of the circle, a little short of its length.
    expect(Math.abs(end.meters - 2 * Math.PI * 80)).toBeLessThan(2);
    expect(end.predictedSeconds).toBeCloseTo(a!.seconds!, 1);
    expect(predictiveDelta(slow, 0, quick)?.gapSeconds).toBe(0);
  });

  it('has no trace for a lap with a hole in it', () => {
    const samples = circuitSamples({ speeds: [20] }).filter((sample) => !(sample.time > T0 + 12_000 && sample.time < T0 + 20_000));
    expect(lapTrace(samples, T0 + 6300, T0 + 30_000)).toBeUndefined();
  });
});
