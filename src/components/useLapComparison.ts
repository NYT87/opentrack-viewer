import { useMemo } from 'react';
import type { Feature, FeatureCollection, LineString, Point } from 'geojson';
import type { Activity, ActivityLap } from '../domain/activity';
import { activityToRouteGeoJSON } from '../domain/geojson';
import { sliceActivity } from '../domain/activitySlice';
import { alignLaps, comparisonLap, markersAt, type AlignOptions, type ComparisonLap, type LapComparison } from '../domain/laps/compare';
import { timingSamples, type TimingSample } from '../domain/laps/crossings';
import { lapName, timeLaps, type TimedLap, type TimingResult } from '../domain/laps/timing';
import { lapPointRange } from '../domain/range';
import { useLapTimingStore, type LapComparisonChoice, type LapRef } from '../state/lapTimingStore';
import { useInteractionStore } from '../state/interactionStore';
import type { LapTiming } from './useLapTiming';

/** A timed lap that can be a side of the comparison. */
export interface LapOption {
  ref: LapRef;
  /** "Lap 3 (best)". */
  label: string;
  /** "Lap 3 (best)" or, from the other file, "Lap 2 of other.gpx": what the legend says. */
  legend: string;
  seconds: number;
  isBest: boolean;
}

export type RoleCollection<G extends LineString | Point> = FeatureCollection<G, { role: 'reference' | 'compared' }>;

export interface ActiveComparison {
  reference: LapOption;
  compared: LapOption;
  markers: LapComparisonChoice['markers'];
  aligned: LapComparison;
  /** AV-1401. The two laps as aligned, for what is drawn along them (the page's *Colour by* gap). */
  laps: { reference: ComparisonLap; compared: ComparisonLap };
  /** The two laps' lines for the map. */
  lines: RoleCollection<LineString>;
  /** The two markers at the cursor, once there is one. */
  markerPoints: RoleCollection<Point>;
}

export interface LapComparisonView {
  /** Timed laps of this session, then of the other file. */
  options: LapOption[];
  /** The laps that are the other file's, once it is opened and timed. */
  otherName?: string;
  /** A comparison can be opened: two timed laps, or one and another session's. */
  canOpen: boolean;
  /** What opening it picks: the best lap against the selected lap, else the last timed lap that is not the best. */
  defaults?: { reference: LapRef; compared: LapRef };
  /** The comparison, when it is open and both laps resolve. */
  active?: ActiveComparison;
}

const NONE: LapComparisonView = { options: [], canOpen: false };

/** The lap as the map's slicing and the point range read a lap. */
const asLap = (lap: TimedLap): ActivityLap => ({ index: 0, startTime: new Date(lap.startMs), endTime: new Date(lap.endMs) });

function optionsOf(
  session: 'this' | 'other',
  result: TimingResult,
  samples: Parameters<typeof comparisonLap>[0],
  points: Activity['points'],
  fileName?: string,
): LapOption[] {
  return result.laps.flatMap((lap, position) => {
    // A lap with a recording gap has no trace to align, so it is not offered (it would close the comparison).
    if (lap.seconds === undefined || !comparisonLap(samples, points, lap.startMs, lap.endMs)) return [];
    const isBest = position === result.bestLap;
    const name = `${lapName(lap)}${isBest ? ' (best)' : ''}`;
    return [{ ref: { session, position }, label: name, legend: session === 'other' ? `${name} of ${fileName}` : name, seconds: lap.seconds, isBest }];
  });
}

/** The choice opening a comparison picks; see `LapComparisonView.defaults`. */
export function defaultComparison(
  options: LapOption[],
  selectedPosition: number | undefined,
): { reference: LapRef; compared: LapRef } | undefined {
  const mine = options.filter((option) => option.ref.session === 'this');
  const reference = mine.find((option) => option.isBest) ?? mine[0];
  if (!reference) return undefined;
  const same = (a: LapRef, b: LapRef) => a.session === b.session && a.position === b.position;
  const selected = options.find((option) => option.ref.session === 'this' && option.ref.position === selectedPosition);
  const others = (list: LapOption[]) => list.filter((option) => !same(option.ref, reference.ref));
  // This session's last timed lap; with only the one, the other file's.
  const compared = selected && !same(selected.ref, reference.ref) ? selected : (others(mine).at(-1) ?? others(options).at(-1));
  return compared ? { reference: reference.ref, compared: compared.ref } : undefined;
}

/**
 * AV-1305 (TD-113). The comparison of two timed laps, of this activity or of a second file timed by the same
 * lines: the laps to choose from, what opening the comparison picks, and, while it is open, the laps aligned by
 * distance, their lines for the map and the two markers at the charts' cursor.
 */
