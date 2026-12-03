import type { Activity, ActivityLap } from '../activity';
import { MIN_LAP_MS, countedCrossings, joined, type Crossing, type TimingSample } from './crossings';
import type { Gate } from './gates';

/**
 * AV-1303 (TD-111). Lap and sector timing, pure: the route's samples and the reader's lines in, the
 * lap list out. Times are whole milliseconds (crossings are rounded when they are found), so a
 * lap's sectors add up to it exactly.
 */
export type TimingMode = 'circuit' | 'pointToPoint';

export interface TimingLines {
  mode: TimingMode;
  /** The start/finish line of a circuit, or the start line of a point to point run. */
  start?: Gate;
  /** Point to point only. */
  finish?: Gate;
  sectors: Gate[];
}

export type LapKind = 'lap' | 'run' | 'out' | 'in';

export interface TimedLap {
  /** 1-based among the timed laps (or runs); the out and in laps have none. */
  number?: number;
  kind: LapKind;
  startMs: number;
  endMs: number;
  /** Undefined for an out or in lap, and for a lap with a recording gap inside. */
  seconds?: number;
  /** One time per sector (the lines plus one); empty when a sector line was not crossed in order. */
  sectors: (number | undefined)[];
  /** Said beside an untimed lap. */
  note?: string;
  /** AV-1306. Timed and listed, but not a candidate for the best lap. */
  partial?: boolean;
}

export interface TimingResult {
  laps: TimedLap[];
  /** Position in `laps` of the quickest timed lap. */
  bestLap?: number;
  /** Seconds and the position in `laps` of the lap that set it, per sector. */
  bestSectors: ({ seconds: number; lap: number } | undefined)[];
  /** The sum of the best sectors; only when every sector has one. */
  theoreticalBest?: number;
  /** Half the log's median interval, in seconds, and that interval's rate. */
  precision?: { seconds: number; hz: number };
}

/** Half the median interval between points of the same segment: how closely a moment can be placed. */
export function timingPrecision(samples: TimingSample[]): TimingResult['precision'] {
  const gaps: number[] = [];
  for (let i = 1; i < samples.length; i += 1) {
    if (joined(samples[i - 1]!, samples[i]!)) gaps.push(samples[i]!.time - samples[i - 1]!.time);
  }
  if (gaps.length === 0) return undefined;
  gaps.sort((x, y) => x - y);
  const median = gaps.length % 2 ? gaps[(gaps.length - 1) / 2]! : (gaps[gaps.length / 2 - 1]! + gaps[gaps.length / 2]!) / 2;
  return { seconds: median / 2000, hz: 1000 / median };
}

/** Whether any pair of samples between the two moments is not joined (a recording gap). */
function hasGap(samples: TimingSample[], startMs: number, endMs: number): boolean {
  for (let i = 1; i < samples.length; i += 1) {
    const p = samples[i - 1]!;
    const q = samples[i]!;
    if (q.time <= startMs) continue;
    if (p.time >= endMs) break;
    if (!joined(p, q)) return true;
  }
  return false;
}

function summarize(laps: TimedLap[], sectorCount: number, samples: TimingSample[]): TimingResult {
  let bestLap: number | undefined;
  const bestSectors: TimingResult['bestSectors'] = Array.from({ length: sectorCount }, () => undefined);
  laps.forEach((lap, position) => {
    if (lap.seconds === undefined) return;
    if (!lap.partial && (bestLap === undefined || lap.seconds < laps[bestLap]!.seconds!)) bestLap = position;
    lap.sectors.forEach((seconds, k) => {
      if (seconds !== undefined && (bestSectors[k] === undefined || seconds < bestSectors[k]!.seconds)) {
        bestSectors[k] = { seconds, lap: position };
      }
    });
  });
  const complete = sectorCount > 1 && bestSectors.every((best) => best !== undefined);
  return {
    laps,
    bestLap,
    bestSectors: sectorCount > 1 ? bestSectors : [],
    // Whole milliseconds, so the sum is not a float's guess at one.
    theoreticalBest: complete ? Math.round(bestSectors.reduce((sum, best) => sum + best!.seconds * 1000, 0)) / 1000 : undefined,
    precision: timingPrecision(samples),
  };
}

/**
 * The sector times of a lap from its start to its end: each sector line's first counted crossing
 * after the one before it and before the lap ends. A line not crossed in order leaves the whole lap
 * with no sectors, but it keeps its lap time.
 */
