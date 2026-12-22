import { Suspense, lazy, useCallback, useMemo, useState } from 'react';
import type { FeatureCollection, Point } from 'geojson';
import { useLocation, useNavigate } from 'react-router-dom';
import { ROUTES } from './routes';
import { useKmlLayersStore } from '../state/kmlLayersStore';
import { WarningList } from '../components/ErrorPanel';
import { ElevationProfile } from '../components/ElevationProfile';
import { MapPlaceholder } from '../components/MapPlaceholder';
import { PlannedTrackExport } from '../components/PlannedTrackExport';
import { TrackMerge, type PlannedTrackOutcome } from '../components/TrackMerge';
import type { EditPointProperties } from '../components/ActivityMap';
import type { Activity } from '../domain/activity';
import { EMPTY_ROUTE_GEOMETRY, activityToRouteGeoJSON, pointToGeoJSON } from '../domain/geojson';
import type { MergeSource } from '../domain/mergeTracks';
import {
  appendJump,
  beginsStretch,
  draftFromActivity,
  draftToActivity,
  discardRuns,
  mergedSectionBounds,
  sectionBounds,
  stretchLengths,
  type DraftPlace,
  type DraftResult,
  type DraftSection,
  type RouteDraft,
} from '../domain/routeDraft';
import { formatDistance, type UnitSystem } from '../domain/units';
import { useInteractionStore } from '../state/interactionStore';
import { useRouteDraftStore } from '../state/routeDraftStore';

// The map is a megabyte of MapLibre; loaded when a draft needs drawing, as the
// viewer loads it when a file does.
const ActivityMap = lazy(() =>
  import('../components/ActivityMap').then((module) => ({ default: module.ActivityMap })),
);

/** Whether the last files sent to the planned track could all be taken. */
type Intake = { status: 'idle' } | { status: 'error'; fileName: string; message: string; code: string };

/**
 * AV-1106. What the last append was: which file, how many points, and the
 * first of them. Only that is remembered; where the jump is, how long it is
 * and whether it is still a break are read from the draft as it is now, so a
 * join, a move or an undo can never leave the notice describing a track that
 * no longer exists.
 */
interface Appended {
  draftId: string;
  fileName: string;
  firstId: string;
  added: number;
}

/**
 * What a press on the map does: selects the point pressed (the default, so a
 * stray press never changes the track), adds a point at the end once the
 * reader turns that on, or moves the selected one.
 */
type ClickMode = 'select' | 'add' | 'move';
/** Move needs a selected point: without one, a press selects again. */
const withoutSelection = (mode: ClickMode): ClickMode => (mode === 'move' ? 'select' : mode);
/** An empty track has nothing to select: a press there can only mean a first point. */
const startingMode = (draft: RouteDraft | undefined): ClickMode => (draft?.points.length === 0 ? 'add' : 'select');

const KIND_LABEL: Record<RouteDraft['kind'], string> = {
  blank: 'A new planned track',
  copied: 'Copied from a track',
  appended: 'Built from imported tracks',
};

const NO_MARKER = pointToGeoJSON(undefined);

/**
 * AV-1102 / AV-1104 / AV-1105. Where planned tracks are made: a page of its
 * own, reached from Tools. Route editing does not happen in the viewer, which
 * shows what was recorded.
 *
 * It holds one draft (`RouteDraft`, AV-1101) in memory. A draft arrives by
 * handoff from the viewer, or is started here — blank, or from a track file,
 * which is also all a reload leaves, since the handoff does not survive one.
 *
 * Editing (AV-1104) is by hand and by straight lines: a press on the map adds
 * a point at the end of the track or moves the one picked out, and the same
 * can be typed as coordinates. A point can also be dragged with Shift
 * held; a drag has no keyboard form, so press-to-move and typing stay. Every edit goes through the model's own
 * operation, so a refused place is explained and changes nothing.
 *
 * A section (AV-1105) is marked from the selected point — where it starts,
 * where it ends — shown on the map before anything happens to it, and then
 * discarded with the cut joined or kept as a gap. Every edit can be taken
 * back: there are no confirmation dialogs, there is Undo.
 */
