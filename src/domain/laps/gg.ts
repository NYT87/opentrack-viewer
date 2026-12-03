import type { ComparisonRow } from './compare';

/**
 * AV-1402 (TD-120). The G-G diagram's data, pure: a lap's lateral and longitudinal G by distance (the aligned rows),
 * the plot's range, the outline of the largest G in each direction, and the largest braking, acceleration and
 * cornering G.
 */
/** The outline has the largest G in each of this many equal directions round the circle. */
export const GG_ENVELOPE_BINS = 36;

export interface GgPoint {
  /** Positive to the right. */
  lateral: number;
  /** Positive forwards, braking negative. */
  longitudinal: number;
  meters: number;
  /** Metres per second, where the lap recorded it. */
  speed?: number;
}

/** The rows of one lap with both G readings. */
export function ggPoints(rows: ComparisonRow[], side: 'reference' | 'compared'): GgPoint[] {
  return rows.flatMap((row) => {
    const { lateralG, longitudinalG, speed } = row[side];
    return lateralG === undefined || longitudinalG === undefined ? [] : [{ lateral: lateralG, longitudinal: longitudinalG, meters: row.meters, ...(speed === undefined ? {} : { speed }) }];
  });
}

/** The plot's range in g: the next whole g above the largest combined G, and at least 1. */
export function ggRange(points: Pick<GgPoint, 'lateral' | 'longitudinal'>[]): number {
  let largest = 0;
  for (const point of points) largest = Math.max(largest, Math.hypot(point.lateral, point.longitudinal));
  return Math.max(1, Math.floor(largest) + 1);
}

/** The point of largest G in each direction that has any, in order round the circle from the right (counter-clockwise on the plot). */
export function ggEnvelope(points: GgPoint[], bins: number = GG_ENVELOPE_BINS): Pick<GgPoint, 'lateral' | 'longitudinal'>[] {
  const best: (GgPoint | undefined)[] = Array.from({ length: bins });
  for (const point of points) {
    const g = Math.hypot(point.lateral, point.longitudinal);
    if (!(g > 0)) continue;
    const turn = (Math.atan2(point.longitudinal, point.lateral) + 2 * Math.PI) % (2 * Math.PI);
    const bin = Math.min(bins - 1, Math.floor((turn / (2 * Math.PI)) * bins));
    const held = best[bin];
    if (!held || g > Math.hypot(held.lateral, held.longitudinal)) best[bin] = point;
  }
  return best.flatMap((point) => (point ? [{ lateral: point.lateral, longitudinal: point.longitudinal }] : []));
}

/** The largest braking (a positive figure), acceleration and cornering G of a lap; 0 where the lap never did that. */
export function ggSummary(points: GgPoint[]): { braking: number; acceleration: number; cornering: number } {
  let braking = 0;
  let acceleration = 0;
  let cornering = 0;
  for (const point of points) {
    braking = Math.max(braking, -point.longitudinal);
    acceleration = Math.max(acceleration, point.longitudinal);
    cornering = Math.max(cornering, Math.abs(point.lateral));
  }
  return { braking, acceleration, cornering };
}
