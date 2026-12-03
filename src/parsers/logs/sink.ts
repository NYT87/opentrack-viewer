import {
  computeStreams,
  MAX_PLAUSIBLE_MOTORSPORT_SPEED_MPS,
  type Activity,
  type ActivityLap,
  type ActivityPoint,
  type ActivitySourceFormat,
  type ActivitySport,
  type ActivityWarning,
} from '../../domain/activity';
import { ActivityError } from '../../domain/errors';
import { withDerivedStats } from '../../domain/stats';
import { MAX_ACTIVITY_POINTS } from '../limits';

/**
 * AV-1302 (TD-110). What the three log parsers hand to one sink: a sample in the stored units (TD-109),
 * its time absolute (`timeMs`, UTC) or relative (`seconds` from the log's start). Everything common to
 * the formats lives here: the plausibility limits, the counts of what was dropped, the cap on points,
 * the stream flags and the derived figures.
 */
export interface LogSample extends Partial<Omit<ActivityPoint, 'index' | 'time'>> {
  timeMs?: number;
  seconds?: number;
}

/** What a dropped value was, for the one warning. */
export type DropKind = 'position' | 'speed' | 'rpm' | 'throttle' | 'g' | 'gear' | 'unreadable';

const DROP_LABELS: Record<DropKind, string> = {
  position: 'positions out of range',
  speed: `speeds over ${MAX_PLAUSIBLE_MOTORSPORT_SPEED_MPS} m/s or below 0`,
  rpm: 'RPM below 0 or over 25,000',
  throttle: 'throttle outside 0 to 100%',
  g: 'G beyond ±10',
  gear: 'gears outside -1 to 12',
  unreadable: 'cells that are not numbers',
};

const finite = (value: number | undefined): value is number =>
  typeof value === 'number' && Number.isFinite(value);

export interface FinishOptions {
  format: ActivitySourceFormat;
  parserVersion: string;
  fileName?: string;
  fileSizeBytes?: number;
  sport?: ActivitySport;
  /** True when the log states no date or clock: its times are seconds from its start. */
  relativeTime: boolean;
  warnings?: ActivityWarning[];
  /** AV-1306 (TD-114). The laps a logger states (a lap timer's falls, the `.brd`'s lap numbers). */
  laps?: ActivityLap[];
}

export class LogSink {
  private points: ActivityPoint[] = [];
  private seen = 0;
  private stride = 1;
  private readonly drops: Partial<Record<DropKind, number>> = {};

  constructor(private readonly maxPoints = MAX_ACTIVITY_POINTS) {}

  drop(kind: DropKind): void {
    this.drops[kind] = (this.drops[kind] ?? 0) + 1;
  }

  get count(): number {
    return this.seen;
  }

  add(sample: LogSample): void {
    const { timeMs, seconds, ...values } = sample;
    const point: Record<string, unknown> = { ...values };
    // A position is one value: half of it is no place, and either half out of range drops both.
    if (point.lat !== undefined || point.lon !== undefined) {
      const lat = point.lat as number | undefined;
      const lon = point.lon as number | undefined;
      const inRange = finite(lat) && finite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
      if (!inRange) {
        if (finite(lat) || finite(lon)) this.drop('position');
        delete point.lat;
        delete point.lon;
      }
    }
    this.limit(point, 'speedMetersPerSecond', 'speed', 0, MAX_PLAUSIBLE_MOTORSPORT_SPEED_MPS);
    this.limit(point, 'engineRpm', 'rpm', 0, 25_000);
    this.limit(point, 'throttlePercent', 'throttle', 0, 100);
    this.limit(point, 'lateralG', 'g', -10, 10);
    this.limit(point, 'longitudinalG', 'g', -10, 10);
    this.limit(point, 'gear', 'gear', -1, 12);
    if (typeof point.gear === 'number') point.gear = Math.round(point.gear);

    const index = this.seen++;
    if (index % this.stride !== 0) return;
    const time = finite(timeMs) ? new Date(timeMs) : finite(seconds) ? new Date(Math.round(seconds * 1000)) : undefined;
    this.points.push({ ...point, ...(time ? { time } : {}), index: 0 } as ActivityPoint);
    if (this.points.length >= this.maxPoints) {
      // Over the cap: keep every other point and take every other one from now on.
      this.points = this.points.filter((_, kept) => kept % 2 === 0);
      this.stride *= 2;
    }
  }

