import { nearestRow, type ComparisonRow } from './compare';

/**
 * AV-1402 (TD-120). Corners found along a lap and what happened in each, pure: the aligned rows (`alignLaps`) in,
 * figures out. A corner is a dip of the reference lap's speed by distance; the figures are read off either lap at
 * the corner's stretch of distance, so two laps are compared at the same place.
 */

/** The speed is a moving mean over this many metres (half either side) before the minima are looked for. */
export const CORNER_SMOOTH_METERS = 20;
/** A minimum is a corner if the speed is this far (metres per second, 10 km/h) below the lower of the highest speeds either side of it. */
export const CORNER_MIN_DROP_MPS = 10 / 3.6;
/** Corners closer than this (metres between apexes) are one, the slower. */
export const CORNER_MIN_GAP_METERS = 60;
/** A speed within this (metres per second) of the highest between two corners counts as the highest: where a corner starts and ends. */
export const CORNER_PEAK_TOLERANCE_MPS = 0.5;
/** A braking run shorter than this (metres) is a dab or a lift, not the braking for the corner. */
export const BRAKE_MIN_RUN_METERS = 10;
/** The brake is on at this pressure (bar) or this reading of the switch (percent, which is 0 or 100). */
export const BRAKE_ON_BAR = 2;
export const BRAKE_ON_PERCENT = 10;
/** Without a brake channel, braking is a longitudinal G below minus this. */
export const BRAKE_G = 0.2;
/** The exit speed is read this far after the apex, or at the next corner's start if that is sooner. */
export const CORNER_EXIT_METERS = 100;

export interface Corner {
  /** 1, 2, … along the lap. */
  number: number;
  apexMeters: number;
  /** The speed maximum before the apex (the lap's start for the first corner when the speed only falls). */
  startMeters: number;
  /** The speed maximum after the apex (the lap's end when the speed only rises). */
  endMeters: number;
  exitMeters: number;
  /** Where the search for the braking point begins: the previous corner's apex, or the lap's start. */
  brakeFromMeters: number;
}

export interface CornerFigures {
  /** Metres per second: at the braking point, else at the speed maximum before the corner. */
  entrySpeed?: number;
  /** Metres along the lap where braking starts; undefined with no braking or no channel to tell by. */
  brakingMeters?: number;
  /** Which channel the braking point came from; two laps' points are only comparable from the same one. */
  brakingBy?: 'brake' | 'g';
  minSpeed?: number;
  exitSpeed?: number;
}

type Side = 'reference' | 'compared';

/** Whether the side has any speed along the lap. */
export const hasSpeed = (rows: ComparisonRow[], side: Side = 'reference'): boolean => rows.some((row) => row[side].speed !== undefined);

/** The speed by distance, smoothed; rows without a speed are left out. */
function smoothed(rows: ComparisonRow[], side: Side): { m: number[]; s: number[] } {
  const known = rows.filter((row) => row[side].speed !== undefined);
  const m = known.map((row) => row.meters);
  const v = known.map((row) => row[side].speed!);
  const half = CORNER_SMOOTH_METERS / 2;
  const sum = [0];
  for (const x of v) sum.push(sum.at(-1)! + x);
  let lo = 0;
  let hi = 0;
  const s = m.map((at) => {
    while (m[lo]! < at - half) lo += 1;
    while (hi < m.length && m[hi]! <= at + half) hi += 1;
    return (sum[hi]! - sum[lo]!) / (hi - lo);
  });
  return { m, s };
}

/**
 * The corners of the reference lap, numbered along it: local minima of its smoothed speed that stand
 * `CORNER_MIN_DROP_MPS` clear of the highest speed on each side (up to a deeper minimum or the lap's edge), the
 * close ones merged into the slower. None without a speed channel.
 */
