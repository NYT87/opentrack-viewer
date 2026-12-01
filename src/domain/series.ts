import {
  isPlausibleSpeed,
  speedLimitMps,
  MAX_PLAUSIBLE_CYCLING_SPEED_MPS,
  MAX_PLAUSIBLE_RUNNING_SPEED_MPS,
  type Activity,
  type ActivitySensorStream,
  type ActivityPoint,
  type ActivityPointRange,
  type ChartXAxisMode,
  toValidCoordinate,
} from './activity';
import { computeDistance, computeTimeBounds, haversineMeters } from './stats';

/** The axis a series is actually plotted against; see ChartXAxisMode. */
export type SeriesXAxis = ChartXAxisMode | 'index';

export type ChartSeriesKey =
  | 'elevation'
  | 'pace'
  | 'speed'
  | 'cadence'
  | 'cyclingCadence'
  | 'heartRate'
  | 'power'
  | 'temperature'
  // AV-1301 (TD-109).
  | 'engineRpm'
  | 'gear'
  | 'throttle'
  | 'brakePressure'
  | 'brakeSwitch'
  | 'steering'
  | 'lateralG'
  | 'longitudinalG';

/**
 * A sensor stream plotted as a series (`AV-905`). Namespaced so it can never
 * collide with a built-in key, and so a consumer can tell the two apart
 * without consulting a table.
 */
export type SensorSeriesKey = `sensor:${string}`;

export type SeriesKey = ChartSeriesKey | SensorSeriesKey;

export interface SeriesSample {
  /** Meters, seconds since the activity start, or the point index. */
  x: number;
  y: number;
  /** Index into `activity.points`, for map/chart synchronization (AV-601). */
  pointIndex: number;
  /**
   * The first sample of a new recorded segment: the recording was stopped
   * between it and the sample before, so no line joins the two. A merged
   * activity's pause between files is one of these (TD-060).
   */
  breakBefore?: true;
}

export interface ChartSeries {
  key: SeriesKey;
  label: string;
  unit: string;
  /** The axis actually plotted, which may be the `index` fallback. */
  xAxis: SeriesXAxis;
  /** What the caller asked for, when it asked for anything. */
  requestedXAxis?: ChartXAxisMode;
  /** Set when the requested axis was unavailable and another was used. */
  xAxisFallbackReason?: string;
  samples: SeriesSample[];
  /** Pace reads better with faster values at the top (AV-505). */
  invertY?: boolean;
  yMin: number;
  yMax: number;
  xMin: number;
  xMax: number;
  isEmpty: boolean;
}

/** AV-501: typed availability, so the UI can explain a disabled axis. */
export interface XAxisAvailability {
  mode: ChartXAxisMode;
  available: boolean;
  /** Why the axis cannot be built. Present only when unavailable. */
  reason?: string;
}

export interface ResolvedXAxis {
  axis: SeriesXAxis;
  requested?: ChartXAxisMode;
  fallbackReason?: string;
}

interface SeriesDefinition {
  key: ChartSeriesKey;
  label: string;
  unit: string;
  invertY?: boolean;
  /**
   * Reads the value for a point. `derive` series compute their values across
   * points instead and provide `derived` below.
   */
  read?: (point: ActivityPoint) => number | undefined;
  derived?: (activity: Activity) => (number | undefined)[];
}