  private limit(point: Record<string, unknown>, key: string, kind: DropKind, min: number, max: number): void {
    const value = point[key];
    if (value === undefined) return;
    if (!finite(value as number) || (value as number) < min || (value as number) > max) {
      delete point[key];
      this.drop(kind);
    }
  }

  /** AV-1306. Moves the points kept so far: a lap timer's first reading is known only when its first lap ends. */
  shift(seconds: number): void {
    this.points = this.points.map((point) => (point.time ? { ...point, time: new Date(point.time.getTime() + Math.round(seconds * 1000)) } : point));
  }

  finish(options: FinishOptions): Activity {
    if (this.points.length === 0) {
      throw new ActivityError('no_route_points', 'No usable rows were found in this log.');
    }
    const points = this.points.map((point, index) => ({ ...point, index }));
    const warnings: ActivityWarning[] = [...(options.warnings ?? [])];
    const dropped = (Object.keys(DROP_LABELS) as DropKind[]).flatMap((kind): [DropKind, number][] => (this.drops[kind] ? [[kind, this.drops[kind]!]] : []));
    if (dropped.length > 0) {
      warnings.push({
        code: 'log_values_dropped',
        message: `Values left out: ${dropped.map(([kind, count]) => `${count} ${DROP_LABELS[kind]}`).join(', ')}.`,
        severity: 'warning',
      });
    }
    if (this.stride > 1) {
      warnings.push({
        code: 'log_thinned',
        message: `This log has ${this.seen.toLocaleString('en-US')} rows, more than the ${this.maxPoints.toLocaleString('en-US')} points the viewer keeps, so one row in ${this.stride} is shown.`,
        severity: 'info',
      });
    }
    if (options.relativeTime) {
      warnings.push({
        code: 'log_time_relative',
        message: 'This log states no date, so its times count from its start.',
        severity: 'info',
      });
    }
    const activity: Activity = {
      id: globalThis.crypto?.randomUUID?.() ?? `activity-${Date.now()}`,
      source: {
        format: options.format,
        fileName: options.fileName,
        fileSizeBytes: options.fileSizeBytes,
        parserVersion: options.parserVersion,
      },
      metadata: { sport: options.sport ?? 'unknown' },
      points,
      ...(options.laps?.length ? { laps: options.laps } : {}),
      streams: computeStreams(points),
      warnings,
    };
    const withStats = withDerivedStats(activity);
    if (options.relativeTime) {
      if (withStats.derived) withStats.derived = { ...withStats.derived, startTime: undefined, endTime: undefined };
    } else {
      withStats.metadata.startTime = withStats.derived?.startTime;
      withStats.metadata.endTime = withStats.derived?.endTime;
    }
    return withStats;
  }
}

/** The lines of a text, each cut off at `maxLength` (a longer one is skipped): no line has to end for the loop to. */
export function* textLines(text: string, maxLength = 65_536): Generator<{ line: string; end: number } | null> {
  let start = 0;
  while (start < text.length) {
    let stop = text.indexOf('\n', start);
    if (stop === -1) stop = text.length;
    const length = stop - start;
    yield length > maxLength ? null : { line: text.slice(start, stop).replace(/\r$/, ''), end: stop };
    start = stop + 1;
  }
}

/** A throttled progress report: at most every `every` rows, as a fraction of the text read so far. */
export function progressEvery(every: number, onProgress: ((fraction: number) => void) | undefined, signal?: AbortSignal) {
  let rows = 0;
  return (offset: number, total: number) => {
    if (++rows % every !== 0) return;
    if (signal?.aborted) throw new ActivityError('extraction_cancelled', 'Reading the log was stopped.');
    onProgress?.(total === 0 ? 1 : Math.min(1, offset / total));
  };
}