export function RouteBuilderPage() {
  const draft = useRouteDraftStore((state) => state.draft);
  const navigate = useNavigate();
  /** Files are open on the KML layers page: it can be gone back to, and take this track. */
  const kmlOpen = useKmlLayersStore((state) => state.project.sources.length > 0);
  const addTrackToKml = useKmlLayersStore((state) => state.addTrack);
  /** What became of the elevation of a track handed over by the KML layers page. */
  const handedOver = useLocation().state as { draftId?: string; elevationNote?: string } | null;
  const canUndo = useRouteDraftStore((state) => state.history.length > 0);
  const startBlank = useRouteDraftStore((state) => state.startBlank);
  const importTrack = useRouteDraftStore((state) => state.importTrack);
  const setDraft = useRouteDraftStore((state) => state.setDraft);
  const addPointToDraft = useRouteDraftStore((state) => state.addPoint);
  const removePointFromDraft = useRouteDraftStore((state) => state.removePoint);
  const movePointInDraft = useRouteDraftStore((state) => state.movePoint);
  const discardSectionsOfDraft = useRouteDraftStore((state) => state.discardSections);
  const joinBeforeInDraft = useRouteDraftStore((state) => state.joinBefore);
  const splitBeforeInDraft = useRouteDraftStore((state) => state.splitBefore);
  const undo = useRouteDraftStore((state) => state.undo);
  const clear = useRouteDraftStore((state) => state.clear);
  const unitSystem = useInteractionStore((state) => state.unitSystem);
  const basemapEnabled = useInteractionStore((state) => state.basemapEnabled);

  const [intake, setIntake] = useState<Intake>({ status: 'idle' });
  /** A recording is open in Add tracks, with no planned track yet. */
  const [recording, setRecording] = useState(false);
  const [appended, setAppended] = useState<Appended | undefined>(undefined);
  // A joined track starts as a preview. Editing is an explicit choice, so a
  // map press after an import cannot silently add a point to the route.
  const [editingDraftId, setEditingDraftId] = useState<string | undefined>();
  const joinedDraft = draft !== undefined && (draft.kind === 'appended' || draft.sources.length > 1);
  const editing = !joinedDraft || editingDraftId === draft?.id;
  /*
   * What the reader picked out, what a press on the map does, and the marks
   * of a section. All belong to one draft: a selection outlives nothing — a
   * point removed, or a draft replaced, is no longer selected — and losing the
   * selection by any road (deselect, remove, start over) puts the map back to
   * adding, so the next press cannot move something the reader did not pick.
   * Validity is derived, not synced, so there is never a render in between.
   */
  const [wanted, setWanted] = useState<{
    draftId?: string;
    id?: string;
    mode: ClickMode;
    fromId?: string;
    toId?: string;
    /** Sections already marked and set aside, to be discarded with the one being marked. */
    kept?: DraftSection[];
  }>({ mode: 'select' });
  const sameDraft = draft !== undefined && wanted.draftId === draft.id;
  const has = (id: string | undefined) =>
    sameDraft && id !== undefined && draft.points.some((point) => point.id === id) ? id : undefined;
  const selectedId = has(wanted.id);
  const mode: ClickMode = !sameDraft ? startingMode(draft) : selectedId ? wanted.mode : withoutSelection(wanted.mode);
  const markFrom = has(wanted.fromId);
  const markTo = has(wanted.toId);
  const marks = useMemo<DraftSection | undefined>(
    () => (markFrom && markTo ? { fromId: markFrom, toId: markTo } : undefined),
    [markFrom, markTo],
  );
  const kept = useMemo(() => {
    if (!draft || !sameDraft) return [];
    const ids = new Set(draft.points.map((point) => point.id));
    return (wanted.kept ?? []).filter((held) => ids.has(held.fromId) && ids.has(held.toId));
  }, [wanted.kept, draft, sameDraft]);
  const allSections = useMemo(() => (marks ? [...kept, marks] : kept), [kept, marks]);
  /** Why the last edit was refused, or what the last discard did. Shown, never blocking. */
  const [notice, setNotice] = useState<string | undefined>(undefined);

  // Nothing of a previous draft's state carries into this one: ids restart at
  // `p0` for every draft, so a mark left behind would otherwise name a point
  // in a track it was never made on. Every write starts from a clean slate
  // when the draft has changed.
  const forThisDraft = useCallback(
    (current: typeof wanted) =>
      current.draftId === draft?.id ? current : { draftId: draft?.id, mode: startingMode(draft) },
    [draft],
  );
  // Selecting keeps the mode only while a selection was live; coming from no
  // selection (after a remove, a deselect, a new draft) always starts in add.
  const setSelectedId = useCallback(
    (id: string | undefined) =>
      setWanted((current) => {
        const scoped = forThisDraft(current);
        return {
          ...scoped,
          draftId: draft?.id,
          id,
          mode: id !== undefined && selectedId !== undefined ? scoped.mode : withoutSelection(scoped.mode),
        };
      }),
    [draft?.id, selectedId, forThisDraft],
  );
  const setMode = (next: ClickMode) =>
    setWanted((current) => ({ ...forThisDraft(current), draftId: draft?.id, mode: next }));
  const setMarks = (fromId: string | undefined, toId: string | undefined) =>
    setWanted((current) => ({ ...forThisDraft(current), draftId: draft?.id, fromId, toId }));
  /** Sets the marked section aside, so another can be marked and both discarded together. */
  const keepSection = () =>
    marks && setWanted((current) => ({ ...forThisDraft(current), draftId: draft?.id, fromId: undefined, toId: undefined, kept: [...kept, marks] }));
  const clearSections = () =>
    setWanted((current) => ({ ...forThisDraft(current), draftId: draft?.id, fromId: undefined, toId: undefined, kept: [] }));

  const track = useMemo(() => (draft ? draftToActivity(draft) : undefined), [draft]);
  /** AV-1503. The chart's cursor, kept with the draft's activity it was read from so an edit cannot leave it on another track. */
  const [hover, setHover] = useState<{ track: Activity; index: number }>();
  /** A place clicked on the elevation chart, for the map to centre on. A new object each click, so the same place centres again. */
  const [centerOn, setCenterOn] = useState<{ lat: number; lon: number }>();
  const hoverMarker = useMemo(
    () => (track?.ok && hover?.track === track.value ? pointToGeoJSON(track.value.points[hover.index]) : NO_MARKER),
    [track, hover],
  );
  const route = useMemo(
    () => (track?.ok ? activityToRouteGeoJSON(track.value) : EMPTY_ROUTE_GEOMETRY),
    [track],
  );
  const section = useMemo(() => {
    if (!draft || !marks) return undefined;
    const bounds = sectionBounds(draft, marks);
    if (!bounds.ok) return undefined;
    return { ...bounds.value, count: bounds.value.end - bounds.value.start + 1 };
  }, [draft, marks]);
  /** Every section to be discarded: the kept ones and the one marked now, overlaps merged. */
  const selection = useMemo(() => {
    if (!draft || allSections.length === 0) return undefined;
    const merged = mergedSectionBounds(draft, allSections);
    if (!merged.ok) return undefined;
    // Each range its own stretch in the preview, so no line is drawn between them.
    const points = merged.value.flatMap(({ start, end }, range) =>
      draft.points.slice(start, end + 1).map((point) => ({ ...point, segmentIndex: range })),
    );
    const preview = draftToActivity({ ...draft, points });
    const runs = discardRuns(draft, allSections);
    return {
      ranges: merged.value,
      // What a discard removes: the points between the marks, never the marks.
      count: runs.ok ? runs.value.reduce((sum, run) => sum + run.end - run.start + 1, 0) : 0,
      // Drawn as the lap layer is: in its own colour, without moving the camera.
      geometry: preview.ok ? activityToRouteGeoJSON(preview.value) : EMPTY_ROUTE_GEOMETRY,
    };
  }, [draft, allSections]);
  // The handles carry the section too: the line above needs two points to
  // draw, and a one-point section would otherwise be "shown" by nothing.
  const editPoints = useMemo(
    () => editing ? draftPointsToGeoJSON(draft, selectedId, selection?.ranges) : undefined,
    [draft, selectedId, selection, editing],
  );

  const report = (result: DraftResult<RouteDraft>): boolean => {
    setNotice(result.ok ? undefined : result.error.message);
    return result.ok;
  };

  const addPoint = (place: DraftPlace) => {
    const result = addPointToDraft(place);
    if (report(result) && result.ok) {
      setSelectedId(result.value.points[result.value.points.length - 1]?.id);
    }
  };

  const handleMapClick = useCallback(
    (place: { lat: number; lon: number }) => {
      if (mode === 'move' && selectedId) {
        report(movePointInDraft(selectedId, place));
        return;
      }
      if (mode !== 'add') return;
      const result = addPointToDraft(place);
      if (report(result) && result.ok) {
        setSelectedId(result.value.points[result.value.points.length - 1]?.id);
      }
    },
    // `report` only sets state, so it is not a dependency worth tracking.
    [mode, selectedId, movePointInDraft, addPointToDraft, setSelectedId],
  );
  const handlePointClick = useCallback((id: string) => setSelectedId(id), [setSelectedId]);
  const handlePointMove = useCallback(
    (id: string, place: { lat: number; lon: number }) => {
      if (report(movePointInDraft(id, place))) setSelectedId(id);
    },
    [movePointInDraft, setSelectedId],
  );
  /*
   * In select mode a press on the route line picks the nearest point, so a
   * point is found by pressing near it, handle or not. The route's point
   * indices are the draft's: the preview activity numbers its points in
   * draft order.
   */
  const handleRouteClick = useCallback(
    (pointIndex: number | undefined) => {
      const id = pointIndex === undefined ? undefined : draft?.points[pointIndex]?.id;
      if (id) setSelectedId(id);
    },
    [draft, setSelectedId],
  );

  const discard = (keepGap: boolean) => {
    if (!selection) return;
    const result = discardSectionsOfDraft(allSections, { keepGap });
    if (!result.ok) {
      setNotice(result.error.message);
      return;
    }
    const cuts = allSections.length;
    setNotice(
      `Discarded ${selection.count} point${selection.count === 1 ? '' : 's'}${cuts > 1 ? ` from ${cuts} sections` : ''}. ${
        keepGap
          ? 'The marked points stay, with a gap between them.'
          : 'The marked points stay, joined by a straight line.'
      } Undo takes it back.`,
    );
    clearSections();
  };

  const undoLast = () => {
    if (!undo()) return;
    setNotice('The last edit was taken back.');
    // A selection or a mark on a point the restored draft does not have is
    // dropped now, not left to be found valid again later. (The store also
    // never reuses an id after an undo; this keeps the page honest on its own.)
    // From what was *live* before the undo, not what was stored: a selection
    // that removal had already ended (and its move mode with it) must not come
    // back with the point, or the next press would move a point nobody picked.
    const restored = useRouteDraftStore.getState().draft;
    const exists = (id: string | undefined) =>
      id !== undefined && restored?.points.some((point) => point.id === id) ? id : undefined;
    const id = exists(selectedId);
    setWanted({
      draftId: draft?.id,
      id,
      mode: id ? mode : withoutSelection(mode),
      fromId: exists(markFrom),
      toId: exists(markTo),
      kept: kept.filter((held) => exists(held.fromId) && exists(held.toId)),
    });
  };

  /**
   * Files for the planned track, already read by Add tracks, in the order they
   * were added. They were picked for the planned track open then (or for none):
   * if it has been replaced since — a route copy of a recording, a blank track,
   * Start over — they were meant for a track that is gone, and are not added.
   */
  const addToPlannedTrack = (sources: MergeSource[], forDraftId: string | undefined): PlannedTrackOutcome | undefined => {
    if (useRouteDraftStore.getState().draft?.id !== forDraftId) return undefined;
    const outcome: PlannedTrackOutcome = { added: [], notAdded: [] };
    let failure: Intake | undefined;
    let last: Appended | undefined;
    let appendedAny = false;
    for (const { fileName, activity } of sources) {
      const before = useRouteDraftStore.getState().draft;
      const result = importTrack(activity);
      if (!result.ok) {
        failure = { status: 'error', fileName, message: result.error.message, code: result.error.code };
        outcome.notAdded.push(fileName);
        continue;
      }
      outcome.added.push(fileName);
      if (!before) continue;
      appendedAny = true;
      const jump = appendJump(before, result.value);
      last = jump
        ? { draftId: result.value.id, fileName, firstId: jump.firstId, added: result.value.points.length - before.points.length }
        : undefined;
    }
    const now = useRouteDraftStore.getState().draft;
    if (appendedAny && now) {
      // A joined track starts as a preview again: editing it is a choice.
      setEditingDraftId(undefined);
      setWanted({ draftId: now.id, mode: 'select' });
    }
    setAppended(last);
    setIntake(failure ?? { status: 'idle' });
    return outcome;
  };

  const editMergedActivity = (activity: Activity): string | undefined => {
    const result = draftFromActivity(activity);
    if (!result.ok) return result.error.message;
    setDraft(result.value);
    setEditingDraftId(result.value.id);
    setWanted({ draftId: result.value.id, mode: 'select' });
    setNotice(undefined);
    requestAnimationFrame(() => document.querySelector('[aria-label="Draft map"]')?.scrollIntoView?.());
    return undefined;
  };

  // The append notice, read from the current draft: the first appended point
  // and the point now before it, how far apart they are, and whether a line
  // joins them. Gone when the point is gone or nothing precedes it.
  const appendedNow = useMemo(() => {
    if (!draft || !appended || appended.draftId !== draft.id) return undefined;
    const at = draft.points.findIndex((point) => point.id === appended.firstId);
    if (at <= 0) return undefined;
    const jump = appendJump({ ...draft, points: draft.points.slice(0, at) }, draft);
    if (!jump) return undefined;
    return { ...appended, ...jump, joined: !beginsStretch(draft, appended.firstId) };
  }, [draft, appended]);

  return (
    <main className="page">
      <div className="page__inner">
        {draft || recording ? (
          // The page keeps its name for a screen reader, and for the focus after a navigation.
          <h2 className="visually-hidden">Route Builder</h2>
        ) : (
          <header className="page__header">
            <h2 className="page__title">Route Builder</h2>
            <p className="page__intro">
              Plan a track: start a blank one, or begin from a GPX, FIT, TCX or KML route, then add,
              move and remove points by hand, or cut a whole section out. It is built in this browser
              tab; nothing is uploaded, stored or sent anywhere.
            </p>
          </header>
        )}

        {kmlOpen && (
          <section className="prose" aria-label="KML layers">
            <p className="video__actions">
              <button type="button" className="button" onClick={() => navigate(ROUTES.kmlLayers)}>
                Back to KML layers
              </button>
              {draft && (
                <button
                  type="button"
                  className="button"
                  title="Add this route to the open KML files as a new track"
                  // A line needs two points in one stretch.
                  disabled={!route.featureCollection.features.length}
                  onClick={() => {
                    if (!track?.ok) return;
                    addTrackToKml(track.value, draft.name?.trim() || 'Planned track');
                    navigate(ROUTES.kmlLayers);
                  }}
                >
                  Send to KML layers as a new track
                </button>
              )}
            </p>
          </section>
        )}

        {!draft && (
          <section className="prose" aria-label="Start a track">
            <p className="video__actions">
              <button type="button" className="button button--primary" onClick={() => startBlank()}>
                Start a blank track
              </button>
            </p>
          </section>
        )}

        {intake.status === 'error' && (
          <section className="prose" aria-label="Track not imported">
            <h3 className="prose__title">{intake.fileName} could not be imported</h3>
            <p role="alert" data-error-code={intake.code}>
              {intake.code === 'no_route_points'
                ? `It has no route to add: ${intake.message}`
                : intake.message}
            </p>
            {draft && <p>Nothing of it was added to the planned track.</p>}
            <p>
              <button type="button" className="button" onClick={() => setIntake({ status: 'idle' })}>
                Try another file
              </button>
            </p>
          </section>
        )}

        {draft && (
          <>
            <DraftSummary
              draft={draft}
              track={track?.ok ? track.value : undefined}
              units={unitSystem}
              onClear={clear}
            />

            {handedOver?.elevationNote && handedOver.draftId === draft.id && <p role="status">{handedOver.elevationNote}</p>}

            {track?.ok && (
              <ElevationProfile
                activity={track.value}
                units={unitSystem}
                emptyText="This route has no elevation"
                onHoverPoint={(index) => setHover(index === undefined ? undefined : { track: track.value, index })}
                onSelectPoint={(index) => {
                  const point = index === undefined ? undefined : track.value.points[index];
                  if (point?.lat !== undefined && point.lon !== undefined) setCenterOn({ lat: point.lat, lon: point.lon });
                }}
              />
            )}

            <section className="box" aria-label="Draft map">
              {!editing && (
                <div className="prose">
                  <p>This joined track is a preview. Map clicks do not change it.</p>
                  <button type="button" className="button" onClick={() => setEditingDraftId(draft.id)}>
                    Edit this track
                  </button>
                </div>
              )}
              <Suspense fallback={<MapPlaceholder reason="loading" />}>
                <ActivityMap
                  route={route}
                  lapRoute={selection?.geometry}
                  marker={hoverMarker}
                  centerOn={centerOn}
                  basemapEnabled={basemapEnabled}
                  editPoints={editPoints}
                  onPointClick={editing ? handlePointClick : undefined}
                  onPointMove={editing ? handlePointMove : undefined}
                  onMapClick={editing && mode !== 'select' ? handleMapClick : undefined}
                  onRouteClick={editing && mode === 'select' ? handleRouteClick : undefined}
                  fitKey={draft.id}
                />
              </Suspense>
            </section>

            {editing && <PointEditor
              draft={draft}
              selectedId={selectedId}
              mode={mode}
              notice={notice}
              canUndo={canUndo}
              marks={{ fromId: markFrom, toId: markTo }}
              section={section}
              keptCount={kept.length}
              selection={selection}
              onSelect={setSelectedId}
              onMode={setMode}
              onAdd={addPoint}
              onMove={(id, place) => report(movePointInDraft(id, place))}
              onRemove={(id) => report(removePointFromDraft(id))}
              onJoin={(id) => report(joinBeforeInDraft(id))}
              onSplit={(id) => report(splitBeforeInDraft(id))}
              onMark={setMarks}
              onKeep={keepSection}
              onClearSections={clearSections}
              onDiscard={discard}
              onUndo={undoLast}
            />}

            <PlannedTrackExport draft={draft} />
          </>
        )}

        {appendedNow && (
          <div className="editor__selected" role="status" aria-label="Last track added">
            <span className="route-draft__appended">
              {`Added ${appendedNow.added} point${appendedNow.added === 1 ? '' : 's'} from ${appendedNow.fileName}. `}
              {appendedNow.joined
                ? `It is joined to the point before it: the ${formatDistance(appendedNow.meters, unitSystem)} between them is drawn and counted.`
                : appendedNow.far
                  ? `It starts ${formatDistance(appendedNow.meters, unitSystem)} from the point before it — far apart, so it is a stretch of its own and nothing is drawn or counted across the jump. If it is one road, join them.`
                  : `It starts ${formatDistance(appendedNow.meters, unitSystem)} from the point before it, as a stretch of its own; nothing is drawn or counted across the jump until you join them.`}
            </span>
            {editing && <button
              type="button"
              className="button"
              onClick={() => setSelectedId(appendedNow.firstId)}
            >
              Select the join
            </button>}
          </div>
        )}

        <TrackMerge onEditActivity={editMergedActivity} draftId={draft?.id} onPlannedTrack={addToPlannedTrack} onRecording={setRecording} />
      </div>
    </main>
  );
}