const DEFINITIONS: Record<ChartSeriesKey, SeriesDefinition> = {
  elevation: { key: 'elevation', label: 'Elevation', unit: 'm', read: (p) => p.elevationMeters },
  pace: { key: 'pace', label: 'Pace', unit: 's/km', invertY: true, derived: derivePace },
  speed: { key: 'speed', label: 'Speed', unit: 'm/s', derived: deriveSpeed },
  // AV-515: strides per minute, never rpm.
  cadence: {
    key: 'cadence',
    label: 'Cadence',
    unit: 'spm',
    read: (p) => p.runningCadenceSpm,
  },
  // The other cadence: pedal revolutions, which is a different measurement
  // rather than the same one in different clothes — hence its own series.
  cyclingCadence: {
    key: 'cyclingCadence',
    label: 'Pedal cadence',
    unit: 'rpm',
    read: (p) => p.cyclingCadenceRpm,
  },
  heartRate: { key: 'heartRate', label: 'Heart rate', unit: 'bpm', read: (p) => p.heartRateBpm },
  power: { key: 'power', label: 'Power', unit: 'W', read: (p) => p.powerWatts },
  temperature: {
    key: 'temperature',
    label: 'Temperature',
    unit: '°C',
    read: (p) => p.temperatureCelsius,
  },
  // AV-1301 (TD-109). Stored as recorded; the unit system changes only brake pressure (`chartFormat`).
  engineRpm: { key: 'engineRpm', label: 'Engine RPM', unit: 'rpm', read: (p) => p.engineRpm },
  gear: { key: 'gear', label: 'Gear', unit: '', read: (p) => p.gear },
  throttle: { key: 'throttle', label: 'Throttle', unit: '%', read: (p) => p.throttlePercent },
  brakePressure: { key: 'brakePressure', label: 'Brake pressure', unit: 'bar', read: (p) => p.brakeBar },
  brakeSwitch: {
    key: 'brakeSwitch',
    label: 'Brake switch',
    unit: '',
    read: (p) => (typeof p.brakeOn === 'boolean' ? (p.brakeOn ? 1 : 0) : undefined),
  },
  steering: { key: 'steering', label: 'Steering', unit: '°', read: (p) => p.steeringDegrees },
  lateralG: { key: 'lateralG', label: 'Lateral G', unit: 'g', derived: (a) => deriveGForces(a).lateral },
  longitudinalG: {
    key: 'longitudinalG',
    label: 'Longitudinal G',
    unit: 'g',
    derived: (a) => deriveGForces(a).longitudinal,
  },
};

/**
 * Rolling window for pace, in seconds. Point-to-point pace from consumer GPS is
 * dominated by fix jitter — a metre of noise between two 1 s samples swings the
 * value by minutes per km — so each sample is averaged over a window instead.
 * (§17 open question resolved.)
 */
export const PACE_WINDOW_SECONDS = 15;

/** The span between the two ends of a point's trailing window. */
interface WindowSpan {
  index: number;
  meters: number;
  seconds: number;
}

/**
 * Walks the points with a trailing window of `PACE_WINDOW_SECONDS`, handing
 * each one the distance and time between the window's ends.
 *
 * **The window never reaches across a recording gap.** `computeDistance`
 * deliberately does not accumulate the jump between two segments — that is
 * ground covered while the recording was stopped, not while it was running —
 * so the cumulative distance is flat across the boundary. A window spanning one
 * would therefore divide the distance covered *since the restart* by a duration
 * that also includes the pause: a third of the real speed at the point after a
 * ten-second gap, and exactly zero at the first point of the new segment.
 * Resetting the trailing edge at the boundary is what keeps the two halves of a
 * paused ride from being averaged into each other.
 *
 * Shared by pace and speed because they are the same walk with a different
 * final division, and because this bug was written twice.
 */
function eachWindowSpan(
  activity: Activity,
  visit: (span: WindowSpan) => void,
  /** Points that already have an answer, and need no window. */
  answered?: (index: number) => boolean,
): void {
  const points = activity.points;
  const cumulative = computeDistance(points).cumulativeMeters;
  const times = points.map((point) =>
    point.time instanceof Date && !Number.isNaN(point.time.getTime())
      ? point.time.getTime() / 1000
      : undefined,
  );

  // Indexes of points that carry both a distance and a timestamp.
  const usable: number[] = [];
  for (let i = 0; i < points.length; i += 1) {
    if (cumulative[i] !== undefined && times[i] !== undefined) usable.push(i);
  }

  const segmentOf = (index: number) => points[index]!.segmentIndex ?? 0;

  let windowStart = 0;
  for (let k = 0; k < usable.length; k += 1) {
    const i = usable[k]!;
    if (answered?.(i)) continue;
    const timeAt = times[i]!;

    // Never across a gap: see above.
    while (windowStart < k && segmentOf(usable[windowStart]!) !== segmentOf(i)) {
      windowStart += 1;
    }

    // Advance the trailing edge until the window is no wider than it needs.
    while (
      windowStart < k &&
      timeAt - times[usable[windowStart + 1]!]! >= PACE_WINDOW_SECONDS
    ) {
      windowStart += 1;
    }

    const j = usable[windowStart]!;
    if (j === i) continue;

    visit({ index: i, meters: cumulative[i]! - cumulative[j]!, seconds: timeAt - times[j]! });
  }
}

