import { useEffect, useId, useRef, useState } from 'react';
import type { Gate, LatLon } from '../domain/laps/gates';
import { MAX_SECTOR_LINES, gateLengthMeters } from '../domain/laps/gates';
import {
  findSavedSetFor,
  newLineSetId,
  removeLineSet,
  saveLineSet,
  type SavedLineSet,
} from '../domain/laps/savedLines';
import { lapName as lapLabel } from '../domain/laps/timing';
import { MISSING, formatGap, formatLapTime } from '../domain/units';
import { useInteractionStore } from '../state/interactionStore';
import { useLapTimingStore, type LineKey } from '../state/lapTimingStore';
import type { LapTiming } from './useLapTiming';
import { LapComparisonCharts } from './LapComparisonCharts';
import type { LapComparisonView } from './useLapComparison';
import { countedCrossings, timingSamples } from '../domain/laps/crossings';
import { timeLaps } from '../domain/laps/timing';
import { parseActivityFile } from '../parsers';
import { LOG_TEXT_EXTENSIONS, SUPPORTED_FORMATS } from '../parsers/detectFormat';
import { toActivityError } from '../domain/errors';

export { formatGap, formatLapTime };

/** "±0.05 s at 10 Hz": how closely a moment of the log can be placed. */
export function formatPrecision(precision: { seconds: number; hz: number }): string {
  const seconds = precision.seconds < 0.01 ? precision.seconds.toFixed(3) : precision.seconds.toFixed(2);
  return `±${seconds} s at ${Math.round(precision.hz * 10) / 10} Hz`;
}

const lineName = (key: LineKey, mode: 'circuit' | 'pointToPoint'): string =>
  key === 'start'
    ? mode === 'pointToPoint' ? 'Start line' : 'Start/finish line'
    : key === 'finish' ? 'Finish line' : `Sector line ${Number(key.slice('sector:'.length)) + 1}`;

function EndFields({ lineKey, gate, name }: { lineKey: LineKey; gate: Gate; name: string }) {
  const setEnd = useLapTimingStore((state) => state.setEnd);
  const field = (end: 'a' | 'b', axis: 'lat' | 'lon') => {
    const value = gate[end][axis].toFixed(6);
    return (
      <input
        key={value}
        type="text"
        inputMode="decimal"
        className="lap-timing__coordinate"
        defaultValue={value}
        aria-label={`${name}, end ${end === 'a' ? 'A' : 'B'} ${axis === 'lat' ? 'latitude' : 'longitude'}`}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur();
        }}
        onBlur={(event) => {
          const typed = event.currentTarget.value.trim();
          const next = Number(typed.replace(',', '.'));
          // Tabbing through a field changes nothing.
          if (typed !== value && typed !== '' && Number.isFinite(next)) {
            setEnd(lineKey, end, { ...gate[end], [axis]: next });
          }
          // A value the line cannot take goes back to what it was.
          event.currentTarget.value = value;
        }}
      />
    );
  };
  return (
    <span className="lap-timing__ends">
      <span>A {field('a', 'lat')} {field('a', 'lon')}</span>
      <span>B {field('b', 'lat')} {field('b', 'lon')}</span>
    </span>
  );
}

export interface LapTimingPanelProps {
  timing: LapTiming;
  comparison: LapComparisonView;
  /** AV-1401. The page draws the comparison's charts itself (the Track session's *Charts along the lap*). */
  chartsElsewhere?: boolean;
}

const OTHER_ACCEPT = [...SUPPORTED_FORMATS, ...LOG_TEXT_EXTENSIONS].map((extension) => `.${extension}`).join(',');
const refKey = (ref: { session: string; position: number }) => `${ref.session}:${ref.position}`;
const parseRef = (key: string) => {
  const [session, position] = key.split(':');
  return { session: session === 'other' ? ('other' as const) : ('this' as const), position: Number(position) };
};

/**
 * AV-1303 (TD-111). Lap timing: the lines the reader draws on the map, and the laps they make. The
 * logger's own laps are the default for a motorsport log that states them.
 */