/** The draft's points as map features, the selected one flagged for the layer's paint. */
function draftPointsToGeoJSON(
  draft: RouteDraft | undefined,
  selectedId: string | undefined,
  sections: readonly { start: number; end: number }[] | undefined,
): FeatureCollection<Point, EditPointProperties> {
  const features = (draft?.points ?? []).map((point, index) => ({
    type: 'Feature' as const,
    geometry: { type: 'Point' as const, coordinates: [point.lon, point.lat] },
    properties: {
      id: point.id,
      selected: point.id === selectedId,
      inSection: sections?.some((range) => index >= range.start && index <= range.end) ?? false,
    },
  }));
  return { type: 'FeatureCollection', features };
}

/** A typed coordinate, or `NaN` for anything that is not a number — which the model refuses. */
function readNumber(text: string): number {
  const trimmed = text.trim();
  return trimmed === '' ? Number.NaN : Number(trimmed);
}

interface SectionView {
  start: number;
  end: number;
  count: number;
}

function PointEditor({
  draft,
  selectedId,
  mode,
  notice,
  canUndo,
  marks,
  section,
  keptCount,
  selection,
  onSelect,
  onMode,
  onAdd,
  onMove,
  onRemove,
  onJoin,
  onSplit,
  onMark,
  onKeep,
  onClearSections,
  onDiscard,
  onUndo,
}: {
  draft: RouteDraft;
  selectedId: string | undefined;
  mode: ClickMode;
  notice: string | undefined;
  canUndo: boolean;
  marks: { fromId: string | undefined; toId: string | undefined };
  section: SectionView | undefined;
  keptCount: number;
  selection: { ranges: readonly unknown[]; count: number } | undefined;
  onSelect: (id: string | undefined) => void;
  onMode: (mode: ClickMode) => void;
  onAdd: (place: DraftPlace) => void;
  onMove: (id: string, place: DraftPlace) => void;
  onRemove: (id: string) => void;
  onJoin: (id: string) => void;
  onSplit: (id: string) => void;
  onMark: (fromId: string | undefined, toId: string | undefined) => void;
  onKeep: () => void;
  onClearSections: () => void;
  onDiscard: (keepGap: boolean) => void;
  onUndo: () => void;
}) {
  const [addLat, setAddLat] = useState('');
  const [addLon, setAddLon] = useState('');
  const [addElevation, setAddElevation] = useState('');
  const [keepGap, setKeepGap] = useState(false);

  const selectedIndex = selectedId ? draft.points.findIndex((p) => p.id === selectedId) : -1;
  const selected = selectedIndex >= 0 ? draft.points[selectedIndex] : undefined;
  const indexOf = (id: string | undefined) =>
    id === undefined ? -1 : draft.points.findIndex((p) => p.id === id);
  const startsStretch = selected ? beginsStretch(draft, selected.id) : false;

  const submitAdd = (event: React.FormEvent) => {
    event.preventDefault();
    const elevation = addElevation.trim() === '' ? undefined : readNumber(addElevation);
    onAdd({
      lat: readNumber(addLat),
      lon: readNumber(addLon),
      ...(elevation !== undefined ? { elevationMeters: elevation } : {}),
    });
  };

  const selectByOffset = (offset: number) => {
    if (draft.points.length === 0) return;
    const base = selectedIndex === -1 ? (offset > 0 ? -1 : draft.points.length) : selectedIndex;
    const next = (base + offset + draft.points.length) % draft.points.length;
    onSelect(draft.points[next]?.id);
  };

  return (
    <section className="prose editor" aria-label="Edit points">
      <h3 className="prose__title">Edit points</h3>

      <fieldset className="editor__modes">
        <legend className="summary__label">A press on the map</legend>
        <label className="editor__mode">
          <input
            type="radio"
            name="map-click"
            value="select"
            checked={mode === 'select'}
            onChange={() => onMode('select')}
          />
          selects the nearest point
        </label>
        <label className="editor__mode">
          <input
            type="radio"
            name="map-click"
            value="add"
            checked={mode === 'add'}
            onChange={() => onMode('add')}
          />
          adds a point at the end, extending the track
        </label>
        <label className="editor__mode">
          <input
            type="radio"
            name="map-click"
            value="move"
            checked={mode === 'move'}
            disabled={!selected}
            onChange={() => onMode('move')}
          />
          moves the selected point there
        </label>
      </fieldset>
      <p className="editor__status">To drag a point on the map, hold Shift and drag it with the left button.</p>

      <form className="editor__fields" onSubmit={submitAdd} aria-label="Add a point by coordinates">
        <label className="editor__field">
          <span className="summary__label">Latitude</span>
          <input
            className="input"
            inputMode="decimal"
            value={addLat}
            onChange={(e) => setAddLat(e.target.value)}
          />
        </label>
        <label className="editor__field">
          <span className="summary__label">Longitude</span>
          <input
            className="input"
            inputMode="decimal"
            value={addLon}
            onChange={(e) => setAddLon(e.target.value)}
          />
        </label>
        <label className="editor__field">
          <span className="summary__label">Elevation (m, optional)</span>
          <input
            className="input"
            inputMode="decimal"
            value={addElevation}
            onChange={(e) => setAddElevation(e.target.value)}
          />
        </label>
        <button type="submit" className="button">
          Add point
        </button>
      </form>

      <div className="editor__selected">
        <span className="summary__label">
          {selected
            ? `Selected: point ${selectedIndex + 1} of ${draft.points.length}`
            : draft.points.length > 0
              ? `No point selected (${draft.points.length} in the track)`
              : 'No points yet'}
        </span>
        <button
          type="button"
          className="button"
          onClick={() => selectByOffset(-1)}
          disabled={draft.points.length === 0}
        >
          Previous point
        </button>
        <button
          type="button"
          className="button"
          onClick={() => selectByOffset(1)}
          disabled={draft.points.length === 0}
        >
          Next point
        </button>
        {selected && (
          <>
            <button type="button" className="button" onClick={() => onRemove(selected.id)}>
              Remove point
            </button>
            <button type="button" className="button" onClick={() => onSelect(undefined)}>
              Deselect
            </button>
          </>
        )}
      </div>

      {selected && (
        // Keyed by the point and where it is, so the fields start from the
        // point's own place each time the selection or the point changes.
        <MoveForm
          key={`${selected.id}:${selected.lat}:${selected.lon}`}
          lat={selected.lat}
          lon={selected.lon}
          onMove={(place) => onMove(selected.id, place)}
        />
      )}

      {selected && selectedIndex > 0 && (
        // A stretch is where a line is drawn without a break. An import starts
        // its own; whether the end of one track and the start of the next are
        // really one road is the reader's to say (TD-048).
        <div className="editor__selected">
          <span className="summary__label">
            {startsStretch
              ? 'This point begins a stretch: no line joins it to the point before.'
              : 'This point continues the stretch from the point before.'}
          </span>
          {startsStretch ? (
            <button type="button" className="button" onClick={() => onJoin(selected.id)}>
              Join to the point before
            </button>
          ) : (
            <button type="button" className="button" onClick={() => onSplit(selected.id)}>
              Start a new stretch here
            </button>
          )}
        </div>
      )}

      <div className="editor__selected" role="group" aria-label="Section">
        <span className="summary__label">
          {section
            ? `Section: points ${section.start + 1} to ${section.end + 1} (${section.count} point${section.count === 1 ? '' : 's'}), shown on the map`
            : marks.fromId
              ? `Section starts at point ${indexOf(marks.fromId) + 1}; mark where it ends`
              : marks.toId
                ? `Section ends at point ${indexOf(marks.toId) + 1}; mark where it starts`
                : keptCount > 0
                  ? 'Mark another section, or discard the ones set aside.'
                  : 'Section: none marked. Select a point and mark where a section starts and ends.'}
        </span>
        {keptCount > 0 && (
          <span className="summary__label">
            {`${keptCount} more section${keptCount === 1 ? '' : 's'} set aside: ${selection?.count ?? 0} points in all to discard`}
          </span>
        )}
        {selected && (
          <>
            <button type="button" className="button" onClick={() => onMark(selected.id, marks.toId)}>
              Section starts here
            </button>
            <button type="button" className="button" onClick={() => onMark(marks.fromId, selected.id)}>
              Section ends here
            </button>
          </>
        )}
        {section && (
          <button type="button" className="button" onClick={onKeep}>
            Add another section
          </button>
        )}
        {(marks.fromId || marks.toId || keptCount > 0) && (
          <button type="button" className="button" onClick={onClearSections}>
            Clear marks
          </button>
        )}
        {selection && (
          <>
            <label className="editor__mode">
              <input
                type="checkbox"
                checked={keepGap}
                onChange={(event) => setKeepGap(event.target.checked)}
              />
              keep a gap where the section was
            </label>
            <button type="button" className="button" onClick={() => onDiscard(keepGap)}>
              {keptCount + (section ? 1 : 0) > 1 ? `Discard ${keptCount + (section ? 1 : 0)} sections` : 'Discard section'}
            </button>
          </>
        )}
      </div>

      <p className="editor__status" role="status">
        {notice ??
          (mode === 'move' && selected
            ? `Press the map to move point ${selectedIndex + 1} there.`
            : mode === 'add'
              ? 'Press the map to add a point at the end of the track, or type a place above. To move a point without dragging, select it, choose "moves the selected point there" and press the map, or type its new place.'
              : 'Press a point on the map to select it. To extend the track, choose "adds a point" above. To move a point without dragging, select it, choose "moves the selected point there" and press the map, or type its new place.')}
      </p>

      <p className="video__actions">
        <button type="button" className="button" onClick={onUndo} disabled={!canUndo}>
          Undo last edit
        </button>
      </p>
    </section>
  );
}