/**
 * AV-505. Pace in seconds per kilometre, derived from distance and time over a
 * rolling window rather than from instantaneous speed: `speedMetersPerSecond`
 * is often absent in GPX and TCX, and is itself device-smoothed when present,
 * so deriving keeps every format consistent (TD-002).
 */
function derivePace(activity: Activity): (number | undefined)[] {
  const out: (number | undefined)[] = new Array(activity.points.length).fill(undefined);

  // Pace is chosen for movement on foot, so the running limit holds unless the file says wheels or skis. The
  // clean-up is looser for unknown sports on purpose: dropping a point costs more than gapping a chart.
  const onWheelsOrSkis = activity.metadata.sport === 'cycling' || activity.metadata.sport === 'skiing';
  const paceCeiling = onWheelsOrSkis ? MAX_PLAUSIBLE_CYCLING_SPEED_MPS : MAX_PLAUSIBLE_RUNNING_SPEED_MPS;
  eachWindowSpan(activity, ({ index, meters, seconds }) => {
    // Zero-duration or stationary intervals have no meaningful pace: gap them.
    if (seconds <= 0 || meters <= 0) return;
    // AV-505: a GPS jump on foot is gapped in pace as the clean-up would drop it.
    if (meters / seconds > paceCeiling) return;
    out[index] = (seconds / meters) * 1000;
  });

  return out;
}

/**
 * AV-513. Speed in metres per second.
 *
 * A recorded `speedMetersPerSecond` is trusted when the device provides a
 * plausible one — a wheel sensor knows better than GPS positions do, but a
 * faulty reading is worse than none, so an implausible value falls through to
 * derivation like a missing one. Otherwise speed is derived over the same
 * rolling window as pace, for the same reason: point-to-point speed from
 * consumer GPS is mostly fix jitter.
 */
export function deriveSpeed(activity: Activity): (number | undefined)[] {
  const points = activity.points;
  const out: (number | undefined)[] = new Array(points.length).fill(undefined);
  const ceiling = speedLimitMps(activity.metadata.sport);

  for (let i = 0; i < points.length; i += 1) {
    const recorded = points[i]!.speedMetersPerSecond;
    if (isPlausibleSpeed(recorded, ceiling)) out[i] = recorded;
  }

  eachWindowSpan(
    activity,
    ({ index, meters, seconds }) => {
      if (seconds <= 0 || meters < 0) return;
      const speed = meters / seconds;
      // An interval that implies an impossible speed is a gap, not a data point.
      if (!isPlausibleSpeed(speed, ceiling)) return;
      out[index] = speed;
    },
    // The device already told us.
    (index) => out[index] !== undefined,
  );

  return out;
}

/** Standard gravity, the g the derived and recorded G values are measured in. */
const STANDARD_GRAVITY = 9.80665;
/** AV-1301 (TD-109). The centred window derived G is averaged over, in seconds (see `deriveGForces`). */
export const G_WINDOW_SECONDS = 1;
/** Derived G is held to this many g; a GPS jump is not a five-g corner. */
export const G_LIMIT = 5;
/** Two samples further apart than this are not neighbours: nothing is derived across them. */
export const G_MAX_GAP_SECONDS = 2;
/** A bearing is taken against the nearest earlier point at least this far back: nearer is fix jitter, not travel. */
const MIN_HEADING_STEP_METERS = 0.5;
/** How many points back a bearing looks for one that far (a 100 Hz log at walking pace needs a few dozen). */
const MAX_HEADING_LOOKBACK = 200;
/** Lateral G is not derived below this speed in m/s. */
const MIN_LATERAL_SPEED = 1;

