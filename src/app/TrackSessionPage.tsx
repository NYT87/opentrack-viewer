import { Suspense, lazy, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { ErrorPanel, WarningList } from '../components/ErrorPanel';
import { FileDropZone } from '../components/FileDropZone';
import { CornerTable } from '../components/CornerTable';
import { GgDiagram } from '../components/GgDiagram';
import { ComparisonLegend, LapComparisonCharts } from '../components/LapComparisonCharts';
import { TrackSessionLinks } from '../components/TrackSessionLinks';
import { LapTimingPanel } from '../components/LapTimingPanel';
import { MapPlaceholder } from '../components/MapPlaceholder';
import { SectorGrid } from '../components/SectorGrid';
import { ACTIVITY_TITLE_ID } from '../components/SummaryPanel';
import { StatGrid } from '../components/StatGrid';
import { gapExtent, gapSegments, PALETTE_GRADIENT, speedRange, speedSegments, type ColorBy } from '../components/trackColors';
import { trackSessionStats } from '../components/trackSessionStats';
import { useLapComparison } from '../components/useLapComparison';
import { useLapProfile } from '../components/useLapProfile';
import { timingLineCollection, useLapTiming } from '../components/useLapTiming';
import { ACTIVITY_SPORT_LABELS, type Activity, type ActivitySport } from '../domain/activity';
import { activityTitle } from '../domain/activityTitle';
import { activityToRouteGeoJSON, pointToGeoJSON } from '../domain/geojson';
import { sliceActivity } from '../domain/activitySlice';
import { formatDistance, speedUnitLabel, toDisplaySpeed } from '../domain/units';
import { lapPointRange } from '../domain/range';
import { metersAtTime, secondsAt, type ComparisonLap } from '../domain/laps/compare';
import { CORNER_MIN_DROP_MPS, findCorners, hasSpeed } from '../domain/laps/corners';
import { ggPoints } from '../domain/laps/gg';
import { lapName } from '../domain/laps/timing';
import { sectorGrid } from '../domain/laps/sectorGrid';
import { deriveGForces, deriveSpeed } from '../domain/series';
import { selectViewerState } from '../state/activityStore';
import { activePointIndex, useInteractionStore } from '../state/interactionStore';
import { useLapTimingStore } from '../state/lapTimingStore';
import { useTrackSessionStore } from '../state/trackSessionStore';

// The same lazy chunk as the viewer's: MapLibre is loaded when a route is there to draw.
const ActivityMap = lazy(() => import('../components/ActivityMap').then((module) => ({ default: module.ActivityMap })));

/**
 * AV-1401 (TD-115). The words under the map for what its colours mean: the range for speed, and for the gap which
 * end is ahead and which behind, so the colour is never the only cue.
 */
function ColourLegend({ by, speeds, gap, units }: { by: Exclude<ColorBy, 'plain'>; speeds?: { min: number; top: number }; gap?: number; units: 'metric' | 'imperial' }) {
  const text =
    by === 'speed' && speeds
      ? `Speed, from ${toDisplaySpeed(speeds.min, units).toFixed(0)} ${speedUnitLabel(units)} (blue, slow) to ${toDisplaySpeed(speeds.top, units).toFixed(0)} ${speedUnitLabel(units)} (red, fast).`
      : `Gap of the compared lap to the reference lap: blue where it is ahead, red where it is behind, up to ${(gap ?? 0).toFixed(2)} s either way.`;
  return (
    <div className="track-legend" data-testid="colour-legend">
      <span className="track-legend__bar" style={{ background: PALETTE_GRADIENT }} aria-hidden="true" />
      <span>{text}</span>
    </div>
  );
}

/**
 * AV-1401 (TD-115). The Track session page: a motorsport or track-day session laid out around its laps. Its
 * header of figures, a large track map beside the *Lap timing* box (the viewer's, the same components), and the
 * channels along the selected lap, or along two compared laps, with one cursor shared with the map. The page has
 * an open activity of its own (`useTrackSessionStore`), so nothing opened here replaces the viewer's.
 */
export function TrackSessionPage() {
  const status = useTrackSessionStore((state) => state.status);
  const activity = useTrackSessionStore((state) => state.activity);
  const error = useTrackSessionStore((state) => state.error);
  const fileName = useTrackSessionStore((state) => state.fileName);
  const readProgress = useTrackSessionStore((state) => state.readProgress);
  const loadFile = useTrackSessionStore((state) => state.loadFile);
  const stopLoad = useTrackSessionStore((state) => state.stopLoad);
  const clear = useTrackSessionStore((state) => state.clear);
  const setSport = useTrackSessionStore((state) => state.setSport);
  const viewerState = useMemo(
    () => selectViewerState({ status, activity, error, fileName, readProgress }),
    [status, activity, error, fileName, readProgress],
  );

  const unitSystem = useInteractionStore((state) => state.unitSystem);
  const basemapEnabled = useInteractionStore((state) => state.basemapEnabled);
  const hoveredPointIndex = useInteractionStore((state) => state.hoveredPointIndex);
  const selectedPointIndex = useInteractionStore((state) => state.selectedPointIndex);
  const selectedLapIndex = useInteractionStore((state) => state.selectedLapIndex);
  const setHoveredPoint = useInteractionStore((state) => state.setHoveredPoint);
  const setSelectedPoint = useInteractionStore((state) => state.setSelectedPoint);
  const activeIndex = activePointIndex({ hoveredPointIndex, selectedPointIndex });

  // Another page's selection refers to its own activity's points and laps (the viewer resets on a new file too).
  useEffect(() => {
    useInteractionStore.getState().reset();
    // ...and the viewer must not inherit a lap or point picked here.
    return () => useInteractionStore.getState().reset();
  }, []);

  // AV-1303. Lap timing, as the viewer has it: the lap list and the lines the map shows.
  const timing = useLapTiming(activity);
  // The G the file lacks, derived (TD-109), put on the points the charts read; the flags say which, for the titles.
  const forces = useMemo(() => (activity ? deriveGForces(activity) : undefined), [activity]);
  const derived = useMemo(() => (forces ? { lateralG: forces.derived.lateral, longitudinalG: forces.derived.longitudinal } : undefined), [forces]);
  const chartActivity = useMemo(() => {
    if (!activity || !forces || !(forces.derived.lateral || forces.derived.longitudinal)) return activity;
    return {
      ...activity,
      points: activity.points.map((point, i) => ({
        ...point,
        lateralG: point.lateralG ?? forces.lateral[i],
        longitudinalG: point.longitudinalG ?? forces.longitudinal[i],
      })),
    };
  }, [activity, forces]);
  const comparison = useLapComparison(chartActivity, timing, derived);
  const profile = useLapProfile(chartActivity, timing, derived);
  const charted = comparison.active ?? profile;
  const comparedLegend = comparison.active?.compared.legend;

  const timingMode = useLapTimingStore((state) => state.mode);
  const timingStart = useLapTimingStore((state) => state.start);
  const timingFinish = useLapTimingStore((state) => state.finish);
  const timingSectors = useLapTimingStore((state) => state.sectors);
  const timingDrawing = useLapTimingStore((state) => state.drawing);
  const placeTimingPoint = useLapTimingStore((state) => state.placePoint);
  const setTimingMapCenter = useLapTimingStore((state) => state.setMapCenter);
  const timingLines = useMemo(
    () => timingLineCollection({ mode: timingMode, start: timingStart, finish: timingFinish, sectors: timingSectors }, timingDrawing),
    [timingMode, timingStart, timingFinish, timingSectors, timingDrawing],
  );

  // A new lap (or a new pair) starts with no cursor: a distance on one lap is not one on another.
  const alignedKey = charted?.aligned;
  useEffect(() => useLapTimingStore.getState().setCursorMeters(undefined), [alignedKey]);

  // AV-1402. The corners of the charted lap (the reference while comparing) and the one picked. The pick is kept with
  // the lap it was made on, so a new lap or pair clears it in the same render, never one with a stale corner.
  const [pickedCorner, setPickedCorner] = useState<{ aligned: unknown; number: number } | undefined>();
  const corners = useMemo(() => (alignedKey ? findCorners(alignedKey.rows) : []), [alignedKey]);
  const selectedCorner = pickedCorner?.aligned === alignedKey ? corners.find((corner) => corner.number === pickedCorner?.number) : undefined;

  const route = useMemo(
    () => (activity ? activityToRouteGeoJSON(activity) : { featureCollection: { type: 'FeatureCollection' as const, features: [] }, sourceIndices: [], isEmpty: true }),
    [activity],
  );
  // One cursor: a point of the route under the pointer (or picked) moves the charts' cursor, and the one marker
  // that shows is the cursor's. The point marker of the viewer is not drawn here.
  const marker = useMemo(() => pointToGeoJSON(undefined), []);
  // Stable parts of the comparison only: `comparison.active` is a new object at every cursor move.
  const referenceLap = comparison.active?.laps.reference;
  const comparedLap = comparison.active?.laps.compared;
  const referenceSession = comparison.active?.reference.ref.session;
  const comparedSession = comparison.active?.compared.ref.session;
  const profileLap = profile?.lap;
  const cursorLaps = useMemo((): ComparisonLap[] => {
    if (referenceLap && comparedLap) {
      // Only this session's laps: the other file's clock is not this route's.
      return [...(comparedSession === 'this' ? [comparedLap] : []), ...(referenceSession === 'this' ? [referenceLap] : [])];
    }
    return profileLap ? [profileLap] : [];
  }, [referenceLap, comparedLap, referenceSession, comparedSession, profileLap]);
  const cursorLength = charted?.aligned.rows.at(-1)?.meters ?? 0;

  // Declared after the reset above, so a point under the pointer wins when both run.
  const pointTime = activity && activeIndex !== undefined ? activity.points[activeIndex]?.time?.getTime() : undefined;
  useEffect(() => {
    const found = pointTime === undefined ? undefined : cursorLaps.map((lap) => metersAtTime(lap, pointTime)).find((m) => m !== undefined);
    // Past the end of the charted (shorter) lap there is nothing to point at.
    useLapTimingStore.getState().setCursorMeters(found === undefined || found > cursorLength ? undefined : found);
  }, [pointTime, cursorLaps, cursorLength]);

  // The selected lap is the one picked in the lap table, else the best, and the map picks it out. AV-1403: the links
  // out take the same lap, by its range and its name ("Lap 2 (best)").
  const selectedLap = useMemo(() => {
    if (!activity) return undefined;
    const best = timing.result.bestLap === undefined ? undefined : timing.selectionIndexes[timing.result.bestLap];
    const index = selectedLapIndex ?? best;
    const lap = [...(activity.laps ?? []), ...timing.highlightLaps].find((entry) => entry.index === index);
    const range = lap ? lapPointRange(activity, lap) : undefined;
    const position = index === undefined ? -1 : timing.selectionIndexes.indexOf(index);
    const timed = position >= 0 ? timing.result.laps[position] : undefined;
    const name = timed ? `${lapName(timed)}${position === timing.result.bestLap ? ' (best)' : ''}` : undefined;
    return { range, name };
  }, [activity, selectedLapIndex, timing.result, timing.selectionIndexes, timing.highlightLaps]);
  const lapRoute = useMemo(() => {
    const slice = activity && selectedLap?.range ? sliceActivity(activity, selectedLap.range) : undefined;
    return slice?.ok ? activityToRouteGeoJSON(slice.activity) : undefined;
  }, [activity, selectedLap]);

  // AV-1402. The map zooms to the picked corner's stretch of the reference lap, when that lap is this file's.
  const cornerLap = comparison.active ? (referenceSession === 'this' ? referenceLap : undefined) : profileLap;
  const cornerRoute = useMemo(() => {
    if (!activity || !cornerLap || !selectedCorner) return undefined;
    const at = (meters: number) => cornerLap.startMs + secondsAt(cornerLap, meters) * 1000;
    const range = lapPointRange(activity, { index: 0, startTime: new Date(at(selectedCorner.startMeters)), endTime: new Date(at(selectedCorner.endMeters)) });
    const slice = range ? sliceActivity(activity, range) : undefined;
    return slice?.ok ? activityToRouteGeoJSON(slice.activity) : undefined;
  }, [activity, cornerLap, selectedCorner]);
  // AV-1402: the G-G diagram where either lap shown has G (a lap of the other file has the G it recorded, not a derived one).
  const showGg = useMemo(
    () => (charted ? ggPoints(charted.aligned.rows, 'reference').length > 0 || (comparedLegend !== undefined && ggPoints(charted.aligned.rows, 'compared').length > 0) : false),
    [charted, comparedLegend],
  );
  const chartWindow = useMemo((): [number, number] | undefined => (selectedCorner ? [selectedCorner.startMeters, selectedCorner.endMeters] : undefined), [selectedCorner]);

  // Colour by: plain, speed, or the gap while two laps are compared.
  const [colorBy, setColorBy] = useState<ColorBy>('plain');
  const colorId = useId();
  const speeds = useMemo(() => (activity ? deriveSpeed(activity) : []), [activity]);
  const speedScale = useMemo(() => speedRange(speeds), [speeds]);
  const aligned = comparison.active?.aligned;
  const effectiveColorBy: ColorBy = colorBy === 'gap' && !aligned ? 'plain' : colorBy === 'speed' && !speedScale ? 'plain' : colorBy;
  // A gap choice does not outlive its comparison: a later one must not open already coloured.
  if (colorBy === 'gap' && !aligned) setColorBy('plain');
  const gap = useMemo(() => (aligned ? gapExtent(aligned) : undefined), [aligned]);
  const colorSegments = useMemo(() => {
    if (!activity) return undefined;
    if (effectiveColorBy === 'speed' && speedScale) return speedSegments(activity.points, speeds, speedScale);
    if (effectiveColorBy === 'gap' && aligned && comparedLap && gap !== undefined) return gapSegments(aligned, comparedLap, gap);
    return undefined;
  }, [activity, effectiveColorBy, speeds, speedScale, aligned, comparedLap, gap]);

  // Focus and announcements, as the viewer's (TD-056): the title on open, the drop zone on close or stop.
  const liveRef = useRef<HTMLParagraphElement>(null);
  const intakeRef = useRef<HTMLDivElement>(null);
  const stoppedRef = useRef(false);
  const previousStatus = useRef<string | undefined>(undefined);
  const previousId = useRef<string | undefined>(undefined);
  const lapCount = timing.result.laps.filter((lap) => lap.seconds !== undefined).length;
  useEffect(() => {
    const previous = previousStatus.current;
    const openId = viewerState.status === 'ready' ? viewerState.activity.id : undefined;
    const replaced = openId !== undefined && previousId.current !== undefined && previousId.current !== openId;
    previousStatus.current = viewerState.status;
    previousId.current = openId;
    // Arriving on the page is not an event; only a change is.
    if (previous === undefined || (previous === viewerState.status && !replaced)) return;
    const announce = (message: string) => {
      if (liveRef.current) liveRef.current.textContent = message;
    };
    if (viewerState.status === 'ready') {
      stoppedRef.current = false;
      document.getElementById(ACTIVITY_TITLE_ID)?.focus();
      announce(`Session opened: ${lapCount} timed ${lapCount === 1 ? 'lap' : 'laps'}.`);
    } else if (stoppedRef.current && viewerState.status === 'empty') {
      stoppedRef.current = false;
      intakeRef.current?.querySelector<HTMLElement>('.dropzone__target')?.focus();
      announce('Reading stopped. Choose a file to open.');
    } else if (previous === 'ready' && viewerState.status === 'empty') {
      intakeRef.current?.querySelector<HTMLElement>('.dropzone__target')?.focus();
      announce('Session closed. Choose a file to open another.');
    }
  }, [viewerState, lapCount]);
  const liveRegion = <p ref={liveRef} className="visually-hidden" role="status" aria-live="polite" />;

  const handleRouteHover = useCallback((pointIndex: number | undefined) => setHoveredPoint(pointIndex, 'map'), [setHoveredPoint]);

  if (viewerState.status !== 'ready') {
    return (
      <main className="viewer viewer--intake">
        {liveRegion}
        <div className="intake" ref={intakeRef}>
          <h2 className="page__title">Track session</h2>
          <FileDropZone
            onFile={loadFile}
            disabled={viewerState.status !== 'empty' && viewerState.status !== 'error'}
            title="Choose a motorsport or track-day log"
            subtitle="A data log (CSV, VBO, NMEA, DriftBox BRD) or a GPX, FIT, TCX or KML file. It is read in this tab; nothing is uploaded."
          />
          {(viewerState.status === 'readingFile' || viewerState.status === 'processingFile') && (
            <p className="status" role="status">
              {viewerState.status === 'readingFile' ? 'Reading' : 'Parsing'}
              {viewerState.fileName ? ` ${viewerState.fileName}` : ''} locally…
            </p>
          )}
          {viewerState.status === 'processingFile' && viewerState.progress !== undefined && (
            <p>
              <progress className="video__progress" value={viewerState.progress} max={1} aria-label="Reading progress" />{' '}
              <button
                type="button"
                className="button"
                onClick={() => {
                  stoppedRef.current = true;
                  stopLoad();
                }}
              >
                Stop
              </button>
            </p>
          )}
          {viewerState.status === 'error' && <ErrorPanel error={viewerState.error} onDismiss={clear} fileName={viewerState.fileName} />}
          {viewerState.status === 'empty' && (
            <p className="empty-state__note">
              The laps come first here: lap and sector times, a large track map, and every channel along a lap. Nothing is
              requested from a map provider until a session is open.
            </p>
          )}
        </div>
      </main>
    );
  }

  const open = viewerState.activity as Activity;
  // AV-1303: lines need a position and a time at the same points.
  const timed = !route.isEmpty && timing.samples.length >= 2;
  const hasChannels = charted ? Object.values(charted.aligned.has).some(Boolean) : false;
  const topSpeed = speedScale?.top;
  // AV-1402: the G-G diagram where the laps have both G channels, the sector grid where there are sector lines.
  const grid = timed && sectorGrid(timing.result);

  return (
    <main className="viewer track-session">
      {liveRegion}
      <div className="track-session__content">
        <section className="box track-header" aria-label="Session">
          <header className="track-header__top">
            <div>
              <h2 className="summary__title" id={ACTIVITY_TITLE_ID} tabIndex={-1}>
                {activityTitle(open)}
              </h2>
              <p className="summary__source">{open.source.fileName ?? fileName ?? 'Open session'}</p>
            </div>
            <div className="track-header__actions">
              <label className="summary__sport-label" htmlFor={`${colorId}-sport`}>
                Sport
              </label>
              <select
                id={`${colorId}-sport`}
                className="select"
                value={open.metadata.sport ?? 'unknown'}
                onChange={(event) => setSport(event.target.value as ActivitySport)}
              >
                {(Object.keys(ACTIVITY_SPORT_LABELS) as ActivitySport[]).map((sport) => (
                  <option key={sport} value={sport}>
                    {ACTIVITY_SPORT_LABELS[sport]}
                  </option>
                ))}
              </select>
              <button type="button" className="button" onClick={clear}>
                Close session
              </button>
            </div>
          </header>
          <StatGrid stats={trackSessionStats(open, timing.result, topSpeed, unitSystem)} variant="lead" />
          <WarningList warnings={open.warnings} />
        </section>

        {!timed && (
          <p className="box laps__note" data-testid="no-timed-route">
            {!route.isEmpty
              ? 'This file has positions but no times, so laps cannot be timed. Open a log that records the time of each position.'
              : open.streams.hasTime
                ? 'This file has times but no positions, so there is no track to draw and no lap to time on one. Open a log that records where the car was.'
                : 'This file has no times or positions to time laps by, so there is no track to draw and no lap to chart.'}
          </p>
        )}

        <div className={timed ? 'track-session__main has-laps' : 'track-session__main'}>
          {!route.isEmpty && (
            <section className="box box--map track-session__map" aria-label="Track map">
              <Suspense fallback={<MapPlaceholder reason="loading" />}>
                <ActivityMap
                  route={route}
                  // The amber lap would cover the colours on a circuit, so it waits while the route is coloured.
                  lapRoute={effectiveColorBy === 'plain' ? lapRoute : undefined}
                  focusRoute={cornerRoute}
                  marker={marker}
                  basemapEnabled={basemapEnabled}
                  onRouteHover={handleRouteHover}
                  onRouteClick={timingDrawing ? undefined : setSelectedPoint}
                  onMapClick={timingDrawing ? placeTimingPoint : undefined}
                  timingLines={timingLines}
                  comparisonLines={effectiveColorBy === 'gap' ? undefined : comparison.active?.lines}
                  comparisonMarkers={charted?.markerPoints}
                  colorSegments={colorSegments}
                  drawing={timingDrawing !== undefined}
                  onCenterChange={setTimingMapCenter}
                  units={unitSystem}
                  description="Map of the track with its timing lines. The charts below step along the selected lap with the arrow keys."
                />
              </Suspense>
              <div className="track-session__colour">
                <label htmlFor={colorId}>Colour by</label>{' '}
                <select id={colorId} className="select" value={effectiveColorBy} onChange={(event) => setColorBy(event.target.value as ColorBy)}>
                  <option value="plain">Plain</option>
                  {speedScale && <option value="speed">Speed</option>}
                  {aligned && <option value="gap">Gap to the reference lap</option>}
                </select>
                {effectiveColorBy !== 'plain' && <ColourLegend by={effectiveColorBy} speeds={speedScale} gap={gap} units={unitSystem} />}
                {comparison.active && effectiveColorBy !== 'gap' && <ComparisonLegend comparison={comparison.active} />}
              </div>
            </section>
          )}

          {timed && (
            <section className="box track-session__laps" id="track-lap-timing" aria-label="Laps">
              <LapTimingPanel key={open.id} timing={timing} comparison={comparison} chartsElsewhere />
            </section>
          )}
        </div>

        {timed && charted && (
          <section className="box" aria-label="Corners">
            <h3 className="laps__title">Corners</h3>
            {corners.length > 0 ? (
              <CornerTable
                corners={corners}
                aligned={charted.aligned}
                reference={charted.reference.legend}
                compared={comparedLegend}
                units={unitSystem}
                selected={selectedCorner?.number}
                onSelect={(number) => setPickedCorner(number === undefined ? undefined : { aligned: alignedKey, number })}
              />
            ) : (
              <p className="laps__note" data-testid="no-corners">
                {hasSpeed(charted.aligned.rows)
                  ? `No corner found on this lap: the speed never falls by ${toDisplaySpeed(CORNER_MIN_DROP_MPS, unitSystem).toFixed(0)} ${speedUnitLabel(unitSystem)} and rises again.`
                  : 'No speed along this lap to find corners by.'}
              </p>
            )}
          </section>
        )}

        {timed && (
          <section className="box" aria-label="Charts along the lap">
            <h3 className="laps__title">Charts along the lap</h3>
            {selectedCorner && (
              <p className="laps__note" data-testid="corner-zoom-note">
                Zoomed to corner {selectedCorner.number}: {formatDistance(selectedCorner.startMeters, unitSystem)} to {formatDistance(selectedCorner.endMeters, unitSystem)} along the lap.
                {!cornerRoute && ' The map keeps its view: this lap is not of the route it shows.'}
              </p>
            )}
            {charted && hasChannels ? (
              <LapComparisonCharts comparison={charted} units={unitSystem} stretch={chartWindow} />
            ) : (
              <p className="laps__note" data-testid="no-lap-charts">
                {charted
                  ? 'This file records no speed, throttle, brake, RPM, gear or G to chart along a lap.'
                  : timing.result.laps.length === 0
                    ? 'Draw a start/finish line across the track in Lap timing to time laps and chart one.'
                    : 'No timed lap to chart: the laps here have a recording gap or no time.'}
              </p>
            )}
          </section>
        )}

        {(grid || showGg) && (
          <div className="track-session__analysis">
            {charted && showGg && (
              <section className="box" aria-label="G-G diagram">
                <GgDiagram aligned={charted.aligned} reference={charted.reference.legend} compared={comparedLegend} units={unitSystem} />
              </section>
            )}
            {grid && (
              <section className="box" aria-label="Sector grid">
                <h3 className="laps__title">Sector grid</h3>
                <SectorGrid result={timing.result} />
              </section>
            )}
          </div>
        )}

        <TrackSessionLinks activity={open} lapRange={selectedLap?.range} lapName={selectedLap?.name} />
      </div>
    </main>
  );
}