function sectorTimes(crossingsPerSector: Crossing[][], startMs: number, endMs: number): (number | undefined)[] {
  const marks: number[] = [startMs];
  for (const crossings of crossingsPerSector) {
    const next = crossings.find((crossing) => crossing.time > marks[marks.length - 1]! && crossing.time < endMs);
    if (!next) return [];
    marks.push(next.time);
  }
  marks.push(endMs);
  return marks.slice(1).map((mark, k) => (mark - marks[k]!) / 1000);
}

function timedLap(samples: TimingSample[], kind: LapKind, startMs: number, endMs: number, sectorCrossings: Crossing[][], number: number): TimedLap {
  if (hasGap(samples, startMs, endMs)) {
    return { number, kind, startMs, endMs, sectors: [], note: 'Not timed: the recording has a gap in it.' };
  }
  return { number, kind, startMs, endMs, seconds: (endMs - startMs) / 1000, sectors: sectorTimes(sectorCrossings, startMs, endMs) };
}

/**
 * The laps of a route against the reader's lines. A circuit: a lap between each two counted
 * start/finish crossings (none within 10 s of the last, none the wrong way). Point to point: one run,
 * from the first start crossing to the first finish crossing after it. Before the first crossing is
 * an out lap and after the last an in lap, shown and never timed.
 */
export function timeLaps(samples: TimingSample[], lines: TimingLines): TimingResult {
  const { start, finish } = lines;
  const sectorCount = lines.sectors.length + 1;
  const empty = summarize([], sectorCount, samples);
  const firstMs = samples[0]?.time;
  const lastMs = samples.at(-1)?.time;
  if (!start || firstMs === undefined || lastMs === undefined) return empty;
  const sectorCrossings = lines.sectors.map((gate) => countedCrossings(samples, gate));

  let marks: number[];
  if (lines.mode === 'pointToPoint') {
    if (!finish) return empty;
    const from = countedCrossings(samples, start)[0];
    const to = from && countedCrossings(samples, finish).find((crossing) => crossing.time > from.time);
    if (!from || !to) return empty;
    marks = [from.time, to.time];
  } else {
    marks = countedCrossings(samples, start, MIN_LAP_MS).map((crossing) => crossing.time);
    if (marks.length === 0) return empty;
  }

  const laps: TimedLap[] = [];
  if (marks[0]! > firstMs) laps.push({ kind: 'out', startMs: firstMs, endMs: marks[0]!, sectors: [], note: 'Not timed: before the line.' });
  const kind = lines.mode === 'pointToPoint' ? 'run' : 'lap';
  for (let i = 1; i < marks.length; i += 1) {
    laps.push(timedLap(samples, kind, marks[i - 1]!, marks[i]!, sectorCrossings, i));
  }
  if (marks.at(-1)! < lastMs) laps.push({ kind: 'in', startMs: marks.at(-1)!, endMs: lastMs, sectors: [], note: 'Not timed: after the line.' });
  return summarize(laps, sectorCount, samples);
}

/**
 * The file's own laps as a timing result: those with a start and an end, each timed by them. The
 * sectors need lines, so there are none. Needs two such laps to be worth offering (AV-1303).
 */
export function fileLaps(activity: Activity): ActivityLap[] {
  return (activity.laps ?? []).filter(
    (lap) => lap.startTime instanceof Date && lap.endTime instanceof Date && lap.endTime.getTime() > lap.startTime.getTime(),
  );
}

export function timeFileLaps(samples: TimingSample[], laps: ActivityLap[]): TimingResult & { lapIndexes: number[] } {
  const timed = laps.map((lap, k): TimedLap => {
    const startMs = lap.startTime!.getTime();
    const endMs = lap.endTime!.getTime();
    return { number: k + 1, kind: 'lap', startMs, endMs, seconds: (endMs - startMs) / 1000, sectors: [], ...(lap.partial ? { partial: true } : {}) };
  });
  return { ...summarize(timed, 1, samples), lapIndexes: laps.map((lap) => lap.index) };
}

/**
 * Laps timed from the reader's lines are picked out through the same state as the file's (the
 * interaction store's `selectedLapIndex`); their numbers start here so they never meet a file lap's.
 */
export const TIMED_LAP_BASE = 100_000;

/** "Lap 3", "Run 1", "Out lap": how a lap is named in the list, the comparison and its legend (AV-1305). */
export function lapName(lap: Pick<TimedLap, 'kind' | 'number'>): string {
  return lap.kind === 'out' ? 'Out lap' : lap.kind === 'in' ? 'In lap' : `${lap.kind === 'run' ? 'Run' : 'Lap'} ${lap.number}`;
}