export interface GForces {
  lateral: (number | undefined)[];
  longitudinal: (number | undefined)[];
  /** Whether each series is derived from speed and heading (true) or recorded (false). */
  derived: { lateral: boolean; longitudinal: boolean };
}

const gCache = new WeakMap<Activity, GForces>();

const finiteNumber = (value: number | undefined): value is number =>
  typeof value === 'number' && Number.isFinite(value);

/** Initial great-circle bearing in degrees, any range (the caller unwraps differences). */
function bearing(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const rad = Math.PI / 180;
  const dLon = (b.lon - a.lon) * rad;
  const y = Math.sin(dLon) * Math.cos(b.lat * rad);
  const x =
    Math.cos(a.lat * rad) * Math.sin(b.lat * rad) -
    Math.sin(a.lat * rad) * Math.cos(b.lat * rad) * Math.cos(dLon);
  return (Math.atan2(y, x) * 180) / Math.PI;
}

/** A difference of two angles in degrees, brought to (-180, 180] so 359 to 1 is +2, not -358. */
function angleDifference(to: number, from: number): number {
  let delta = (to - from) % 360;
  if (delta > 180) delta -= 360;
  else if (delta <= -180) delta += 360;
  return delta;
}

/** A rate between two samples, stamped at the middle of the interval it spans. */
interface GEvent {
  t: number;
  segment: number;
  g: number;
}

/**
 * Each point's value: the mean of the events within a window centred on it, in its own segment, held to
 * +-`G_LIMIT`. The window is `G_WINDOW_SECONDS` (+-0.5 s) and is widened to the interval since the previous
 * point, to at most +-1 s, so a 1 Hz log averages the steps either side instead of reading one raw step.
 */
function smoothEvents(events: GEvent[], seconds: (number | undefined)[], segments: number[]): (number | undefined)[] {
  events.sort((a, b) => a.t - b.t);
  let start = 0;
  let lastAt = -Infinity;
  return seconds.map((at, i) => {
    if (at === undefined) return undefined;
    // Time can go back across segments (trksegs out of order): look again from the first event.
    if (at < lastAt) start = 0;
    lastAt = at;
    const before = i > 0 && segments[i - 1] === segments[i] ? seconds[i - 1] : undefined;
    const interval = before === undefined ? 0 : at - before;
    const half = Math.min(1, Math.max(G_WINDOW_SECONDS / 2, interval));
    let sum = 0;
    let count = 0;
    while (start < events.length && events[start]!.t < at - half - 1) start += 1;
    for (let k = start; k < events.length && events[k]!.t <= at + half; k += 1) {
      const event = events[k]!;
      if (event.segment !== segments[i] || event.t < at - half) continue;
      sum += event.g;
      count += 1;
    }
    return count === 0 ? undefined : Math.max(-G_LIMIT, Math.min(G_LIMIT, sum / count));
  });
}

/**
 * AV-1301 (TD-109). Lateral and longitudinal G in g, positive to the right and forwards.
 *
 * A channel the activity records (any point has it) is returned as recorded and flagged not derived.
 * Otherwise, for a motorsport activity, lateral G is speed times the rate of change of heading over g
 * (v·ω/g, a right turn a positive rate) and longitudinal G the rate of change of speed over g. Each rate
 * is taken between two consecutive samples and stamped at the middle of the interval, so an uneven
 * sampling divides by the time the change really took and a turn is placed where it happened. The heading
 * is the bearing from the nearest earlier point at least 0.5 m back, its change taken the short way round
 * (359 to 1 is +2). The speed is the recorded one where plausible, else the speed over that step. Rates are
 * then averaged over a centred second (see `smoothEvents`) and held to +-5 g. Nothing is derived across a
 * recording gap (a new segment) or between samples more than 2 s apart. Other sports derive none.
 */
