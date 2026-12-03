import { describe, expect, it } from 'vitest';
import { createLapModel, resolveOverlayLapSource } from './laps';
import { buildOverlayTimeline } from './timeline';
import { MOTORSPORT_LINES, NORTH_LINE, T0, motorsportRun, onCircle } from '../test/helpers/lapRoute';
import type { Activity } from '../domain/activity';

const lines = { kind: 'lines' as const, lines: MOTORSPORT_LINES };
const ride = motorsportRun();
const model = createLapModel(ride, lines)!;

describe('the overlay laps (AV-1304)', () => {
  it('times the laps once and says what each moment is in', () => {
    expect(model.laps.filter((lap) => lap.seconds !== undefined)).toHaveLength(3);
    expect(model.hasSectors).toBe(true);
    // Before the first crossing is an out lap, with no number and no time of its own to beat.
    const out = model.momentAt(T0 + 1000)!;
    expect(out).toMatchObject({ kind: 'out', sectors: [], sectorCount: 2 });
    expect(out.number).toBeUndefined();
    expect(model.momentAt(T0 - 1000)).toBeUndefined();
    expect(model.momentAt(Number.NaN)).toBeUndefined();
  });

  it('holds the last and best lap, the finished sectors and the delta, each from the laps before', () => {
    const [outLap, first, second] = model.laps;
    expect(outLap!.kind).toBe('out');
    const early = model.momentAt(first!.startMs + 1000)!;
    expect(early).toMatchObject({ kind: 'lap', number: 1 });
    expect(early.lastSeconds).toBeUndefined();
    expect(early.bestSeconds).toBeUndefined();
    expect(early.delta).toBeUndefined();

    // In the second lap the first is both the last and the best; the delta is against it.
    const inSecond = model.momentAt(second!.startMs + (second!.seconds! * 1000) / 2 + 500)!;
    expect(inSecond.number).toBe(2);
    expect(inSecond.lastSeconds).toBeCloseTo(first!.seconds!, 6);
    expect(inSecond.bestSeconds).toBeCloseTo(first!.seconds!, 6);
    expect(inSecond.delta).toBeDefined();
    // The quicker lap is ahead of the slower one: a negative gap.
    expect(inSecond.delta!.gapSeconds).toBeLessThan(0);
    // The sector line is halfway round: finished by then, against the first lap's.
    expect(inSecond.sectors).toHaveLength(1);
    expect(inSecond.sectors[0]!.bestSeconds).toBeCloseTo(first!.sectors[0]!, 6);
    expect(inSecond.sectors[0]!.seconds).toBeLessThan(inSecond.sectors[0]!.bestSeconds!);
  });

  it('is nothing for a source that times no lap', () => {
    const none = createLapModel(ride, { kind: 'lines', lines: { mode: 'circuit', start: { a: { lat: 10, lon: 10 }, b: { lat: 10.001, lon: 10 } }, sectors: [] } });
    expect(none).toBeUndefined();
    expect(createLapModel(ride, { kind: 'file' })).toBeUndefined();
  });

  it('puts what the laps say on the timeline, and the lines for the inset', () => {
    const timeline = buildOverlayTimeline(ride, { laps: lines });
    expect(timeline.available.has('laps')).toBe(true);
    expect(timeline.available.has('lapSectors')).toBe(true);
    expect(timeline.lapLines).toEqual(MOTORSPORT_LINES);
    expect(timeline.sampleAt(ride.points.length / 10 / 2)?.lap).toBeDefined();
    const without = buildOverlayTimeline(ride);
    expect(without.available.has('laps')).toBe(false);
    expect(without.sampleAt(5)?.lap).toBeUndefined();
  });
});

describe('the laps an overlay times by (AV-1304)', () => {
  const drawn = { mode: 'circuit' as const, start: NORTH_LINE, sectors: [] };
  const saved = [{ id: 's', name: 'Here', savedAt: T0, ...drawn }];

  it('is nothing for no activity or a route no line crosses', () => {
    expect(resolveOverlayLapSource(undefined, { saved })).toEqual({ from: 'none' });
    expect(resolveOverlayLapSource(ride, { saved: [] })).toEqual({ from: 'none' });
  });

  it('takes the viewer’s lines when the route crosses their start line, else the saved set', () => {
    expect(resolveOverlayLapSource(ride, { chosen: 'lines', lines: MOTORSPORT_LINES, saved })).toMatchObject({ from: 'viewer', source: { kind: 'lines' } });
    expect(resolveOverlayLapSource(ride, { saved }).from).toBe('saved');
    // Plain data: nothing of a saved set's id or date goes to a worker.
    expect(JSON.stringify(resolveOverlayLapSource(ride, { saved }).source)).not.toContain('savedAt');
  });
});