export function useLapComparison(
  activity: Activity | undefined,
  timing: LapTiming,
  /** AV-1401. Which G channels of `activity`'s points are derived, for the charts to say so. */
  derived?: AlignOptions['derived'],
): LapComparisonView {
  const comparison = useLapTimingStore((state) => state.comparison);
  const other = useLapTimingStore((state) => state.other);
  const cursorMeters = useLapTimingStore((state) => state.cursorMeters);
  const mode = useLapTimingStore((state) => state.mode);
  const start = useLapTimingStore((state) => state.start);
  const finish = useLapTimingStore((state) => state.finish);
  const sectors = useLapTimingStore((state) => state.sectors);
  const selectedLapIndex = useInteractionStore((state) => state.selectedLapIndex);

  // The other file, timed by the same lines. Only while timing by lines (the store drops it otherwise).
  const otherTiming = useMemo(() => {
    if (!other || timing.source !== 'lines' || !start) return undefined;
    const samples = timingSamples(other.activity.points);
    return { samples, result: timeLaps(samples, { mode, start, finish, sectors }) };
  }, [other, timing.source, mode, start, finish, sectors]);

  const view = useMemo((): LapComparisonView => {
    if (!activity) return NONE;
    const options = [...optionsOf('this', timing.result, timing.samples, activity.points), ...(other && otherTiming ? optionsOf('other', otherTiming.result, otherTiming.samples, other.activity.points, other.fileName) : [])];
    const selectedPosition = selectedLapIndex === undefined ? undefined : timing.selectionIndexes.indexOf(selectedLapIndex);
    const canOpen = options.length >= 2 && options.some((option) => option.ref.session === 'this');
    return {
      options,
      ...(other && otherTiming ? { otherName: other.fileName } : {}),
      canOpen,
      defaults: canOpen ? defaultComparison(options, selectedPosition) : undefined,
    };
  }, [activity, timing.result, timing.samples, timing.selectionIndexes, other, otherTiming, selectedLapIndex]);

  // The two laps' traces and points: costly, so only when the comparison is open, and not again for a cursor move.
  const laps = useMemo(() => {
    if (!comparison || !activity) return undefined;
    const resolve = (ref: LapRef) => {
      const source: { activity: Activity; samples: TimingSample[]; result: TimingResult } | undefined =
        ref.session === 'this'
          ? { activity, samples: timing.samples, result: timing.result }
          : other && otherTiming
            ? { activity: other.activity, samples: otherTiming.samples, result: otherTiming.result }
            : undefined;
      const lap = source?.result.laps[ref.position];
      if (!source || !lap || lap.seconds === undefined) return undefined;
      const made = comparisonLap(source.samples, source.activity.points, lap.startMs, lap.endMs);
      if (!made) return undefined;
      const range = lapPointRange(source.activity, asLap(lap));
      const slice = range ? sliceActivity(source.activity, range) : undefined;
      const route = slice?.ok ? activityToRouteGeoJSON(slice.activity) : undefined;
      return { lap: made, route };
    };
    const reference = resolve(comparison.reference);
    const compared = resolve(comparison.compared);
    if (!reference || !compared) return undefined;
    return { reference, compared, aligned: alignLaps(reference.lap, compared.lap, { derived }) };
  }, [comparison, activity, timing.samples, timing.result, other, otherTiming, derived]);

  // The lines change with the laps only; the cursor moves just the markers (no re-upload of the lines).
  const lines = useMemo((): RoleCollection<LineString> => {
    const role = (route: ReturnType<typeof activityToRouteGeoJSON> | undefined, which: 'reference' | 'compared'): Feature<LineString, { role: 'reference' | 'compared' }>[] =>
      (route?.featureCollection.features ?? []).map((feature) => ({ type: 'Feature', geometry: feature.geometry, properties: { role: which } }));
    return { type: 'FeatureCollection', features: [...role(laps?.reference.route, 'reference'), ...role(laps?.compared.route, 'compared')] };
  }, [laps]);

  return useMemo(() => {
    if (!comparison || !laps) return view;
    const find = (ref: LapRef) => view.options.find((option) => option.ref.session === ref.session && option.ref.position === ref.position);
    const reference = find(comparison.reference);
    const compared = find(comparison.compared);
    if (!reference || !compared) return view;
    const length = laps.aligned.rows.at(-1)?.meters ?? 0;
    const at = cursorMeters === undefined ? undefined : Math.min(Math.max(cursorMeters, 0), length);
    const placed = at === undefined ? {} : markersAt(laps.reference.lap, laps.compared.lap, at, comparison.markers);
    const markerPoints: RoleCollection<Point> = {
      type: 'FeatureCollection',
      features: (['reference', 'compared'] as const).flatMap((which) => {
        const place = placed[which];
        return place ? [{ type: 'Feature' as const, geometry: { type: 'Point' as const, coordinates: [place.lon, place.lat] }, properties: { role: which } }] : [];
      }),
    };
    return { ...view, active: { reference, compared, markers: comparison.markers, aligned: laps.aligned, laps: { reference: laps.reference.lap, compared: laps.compared.lap }, lines, markerPoints } };
  }, [view, comparison, laps, lines, cursorMeters]);
}