export function deriveGForces(activity: Activity): GForces {
  const cached = gCache.get(activity);
  if (cached) return cached;

  const points = activity.points;
  const recordedLateral = points.some((point) => finiteNumber(point.lateralG));
  const recordedLongitudinal = points.some((point) => finiteNumber(point.longitudinalG));
  const result: GForces = {
    lateral: points.map((point) => (finiteNumber(point.lateralG) ? point.lateralG : undefined)),
    longitudinal: points.map((point) => (finiteNumber(point.longitudinalG) ? point.longitudinalG : undefined)),
    derived: { lateral: !recordedLateral, longitudinal: !recordedLongitudinal },
  };

  // Derived only for motorsport: a ride's or a run's G is not asked for, and a sport set by hand turns it on.
  if ((!recordedLateral || !recordedLongitudinal) && activity.metadata.sport === 'motorsport') {
    const ceiling = speedLimitMps(activity.metadata.sport);
    const seconds = points.map((point) =>
      point.time instanceof Date && !Number.isNaN(point.time.getTime()) ? point.time.getTime() / 1000 : undefined,
    );
    const segments = points.map((point) => point.segmentIndex ?? 0);
    const coordinates = points.map((point) => toValidCoordinate(point.lat, point.lon));
    const neighbours = (i: number, j: number) => {
      const a = seconds[j];
      const b = seconds[i];
      return a !== undefined && b !== undefined && segments[i] === segments[j] && b > a && b - a <= G_MAX_GAP_SECONDS;
    };

    // A row at the very position of the one before is a fix repeated (a 1 Hz position across faster rows): the
    // travel it stands for is dated by the first row of its fix, not by the row.
    const repeated = points.map((_, i) => {
      const here = coordinates[i];
      const before = i > 0 ? coordinates[i - 1] : undefined;
      return !!here && !!before && here.lat === before.lat && here.lon === before.lon && segments[i] === segments[i - 1] && neighbours(i, i - 1);
    });
    const fixAt: (number | undefined)[] = [];
    seconds.forEach((time, i) => fixAt.push(repeated[i] ? fixAt[i - 1] : time));

    const speed: (number | undefined)[] = points.map((point) =>
      isPlausibleSpeed(point.speedMetersPerSecond, ceiling) ? point.speedMetersPerSecond : undefined,
    );
    const heading: (number | undefined)[] = new Array(points.length).fill(undefined);
    const headingAt: (number | undefined)[] = new Array(points.length).fill(undefined);
    for (let i = 1; i < points.length; i += 1) {
      const to = coordinates[i];
      if (!to) continue;
      for (let j = i - 1; j >= 0 && i - j <= MAX_HEADING_LOOKBACK && neighbours(i, j); j -= 1) {
        const from = coordinates[j];
        if (!from) continue;
        const meters = haversineMeters(from.lat, from.lon, to.lat, to.lon);
        if (meters < MIN_HEADING_STEP_METERS) continue;
        heading[i] = bearing(from, to);
        headingAt[i] = (fixAt[i]! + fixAt[j]!) / 2;
        if (speed[i] === undefined) {
          const step = meters / (fixAt[i]! - fixAt[j]!);
          if (isPlausibleSpeed(step, ceiling)) speed[i] = step;
        }
        break;
      }
    }

    const lateral: GEvent[] = [];
    const longitudinal: GEvent[] = [];
    let lastSpeed: number | undefined;
    let lastHeading: number | undefined;
    for (let i = 0; i < points.length; i += 1) {
      const v = speed[i];
      // A repeated fix's step speed says nothing new (it would dilute the averages with zeros).
      const stale = repeated[i] && !isPlausibleSpeed(points[i]!.speedMetersPerSecond, ceiling);
      if (!stale && v !== undefined && lastSpeed !== undefined && neighbours(i, lastSpeed)) {
        const dt = seconds[i]! - seconds[lastSpeed]!;
        longitudinal.push({
          t: (seconds[i]! + seconds[lastSpeed]!) / 2,
          segment: segments[i]!,
          g: (v - speed[lastSpeed]!) / dt / STANDARD_GRAVITY,
        });
      }
      if (!stale && v !== undefined) lastSpeed = i;

      const h = heading[i];
      // A row at the very position of the one before is a fix repeated (a 1 Hz position across faster rows), not a new reading of the heading.
      if (h !== undefined && repeated[i]) continue;
      if (h !== undefined && lastHeading !== undefined && segments[i] === segments[lastHeading]) {
        const span = headingAt[i]! - headingAt[lastHeading]!;
        const vBefore = speed[lastHeading];
        // Under 1 m/s a bearing is position noise, and v·ω would turn it into a corner.
        if (span > 0 && span <= G_MAX_GAP_SECONDS && v !== undefined && vBefore !== undefined && v + vBefore >= 2 * MIN_LATERAL_SPEED) {
          const rate = (angleDifference(h, heading[lastHeading]!) * Math.PI) / 180 / span;
          lateral.push({
            t: (headingAt[i]! + headingAt[lastHeading]!) / 2,
            segment: segments[i]!,
            g: (((v + vBefore) / 2) * rate) / STANDARD_GRAVITY,
          });
        }
      }
      if (h !== undefined) lastHeading = i;
    }

    if (!recordedLateral) result.lateral = smoothEvents(lateral, seconds, segments);
    if (!recordedLongitudinal) result.longitudinal = smoothEvents(longitudinal, seconds, segments);
  }

  gCache.set(activity, result);
  return result;
}

