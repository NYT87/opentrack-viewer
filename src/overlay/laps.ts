import type { Activity } from '../domain/activity';
import { countedCrossings, timingSamples } from '../domain/laps/crossings';
import { comparisonLap, positionAt, type ComparisonLap } from '../domain/laps/compare';
import { interpolate, lapTrace, predictiveDelta, type LapTrace } from '../domain/laps/delta';
import { findSavedSetFor, type SavedLineSet } from '../domain/laps/savedLines';
import { fileLaps, timeFileLaps, timeLaps, type LapKind, type TimedLap, type TimingLines } from '../domain/laps/timing';

/**
 * AV-1304 (TD-112). The laps the overlay times by, and what they say at a moment: the lap timer, the
 * sector times and the delta bar read this and nothing else. Pure and plain data, so a request to an
 * export worker carries the source (`OverlayLapSource`) and the worker times the laps itself, the same
 * way the page does; the layout file never holds it.
 *
 * AV-1305 (TD-113) compares two laps: `createLapModel` keeps the timed laps and their traces by position,
 * and says where the best lap so far was at the distance the lap in progress has reached (the route inset's ghost).
 */

/** Where an overlay's laps come from: the file's own, or lines (the viewer's, or a saved set). */
export type OverlayLapSource = { kind: 'file' } | { kind: 'lines'; lines: TimingLines };

/** Which of the viewer's choices gave the source, for the one line the overlay page says. */
export type OverlayLapOrigin = 'file' | 'viewer' | 'saved' | 'none';

export interface OverlayLapChoice {
  /** The viewer's *Lap timing* source: `lines` is *My lines*. Absent is the default. */
  chosen?: 'file' | 'lines';
  /** The viewer's own lines, where it has drawn a start line. */
  lines?: TimingLines;
  /** The sets saved on this device (`readSavedSets`, which needs the page's storage, so the caller reads it). */
  saved: SavedLineSet[];
}

/** Lines as plain data, with nothing of a saved set's id or date, and no finish line a circuit never reads. */
const plainLines = (lines: TimingLines): TimingLines => ({
  mode: lines.mode,
  ...(lines.start ? { start: lines.start } : {}),
  ...(lines.mode === 'pointToPoint' && lines.finish ? { finish: lines.finish } : {}),
  sectors: lines.sectors,
});

/**
 * AV-1304. The file's laps for a motorsport log that states two or more (unless the viewer chose *My
 * lines*), else the viewer's lines when the route crosses their start line, else the newest saved set
 * whose start line the route crosses (TD-111). Nothing when none does.
 */
export function resolveOverlayLapSource(activity: Activity | undefined, choice: OverlayLapChoice): { source?: OverlayLapSource; from: OverlayLapOrigin } {
  if (!activity) return { from: 'none' };
  if (choice.chosen !== 'lines' && activity.metadata.sport === 'motorsport' && fileLaps(activity).length >= 2) {
    return { source: { kind: 'file' }, from: 'file' };
  }
  const samples = timingSamples(activity.points);
  const start = choice.lines?.start;
  // The lines must time a lap, not only be crossed: a point to point start with no finish, or one crossing, times none.
  if (choice.lines && start && countedCrossings(samples, start).length > 0 && timeLaps(samples, choice.lines).laps.some((lap) => lap.seconds !== undefined)) {
    return { source: { kind: 'lines', lines: plainLines(choice.lines) }, from: 'viewer' };
  }
  // The newest saved set that crosses its start line and times a lap with it.
  const saved = choice.saved.find((set) => findSavedSetFor(samples, [set]) && timeLaps(samples, set).laps.some((lap) => lap.seconds !== undefined));
  if (saved) return { source: { kind: 'lines', lines: plainLines(saved) }, from: 'saved' };
  return { from: 'none' };
}

