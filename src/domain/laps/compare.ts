import type { ActivityPoint } from '../activity';
import { timingSamples, type TimingSample } from './crossings';
import { interpolate, lapTrace, type LapTrace } from './delta';

/**
 * AV-1305 (TD-113). Two laps compared, pure: the laps' traces and points in, rows by distance along
 * the lap out. A lap is its trace (`lapTrace`: seconds and metres since the start crossing) and the
 * points around it, which give the position and the recorded channels by time.
 */
export interface ComparisonLap {
  /** The moment the trace counts from, milliseconds since the epoch. */
  startMs: number;
  trace: LapTrace;
  /** The lap's points in time order, with the one either side so the edges have a neighbour. */
  points: ActivityPoint[];
}

export interface LapChannels {
  /** Metres per second. */
  speed?: number;
  /** Percent. */
  throttle?: number;
  /** Bar where the logger has a pressure, else the pedal switch as 0 or 100 (see `brakeUnit`). */
  brake?: number;
}

export interface ComparisonRow {
  meters: number;
  referenceSeconds: number;
  comparedSeconds: number;
  /** Compared less reference: positive is slower. */
  deltaSeconds: number;
  reference: LapChannels;
  compared: LapChannels;
}

export interface LapComparison {
  rows: ComparisonRow[];
  /** Whether either lap recorded the channel. */
  has: { speed: boolean; throttle: boolean; brake: boolean };
  /** Pressure only when every lap that has a brake reading has one; else both read the switch. */
  brakeUnit: 'bar' | '%';
}

/** The most rows a comparison has: a long lap is stepped wider than a metre. */
export const MAX_COMPARISON_ROWS = 5000;

type Series = { t: number[]; v: number[] } | undefined;

interface Prepared {
  /** Where the lap was, by seconds since its start. */
  place: { t: number[]; lat: number[]; lon: number[] };
  speed: Series;
  throttle: Series;
  pressure: Series;
  switch: Series;
}

const prepared = new WeakMap<ComparisonLap, Prepared>();

/** One channel as seconds since the lap's start and values, in strictly rising time; undefined if none. */
function series(lap: ComparisonLap, read: (point: ActivityPoint) => number | undefined): Series {
  const t: number[] = [];
  const v: number[] = [];
  for (const point of lap.points) {
    const value = read(point);
    if (!(point.time instanceof Date) || value === undefined || !Number.isFinite(value)) continue;
    const seconds = (point.time.getTime() - lap.startMs) / 1000;
    if (t.length > 0 && seconds <= t[t.length - 1]!) continue;
    t.push(seconds);
    v.push(value);
  }
  return t.length > 0 ? { t, v } : undefined;
}

function prepare(lap: ComparisonLap): Prepared {
  let made = prepared.get(lap);
  if (!made) {
    const samples = timingSamples(lap.points);
    made = {
      place: { t: samples.map((s) => (s.time - lap.startMs) / 1000), lat: samples.map((s) => s.lat), lon: samples.map((s) => s.lon) },
      speed: series(lap, (p) => p.speedMetersPerSecond),
      throttle: series(lap, (p) => p.throttlePercent),
      pressure: series(lap, (p) => p.brakeBar),
      switch: series(lap, (p) => (p.brakeOn === undefined ? undefined : p.brakeOn ? 100 : 0)),
    };
    prepared.set(lap, made);
  }
  return made;
}

const read = (s: Series, seconds: number): number | undefined => (s ? interpolate(s.t, s.v, seconds) : undefined);

/** The seconds into the lap at which it had gone `meters` (held at its ends). */
export function secondsAt(lap: ComparisonLap, meters: number): number {
  return interpolate(lap.trace.meters, lap.trace.seconds, meters);
}

/**
 * Where the lap was `seconds` into it: its points' positions interpolated by time and held at the
 * first and last. Undefined with no located point.
 * shortcut: a straight line in longitude, so a lap over the antimeridian jumps; upgrade if one is needed.
 */
export function positionAtTime(lap: ComparisonLap, seconds: number): { lat: number; lon: number } | undefined {
  const { t, lat, lon } = prepare(lap).place;
  return t.length === 0 ? undefined : { lat: interpolate(t, lat, seconds), lon: interpolate(t, lon, seconds) };
}

/** Where the lap was `meters` along it. */
export function positionAt(lap: ComparisonLap, meters: number): { lat: number; lon: number } | undefined {
  return positionAtTime(lap, secondsAt(lap, meters));
}