const NO_DISTANCE = 'This activity has no distance or GPS data.';
const NO_TIME = 'This activity has no usable timestamps.';

/**
 * AV-501 / AV-504. Which x-axis modes this activity can be plotted against,
 * with a reason for each one that it cannot.
 */
export function getXAxisAvailability(activity: Activity): XAxisAvailability[] {
  const hasDistance = computeDistance(activity.points).origin !== 'none';
  const time = computeTimeBounds(activity.points);
  // A single timestamp, or many identical ones, gives a zero-width axis.
  const hasTime = time.durationSeconds !== undefined && time.durationSeconds > 0;

  return [
    { mode: 'distance', available: hasDistance, ...(hasDistance ? {} : { reason: NO_DISTANCE }) },
    { mode: 'time', available: hasTime, ...(hasTime ? {} : { reason: NO_TIME }) },
  ];
}

/**
 * Picks the axis to plot: the caller's preference when it is available,
 * otherwise distance, then time, then the point-index fallback (AV-504).
 */
export function resolveXAxis(activity: Activity, preference?: ChartXAxisMode): ResolvedXAxis {
  const availability = getXAxisAvailability(activity);
  const entryFor = (mode: ChartXAxisMode) => availability.find((entry) => entry.mode === mode);

  if (preference && entryFor(preference)?.available) {
    return { axis: preference, requested: preference };
  }

  const fallbackReason = preference ? entryFor(preference)?.reason : undefined;
  const requested = preference ? { requested: preference } : {};

  for (const mode of ['distance', 'time'] as const) {
    if (entryFor(mode)?.available) {
      return {
        axis: mode,
        ...requested,
        ...(fallbackReason ? { fallbackReason } : {}),
      };
    }
  }

  return {
    axis: 'index',
    ...requested,
    fallbackReason: fallbackReason ?? `${NO_DISTANCE} ${NO_TIME}`,
  };
}

/** x values for each point on the given axis; undefined where unplottable. */
export function pointXValues(activity: Activity, axis: SeriesXAxis): (number | undefined)[] {
  if (axis === 'distance') return computeDistance(activity.points).cumulativeMeters;

  if (axis === 'time') {
    const start = computeTimeBounds(activity.points).startTime?.getTime();
    return activity.points.map((point) => {
      if (start === undefined) return undefined;
      const time = point.time;
      if (!(time instanceof Date) || Number.isNaN(time.getTime())) return undefined;
      // Seconds since the activity start, so the axis reads as elapsed time.
      return (time.getTime() - start) / 1000;
    });
  }

  return activity.points.map((point) => point.index);
}