/** What the overlay page says about where its laps come from. */
export const LAP_ORIGIN_TEXT: Record<Exclude<OverlayLapOrigin, 'none'>, string> = {
  file: 'Laps from the file',
  viewer: 'Laps from your lines in the viewer',
  saved: 'Laps from the lines saved for this place',
};

/** One finished sector of the current lap, against the best of that sector in the laps before. */
export interface OverlayLapSector {
  /** 1-based. */
  number: number;
  seconds: number;
  /** The best this sector took in a lap that finished before this one began; absent on the first lap. */
  bestSeconds?: number;
}

/** What the laps say at one moment (`OverlaySample.lap`). */
export interface OverlayLapMoment {
  /** The lap the moment is in: `out` and `in` are before the first and after the last crossing, never timed. */
  kind: LapKind;
  /** The lap's number among the timed ones; absent for an out or in lap. */
  number?: number;
  /** Seconds since the lap began. */
  seconds: number;
  /** The last lap finished before this one, in seconds. */
  lastSeconds?: number;
  /** The best lap finished before this one, in seconds: the best so far. */
  bestSeconds?: number;
  /** The sectors of this lap finished so far. */
  sectors: OverlayLapSector[];
  /** The lap's sector count (the lines plus one); 1 for the file's laps and for a circuit with no sector lines. */
  sectorCount: number;
  /** Where this lap is heading against the best lap so far; absent on the first timed lap, an out or in lap, or a lap with a gap. */
  delta?: { gapSeconds: number; predictedSeconds: number };
  /**
   * AV-1305 (TD-113). Where the best lap so far was at the distance this lap has reached, for the route inset's *Ghost of
   * the best lap*; absent where `delta` is (the first timed lap, an out or in lap, a lap with a gap).
   */
  ghost?: { lat: number; lon: number };
}

export interface OverlayLapModel {
  /** The timing lines, for the inset to mark; absent for the file's laps. */
  lines?: TimingLines;
  /** Whether any lap has sector times to show. */
  hasSectors: boolean;
  /** The timed laps, in time order, with the out and in laps: AV-1305 reads these. */
  laps: TimedLap[];
  /** The lap's trace by position in `laps`, built on first use. */
  traceOf: (position: number) => LapTrace | undefined;
  /** What the laps say at `ms`, milliseconds since the epoch; absent where no lap covers it. */
  momentAt: (ms: number) => OverlayLapMoment | undefined;
}

/**
 * The laps of an activity by a source, timed once (`timeFileLaps` or `timeLaps` on the route's samples) with
 * the best lap, the last lap and the best sectors found as each lap begins, so a moment costs a binary search.
 * `undefined` when no lap is timed.
 */