export function LapTimingPanel({ timing, comparison, chartsElsewhere = false }: LapTimingPanelProps) {
  const store = useLapTimingStore();
  const { mode, start, finish, sectors, drawing, mapCenter } = store;
  const comparing = useLapTimingStore((state) => state.comparison);
  const [otherNote, setOtherNote] = useState<string | undefined>();
  const [otherReading, setOtherReading] = useState(false);
  const otherInput = useRef<HTMLInputElement>(null);
  /** A file still being read when the lines change, the panel goes or another file is chosen is no longer wanted. */
  const otherAttempt = useRef(0);
  const otherAbort = useRef<AbortController | undefined>(undefined);
  const compareId = useId();
  const selectedLapIndex = useInteractionStore((state) => state.selectedLapIndex);
  const setSelectedLapIndex = useInteractionStore((state) => state.setSelectedLapIndex);
  const hoveredPointIndex = useInteractionStore((state) => state.hoveredPointIndex);
  const unitSystem = useInteractionStore((state) => state.unitSystem);
  // Offered once, as the activity opens: the saved set whose start line its route crosses.
  const [offer, setOffer] = useState<SavedLineSet | undefined>(() => findSavedSetFor(timing.samples));
  const saved = useLapTimingStore((state) => state.saved);
  const noteId = useId();
  // The pressed control often goes with what it did; focus stays in the panel (TD-056).
  const rootRef = useRef<HTMLElement>(null);
  const keepFocus = (action: () => void) => () => {
    const pressed = document.activeElement;
    const root = pressed?.closest<HTMLElement>('.lap-timing');
    action();
    // Only when the pressed control went with what it did.
    setTimeout(() => {
      if (pressed && !pressed.isConnected) root?.focus({ preventScroll: true });
    }, 0);
  };
  const { result } = timing;
  const usingLines = timing.source === 'lines';

  // A new activity starts with no lines, and is offered the ones saved for its place.
  useEffect(() => {
    store.reset();
    store.refreshSaved();
    return () => useLapTimingStore.getState().reset();
    // Once per mount: the page keys this panel by the activity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Lines are saved when a set is drawn or changed (and dropped when its start line is removed).
  useEffect(() => {
    // Read from the store, not this render: a new activity's panel starts after a reset.
    const { savedId, setSavedId, refreshSaved, mode, start, finish, sectors } = useLapTimingStore.getState();
    if (!start) {
      if (savedId) {
        removeLineSet(savedId);
        setSavedId(undefined);
        refreshSaved();
      }
      return;
    }
    const id = savedId ?? newLineSetId();
    if (!savedId) setSavedId(id);
    saveLineSet(id, { mode, start, finish, sectors });
    refreshSaved();
  }, [mode, start, finish, sectors]);

  // Escape puts the pen down.
  useEffect(() => {
    if (!drawing) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      const inside = rootRef.current?.contains(document.activeElement);
      useLapTimingStore.getState().cancelDraw();
      if (inside) setTimeout(() => rootRef.current?.focus({ preventScroll: true }), 0);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [drawing]);

  // Lines changed, so the picked-out lap may not exist any more.
  useEffect(() => {
    if (usingLines) setSelectedLapIndex(undefined);
  }, [usingLines, mode, start, finish, sectors, setSelectedLapIndex]);

  // A comparison whose laps are gone (a lap that is not timed now) closes rather than showing nothing.
  useEffect(() => {
    if (comparing && !comparison.active) useLapTimingStore.getState().closeComparison();
  }, [comparing, comparison.active]);

  // Leaving drops a file still being read; the lines it would be timed by are gone with the page.
  const dropOtherRead = () => {
    otherAttempt.current += 1;
    otherAbort.current?.abort();
    setOtherReading(false);
  };
  useEffect(() => () => void (otherAttempt.current += 1, otherAbort.current?.abort()), []);
  // The lines it would be timed by changed, or timing by lines ended: a file still being read is let go.
  useEffect(() => {
    if (otherAbort.current) dropOtherRead();
  }, [usingLines, mode, start, finish]);

  const addOtherSession = async (file: File) => {
    otherAbort.current?.abort();
    const abort = new AbortController();
    otherAbort.current = abort;
    const attempt = (otherAttempt.current += 1);
    setOtherNote(undefined);
    setOtherReading(true);
    try {
      const { activity: opened } = await parseActivityFile(file, { signal: abort.signal });
      const now = useLapTimingStore.getState();
      // Lines changed, or another file was chosen, while this was read.
      if (attempt !== otherAttempt.current || !now.start) return;
      const route = timingSamples(opened.points);
      if (countedCrossings(route, now.start).length === 0) {
        setOtherNote(`That session does not cross this ${now.mode === 'pointToPoint' ? 'start' : 'start/finish'} line.`);
      } else if (!timeLaps(route, { mode: now.mode, start: now.start, finish: now.finish, sectors: now.sectors }).laps.some((lap) => lap.seconds !== undefined)) {
        setOtherNote('That session crosses the line but has no lap timed by these lines.');
      } else {
        now.setOther({ fileName: file.name, activity: opened });
      }
    } catch (error) {
      if (attempt === otherAttempt.current) setOtherNote(toActivityError(error, 'unsupported_format').message);
    } finally {
      if (attempt === otherAttempt.current) setOtherReading(false);
    }
  };

  const readout = timing.readoutAt(hoveredPointIndex);
  const lines: { key: LineKey; gate: Gate }[] = [
    ...(start ? [{ key: 'start' as const, gate: start }] : []),
    ...(mode === 'pointToPoint' && finish ? [{ key: 'finish' as const, gate: finish }] : []),
    ...sectors.map((gate, k) => ({ key: `sector:${k}` as const, gate })),
  ];
  const sectorCount = sectors.length + 1;
  const showSectors = usingLines && sectors.length > 0;
  const drawingName = drawing ? lineName(drawing.key, mode) : undefined;
  const place = (target: LatLon | undefined) => target && store.placePoint(target);

  return (
    <section className="lap-timing" aria-label="Lap timing" ref={rootRef} tabIndex={-1}>
      <h3 className="laps__title">Lap timing</h3>

      {offer && (
        <div className="lap-timing__offer" role="group" aria-label="Saved lines for this place">
          <p>Use the lines saved for this place?</p>
          <button
            type="button"
            className="button"
            onClick={keepFocus(() => {
              store.load(offer);
              store.setSource('lines');
              setOffer(undefined);
            })}
          >
            Use
          </button>{' '}
          <button type="button" className="button" onClick={keepFocus(() => setOffer(undefined))}>
            Not now
          </button>
        </div>
      )}

      {timing.hasLoggerLaps && (
        <fieldset className="lap-timing__group">
          <legend>Laps from</legend>
          <label>
            <input type="radio" name="lap-source" checked={!usingLines} onChange={() => store.setSource('file')} /> Laps from the file
          </label>{' '}
          <label>
            <input type="radio" name="lap-source" checked={usingLines} onChange={() => store.setSource('lines')} /> My lines
          </label>
        </fieldset>
      )}

      {usingLines && (
        <>
          <fieldset className="lap-timing__group">
            <legend>Mode</legend>
            <label>
              <input type="radio" name="lap-mode" checked={mode === 'circuit'} onChange={() => store.setMode('circuit')} /> Circuit
            </label>{' '}
            <label>
              <input type="radio" name="lap-mode" checked={mode === 'pointToPoint'} onChange={() => store.setMode('pointToPoint')} /> Point to point
            </label>
          </fieldset>

          <div className="lap-timing__actions">
            <button type="button" className="button" onClick={() => store.beginDraw('start')}>
              {mode === 'pointToPoint' ? 'Draw start line' : 'Draw start/finish line'}
            </button>
            {mode === 'pointToPoint' && (
              <button type="button" className="button" onClick={() => store.beginDraw('finish')}>
                Draw finish line
              </button>
            )}
            <button
              type="button"
              className="button"
              disabled={sectors.length >= MAX_SECTOR_LINES}
              onClick={() => store.beginDraw(`sector:${sectors.length}`)}
            >
              Add a sector line
            </button>
          </div>

          {drawing && (
            <div className="lap-timing__drawing" role="status">
              <p>
                Drawing the {drawingName?.toLowerCase()}: {drawing.pending ? 'press the map for its second end.' : 'press the map for its first end.'}{' '}
                Press Escape to cancel.
              </p>
              <button type="button" className="button" onClick={keepFocus(() => place(mapCenter))} disabled={!mapCenter}>
                Place at the map&rsquo;s centre
              </button>{' '}
              <button type="button" className="button" onClick={keepFocus(store.cancelDraw)}>
                Cancel
              </button>
            </div>
          )}

          {lines.length > 0 && (
            <ul className="lap-timing__lines" aria-label="Timing lines">
              {lines.map(({ key, gate }) => (
                <li key={key}>
                  <strong>{lineName(key, mode)}</strong> ({Math.round(gateLengthMeters(gate))} m)
                  <EndFields lineKey={key} gate={gate} name={lineName(key, mode)} />
                  <button type="button" className="button" onClick={() => store.beginDraw(key)} aria-label={`Move ${lineName(key, mode)}`}>
                    Move
                  </button>{' '}
                  <button type="button" className="button" onClick={keepFocus(() => store.remove(key))} aria-label={`Remove ${lineName(key, mode)}`}>
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      {result.laps.length > 0 ? (
        <div className="laps__scroll">
          <table className="laps__table lap-timing__table" aria-describedby={noteId}>
            <thead>
              <tr>
                <th scope="col">Lap</th>
                <th scope="col">Time</th>
                {showSectors && Array.from({ length: sectorCount }, (_, k) => <th scope="col" key={k}>Sector {k + 1}</th>)}
              </tr>
            </thead>
            <tbody>
              {result.laps.map((lap, position) => {
                const index = timing.selectionIndexes[position];
                const canHighlight = index !== undefined && timing.highlightable.has(index);
                const isSelected = index !== undefined && index === selectedLapIndex;
                return (
                  <tr key={position} className={isSelected ? 'laps__row is-selected' : 'laps__row'} data-lap-position={position}>
                    <th scope="row">
                      {canHighlight ? (
                        <button
                          type="button"
                          className="laps__select"
                          aria-pressed={isSelected}
                          aria-label={`Highlight ${lapLabel(lap).toLowerCase()}`}
                          onClick={() => setSelectedLapIndex(isSelected ? undefined : index)}
                        >
                          {lapLabel(lap)}
                        </button>
                      ) : (
                        <span className="laps__number">{lapLabel(lap)}</span>
                      )}
                    </th>
                    <td>
                      {lap.seconds === undefined ? <span title={lap.note}>{lap.note ? 'Not timed' : MISSING}</span> : formatLapTime(lap.seconds)}
                      {position === result.bestLap && <strong className="lap-timing__best"> (best)</strong>}
                    </td>
                    {showSectors &&
                      Array.from({ length: sectorCount }, (_, k) => (
                        <td key={k}>
                          {formatLapTime(lap.sectors[k])}
                          {lap.sectors[k] !== undefined && result.bestSectors[k]?.lap === position && <strong className="lap-timing__best"> (best)</strong>}
                        </td>
                      ))}
                  </tr>
                );
              })}
              {result.theoreticalBest !== undefined && (
                <tr className="lap-timing__theoretical">
                  <th scope="row">Theoretical best</th>
                  <td>{formatLapTime(result.theoreticalBest)}</td>
                  {Array.from({ length: sectorCount }, (_, k) => (
                    <td key={k}>{formatLapTime(result.bestSectors[k]?.seconds)}</td>
                  ))}
                </tr>
              )}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="laps__note">
          {usingLines
            ? mode === 'pointToPoint'
              ? 'Draw a start line and a finish line across the track to time a run.'
              : 'Draw a start/finish line across the track to time laps.'
            : 'The file states no laps with times.'}
        </p>
      )}

      {result.laps.length > 0 && (
        <p className="laps__note" id={noteId}>
          {result.precision ? `Times are good to ${formatPrecision(result.precision)}. ` : ''}
          Out and in laps, and laps with a recording gap, are not timed.
          {!usingLines && ' Sectors need lines: choose My lines.'}
        </p>
      )}

      {(comparison.canOpen || (usingLines && start && comparison.options.length > 0)) && (
        <section className="lap-compare" aria-label="Compare laps">
          <h4 className="laps__title">Compare laps</h4>
          {!comparing && comparison.defaults && (
            <button
              type="button"
              className="button"
              onClick={keepFocus(() => store.openComparison({ ...comparison.defaults!, markers: 'distance' }))}
            >
              Compare laps
            </button>
          )}
          {comparing && (
            <div className="lap-compare__choose">
              {(['reference', 'compared'] as const).map((role) => (
                <label key={role}>
                  {role === 'reference' ? 'Reference' : 'Compared'}{' '}
                  <select
                    value={refKey(comparing[role])}
                    onChange={(event) => store.changeComparison({ [role]: parseRef(event.target.value) })}
                  >
                    <optgroup label="This session">
                      {comparison.options.filter((option) => option.ref.session === 'this').map((option) => (
                        <option key={refKey(option.ref)} value={refKey(option.ref)}>
                          {option.label}, {formatLapTime(option.seconds)}
                        </option>
                      ))}
                    </optgroup>
                    {comparison.otherName && (
                      <optgroup label={`Other session: ${comparison.otherName}`}>
                        {comparison.options.filter((option) => option.ref.session === 'other').map((option) => (
                          <option key={refKey(option.ref)} value={refKey(option.ref)}>
                            {option.label}, {formatLapTime(option.seconds)}
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                </label>
              ))}
              <fieldset className="lap-timing__group">
                <legend>Markers move</legend>
                <label>
                  <input type="radio" name={`compare-markers-${compareId}`} checked={comparing.markers === 'distance'} onChange={() => store.changeComparison({ markers: 'distance' })} /> By distance
                </label>{' '}
                <label>
                  <input type="radio" name={`compare-markers-${compareId}`} checked={comparing.markers === 'time'} onChange={() => store.changeComparison({ markers: 'time' })} /> By time
                </label>
              </fieldset>
              <button type="button" className="button" onClick={keepFocus(store.closeComparison)}>
                Close
              </button>
            </div>
          )}
          {usingLines && start && (
            <div className="lap-compare__other">
              <input
                ref={otherInput}
                type="file"
                hidden
                accept={OTHER_ACCEPT}
                data-testid="compare-session-input"
                aria-label="File of the other session"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = '';
                  if (file) void addOtherSession(file);
                }}
              />
              <button type="button" className="button" disabled={otherReading} onClick={() => otherInput.current?.click()}>
                Compare with another session…
              </button>
              {comparison.otherName && (
                <span>
                  {' '}Other session: <strong>{comparison.otherName}</strong>{' '}
                  <button type="button" className="button" aria-label={`Remove other session ${comparison.otherName}`} onClick={keepFocus(store.removeOther)}>
                    Remove
                  </button>
                </span>
              )}
              <p className="laps__note" aria-live="polite">
                {otherReading ? 'Reading the other session in this tab…' : (otherNote ?? 'The file is read in this tab and kept in memory only; it is not saved or sent.')}
              </p>
            </div>
          )}
          {comparison.active && !chartsElsewhere && <LapComparisonCharts comparison={comparison.active} units={unitSystem} />}
        </section>
      )}

      <p className="laps__note lap-timing__readout" data-testid="lap-delta">
        {readout
          ? readout.isBest
            ? `Lap ${readout.lapNumber}, ${Math.round(readout.meters)} m in: the best lap.`
            : `Lap ${readout.lapNumber}, ${Math.round(readout.meters)} m in: ${formatGap(readout.gapSeconds)} to the best lap, on for ${formatLapTime(readout.predictedSeconds)}.`
          : result.bestLap !== undefined
            ? 'Point at a timed lap on the map or a chart to see its gap to the best lap.'
            : ''}
      </p>

      {saved.length > 0 && (
        <div className="lap-timing__saved">
          <h4 className="laps__title">Saved lines</h4>
          <ul aria-label="Saved lines">
            {saved.map((set) => {
              const where = `${set.start.a.lat.toFixed(4)}, ${set.start.a.lon.toFixed(4)}`;
              return (
                <li key={set.id}>
                  {set.mode === 'pointToPoint' ? 'Point to point' : 'Circuit'}, {set.sectors.length} sector line{set.sectors.length === 1 ? '' : 's'}, near {where}{' '}
                  <button
                    type="button"
                    className="button"
                    aria-label={`Remove saved lines near ${where}`}
                    onClick={keepFocus(() => {
                      removeLineSet(set.id);
                      if (useLapTimingStore.getState().savedId === set.id) store.setSavedId(undefined);
                      store.refreshSaved();
                      setOffer((current) => (current?.id === set.id ? undefined : current));
                    })}
                  >
                    Remove
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