/**
 * AV-501 / AV-704. Builds a chart series from any point field against the
 * requested axis. Points missing either the measurement or an x value are
 * skipped rather than breaking the series.
 */
export function buildSeries(
  activity: Activity,
  key: ChartSeriesKey,
  axisOrResolved: SeriesXAxis | ResolvedXAxis = 'distance',
): ChartSeries {
  const definition = DEFINITIONS[key];
  const resolved = toResolved(axisOrResolved);
  // AV-1301. A G the activity did not record is derived, and says so wherever it is shown.
  const derivedG =
    (key === 'lateralG' || key === 'longitudinalG') && deriveGForces(activity).derived[key === 'lateralG' ? 'lateral' : 'longitudinal'];
  const derived = definition.derived?.(activity);
  const values = activity.points.map((point, index) =>
    derived ? derived[index] : definition.read?.(point),
  );

  return assembleSeries(
    {
      key: definition.key,
      label: derivedG ? `${definition.label} (derived)` : definition.label,
      unit: definition.unit,
      ...(definition.invertY ? { invertY: true } : {}),
    },
    values,
    activity,
    resolved,
  );
}

/**
 * AV-905. The same series, built from a sensor stream instead of a point field.
 *
 * It shares every step below with `buildSeries` deliberately: a stream is
 * already aligned to `activity.points`, so once its values are in hand there is
 * nothing about it left for the chart, the focus range, the downsampler or the
 * map synchronization to treat differently.
 */
export function buildSensorSeries(
  activity: Activity,
  stream: ActivitySensorStream,
  axisOrResolved: SeriesXAxis | ResolvedXAxis = 'distance',
): ChartSeries {
  return assembleSeries(
    {
      key: `sensor:${stream.key}` as SensorSeriesKey,
      label: stream.label,
      unit: stream.unit ?? '',
    },
    stream.valuesByPoint ?? [],
    activity,
    toResolved(axisOrResolved),
  );
}

function toResolved(axisOrResolved: SeriesXAxis | ResolvedXAxis): ResolvedXAxis {
  return typeof axisOrResolved === 'string' ? { axis: axisOrResolved } : axisOrResolved;
}

/** Pairs values with their x positions and measures the result. */
function assembleSeries(
  identity: { key: SeriesKey; label: string; unit: string; invertY?: true },
  values: (number | undefined)[],
  activity: Activity,
  resolved: ResolvedXAxis,
): ChartSeries {
  const xs = pointXValues(activity, resolved.axis);

  const samples: SeriesSample[] = [];
  let yMin = Infinity;
  let yMax = -Infinity;
  let xMin = Infinity;
  let xMax = -Infinity;

  let segment: number | undefined;
  for (let i = 0; i < activity.points.length; i += 1) {
    const y = values[i];
    const x = xs[i];
    if (!Number.isFinite(y) || x === undefined) continue;

    const value = y as number;
    const pointSegment = activity.points[i]!.segmentIndex ?? 0;
    const breakBefore = segment !== undefined && pointSegment !== segment;
    segment = pointSegment;
    samples.push({ x, y: value, pointIndex: activity.points[i]!.index, ...(breakBefore ? { breakBefore: true as const } : {}) });
    if (value < yMin) yMin = value;
    if (value > yMax) yMax = value;
    if (x < xMin) xMin = x;
    if (x > xMax) xMax = x;
  }

  const base = {
    ...identity,
    xAxis: resolved.axis,
    ...(resolved.requested ? { requestedXAxis: resolved.requested } : {}),
    ...(resolved.fallbackReason ? { xAxisFallbackReason: resolved.fallbackReason } : {}),
  };

  if (samples.length === 0) {
    return { ...base, samples: [], yMin: 0, yMax: 0, xMin: 0, xMax: 0, isEmpty: true };
  }

  return { ...base, samples, yMin, yMax, xMin, xMax, isEmpty: false };
}

