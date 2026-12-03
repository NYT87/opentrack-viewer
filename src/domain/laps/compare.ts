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
  /** AV-1401. Engine revolutions per minute. */
  rpm?: number;
  /** AV-1401. The gear, a whole number (0 neutral, -1 reverse). */
  gear?: number;
  /** AV-1401. Lateral and longitudinal G in g, positive to the right and forwards. */
  lateralG?: number;
  longitudinalG?: number;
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
  has: { speed: boolean; throttle: boolean; brake: boolean; rpm: boolean; gear: boolean; lateralG: boolean; longitudinalG: boolean };
  /** AV-1401. A G channel the points carry as derived from speed and heading (TD-109), not as recorded. */
  derived: { lateralG: boolean; longitudinalG: boolean };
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
  rpm: Series;
  gear: Series;
  lateralG: Series;
  longitudinalG: Series;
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
      rpm: series(lap, (p) => p.engineRpm),
      gear: series(lap, (p) => p.gear),
      lateralG: series(lap, (p) => p.lateralG),
      longitudinalG: series(lap, (p) => p.longitudinalG),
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

/**
 * AV-1401 (TD-115). How far along the lap the moment `timeMs` is, from the lap's start crossing; undefined when
 * it falls before the lap began or after it ended (a point of the route that is not on this lap).
 */
export function metersAtTime(lap: ComparisonLap, timeMs: number): number | undefined {
  const seconds = (timeMs - lap.startMs) / 1000;
  const end = lap.trace.seconds.at(-1);
  if (!Number.isFinite(seconds) || end === undefined || seconds < 0 || seconds > end) return undefined;
  return interpolate(lap.trace.seconds, lap.trace.meters, seconds);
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
  /** AV-1401. Which G channels the points' values were derived rather than recorded (reported as `derived`). */
  derived?: { lateralG?: boolean; longitudinalG?: boolean };
}

/** AV-1402. The row nearest `meters` (rows rise in distance); undefined with none. */
export function nearestRow(rows: ComparisonRow[], meters: number): ComparisonRow | undefined {
  let lo = 0;
  let hi = rows.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (rows[mid]!.meters < meters) lo = mid + 1;
    else hi = mid;
  }
  const before = rows[lo - 1];
  const here = rows[lo];
  return before && here && meters - before.meters < here.meters - meters ? before : here;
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
      const rpm = read(side.rpm, seconds);
      const gear = read(side.gear, seconds);
      const lateralG = read(side.lateralG, seconds);
      const longitudinalG = read(side.longitudinalG, seconds);
      if (rpm !== undefined) out.rpm = rpm;
      // Between two gears the nearer one: a gear is not a quantity to interpolate.
      if (gear !== undefined) out.gear = Math.round(gear);
      if (lateralG !== undefined) out.lateralG = lateralG;
      if (longitudinalG !== undefined) out.longitudinalG = longitudinalG;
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
      rpm: Boolean(a.rpm || b.rpm),
      gear: Boolean(a.gear || b.gear),
      lateralG: Boolean(a.lateralG || b.lateralG),
      longitudinalG: Boolean(a.longitudinalG || b.longitudinalG),
    },
    derived: { lateralG: Boolean(options.derived?.lateralG), longitudinalG: Boolean(options.derived?.longitudinalG) },
    brakeUnit: bar ? 'bar' : '%',
  };
}
