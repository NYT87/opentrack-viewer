import { haversineMeters } from '../stats';
import { joined, type TimingSample } from './crossings';

/**
 * AV-1303 (TD-111). One lap as two parallel lists: the seconds since the lap began and the metres
 * driven since then. Both start at 0 and never go down.
 */
export interface LapTrace {
  seconds: number[];
  meters: number[];
}

/** Where on the route a moment falls, by linear interpolation between the points either side. */
function positionAt(samples: TimingSample[], time: number): { lat: number; lon: number } | undefined {
  let low = 0;
  let high = samples.length - 1;
  if (high < 0 || time < samples[0]!.time || time > samples[high]!.time) return undefined;
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if (samples[mid]!.time <= time) low = mid;
    else high = mid - 1;
  }
  const p = samples[low]!;
  if (p.time === time) return p;
  const q = samples[low + 1];
  if (!q || !joined(p, q)) return undefined;
  const f = (time - p.time) / (q.time - p.time);
  return { lat: p.lat + (q.lat - p.lat) * f, lon: p.lon + (q.lon - p.lon) * f };
}

/**
 * The trace of the route between two moments (a lap's start and end crossings, or a file lap's
 * bounds). Undefined when either edge falls where nothing was recorded, or a gap lies inside: a lap
 * with a hole in it has no honest distance-time.
 */
export function lapTrace(samples: TimingSample[], startMs: number, endMs: number): LapTrace | undefined {
  // A lap that begins before the first fix or ends after the last (a file's own bounds) is traced over
  // what was recorded.
  if (samples.length === 0) return undefined;
  startMs = Math.max(startMs, samples[0]!.time);
  endMs = Math.min(endMs, samples.at(-1)!.time);
  const first = positionAt(samples, startMs);
  const last = positionAt(samples, endMs);
  if (!first || !last || !(endMs > startMs)) return undefined;
  const seconds = [0];
  const meters = [0];
  let at: { lat: number; lon: number } = first;
  let previous: TimingSample | undefined;
  const push = (point: { lat: number; lon: number }, time: number) => {
    meters.push(meters[meters.length - 1]! + haversineMeters(at.lat, at.lon, point.lat, point.lon));
    seconds.push((time - startMs) / 1000);
    at = point;
  };
  for (const sample of samples) {
    if (sample.time <= startMs) {
      previous = sample;
      continue;
    }
    if (sample.time >= endMs) break;
    if (!previous || !joined(previous, sample)) return undefined;
    push(sample, sample.time);
    previous = sample;
  }
  const next = samples.find((sample) => sample.time >= endMs);
  if (previous && next && !joined(previous, next)) return undefined;
  push(last, endMs);
  return { seconds, meters };
}

/** `ys` at `x` on a rising `xs`, by linear interpolation, held at the ends. */
export function interpolate(xs: number[], ys: number[], x: number): number {
  const last = xs.length - 1;
  if (x <= xs[0]!) return ys[0]!;
  if (x >= xs[last]!) return ys[last]!;
  let low = 0;
  let high = last;
  while (high - low > 1) {
    const mid = (low + high) >> 1;
    if (xs[mid]! <= x) low = mid;
    else high = mid;
  }
  const span = xs[high]! - xs[low]!;
  return span > 0 ? ys[low]! + ((ys[high]! - ys[low]!) * (x - xs[low]!)) / span : ys[low]!;
}

export interface PredictiveDelta {
  /** Metres since the lap began. */
  meters: number;
  /** Seconds this lap is behind (positive) or ahead of (negative) the best lap at that distance. */
  gapSeconds: number;
  /** The best lap's time plus the gap: where this lap is heading if the gap holds. */
  predictedSeconds: number;
}

/**
 * AV-1303 (TD-111). At `elapsedSeconds` into a lap: how far along it is, how far behind or ahead of
 * the best lap at that same distance (the best lap's distance-time interpolated linearly; held at
 * its end if this lap has gone further), and the lap time that gap predicts. At the lap's start the
 * gap is 0 and the prediction is the best lap; at its end the gap is the lap time less the best's
 * (a longer line than the best's is held at the best's finish). An elapsed time outside the lap is
 * held at its edge. Pure: #31's overlay components call it too.
 */
export function predictiveDelta(lap: LapTrace, elapsedSeconds: number, best: LapTrace): PredictiveDelta | undefined {
  const bestSeconds = best.seconds.at(-1);
  if (!Number.isFinite(elapsedSeconds) || lap.seconds.length < 2 || best.seconds.length < 2 || bestSeconds === undefined) {
    return undefined;
  }
  const lapSeconds = lap.seconds.at(-1)!;
  const elapsed = Math.min(Math.max(elapsedSeconds, 0), lapSeconds);
  // At the finish the gap is the whole difference of the two lap times, whatever either measured in metres.
  if (elapsed === lapSeconds) {
    return { meters: lap.meters.at(-1)!, gapSeconds: lapSeconds - bestSeconds, predictedSeconds: lapSeconds };
  }
  const meters = interpolate(lap.seconds, lap.meters, elapsed);
  const gapSeconds = elapsed - interpolate(best.meters, best.seconds, meters);
  return { meters, gapSeconds, predictedSeconds: bestSeconds + gapSeconds };
}