/**
 * Downsamples for rendering only (plan §14). Keeps the first and last sample
 * and preserves each bucket's extreme so peaks and valleys survive; the full
 * series remains the source of truth for stats.
 */
export function downsampleSeries(series: ChartSeries, maxSamples: number): ChartSeries {
  if (series.samples.length <= maxSamples || maxSamples < 3) return series;

  // Each recorded segment is thinned on its own, so a bucket never spans a
  // break and every segment keeps its first sample, the one that starts it.
  const runs = seriesRuns(series.samples);
  const mid = (series.yMin + series.yMax) / 2;
  const output = runs.flatMap((run) =>
    downsampleRun(run, Math.max(3, Math.round((maxSamples * run.length) / series.samples.length)), mid),
  );
  return { ...series, samples: output };
}

/** The samples split where the recording was stopped: one array per recorded segment. */
export function seriesRuns(samples: SeriesSample[]): SeriesSample[][] {
  const runs: SeriesSample[][] = [];
  for (const sample of samples) {
    if (runs.length === 0 || sample.breakBefore) runs.push([]);
    runs[runs.length - 1]!.push(sample);
  }
  return runs;
}

function downsampleRun(samples: SeriesSample[], maxSamples: number, mid: number): SeriesSample[] {
  if (samples.length <= maxSamples) return samples;

  const bucketSize = samples.length / maxSamples;
  const output: SeriesSample[] = [samples[0]!];

  for (let bucket = 0; bucket < maxSamples; bucket += 1) {
    const start = Math.floor(bucket * bucketSize);
    const end = Math.min(samples.length, Math.floor((bucket + 1) * bucketSize));
    let extreme: SeriesSample | undefined;
    let bestDeviation = -Infinity;

    for (let i = start; i < end; i += 1) {
      const sample = samples[i]!;
      const deviation = Math.abs(sample.y - mid);
      if (deviation > bestDeviation) {
        bestDeviation = deviation;
        extreme = sample;
      }
    }
    if (extreme && extreme !== output[output.length - 1]) output.push(extreme);
  }

  const last = samples[samples.length - 1]!;
  if (output[output.length - 1] !== last) output.push(last);

  return output;
}

/**
 * AV-511. Narrows a series to a focused point range, keeping the x values it
 * already has.
 *
 * The series is built against the *full* activity and then filtered, rather
 * than rebuilt from the slice. Two reasons: the axis keeps absolute values, so
 * a focused section reads "2.0 km – 4.0 km" instead of restarting at zero and
 * losing where the reader is; and a derived series like pace keeps the window
 * that ran into the selection, instead of starting cold at its first sample.
 */
export function restrictSeries(series: ChartSeries, range: ActivityPointRange): ChartSeries {
  const samples = series.samples.filter(
    (sample) => sample.pointIndex >= range.startIndex && sample.pointIndex <= range.endIndex,
  );

  if (samples.length === 0) {
    return { ...series, samples: [], yMin: 0, yMax: 0, xMin: 0, xMax: 0, isEmpty: true };
  }

  let yMin = Infinity;
  let yMax = -Infinity;
  let xMin = Infinity;
  let xMax = -Infinity;
  for (const sample of samples) {
    if (sample.y < yMin) yMin = sample.y;
    if (sample.y > yMax) yMax = sample.y;
    if (sample.x < xMin) xMin = sample.x;
    if (sample.x > xMax) xMax = sample.x;
  }

  return { ...series, samples, yMin, yMax, xMin, xMax, isEmpty: false };
}

/** Nearest sample to an x value — drives chart hover (AV-602). */
export function findNearestSample(series: ChartSeries, x: number): SeriesSample | undefined {
  if (series.samples.length === 0) return undefined;
  let best = series.samples[0]!;
  let bestDelta = Math.abs(best.x - x);
  for (const sample of series.samples) {
    const delta = Math.abs(sample.x - x);
    if (delta < bestDelta) {
      bestDelta = delta;
      best = sample;
    }
  }
  return best;
}