export function findCorners(rows: ComparisonRow[]): Corner[] {
  const { m, s } = smoothed(rows, 'reference');
  const found: number[] = [];
  for (let i = 1; i < s.length - 1; i += 1) {
    if (!(s[i]! < s[i - 1]! && s[i]! <= s[i + 1]!)) continue;
    let left = -Infinity;
    for (let j = i - 1; j >= 0 && s[j]! >= s[i]!; j -= 1) left = Math.max(left, s[j]!);
    let right = -Infinity;
    for (let j = i + 1; j < s.length && s[j]! >= s[i]!; j += 1) right = Math.max(right, s[j]!);
    if (Math.min(left, right) - s[i]! >= CORNER_MIN_DROP_MPS - 1e-9) found.push(i);
  }
  const apexes: number[] = [];
  for (const i of found) {
    const last = apexes.at(-1);
    if (last === undefined || m[i]! - m[last]! >= CORNER_MIN_GAP_METERS) apexes.push(i);
    else if (s[i]! < s[last]!) apexes[apexes.length - 1] = i;
  }
  // The corner's edge on one side of the apex: the row nearest it whose speed is within `CORNER_PEAK_TOLERANCE_MPS` of the
  // highest in [from, to] (so a level straight's noise does not put the edge at its far end).
  const edge = (from: number, to: number, apex: number, before: boolean) => {
    let top = -Infinity;
    for (let j = from; j <= to; j += 1) top = Math.max(top, s[j]!);
    let j = apex;
    while (j !== (before ? from : to) && s[j]! < top - CORNER_PEAK_TOLERANCE_MPS) j += before ? -1 : 1;
    return m[j]!;
  };
  const lapEnd = m.at(-1) ?? 0;
  const starts = apexes.map((apex, k) => edge(apexes[k - 1] ?? 0, apex, apex, true));
  return apexes.map((apex, k) => ({
    number: k + 1,
    apexMeters: m[apex]!,
    startMeters: starts[k]!,
    endMeters: edge(apex, apexes[k + 1] ?? s.length - 1, apex, false),
    brakeFromMeters: m[apexes[k - 1] ?? 0]!,
    exitMeters: Math.min(m[apex]! + CORNER_EXIT_METERS, starts[k + 1] ?? lapEnd),
  }));
}

const between = (rows: ComparisonRow[], from: number, to: number) => rows.filter((row) => row.meters >= from && row.meters <= to);

/**
 * Where braking starts before the apex: in the stretch from `brakeFromMeters` (so a lap that brakes earlier than the
 * reference is not cut off at the reference's braking point) to the apex, the start of the run with the
 * brake on (the channel, in `unit`; the latest run of at least `BRAKE_MIN_RUN_METERS`, so a dab does not count and a
 * lighter earlier brake on the straight does not beat the zone; a run already on at the start of a search that follows
 * another corner is that corner's, and is skipped) and, where the stretch has no brake reading, with the longitudinal G below `-BRAKE_G`. Says which it used.
 * Undefined when the lap did not brake there or has neither channel.
 */
function brakingPoint(stretch: ComparisonRow[], side: Side, unit: 'bar' | '%', afterCorner: boolean): { meters: number; by: 'brake' | 'g' } | undefined {
  const threshold = unit === 'bar' ? BRAKE_ON_BAR : BRAKE_ON_PERCENT;
  const hasBrake = stretch.some((row) => row[side].brake !== undefined);
  const on = hasBrake
    ? (row: ComparisonRow) => (row[side].brake ?? -Infinity) >= threshold
    : stretch.some((row) => row[side].longitudinalG !== undefined)
      ? (row: ComparisonRow) => (row[side].longitudinalG ?? Infinity) < -BRAKE_G
      : undefined;
  if (!on) return undefined;
  let found: number | undefined;
  for (let k = afterCorner && on(stretch[0]!) ? stretch.findIndex((row) => !on(row)) : 0; k >= 0 && k < stretch.length; k += 1) {
    if (!on(stretch[k]!)) continue;
    let end = k;
    while (end + 1 < stretch.length && on(stretch[end + 1]!)) end += 1;
    if (stretch[end]!.meters - stretch[k]!.meters >= BRAKE_MIN_RUN_METERS) found = stretch[k]!.meters;
    k = end;
  }
  return found === undefined ? undefined : { meters: found, by: hasBrake ? 'brake' : 'g' };
}

/** A corner as one lap drove it: entry, braking point, minimum and exit; see `CornerFigures`. */
export function cornerFigures(rows: ComparisonRow[], corner: Corner, side: Side, brakeUnit: 'bar' | '%'): CornerFigures {
  const before = between(rows, corner.startMeters, corner.apexMeters);
  const braking = brakingPoint(between(rows, corner.brakeFromMeters, corner.apexMeters), side, brakeUnit, corner.brakeFromMeters > 0);
  const speeds = (list: ComparisonRow[]) => list.flatMap((row) => (row[side].speed === undefined ? [] : [row[side].speed!]));
  const brakingMeters = braking?.meters;
  const at = (meters: number) => nearestRow(rows, meters)?.[side].speed;
  const max = (list: number[]) => (list.length ? list.reduce((a, b) => Math.max(a, b)) : undefined);
  const min = (list: number[]) => (list.length ? list.reduce((a, b) => Math.min(a, b)) : undefined);
  return {
    entrySpeed: brakingMeters === undefined ? max(speeds(before)) : at(brakingMeters),
    ...(braking ? { brakingMeters: braking.meters, brakingBy: braking.by } : {}),
    minSpeed: min(speeds(between(rows, corner.startMeters, corner.endMeters))),
    exitSpeed: at(corner.exitMeters),
  };
}
