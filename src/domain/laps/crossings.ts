import { hasValidLocation, type ActivityPoint } from '../activity';
import { projectorFor, type Gate } from './gates';

/** A located, timed point of the route, in time order. */
export interface TimingSample {
  lat: number;
  lon: number;
  /** Milliseconds since the epoch. */
  time: number;
  segment: number;
}

/** Nothing is timed across a gap longer than this between two points (AV-1303). */
export const MAX_GAP_MS = 5000;
/** Start/finish crossings closer than this to the last counted one are GPS jitter, not a lap. */
export const MIN_LAP_MS = 10_000;

/**
 * The points timing reads: those with a position and a time, in strictly increasing time (a repeated
 * or backward time is skipped, so every pair has a real interval). Not changed by anything the
 * overlay's privacy trim (TD-091) does: that cuts what is drawn, never what is timed.
 */
export function timingSamples(points: ActivityPoint[]): TimingSample[] {
  const samples: TimingSample[] = [];
  for (const point of points) {
    if (!hasValidLocation(point) || !(point.time instanceof Date)) continue;
    const time = point.time.getTime();
    if (!Number.isFinite(time) || time <= (samples.at(-1)?.time ?? -Infinity)) continue;
    samples.push({ lat: point.lat, lon: point.lon, time, segment: point.segmentIndex ?? 0 });
  }
  return samples;
}

/** Whether the route is continuous from one sample to the next. */
export function joined(p: TimingSample, q: TimingSample): boolean {
  return p.segment === q.segment && q.time - p.time <= MAX_GAP_MS;
}

export interface Crossing {
  /** Milliseconds, rounded, so differences between crossings add up exactly. */
  time: number;
  /** Position in the samples of the point before the crossing. */
  sampleIndex: number;
  /** 1 when the route passes from the right of the line (a to b) to its left, -1 the other way. */
  direction: 1 | -1;
}

/**
 * Every place the route crosses the line, in time order, before any direction or jitter rule. The
 * crossing is found in a flat projection around the line's middle, and its time is the two points'
 * times interpolated by how far along the pair it falls. A pair that is not joined (another
 * segment, or a gap over 5 s) is never crossed. A route that stops short of the line's ends, or
 * passes beside it, crosses nothing.
 */
export function rawCrossings(samples: TimingSample[], gate: Gate): Crossing[] {
  const project = projectorFor(gate);
  const a = project(gate.a);
  const b = project(gate.b);
  const sx = b.x - a.x;
  const sy = b.y - a.y;
  const length2 = sx * sx + sy * sy;
  if (!(length2 > 0)) return [];
  const side = (p: { x: number; y: number }) => sx * (p.y - a.y) - sy * (p.x - a.x);

  const found: Crossing[] = [];
  let previous = project(samples[0] ?? gate.a);
  let previousSide = side(previous);
  // The side the route was last clearly on: a point exactly on the line takes no side, so a touch that
  // goes back is not a crossing, and a pass through it is one, placed at that point.
  let lastSign = Math.sign(previousSide);
  for (let i = 1; i < samples.length; i += 1) {
    const current = project(samples[i]!);
    const currentSide = side(current);
    const sign = Math.sign(currentSide);
    // A pair that jumps over the far side of the world (the flat projection wraps there) is no crossing.
    const near = Math.abs(current.x - previous.x) < 1_000_000;
    if (!joined(samples[i - 1]!, samples[i]!) || !near) {
      lastSign = sign;
    } else if (sign !== 0 && lastSign !== 0 && sign !== lastSign) {
      const fraction = previousSide / (previousSide - currentSide);
      const x = previous.x + (current.x - previous.x) * fraction;
      const y = previous.y + (current.y - previous.y) * fraction;
      const along = ((x - a.x) * sx + (y - a.y) * sy) / length2;
      if (along >= 0 && along <= 1) {
        const t0 = samples[i - 1]!.time;
        found.push({
          time: Math.round(t0 + (samples[i]!.time - t0) * fraction),
          sampleIndex: i - 1,
          direction: sign > 0 ? 1 : -1,
        });
      }
    }
    if (sign !== 0) lastSign = sign;
    previous = current;
    previousSide = currentSide;
  }
  return found;
}

/**
 * The crossings that count: only in the direction of the line's first crossing (a route going back
 * over it does not count), and, with `minGapMs`, none closer than that to the last one counted.
 */
export function countedCrossings(samples: TimingSample[], gate: Gate, minGapMs = 0): Crossing[] {
  const counted: Crossing[] = [];
  let direction: 1 | -1 | undefined;
  for (const crossing of rawCrossings(samples, gate)) {
    direction ??= crossing.direction;
    if (crossing.direction !== direction) continue;
    if (counted.length > 0 && crossing.time - counted[counted.length - 1]!.time < minGapMs) continue;
    counted.push(crossing);
  }
  return counted;
}
