import { useMemo } from 'react';
import type { Feature, Point } from 'geojson';
import type { Activity } from '../domain/activity';
import { alignLaps, comparisonLap, positionAt, type AlignOptions, type ComparisonLap, type LapComparison } from '../domain/laps/compare';
import { lapName } from '../domain/laps/timing';
import { useInteractionStore } from '../state/interactionStore';
import { useLapTimingStore } from '../state/lapTimingStore';
import type { RoleCollection } from './useLapComparison';
import type { LapTiming } from './useLapTiming';

/** AV-1401 (TD-115). One lap on its own, for the charts along it. */
export interface LapProfile {
  /** "Lap 2 (best)": what the legend and the readout call it. */
  reference: { legend: string };
  aligned: LapComparison;
  /** The lap itself, for finding where a point of the route is along it. */
  lap: ComparisonLap;
  /** The marker at the cursor, drawn in the reference colour like a comparison's. */
  markerPoints: RoleCollection<Point>;
}

/**
 * AV-1401 (TD-115). The lap picked in the lap table (the best lap until one is picked) aligned by distance
 * along itself, in the shape the comparison's charts read: a lap against itself, so a chart draws the one line.
 * Undefined when no lap is timed or the picked lap has no trace (a recording gap).
 */
export function useLapProfile(
  activity: Activity | undefined,
  timing: LapTiming,
  derived?: AlignOptions['derived'],
): LapProfile | undefined {
  const selectedLapIndex = useInteractionStore((state) => state.selectedLapIndex);
  const cursorMeters = useLapTimingStore((state) => state.cursorMeters);
  const { result, selectionIndexes, samples } = timing;

  const resolved = useMemo(() => {
    if (!activity) return undefined;
    const picked = selectedLapIndex === undefined ? -1 : selectionIndexes.indexOf(selectedLapIndex);
    const position = picked >= 0 ? picked : result.bestLap;
    const lap = position === undefined ? undefined : result.laps[position];
    if (!lap || lap.seconds === undefined) return undefined;
    const made = comparisonLap(samples, activity.points, lap.startMs, lap.endMs);
    if (!made) return undefined;
    return {
      lap: made,
      legend: `${lapName(lap)}${position === result.bestLap ? ' (best)' : ''}`,
      aligned: alignLaps(made, made, { derived }),
    };
  }, [activity, selectedLapIndex, selectionIndexes, result, samples, derived]);

  return useMemo(() => {
    if (!resolved) return undefined;
    const length = resolved.aligned.rows.at(-1)?.meters ?? 0;
    const place = cursorMeters === undefined ? undefined : positionAt(resolved.lap, Math.min(Math.max(cursorMeters, 0), length));
    const features: Feature<Point, { role: 'reference' | 'compared' }>[] = place
      ? [{ type: 'Feature', geometry: { type: 'Point', coordinates: [place.lon, place.lat] }, properties: { role: 'reference' } }]
      : [];
    return { reference: { legend: resolved.legend }, aligned: resolved.aligned, lap: resolved.lap, markerPoints: { type: 'FeatureCollection', features } };
  }, [resolved, cursorMeters]);
}