/**
 * The two markers at one cursor, a distance along the lap: both at that distance (*by distance*), or
 * both at the time into the lap the reference had got to there (*by time*).
 */
export function markersAt(
  reference: ComparisonLap,
  compared: ComparisonLap,
  meters: number,
  by: 'distance' | 'time',
): { reference?: { lat: number; lon: number }; compared?: { lat: number; lon: number } } {
  if (by === 'distance') return { reference: positionAt(reference, meters), compared: positionAt(compared, meters) };
  const seconds = secondsAt(reference, meters);
  return { reference: positionAtTime(reference, seconds), compared: positionAtTime(compared, seconds) };
}

/** The lap's points from the one before `startMs` to the one after `endMs`. */
export function lapPoints(points: ActivityPoint[], startMs: number, endMs: number): ActivityPoint[] {
  const time = (point: ActivityPoint) => (point.time instanceof Date ? point.time.getTime() : NaN);
  const first = points.findIndex((point) => time(point) >= startMs);
  const last = points.findLastIndex((point) => time(point) <= endMs);
  if (first < 0 || last < first) return [];
  return points.slice(Math.max(0, first - 1), last + 2);
}

/**
 * A lap of a route as a `ComparisonLap`: its trace between the two moments (counted from the first
 * fix when the lap began before it) and its points. Undefined where `lapTrace` is: a gap inside.
 */
export function comparisonLap(samples: TimingSample[], points: ActivityPoint[], startMs: number, endMs: number): ComparisonLap | undefined {
  const trace = lapTrace(samples, startMs, endMs);
  if (!trace || samples.length === 0) return undefined;
  const from = Math.max(startMs, samples[0]!.time);
  return { startMs: from, trace, points: lapPoints(points, from, endMs) };
}

export interface AlignOptions {
  /** The distance between rows, in metres; at least what keeps the rows within `MAX_COMPARISON_ROWS`. */
  stepMeters?: number;
}

/**
 * Two laps by distance along the lap from the start crossing: at each step from 0 to the shorter
 * lap's length (a metre by default, wider for a long lap so there are at most 5000 rows), both laps'
 * times at that distance, the delta (compared less reference, so positive is slower) and the speed,
 * throttle and brake each lap recorded, all by linear interpolation.
 */
export function alignLaps(reference: ComparisonLap, compared: ComparisonLap, options: AlignOptions = {}): LapComparison {
  const length = Math.min(reference.trace.meters.at(-1) ?? 0, compared.trace.meters.at(-1) ?? 0);
  const a = prepare(reference);
  const b = prepare(compared);
  const withPressure = [a, b].filter((side) => side.pressure || side.switch);
  const bar = withPressure.length > 0 && withPressure.every((side) => side.pressure);
  const brakeOf = (side: Prepared) => (bar ? side.pressure : side.switch);

  const step = Math.max(options.stepMeters ?? 1, length / (MAX_COMPARISON_ROWS - 1), 1e-6);
  const count = Math.min(MAX_COMPARISON_ROWS, Math.floor(length / step + 1e-9) + 1);
  const meters = Array.from({ length: count }, (_, k) => k * step);
  // The last row is the end of the shorter lap, not the last whole step.
  if (length > 0 && meters[meters.length - 1]! < length - 1e-9) meters.push(length);

  const rows = meters.map((m): ComparisonRow => {
    const tr = secondsAt(reference, m);
    const tc = secondsAt(compared, m);
    const channels = (side: Prepared, seconds: number): LapChannels => {
      const out: LapChannels = {};
      const speed = read(side.speed, seconds);
      const throttle = read(side.throttle, seconds);
      const brake = read(brakeOf(side), seconds);
      if (speed !== undefined) out.speed = speed;
      if (throttle !== undefined) out.throttle = throttle;
      if (brake !== undefined) out.brake = brake;
      return out;
    };
    return { meters: m, referenceSeconds: tr, comparedSeconds: tc, deltaSeconds: tc - tr, reference: channels(a, tr), compared: channels(b, tc) };
  });

  return {
    rows,
    has: {
      speed: Boolean(a.speed || b.speed),
      throttle: Boolean(a.throttle || b.throttle),
      brake: Boolean(brakeOf(a) || brakeOf(b)),
    },
    brakeUnit: bar ? 'bar' : '%',
  };
}