describe('the file’s laps (AV-1304)', () => {
  const at = (seconds: number) => new Date(T0 + seconds * 1000);
  // Stated out of order, and the first beginning before the first fix: both read as the file means them.
  const stated = (): Activity => ({
    ...motorsportRun(),
    laps: [
      { index: 1, startTime: at(30), endTime: at(50) },
      { index: 0, startTime: at(-2), endTime: at(30) },
    ],
  });
  const saved = [{ id: 's', mode: 'circuit' as const, start: NORTH_LINE, sectors: [], savedAt: 1 }];

  it('is the source for a motorsport log that states two laps, until My lines is chosen', () => {
    expect(resolveOverlayLapSource(stated(), { saved })).toEqual({ source: { kind: 'file' }, from: 'file' });
    expect(resolveOverlayLapSource(stated(), { chosen: 'lines', lines: MOTORSPORT_LINES, saved }).from).toBe('viewer');
    const one = { ...stated(), laps: stated().laps!.slice(0, 1) };
    expect(resolveOverlayLapSource(one, { saved }).from).toBe('saved');
    const other = { ...stated(), metadata: { ...stated().metadata, sport: 'cycling' as const } };
    expect(resolveOverlayLapSource(other, { saved }).from).toBe('saved');
  });

  it('times the laps in time order, the first counted from the first fix, with no sectors and no lines', () => {
    const file = createLapModel(stated(), { kind: 'file' })!;
    expect(file.lines).toBeUndefined();
    expect(file.hasSectors).toBe(false);
    expect(file.laps.map((lap) => lap.seconds)).toEqual([32, 20]);
    const second = file.momentAt(T0 + 40_000)!;
    expect(second).toMatchObject({ kind: 'lap', number: 2, sectorCount: 1, lastSeconds: 32, bestSeconds: 32 });
    expect(second.seconds).toBeCloseTo(10, 6);
    // A delta from the first fix on: no offset error from a lap that began before the log did.
    expect(second.delta).toBeDefined();
    expect(file.momentAt(T0 + 1000)).toMatchObject({ number: 1 });
  });

  it('skips a saved set that is crossed but times no lap, for the next that does', () => {
    const noFinish = { id: 'p', mode: 'pointToPoint' as const, start: NORTH_LINE, sectors: [], savedAt: 9 };
    expect(resolveOverlayLapSource(ride, { saved: [noFinish] })).toEqual({ from: 'none' });
    expect(resolveOverlayLapSource(ride, { saved: [noFinish, ...saved] }).from).toBe('saved');
  });

  it('does not take the viewer’s lines for one that times no lap', () => {
    const point: typeof MOTORSPORT_LINES = { mode: 'pointToPoint' as never, start: NORTH_LINE, sectors: [] } as never;
    expect(resolveOverlayLapSource(ride, { chosen: 'lines', lines: point, saved }).from).toBe('saved');
  });
});

describe('the ghost of the best lap (AV-1305, TD-113)', () => {
  const [, first, second] = model.laps;
  const metersBetween = (a: { lat: number; lon: number }, b: { lat: number; lon: number }) =>
    Math.hypot((a.lat - b.lat) * 111_320, (a.lon - b.lon) * 111_320 * Math.cos((40 * Math.PI) / 180));

  it('is where the best lap so far was at the distance this lap has reached, not at the same time', () => {
    // Four seconds into the quicker lap 2 (22 m/s, 88 m round the circle); the best so far is lap 1 (18 m/s).
    const ghost = model.momentAt(second!.startMs + 4000)!.ghost!;
    expect(metersBetween(ghost, onCircle(88 / 80))).toBeLessThan(1.5);
    // Where lap 1 was four seconds in (72 m) is a different place, 16 m away round the circle.
    expect(metersBetween(ghost, onCircle(72 / 80))).toBeGreaterThan(10);
  });

  it('is absent on the first timed lap, an out lap and an untimed moment, and moves with the lap', () => {
    expect(model.momentAt(first!.startMs + 4000)!.ghost).toBeUndefined();
    expect(model.momentAt(T0 + 1000)!.ghost).toBeUndefined();
    expect(model.momentAt(T0 - 1000)).toBeUndefined();
    const early = model.momentAt(second!.startMs + 2000)!.ghost!;
    const later = model.momentAt(second!.startMs + 8000)!.ghost!;
    expect(metersBetween(early, later)).toBeGreaterThan(50);
    // At the lap's end the ghost is at the best lap's finish line: the lap's start.
    expect(metersBetween(model.momentAt(second!.endMs - 1)!.ghost!, onCircle(0))).toBeLessThan(6);
  });
});
