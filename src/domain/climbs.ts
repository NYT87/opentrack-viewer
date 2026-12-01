import type { ActivityPoint } from './activity';

/**
 * AV-1036 (TD-108). The climbs of an activity, found from its elevation along
 * its distance. A climb runs from a low point to the highest point reached
 * before the elevation falls `CLIMB_END_DROP_METERS` below that high (or the
 * recording segment ends). It is kept if it gains `CLIMB_MIN_GAIN_METERS` at an
 * average grade of at least `CLIMB_MIN_GRADE`. A dip smaller than the drop never
 * ends a climb, so two rises with such a dip between them are one climb.
 *
 * The start is then moved forward past any stretch at the beginning that rises
 * gentler than the minimum grade over `CLIMB_START_WINDOW_METERS`, so a long
 * false flat before the real climb is not counted into it.
 *
 * Nothing is smoothed. Like `elevationClimb`, a climb is not found across a
 * recording gap (a new `segmentIndex`) and points with no elevation, or no
 * distance, are skipped.
 */
export const CLIMB_MIN_GAIN_METERS = 25;
export const CLIMB_MIN_GRADE = 0.03;
export const CLIMB_END_DROP_METERS = 10;
/** A climb starts where the road first rises at `CLIMB_MIN_GRADE` over this distance, so a long gentle approach is not counted in. */
export const CLIMB_START_WINDOW_METERS = 100;

export interface Climb {
  /** Indices into the activity's points. */
  startIndex: number;
  topIndex: number;
  startDistance: number;
  topDistance: number;
  startElevation: number;
  topElevation: number;
  gainMeters: number;
  lengthMeters: number;
  /** Gain over length: 0.05 is 5 %. */
  averageGrade: number;
}

/** The climbs of `points`, in order; `distance` is the cumulative metres by point index (`computeDistance`). */
export function findClimbs(points: ActivityPoint[], distance: (number | undefined)[]): Climb[] {
  const climbs: Climb[] = [];
  let low: number | undefined;
  let high: number | undefined;
  let segment: number | undefined;
  // The usable points from the low on, in order: where the start may move forward to.
  let run: number[] = [];
  const elevationOf = (index: number) => points[index]!.elevationMeters as number;
  const distanceOf = (index: number) => distance[index] as number;
  /** The low moved forward past the stretch that rises gentler than the minimum grade, never past the top. */
  const startOf = (topIndex: number): number => {
    let s = 0;
    while (run[s] !== topIndex) {
      const from = run[s]!;
      let j = s + 1;
      while (run[j] !== topIndex && distanceOf(run[j]!) - distanceOf(from) < CLIMB_START_WINDOW_METERS) j++;
      const length = distanceOf(run[j]!) - distanceOf(from);
      if (length > 0 && (elevationOf(run[j]!) - elevationOf(from)) / length >= CLIMB_MIN_GRADE) break;
      s++;
    }
    return run[s]!;
  };
  const close = () => {
    if (low === undefined || high === undefined) return;
    low = startOf(high);
    const gainMeters = elevationOf(high) - elevationOf(low);
    const startDistance = distance[low] as number;
    const topDistance = distance[high] as number;
    const lengthMeters = topDistance - startDistance;
    if (gainMeters >= CLIMB_MIN_GAIN_METERS && lengthMeters > 0 && gainMeters / lengthMeters >= CLIMB_MIN_GRADE) {
      climbs.push({
        startIndex: low,
        topIndex: high,
        startDistance,
        topDistance,
        startElevation: elevationOf(low),
        topElevation: elevationOf(high),
        gainMeters,
        lengthMeters,
        averageGrade: gainMeters / lengthMeters,
      });
    }
  };

  points.forEach((point, index) => {
    const elevation = point.elevationMeters;
    const meters = distance[index];
    if (!Number.isFinite(elevation) || typeof meters !== 'number' || !Number.isFinite(meters)) return;
    const here = point.segmentIndex ?? 0;
    if (segment !== undefined && here !== segment) {
      close();
      low = undefined;
    }
    segment = here;
    if (low === undefined || high === undefined) {
      low = high = index;
      run = [index];
    } else if (elevation! > elevationOf(high)) {
      high = index;
      run.push(index);
    } else if (elevationOf(high) - elevation! >= CLIMB_END_DROP_METERS) {
      // Fallen far enough below the high: the climb is over, and the next may start from here.
      close();
      low = high = index;
      run = [index];
    } else if (elevation! <= elevationOf(low)) {
      // A new low before any real rise (or level with it): the climb starts here, later.
      low = high = index;
      run = [index];
    } else {
      run.push(index);
    }
  });
  close();
  return climbs;
}