/**
 * Where to move the selected point, typed. Its fields start from the point's
 * place (the parent keys it by that), so a small correction is a small edit.
 */
function MoveForm({
  lat,
  lon,
  onMove,
}: {
  lat: number;
  lon: number;
  onMove: (place: DraftPlace) => void;
}) {
  const [moveLat, setMoveLat] = useState(String(lat));
  const [moveLon, setMoveLon] = useState(String(lon));

  return (
    <form
      className="editor__fields"
      aria-label="Move the selected point"
      onSubmit={(event) => {
        event.preventDefault();
        onMove({ lat: readNumber(moveLat), lon: readNumber(moveLon) });
      }}
    >
      <label className="editor__field">
        <span className="summary__label">Latitude</span>
        <input
          className="input"
          inputMode="decimal"
          value={moveLat}
          onChange={(e) => setMoveLat(e.target.value)}
        />
      </label>
      <label className="editor__field">
        <span className="summary__label">Longitude</span>
        <input
          className="input"
          inputMode="decimal"
          value={moveLon}
          onChange={(e) => setMoveLon(e.target.value)}
        />
      </label>
      <button type="submit" className="button">
        Move point
      </button>
    </form>
  );
}

function DraftSummary({
  draft,
  track,
  units,
  onClear,
}: {
  draft: RouteDraft;
  /** The draft as an activity, computed once by the page for the map and this summary alike. */
  track: Activity | undefined;
  units: UnitSystem;
  onClear: () => void;
}) {
  const segments = stretchLengths(draft.points).length;

  return (
    <section className="prose" aria-label="Planned track">
      <h3 className="prose__title">{draft.name}</h3>
      <dl className="summary__grid">
        <div className="summary__stat">
          <dt className="summary__label">Started as</dt>
          <dd className="summary__value">{KIND_LABEL[draft.kind]}</dd>
        </div>
        <div className="summary__stat">
          <dt className="summary__label">Points</dt>
          <dd className="summary__value">{draft.points.length}</dd>
        </div>
        {draft.points.length > 0 && (
          <div className="summary__stat">
            <dt className="summary__label">Stretches</dt>
            <dd className="summary__value">{segments}</dd>
          </div>
        )}
        {track && (
          <div className="summary__stat">
            <dt className="summary__label">Distance</dt>
            <dd className="summary__value">{formatDistance(track.derived?.distanceMeters, units)}</dd>
          </div>
        )}
      </dl>
      {draft.points.length === 0 && (
        <p>
          This track has no points yet. Press the map, or type a place below, to add the first
          one; or import a route to begin from.
        </p>
      )}
      {draft.sources.length > 0 && (
        // File names are the reader's and can be anything: a long one with no
        // space in it must wrap, not push a phone screen sideways.
        <ul className="route-draft__sources">
          {draft.sources.map((source) => (
            <li key={source.id}>
              {source.fileName ?? source.name ?? 'A track'}: {source.usedPointCount} of{' '}
              {source.sourcePointCount} points used
            </li>
          ))}
        </ul>
      )}
      {track && <WarningList warnings={track.warnings} />}
      <p>
        This draft is held in memory in this tab and is gone on a reload.
      </p>
      <p className="video__actions">
        <button type="button" className="button" onClick={onClear}>
          Start over
        </button>
      </p>
    </section>
  );
}
