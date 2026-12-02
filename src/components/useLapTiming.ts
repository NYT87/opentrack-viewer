import { useMemo } from 'react';
import type { FeatureCollection } from 'geojson';
import type { Activity, ActivityLap } from '../domain/activity';
import { lapTrace, predictiveDelta, type LapTrace } from '../domain/laps/delta';
import { timingSamples, type TimingSample } from '../domain/laps/crossings';
import { wrapLonDelta, type Gate } from '../domain/laps/gates';
import { TIMED_LAP_BASE, fileLaps, timeFileLaps, timeLaps, type TimingResult } from '../domain/laps/timing';
import { hasDrawableRoute, lapPointRange } from '../domain/range';
import { useLapTimingStore, type Drawing } from '../state/lapTimingStore';
import type { TimingLineCollection } from './ActivityMap';

export interface LapReadout {
  /** The lap's number in the list. */
  lapNumber: number;
  isBest: boolean;
  meters: number;
  gapSeconds: number;
  predictedSeconds: number;
}

export interface LapTiming {
  samples: TimingSample[];
  /** The file states two or more timed laps of a motorsport log: the default source. */
  hasLoggerLaps: boolean;
  source: 'file' | 'lines';
  result: TimingResult;
  /** The number each listed lap is picked out by (`selectedLapIndex`), by position in `result.laps`. */
  selectionIndexes: (number | undefined)[];
  /** Laps (as the file's are) for the map to draw when one is picked out. */
  highlightLaps: ActivityLap[];
  /** Selection numbers that have a line to draw. */
  highlightable: Set<number>;
  /** Gap to the best lap and the predicted time, at a point of the activity. */
  readoutAt: (pointIndex: number | undefined) => LapReadout | undefined;
}

const NONE: TimingResult = { laps: [], bestSectors: [] };

/**
 * AV-1303 (TD-111). The lap list the viewer shows: from the file's own laps (a motorsport log that
 * states two or more, unless the reader chose their lines) or from the reader's lines.
 */
export function useLapTiming(activity: Activity | undefined): LapTiming {
  const mode = useLapTimingStore((state) => state.mode);
  const chosen = useLapTimingStore((state) => state.source);
  const start = useLapTimingStore((state) => state.start);
  const finish = useLapTimingStore((state) => state.finish);
  const sectors = useLapTimingStore((state) => state.sectors);

  const samples = useMemo(() => (activity ? timingSamples(activity.points) : []), [activity]);
  const logger = useMemo(() => (activity?.metadata.sport === 'motorsport' ? fileLaps(activity) : []), [activity]);
  const hasLoggerLaps = logger.length >= 2;
  const source = hasLoggerLaps ? (chosen ?? 'file') : 'lines';

  return useMemo(() => {
    const fromFile = source === 'file' && hasLoggerLaps;
    const timed = fromFile ? timeFileLaps(samples, logger) : undefined;
    const result: TimingResult = timed ?? (activity ? timeLaps(samples, { mode, start, finish, sectors }) : NONE);

    const selectionIndexes = result.laps.map((lap, position) =>
      lap.seconds === undefined ? undefined : fromFile ? timed!.lapIndexes[position] : TIMED_LAP_BASE + position,
    );
    const highlightLaps: ActivityLap[] = [];
    const highlightable = new Set<number>();
    result.laps.forEach((lap, position) => {
      const index = selectionIndexes[position];
      if (index === undefined || !activity) return;
      const synthetic: ActivityLap = { index, startTime: new Date(lap.startMs), endTime: new Date(lap.endMs) };
      highlightLaps.push(synthetic);
      const range = lapPointRange(activity, synthetic);
      if (range && hasDrawableRoute(activity, range)) highlightable.add(index);
    });

    const traces = new Map<number, LapTrace | undefined>();
    const traceOf = (position: number) => {
      if (!traces.has(position)) {
        const lap = result.laps[position]!;
        traces.set(position, lapTrace(samples, lap.startMs, lap.endMs));
      }
      return traces.get(position);
    };
    const readoutAt = (pointIndex: number | undefined): LapReadout | undefined => {
      const time = pointIndex === undefined ? undefined : activity?.points[pointIndex]?.time?.getTime();
      if (time === undefined || !Number.isFinite(time) || result.bestLap === undefined) return undefined;
      const position = result.laps.findIndex((lap) => lap.seconds !== undefined && time >= lap.startMs && time <= lap.endMs);
      const lap = result.laps[position];
      const best = traceOf(result.bestLap);
      const mine = lap && traceOf(position);
      if (!lap || !best || !mine) return undefined;
      // The trace counts from the first fix when the lap began before it.
      const delta = predictiveDelta(mine, (time - Math.max(lap.startMs, samples[0]!.time)) / 1000, best);
      return delta && { lapNumber: lap.number!, isBest: position === result.bestLap, ...delta };
    };

    return { samples, hasLoggerLaps, source, result, selectionIndexes, highlightLaps, highlightable, readoutAt };
  }, [activity, samples, logger, hasLoggerLaps, source, mode, start, finish, sectors]);
}

/** The lines (and the first end of the one being drawn) as GeoJSON for the map. */
export function timingLineCollection(
  lines: { mode: 'circuit' | 'pointToPoint'; start?: Gate; finish?: Gate; sectors: Gate[] },
  drawing: Drawing | undefined,
): TimingLineCollection {
  // A line over the antimeridian is drawn the short way: the second end is placed beside the first.
  const line = (gate: Gate, role: 'start' | 'finish' | 'sector') => ({
    type: 'Feature' as const,
    properties: { role },
    geometry: {
      type: 'LineString' as const,
      coordinates: [
        [gate.a.lon, gate.a.lat],
        [gate.a.lon + wrapLonDelta(gate.b.lon - gate.a.lon), gate.b.lat],
      ],
    },
  });
  const features: TimingLineCollection['features'] = [];
  if (lines.start) features.push(line(lines.start, 'start'));
  if (lines.mode === 'pointToPoint' && lines.finish) features.push(line(lines.finish, 'finish'));
  for (const sector of lines.sectors) features.push(line(sector, 'sector'));
  if (drawing?.pending) {
    features.push({
      type: 'Feature',
      properties: { role: 'pending' },
      geometry: { type: 'Point', coordinates: [drawing.pending.lon, drawing.pending.lat] },
    });
  }
  return { type: 'FeatureCollection', features } satisfies FeatureCollection as TimingLineCollection;
}