export function createLapModel(activity: Activity, source: OverlayLapSource): OverlayLapModel | undefined {
  const samples = timingSamples(activity.points);
  const result = source.kind === 'file' ? timeFileLaps(samples, fileLaps(activity)) : timeLaps(samples, source.lines);
  // Time order, so a lap's neighbours are the laps before and after it (a file may state its laps out of order).
  const sorted = [...result.laps].sort((a, b) => a.startMs - b.startMs);
  // The file numbers its laps as it states them; a lap is numbered by when it was driven.
  const laps = source.kind === 'file' ? sorted.map((lap, k) => ({ ...lap, number: k + 1 })) : sorted;
  if (!laps.some((lap) => lap.seconds !== undefined)) return undefined;
  const sectorCount = source.kind === 'lines' ? source.lines.sectors.length + 1 : 1;

  // What the laps before each lap say: the best lap, the last timed lap and the best of each sector.
  const bestLapBefore: (number | undefined)[] = [];
  const lastLapBefore: (number | undefined)[] = [];
  const bestSectorsBefore: (number | undefined)[][] = [];
  let best: number | undefined;
  let last: number | undefined;
  let sectorBests: (number | undefined)[] = Array.from({ length: sectorCount }, () => undefined);
  laps.forEach((lap, position) => {
    bestLapBefore[position] = best;
    lastLapBefore[position] = last;
    bestSectorsBefore[position] = sectorBests;
    if (lap.seconds === undefined) return;
    last = position;
    if (best === undefined || lap.seconds < laps[best]!.seconds!) best = position;
    sectorBests = sectorBests.map((seconds, k) => {
      const mine = lap.sectors[k];
      return mine !== undefined && (seconds === undefined || mine < seconds) ? mine : seconds;
    });
  });

  const traces = new Map<number, LapTrace | undefined>();
  const traceOf = (position: number) => {
    if (!traces.has(position)) {
      const lap = laps[position];
      traces.set(position, lap && lap.seconds !== undefined ? lapTrace(samples, lap.startMs, lap.endMs) : undefined);
    }
    return traces.get(position);
  };

  // The best lap's points, to place the ghost: built when a moment first needs one.
  const ghostLaps = new Map<number, ComparisonLap | undefined>();
  const ghostLap = (position: number) => {
    if (!ghostLaps.has(position)) {
      const lap = laps[position]!;
      ghostLaps.set(position, comparisonLap(samples, activity.points, lap.startMs, lap.endMs));
    }
    return ghostLaps.get(position);
  };

  const momentAt = (ms: number): OverlayLapMoment | undefined => {
    if (!Number.isFinite(ms)) return undefined;
    // The last lap that has begun by now; the next one's start is this one's end, so the later takes the instant.
    let low = 0;
    let high = laps.length - 1;
    let position = -1;
    while (low <= high) {
      const mid = (low + high) >> 1;
      if (laps[mid]!.startMs <= ms) {
        position = mid;
        low = mid + 1;
      } else high = mid - 1;
    }
    const lap = laps[position];
    if (!lap || ms > lap.endMs) return undefined;

    const bestAt = bestLapBefore[position];
    const lastAt = lastLapBefore[position];
    const moment: OverlayLapMoment = {
      kind: lap.kind,
      ...(lap.number !== undefined ? { number: lap.number } : {}),
      seconds: (ms - lap.startMs) / 1000,
      sectors: [],
      sectorCount,
    };
    if (lastAt !== undefined) moment.lastSeconds = laps[lastAt]!.seconds!;
    if (bestAt !== undefined) moment.bestSeconds = laps[bestAt]!.seconds!;
    // A sector is finished once its line has been crossed: the lap's start plus the sectors so far.
    let marked = lap.startMs;
    lap.sectors.forEach((seconds, k) => {
      if (seconds === undefined) return;
      marked += seconds * 1000;
      if (marked > ms) return;
      const bestSector = bestSectorsBefore[position]![k];
      moment.sectors.push({ number: k + 1, seconds, ...(bestSector !== undefined ? { bestSeconds: bestSector } : {}) });
    });
    if (bestAt !== undefined && lap.seconds !== undefined) {
      const mine = traceOf(position);
      const reference = traceOf(bestAt);
      // The trace counts from the first fix when the lap began before it (a file's lap).
      const delta = mine && reference ? predictiveDelta(mine, (ms - Math.max(lap.startMs, samples[0]!.time)) / 1000, reference) : undefined;
      if (delta) moment.delta = { gapSeconds: delta.gapSeconds, predictedSeconds: delta.predictedSeconds };
      if (mine && reference) {
        const elapsed = Math.min(Math.max((ms - Math.max(lap.startMs, samples[0]!.time)) / 1000, 0), mine.seconds.at(-1)!);
        const ahead = ghostLap(bestAt);
        const ghost = ahead && positionAt(ahead, interpolate(mine.seconds, mine.meters, elapsed));
        if (ghost) moment.ghost = ghost;
      }
    }
    return moment;
  };

  return {
    ...(source.kind === 'lines' ? { lines: source.lines } : {}),
    hasSectors: sectorCount > 1 && laps.some((lap) => lap.sectors.length > 0),
    laps,
    traceOf,
    momentAt,
  };
}
