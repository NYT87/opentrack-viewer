import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import type { Feature, FeatureCollection } from 'geojson';
import { createPortal } from 'react-dom';
import { useNavigate, useOutletContext } from 'react-router-dom';
import { download } from '../components/ExportPanel';
import { FileDropZone } from '../components/FileDropZone';
import { MapPlaceholder } from '../components/MapPlaceholder';
import { ElevationProfile } from '../components/ElevationProfile';
import { Modal } from '../components/Modal';
import {
  addLayer,
  addPointFeature,
  addTrackFile,
  splitLineAt,
  addSource,
  allLines,
  deleteLayers,
  deleteSource,
  renameSource,
  renameFeature,
  reorderFeature,
  deleteFeatures,
  exportKml,
  joinTracks,
  lineColor,
  POINT_COLOR,
  mergeLayers,
  moveLinePoint,
  removeLinePoint,
  setLineCoords,
  moveTicked,
  openKml,
  splitTracks,
  type KmlFeature,
  type KmlLayer,
  type KmlProject,
  type MoveTarget,
} from '../kml/kmlLayers';
import type { KmlCoord } from '../kml/kmlGeometry';
import type { Activity } from '../domain/activity';
import { exportActivity, safeFileStem } from '../exporters';
import { isZip, readKmz } from '../kml/kmz';
import { activityToKmlLines, pickedLinesToActivity } from '../kml/kmlActivity';
import { parseActivityFile } from '../parsers';
import { SUPPORTED_FORMATS } from '../parsers/detectFormat';
import { fillElevations } from '../elevation/terrainElevation';
import { draftFromActivity } from '../domain/routeDraft';
import { useInteractionStore } from '../state/interactionStore';
import { useKmlLayersStore } from '../state/kmlLayersStore';
import { useRouteDraftStore } from '../state/routeDraftStore';
import type { ShellContext } from './AppShell';
import { ROUTES } from './routes';

const KmlMap = lazy(() => import('../components/KmlMap').then((m) => ({ default: m.KmlMap })));

/** Google My Maps takes at most this many layers per map. */
const MY_MAPS_LAYER_LIMIT = 10;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
/** The target popup's words, per action. */
const PICK = {
  move: { title: 'Move ticked items', action: 'Move', label: (n: number) => `Move ${plural(n, 'ticked item')} to` },
  merge: { title: 'Merge ticked layers', action: 'Merge', label: (n: number) => `Merge ${plural(n, 'ticked layer')} into` },
  join: { title: 'Join into a track', action: 'Join', label: (n: number) => `Add the track joined from ${plural(n, 'picked line')} to` },
  split: { title: 'Split shared roads', action: 'Split', label: (n: number) => `Put the pieces of ${plural(n, 'picked line')} in` },
};
/** The popup's choice that makes a new group to put the result in. */
const NEW_FILE = 'newfile';
/** Each kind's glyph and name; drawn in the colour the map uses for it. */
const GEOM_ICON: Record<KmlFeature['geom'], { d: string; label: string }> = {
  Line: { d: 'M3 17l6-6 4 4 8-8', label: 'Line' },
  Point: { d: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z', label: 'Point' },
  Other: { d: 'M12 3l9 7-3 11H6L3 10z', label: 'Other shape, not drawn on the map' },
};
const geomColor = (f: KmlFeature) => (f.geom === 'Line' ? lineColor(f.id) : f.geom === 'Point' ? POINT_COLOR : undefined);

const PLUS = 'M12 5v14M5 12h14';
const DOWNLOAD = 'M12 3v12M7 10l5 5 5-5M5 21h14';
const TRASH = 'M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 11v6M14 11v6';

/** A stroked 24×24 glyph, drawn like the Settings button's. */
function Icon({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d={d} />
    </svg>
  );
}

/** Enter in a name box commits it, as leaving the box does. */
const blurOnEnter = (e: React.KeyboardEvent<HTMLInputElement>) => {
  if (e.key === 'Enter') e.currentTarget.blur();
};

/** Downloads `project` as one KML, named after `source` (its file name, or a section heading). */
function saveKml(project: KmlProject, source: string) {
  const name = source.split(' · ')[0]!.replace(/\.km[lz]$/i, '');
  download(new Blob([exportKml(project, name)], { type: 'application/vnd.google-earth.kml+xml' }), `${name}.kml`);
}

/** A loop, not `Math.min(...all)`: spreading 150k+ points overflows the call stack. */
export function boxOf(coords: KmlCoord[]): [number, number, number, number] {
  const box: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [lon, lat] of coords) {
    box[0] = Math.min(box[0], lon!);
    box[1] = Math.min(box[1], lat!);
    box[2] = Math.max(box[2], lon!);
    box[3] = Math.max(box[3], lat!);
  }
  return box;
}

/**
 * KML layers: open several KML files (Google My Maps exports, say), regroup
 * their folders, cut tracks where they share a road, join pieces into a new
 * track, and save each file as KML. Ported from the kml4dummies proof of
 * concept. Nothing leaves the tab but map tiles.
 */
export function KmlLayersPage() {
  // Closing the files starts the page afresh, with every selection and dialog of theirs gone.
  return <KmlLayers key={useKmlLayersStore((state) => state.session)} />;
}

function KmlLayers() {
  const headerSlot = useOutletContext<ShellContext>().uploadSlot;
  const closeAll = useKmlLayersStore((state) => state.clear);
  /** Open while the reader confirms closing the files. */
  const [closing, setClosing] = useState(false);
  const basemapEnabled = useInteractionStore((state) => state.basemapEnabled);
  const unitSystem = useInteractionStore((state) => state.unitSystem);
  const navigate = useNavigate();
  const importTrack = useRouteDraftStore((state) => state.importTrack);
  const clearDraft = useRouteDraftStore((state) => state.clear);
  /** AV-1504. Open while the reader chooses what to do with the draft the Route Builder already holds. */
  const [handOver, setHandOver] = useState(false);
  /** Elevation being looked up for the hand-over; stopped when the page is left. */
  const [lookingUp, setLookingUp] = useState(false);
  const lookup = useRef<AbortController>(undefined);
  useEffect(() => () => lookup.current?.abort(), []);
  /** AV-1503. The chart's cursor, kept with the activity it was read from so an edit cannot leave it on another track. */
  const [hover, setHover] = useState<{ track: unknown; index: number }>();
  const { project, selLines, links, pointEdits, update } = useKmlLayersStore();
  const setProject = (next: KmlProject | ((p: KmlProject) => KmlProject)) => update('project', next);
  const setSelLines = (next: number[] | ((s: number[]) => number[])) => update('selLines', next);
  const [notes, setNotes] = useState<string[]>([]);
  const [tol, setTol] = useState('20');
  const [removeOriginals, setRemoveOriginals] = useState(false);
  const [moveTarget, setMoveTarget] = useState('');
  /** Which action the target popup is open for. */
  const [picking, setPicking] = useState<keyof typeof PICK>();
  /** The point pressed on the map, highlighted in the list. */
  const [highlight, setHighlight] = useState<number>();
  /** A place right-clicked on the map, while its name and layer are chosen. */
  const [placing, setPlacing] = useState<{ at: [number, number]; name: string; line?: { id: number; name: string } }>();
  /** The point selected on the picked line. */
  const [selPoint, setSelPoint] = useState<{ id: number; index: number }>();
  /** The line the Edit points panel is open for. */
  const [panelFor, setPanelFor] = useState<number>();
  const editButton = useRef<HTMLButtonElement>(null);
  /** Where the arrow keys put an item, for a screen reader. */
  const [moved, setMoved] = useState('');
  const mapRef = useRef<HTMLElement>(null);
  // Back from another page, the map opens on what is picked, or on everything.
  const [view, setView] = useState<{ key: number; box: [number, number, number, number] } | undefined>(() => {
    const features = project.layers.flatMap((l) => l.features);
    const picked = features.filter((f) => selLines.includes(f.id));
    const coords = (picked.length ? picked : features).flatMap((f) => f.coords ?? []);
    return coords.length ? { key: 0, box: boxOf(coords) } : undefined;
  });
  /** A place clicked on the elevation chart, for the map to centre on; a new array each click, so the same place centres again. */
  const [centerOn, setCenterOn] = useState<[number, number]>();

  // AV-1502 (TD-117): where the focus goes after an item is deleted, best first; the first one still on the page
  // wins. Never the file's delete button: a second Enter there would take the whole file.
  const focusAfter = useRef<string[]>([]);
  useEffect(() => {
    const keys = focusAfter.current;
    focusAfter.current = [];
    for (const key of keys) {
      const el = Array.from(document.querySelectorAll<HTMLElement>('[data-del]')).find((x) => x.dataset.del === key);
      if (el) return el.focus();
    }
  }, [project]);

  const lines = allLines(project);
  const liveSel = selLines.filter((id) => lines.some((x) => x.feature.id === id));

  // The one line picked has a handle on each point. Only while shown: otherwise they would float over nothing.
  const edited = liveSel.length === 1 ? lines.find(({ feature: f, layer: l }) => f.id === liveSel[0] && !f.hidden && !l.hidden)?.feature : undefined;
  const panelOpen = !!edited && panelFor === edited.id;
  // A split leaves the first half shorter than the selection.
  const selected = edited && selPoint?.id === edited.id ? Math.min(selPoint.index, edited.coords!.length - 1) : undefined;
  const editIndex = selected ?? 0;
  // Only while the line is as that edit left it: once split or deleted, there is nothing to take back.
  const lastEdit = pointEdits.at(-1);
  const canUndoEdit = !!lastEdit && lines.some((x) => x.feature.id === lastEdit.id && x.feature.coords === lastEdit.after);

  /** Every edit goes through here. */
  const commit = (next: KmlProject, notice?: string) => {
    setProject(next);
    setNotes(notice ? [notice] : []);
  };
  const updateLayer = (id: number, change: (l: KmlLayer) => KmlLayer) =>
    setProject((p) => ({ ...p, layers: p.layers.map((l) => (l.id === id ? change(l) : l)) }));
  /** A layer's tick sets all its items'; an item's tick sets the layer's to "any item ticked". */
  const tickLayer = (id: number, on: boolean) =>
    updateLayer(id, (l) => ({ ...l, hidden: !on, features: l.features.map((f) => ({ ...f, hidden: !on })) }));
  const tickItem = (layerId: number, id: number, on: boolean) =>
    updateLayer(layerId, (l) => {
      const features = l.features.map((f) => (f.id === id ? { ...f, hidden: !on } : f));
      return { ...l, features, hidden: features.every((f) => f.hidden) };
    });
  const fitTo = (coords: KmlCoord[]) => coords.length && setView((v) => ({ key: (v?.key ?? 0) + 1, box: boxOf(coords) }));

  /** Brings the map into view on an item: a line whole, a point in the centre at the zoom there is. */
  const showOnMap = (f: KmlFeature) => {
    if (f.geom === 'Line') fitTo(f.coords!);
    else setCenterOn([f.coords![0]![0]!, f.coords![0]![1]!]);
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    mapRef.current?.scrollIntoView?.({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
  };

  const openFiles = async (files: File[]) => {
    const { session } = useKmlLayersStore.getState();
    // AV-1501 (TD-116). A KMZ (by name, or by its ZIP signature, so a KMZ saved as .kml still opens) is unpacked to its KML.
    const reads = await Promise.all(
      files.map(async (file): Promise<{ text: string; others?: number; error?: string; activity?: Activity }> => {
        let kmz = false;
        try {
          // Not KML: a track file (GPX, TCX, FIT…), read by the viewer's own parsers.
          if (!/\.km[lz]$/i.test(file.name) && !isZip(new Uint8Array(await file.slice(0, 4).arrayBuffer()))) {
            return { text: '', activity: (await parseActivityFile(file)).activity };
          }
          kmz = /\.kmz$/i.test(file.name) || isZip(new Uint8Array(await file.slice(0, 4).arrayBuffer()));
          return kmz ? await readKmz(file) : { text: await file.text() };
        } catch (error) {
          return { text: '', error: (kmz || !/\.kml$/i.test(file.name)) && error instanceof Error ? error.message : 'the file could not be read' };
        }
      }),
    );
    // The project as it is now, not when the files were dropped: an edit made
    // while a big file was being read is kept.
    if (useKmlLayersStore.getState().session !== session) return;
    let next = useKmlLayersStore.getState().project;
    /** Refusals and the notes on what a KMZ's other files become. */
    const refused: string[] = [];
    const found: { file: string; href: string }[] = [];
    const added: KmlCoord[] = [];
    files.forEach((file, i) => {
      try {
        const read = reads[i]!;
        if (read.error !== undefined) throw new Error(read.error);
        const before = next.layers.length;
        if (read.activity) {
          const lines = activityToKmlLines(read.activity);
          if (!lines.some((l) => l.length >= 2)) throw new Error('it has no track to draw');
          next = addTrackFile(next, file.name, read.activity.metadata.name ?? file.name, lines);
          for (const l of lines) for (const c of l) added.push(c);
          return;
        }
        const opened = openKml(next, read.text, file.name);
        if (read.others) refused.push(`${file.name}: its other files (images, icons, other KMLs) are not kept; it is saved as KML.`);
        next = opened.project;
        found.push(...opened.links.map((href) => ({ file: file.name, href })));
        // A loop, not a spread: one long track can hold more points than a call takes arguments.
        for (const l of next.layers.slice(before)) for (const f of l.features) for (const c of f.coords ?? []) added.push(c);
      } catch (error) {
        refused.push(`${file.name} could not be read: ${error instanceof Error ? error.message : String(error)}`);
      }
    });
    commit(next);
    setNotes(refused);
    update('links', (l) => [...l, ...found]);
    fitTo(added);
  };

  const coordsOf = (p: KmlProject, id: number) => allLines(p).find((x) => x.feature.id === id)?.feature.coords;
  /** Commits an edit of a line's points, kept for Undo. */
  const editLine = (id: number, change: (p: KmlProject) => KmlProject) => {
    const held = useKmlLayersStore.getState().project;
    const before = coordsOf(held, id);
    if (!before) return;
    const next = change(held);
    update('pointEdits', (edits) => [...edits, { id, before, after: coordsOf(next, id)! }]);
    commit(next);
  };
  const movePoint = (id: number, index: number, at: [number, number]) => editLine(id, (p) => moveLinePoint(p, id, index, at));
  const removePoint = (id: number, index: number) => {
    const count = coordsOf(project, id)!.length;
    if (count <= 2) return commit(project, 'A track needs two points: delete the whole track instead.');
    editLine(id, (p) => removeLinePoint(p, id, index));
    // The next point takes its place, so another press goes on along the track.
    setSelPoint({ id, index: Math.min(index, count - 2) });
  };
  const undoEdit = () => {
    if (!lastEdit) return;
    update('pointEdits', (edits) => edits.slice(0, -1));
    commit(setLineCoords(project, lastEdit.id, lastEdit.before));
  };

  // Delete (Backspace is the key a Mac calls delete) removes the selected point, unless a text field or a dialog has it.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const index = panelOpen ? editIndex : selected;
      if ((e.key !== 'Delete' && e.key !== 'Backspace') || e.repeat || !edited || index === undefined) return;
      if (e.target instanceof Element && e.target.closest('input:not([type="checkbox"], [type="range"]), select, textarea')) return;
      if (document.querySelector('[role="dialog"]')) return;
      e.preventDefault();
      removePoint(edited.id, index);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  /** `at`: a place on the line, or the number of one of its points. */
  const splitLine = (line: { id: number; name: string }, at: KmlCoord | number) => {
    const next = splitLineAt(project, line.id, at);
    commit(next, next === project ? 'That is the end of the track: there is nothing to split.' : `Split ${line.name} in two.`);
  };

  /** Drags an item's row by its grip: it takes its place among the others as the pointer passes their middles. */
  const dragItem = (e: React.PointerEvent<HTMLElement>, id: number) => {
    if (e.button !== 0) return;
    const row = e.currentTarget.closest('li')!;
    const { pointerId } = e;
    const drag = (move: PointerEvent) => {
      if (move.pointerId !== pointerId) return;
      const above = [...row.parentElement!.children].filter((other) => {
        const box = other.getBoundingClientRect();
        return other !== row && box.top + box.height / 2 < move.clientY;
      });
      setProject((p) => reorderFeature(p, id, above.length));
    };
    const stop = (end: PointerEvent) => {
      if (end.pointerId !== pointerId) return;
      window.removeEventListener('pointermove', drag);
      window.removeEventListener('pointerup', stop);
      window.removeEventListener('pointercancel', stop);
    };
    // On the window: the row moves in the page as it is dragged, which would end a pointer capture.
    window.addEventListener('pointermove', drag);
    window.addEventListener('pointerup', stop);
    window.addEventListener('pointercancel', stop);
  };

  const deleteItem = (source: string, l: KmlLayer, i: number) => {
    const near = l.features[i + 1] ?? l.features[i - 1];
    focusAfter.current = [near && `item-${near.id}`, `layer-${l.id}`, `file-${source}`].filter(Boolean) as string[];
    setSelLines((s) => s.filter((x) => x !== l.features[i]!.id));
    commit(deleteFeatures(project, [l.features[i]!.id]));
  };

  /** Downloads one line as it is now, with the elevation it has: none is looked up. */
  const saveGpx = async (f: KmlFeature) => {
    try {
      // A track file with no name inside is an item named after the file: not "ride.gpx.gpx".
      const baseName = safeFileStem(f.name.replace(/\.gpx$/i, ''), 'track');
      const { blob, fileName, warnings } = await exportActivity(pickedLinesToActivity(project, [f.id])!, { format: 'gpx', baseName });
      download(blob, fileName);
      setNotes(warnings.map((w) => w.message));
    } catch (error) {
      setNotes([`${f.name} could not be saved as GPX: ${error instanceof Error ? error.message : String(error)}`]);
    }
  };

  /** Opens an item's layer, so its row is there to see. */
  const openLayerOf = (id: number) =>
    setProject((p) => ({ ...p, layers: p.layers.map((l) => (!l.open && l.features.some((f) => f.id === id) ? { ...l, open: true } : l)) }));
  const showPoint = (id: number) => {
    setHighlight(id);
    openLayerOf(id);
  };
  useEffect(() => {
    if (highlight !== undefined) document.querySelector(`[data-item="${highlight}"]`)?.scrollIntoView?.({ block: 'nearest' });
  }, [highlight]);

  const toggleLine = (id: number) => setSelLines((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  /** Picked from the list, the layer is left as it is: opening it would push the list from under the pointer. */
  const pickOnMap = (id: number) => {
    if (!liveSel.includes(id)) openLayerOf(id);
    toggleLine(id);
  };

  // The picked lines as the one track Join would make (AV-1503): charted here, handed over by AV-1504.
  const picked = useMemo(() => pickedLinesToActivity(project, liveSel), // eslint-disable-next-line react-hooks/exhaustive-deps
    [project, selLines]);
  const hoverPoint = hover && hover.track === picked ? picked?.points[hover.index] : undefined;
  const marker: [number, number] | undefined = hoverPoint ? [hoverPoint.lon!, hoverPoint.lat!] : undefined;

  /** AV-1504. Through the Route Builder's own import, then to its page; a refusal is said here and nothing moves. */
  const openInBuilder = async (replace: boolean) => {
    setHandOver(false);
    if (!picked) return;
    // Checked before the held draft is let go, so a refusal cannot cost the reader their draft.
    const check = draftFromActivity(picked);
    if (!check.ok) return commit(project, check.error.message);
    let track = picked;
    let elevationNote: string | undefined;
    if (picked.points.some((p) => p.elevationMeters === undefined)) {
      if (!basemapEnabled) elevationNote = 'Some or all of this track has no elevation. It was not looked up, because basemap tiles are off in Settings.';
      else {
        const { signal } = (lookup.current = new AbortController());
        setLookingUp(true);
        try {
          track = await fillElevations(picked, signal);
          elevationNote = 'Elevation the track did not have was estimated from terrain tiles (Mapzen, AWS Open Data, USGS, Copernicus and others).';
        } catch {
          elevationNote = 'Some or all of this track has no elevation, and it could not be looked up.';
        }
        // The page was left meanwhile: the reader is not pulled to another.
        if (signal.aborted) return;
        setLookingUp(false);
      }
    }
    if (replace) clearDraft();
    const result = importTrack(track);
    if (!result.ok) return commit(project, result.error.message);
    navigate(ROUTES.routeBuilder, { state: { draftId: result.value.id, elevationNote } });
  };

  const data = useMemo<FeatureCollection>(() => {
    const features: Feature[] = [];
    for (const l of project.layers)
      for (const f of l.features) {
        if (l.hidden || f.hidden || !f.coords) continue;
        features.push(
          f.geom === 'Line'
            ? { type: 'Feature', properties: { id: f.id, color: lineColor(f.id), selected: liveSel.includes(f.id) }, geometry: { type: 'LineString', coordinates: f.coords } }
            : { type: 'Feature', properties: { id: f.id, name: f.name }, geometry: { type: 'Point', coordinates: f.coords[0]! } },
        );
      }
    return { type: 'FeatureCollection', features };
    // liveSel is derived each render; selLines is its source.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project, selLines]);

  // One tick per layer and item: shown on the map, and used by Merge and Move.
  const tickedLayers = project.layers.filter((l) => !l.hidden);
  const tickedItems = tickedLayers.flatMap((l) => l.features.filter((f) => !f.hidden));
  // Split needs two lines to compare.
  const pickCount = { move: tickedItems.length, merge: tickedLayers.length, join: liveSel.length, split: liveSel.length > 1 ? liveSel.length : 0 };
  // The chosen target, or the first file's new layer once the chosen one is gone (deleted, renamed).
  const targets = [...project.sources.flatMap((source) => [`new:${source}`, ...project.layers.filter((l) => l.source === source).map((l) => `layer:${l.id}`)]), NEW_FILE];
  const target = targets.includes(moveTarget) ? moveTarget : (targets[0] ?? '');
  /** Where the chosen target is; a new group is made first, then filled like any other. */
  const resolveChosen = (): [KmlProject, MoveTarget] => {
    const base = target === NEW_FILE ? addSource(project) : project;
    return [base, target === NEW_FILE ? { source: base.sources.at(-1)! }
      : target.startsWith('new:') ? { source: target.slice(4) } : { layerId: Number(target.slice(6)) }];
  };
  const targetSelect = (
    <select className="select" value={target} onChange={(e) => setMoveTarget(e.target.value)}>
      {project.sources.map((source) => (
        <optgroup key={source} label={source}>
          <option value={`new:${source}`}>A new layer in {source}</option>
          {project.layers.filter((l) => l.source === source).map((l) => (
            <option key={l.id} value={`layer:${l.id}`}>{l.name}</option>
          ))}
        </optgroup>
      ))}
      <option value={NEW_FILE}>A new layer in a new group</option>
    </select>
  );

  return (
    <main className={project.sources.length > 0 ? 'page page--kml is-workspace' : 'page page--kml'}>
      <div className="page__inner">
        {project.sources.length === 0 && (
          <header className="page__header">
            <h2 className="page__title">KML layers</h2>
            <p className="page__intro">
              Open KML or KMZ files, such as Google My Maps or Google Earth exports, or GPX, TCX and FIT tracks, and tidy them into one: merge layers, move
              items between them, split tracks where they share a road, join pieces into a new track,
              and save each file as KML. Everything happens in this browser tab; nothing is uploaded.
            </p>
          </header>
        )}

        <FileDropZone
          testId="kml-input"
          inHeader={project.sources.length > 0}
          acceptedExtensions={[...new Set(['kml', 'kmz', ...SUPPORTED_FORMATS])]}
          multiple
          onFiles={(files) => void openFiles(files)}
          title="Open KML, KMZ, GPX, TCX or FIT files"
          subtitle="Each folder in a KML becomes a layer; any other track file becomes a layer of its own."
        />

        {(notes.length > 0 || links.length > 0) && (
          <section className="prose" aria-label="Notes" role="status">
            {notes.map((n) => <p key={n}>{n}</p>)}
            {links.map((l) => (
              <p key={l.file + l.href}>
                {l.file} only links to data online, which this page cannot fetch. Open{' '}
                <a href={l.href} target="_blank" rel="noreferrer noopener">the linked file</a>, save it, then open it here.
              </p>
            ))}
          </section>
        )}

        {project.sources.length > 0 && (
          <>
            <section className="box" aria-label="KML map" ref={mapRef}>
              <Suspense fallback={<MapPlaceholder reason="loading" />}>
                <KmlMap data={data} basemapEnabled={basemapEnabled} view={view} onLineClick={panelOpen ? () => {} : pickOnMap} marker={marker} centerOn={centerOn}
                  edit={edited && {
                    coords: edited.coords!,
                    selected: panelOpen ? editIndex : selected,
                    onSelect: (index) => setSelPoint({ id: edited.id, index }),
                    onMove: (index, at) => movePoint(edited.id, index, at),
                  }}
                  onPointClick={showPoint} onContextMenu={(at, lineId) => {
                    const line = lines.find((x) => x.feature.id === lineId)?.feature;
                    setPlacing({ at, name: 'New point', line: line && { id: line.id, name: line.name } });
                  }} />
              </Suspense>
            </section>

            {panelOpen && (
              <section className="prose" aria-label="Edit points">
                <h3 className="prose__title">Edit the points of {edited.name}</h3>
                <p>Drag a point on the map to move it, or select one and type its place.</p>
                <div className="editor__fields">
                  <label className="editor__field kml-point">
                    <span className="summary__label">Point {editIndex + 1} of {edited.coords!.length}</span>
                    <input type="range" aria-label="Selected point" min={1} max={edited.coords!.length} value={editIndex + 1}
                      onChange={(e) => setSelPoint({ id: edited.id, index: Number(e.target.value) - 1 })} />
                  </label>
                  {(['Longitude', 'Latitude'] as const).map((label, axis) => {
                    const point = edited.coords![editIndex]!;
                    return (
                      <label key={label} className="editor__field kml-coord">
                        <span className="summary__label">{label}</span>
                        <input key={`${edited.id}-${editIndex}-${point[axis]}`} className="input" inputMode="decimal" defaultValue={point[axis]} onKeyDown={blurOnEnter}
                          onBlur={(e) => {
                            const value = Number(e.target.value);
                            if (!e.target.value.trim() || !(Math.abs(value) <= (axis === 0 ? 180 : 90))) e.target.value = String(point[axis]);
                            else if (value !== point[axis]) movePoint(edited.id, editIndex, axis === 0 ? [value, point[1]!] : [point[0]!, value]);
                          }} />
                      </label>
                    );
                  })}
                </div>
                <p className="video__actions">
                  <button type="button" className="button" onClick={() => splitLine(edited, editIndex)}>Split at this point</button>
                  <button type="button" className="button" onClick={() => removePoint(edited.id, editIndex)}>Remove this point</button>
                  <button type="button" className="button button--primary" onClick={() => { setPanelFor(undefined); editButton.current?.focus({ preventScroll: true }); }}>Done</button>
                </p>
              </section>
            )}

            {picked && (
              <ElevationProfile
                activity={picked}
                units={unitSystem}
                emptyText="These lines have no elevation"
                onHoverPoint={(index) => setHover(index === undefined ? undefined : { track: picked, index })}
                onSelectPoint={(index) => {
                  const p = index === undefined ? undefined : picked.points[index];
                  if (p?.lat !== undefined && p.lon !== undefined) setCenterOn([p.lon, p.lat]);
                }}
              />
            )}

            {headerSlot && createPortal(
              <button type="button" className="button shell__close" onClick={() => setClosing(true)}>Close KML</button>,
              headerSlot,
            )}
            {closing && (
              <Modal title="Close KML" closeLabel="Close" onClose={() => setClosing(false)}>
                <p>Every file on this page is closed, and changes not saved as KML are lost. This cannot be undone.</p>
                <p className="video__actions">
                  <button type="button" className="button button--primary" onClick={() => {
                    closeAll();
                    requestAnimationFrame(() => document.querySelector<HTMLElement>('.dropzone__target')?.focus());
                  }}>Close and discard</button>
                  <button type="button" className="button" onClick={() => setClosing(false)}>Cancel</button>
                </p>
              </Modal>
            )}

            {handOver && (
              <Modal title="Open in Route Builder" closeLabel="Close" onClose={() => setHandOver(false)}>
                <p>The Route Builder already holds a track. What should become of it?</p>
                <p className="video__actions">
                  <button type="button" className="button button--primary" onClick={() => void openInBuilder(true)}>Replace the draft</button>
                  <button type="button" className="button" onClick={() => void openInBuilder(false)}>Add to the end of the draft</button>
                  <button type="button" className="button" onClick={() => setHandOver(false)}>Cancel</button>
                </p>
              </Modal>
            )}

            {picking && (
              <Modal title={PICK[picking].title} closeLabel="Close" onClose={() => setPicking(undefined)}>
                <label className="editor__field">
                  <span className="summary__label">{PICK[picking].label(pickCount[picking])}</span>
                  {targetSelect}
                </label>
                {picking === 'split' && (
                  <>
                    <label className="editor__mode">
                      Roads within <input className="input kml-tol" inputMode="decimal" aria-label="Tolerance in metres" value={tol} onChange={(e) => setTol(e.target.value)} /> m count as one
                    </label>
                    <label className="editor__mode">
                      <input type="checkbox" checked={removeOriginals} onChange={(e) => setRemoveOriginals(e.target.checked)} /> remove the original lines
                    </label>
                  </>
                )}
                <p className="video__actions">
                  <button type="button" className="button button--primary" disabled={!target || !pickCount[picking]}
                    onClick={() => {
                      const [base, to] = resolveChosen();
                      if (picking === 'move') commit(moveTicked(base, to));
                      else if (picking === 'merge') commit(mergeLayers(base, to));
                      else if (picking === 'join') commit(joinTracks(base, liveSel, to));
                      else {
                        const r = splitTracks(base, liveSel, to, Number(tol) || 20, removeOriginals);
                        commit(r.project, `Made ${r.pieces} pieces.`);
                      }
                      if (picking === 'join' || picking === 'split') setSelLines([]);
                      setPicking(undefined);
                    }}>
                    {PICK[picking].action}
                  </button>
                  <button type="button" className="button" onClick={() => setPicking(undefined)}>
                    Cancel
                  </button>
                </p>
              </Modal>
            )}

            {placing && (
              <Modal title={placing.line ? `On ${placing.line.name}` : 'Add a point'} closeLabel="Close" onClose={() => setPlacing(undefined)}>
                {placing.line && (
                  <p className="video__actions">
                    <button type="button" className="button button--primary" onClick={() => {
                      splitLine(placing.line!, placing.at);
                      setSelLines((sel) => sel.filter((x) => x !== placing.line!.id));
                      setPlacing(undefined);
                    }}>
                      Split here
                    </button>
                  </p>
                )}
                <form onSubmit={(e) => {
                  e.preventDefault();
                  const [base, to] = resolveChosen();
                  // The point takes the next id; a new layer for it, if any, the one after.
                  const id = base.nextId;
                  commit(addPointFeature(base, to, placing.name.trim() || 'New point', placing.at));
                  setPlacing(undefined);
                  showPoint(id);
                }}>
                  <label className="editor__field editor__field--wide">
                    <span className="summary__label">Name</span>
                    <input className="input" autoFocus value={placing.name} onChange={(e) => setPlacing({ ...placing, name: e.target.value })} />
                  </label>
                  <label className="editor__field">
                    <span className="summary__label">Add it to</span>
                    {targetSelect}
                  </label>
                  <p className="video__actions">
                    <button type="submit" className="button button--primary" disabled={!target}>Add point</button>
                    <button type="button" className="button" onClick={() => setPlacing(undefined)}>Cancel</button>
                  </p>
                </form>
              </Modal>
            )}

            <section className="prose" aria-label="Layers">
              <span className="visually-hidden" role="status">{moved}</span>
              <div className="kml-row kml-file">
                <h3 className="prose__title kml-row__name">Layers</h3>
                <button type="button" className="icon-button kml-row__end" aria-label="Move ticked items" title="Move ticked items"
                  disabled={!tickedItems.length} onClick={() => setPicking('move')}>
                  <Icon d="M4 12h14M13 6l6 6-6 6" />
                </button>
                <button type="button" className="icon-button" aria-label="Merge ticked layers" title="Merge ticked layers"
                  disabled={!tickedLayers.length} onClick={() => setPicking('merge')}>
                  <Icon d="M6 4v5a6 6 0 0 0 6 6 6 6 0 0 0 6-6V4M12 15v6" />
                </button>
                <button type="button" className="icon-button" aria-label="Add a new group" title="Add a new group"
                  onClick={() => commit(addSource(project))}>
                  <Icon d={PLUS} />
                </button>
              </div>
              {project.sources.map((source) => (
                <div key={source}>
                  <div className="kml-row kml-file">
                    <input key={source} className="input kml-row__name" aria-label="File name" defaultValue={source} data-del={`file-${source}`}
                      onKeyDown={blurOnEnter}
                      onBlur={(e) => {
                        const next = renameSource(project, source, e.target.value);
                        if (next !== project) commit(next);
                        else e.target.value = source;
                      }} />
                    <button type="button" className="icon-button kml-row__end" aria-label={`Add a layer to ${source}`} title="Add a layer to this file"
                      onClick={() => commit(addLayer(project, source))}>
                      <Icon d={PLUS} />
                    </button>
                    <button type="button" className="icon-button" aria-label={`Save ${source} as KML`} title="Save this file's layers as KML"
                      onClick={() => saveKml({ ...project, layers: project.layers.filter((l) => l.source === source) }, source)}>
                      <Icon d={DOWNLOAD} />
                    </button>
                    <button type="button" className="icon-button" aria-label={`Delete ${source}`} title="Delete this file's layers"
                      onClick={() => commit(deleteSource(project, source))}>
                      <Icon d={TRASH} />
                    </button>
                  </div>
                  {project.layers.filter((l) => l.source === source).length > MY_MAPS_LAYER_LIMIT && (
                    <p>This file has more than {MY_MAPS_LAYER_LIMIT} layers: Google My Maps takes at most {MY_MAPS_LAYER_LIMIT} per map.</p>
                  )}
                  <ul className="kml-list">
                    {project.layers.filter((l) => l.source === source).map((l) => (
                      <li key={l.id}>
                        {/* Closed, the layer stands for the picked lines in it. */}
                        <div className={!l.open && l.features.some((f) => liveSel.includes(f.id)) ? 'kml-row kml-row--picked' : 'kml-row'}>
                          <button type="button" className="icon-button" aria-expanded={!!l.open} aria-label={`Items of ${l.name}`} title={l.open ? 'Hide items' : 'Show items'}
                            onClick={() => updateLayer(l.id, (x) => ({ ...x, open: !x.open }))}>
                            <Icon d={l.open ? 'M6 15l6-6 6 6' : 'M6 9l6 6 6-6'} />
                          </button>
                          <input type="checkbox" aria-label={`Tick ${l.name}`} title="Shown on the map, and used by Merge and Move" checked={!l.hidden}
                            // Mixed when some items are ticked and some are not.
                            ref={(el) => { if (el) el.indeterminate = !l.hidden && l.features.some((f) => f.hidden); }}
                            onChange={(e) => tickLayer(l.id, e.target.checked)} />
                          <input key={l.name} className="input kml-row__name" aria-label="Layer name" defaultValue={l.name} onKeyDown={blurOnEnter}
                            onBlur={(e) => {
                              const name = e.target.value.trim();
                              if (!name) e.target.value = l.name;
                              else if (name !== l.name) commit({ ...project, layers: project.layers.map((x) => (x.id === l.id ? { ...x, name } : x)) });
                            }} />
                          <button type="button" className="icon-button kml-row__end" aria-label={`Delete ${l.name}`} title="Delete layer" data-del={`layer-${l.id}`}
                            onClick={() => commit(deleteLayers(project, [l.id]))}>
                            <Icon d={TRASH} />
                          </button>
                        </div>
                        {l.open && (
                          <ul className="kml-list kml-list--items">
                            {l.features.map((f, i) => {
                              const isPicked = liveSel.includes(f.id);
                              return (
                              <li key={f.id} className={`kml-row${f.id === highlight ? ' kml-row--highlight' : ''}${isPicked ? ' kml-row--picked' : ''}`} data-item={f.id}
                                aria-current={f.id === highlight ? 'true' : undefined}>
                                <button type="button" className="icon-button kml-row__grip" aria-label={`Reorder ${f.name}`} title="Drag to reorder, or press the up and down arrows"
                                  disabled={l.features.length < 2} onPointerDown={(e) => dragItem(e, f.id)}
                                  onKeyDown={(e) => {
                                    const step = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
                                    if (!step) return;
                                    e.preventDefault();
                                    const next = reorderFeature(project, f.id, i + step);
                                    if (next === project) return;
                                    commit(next);
                                    setMoved(`${f.name}: ${i + step + 1} of ${l.features.length}`);
                                  }}>
                                  <Icon d="M9 5v.01M15 5v.01M9 12v.01M15 12v.01M9 19v.01M15 19v.01" />
                                </button>
                                <input type="checkbox" aria-label={`Tick ${f.name}`} title="Shown on the map, and moved by Move" checked={!f.hidden}
                                  onChange={(e) => tickItem(l.id, f.id, e.target.checked)} />
                                {f.geom === 'Line' ? (
                                  <button type="button" className="kml-row__geom" style={{ color: geomColor(f) }} aria-label={`Pick ${f.name}`}
                                    title="Line: pick or unpick it, as in Tracks" aria-pressed={isPicked} onClick={() => toggleLine(f.id)}>
                                    <Icon d={GEOM_ICON[f.geom].d} />
                                  </button>
                                ) : (
                                  <span className="kml-row__geom" style={{ color: geomColor(f) }} role="img" aria-label={GEOM_ICON[f.geom].label} title={GEOM_ICON[f.geom].label}>
                                    <Icon d={GEOM_ICON[f.geom].d} />
                                  </span>
                                )}
                                <input key={f.name} className="input kml-row__name" aria-label="Item name" defaultValue={f.name} onKeyDown={blurOnEnter}
                                  onBlur={(e) => {
                                    const name = e.target.value.trim();
                                    if (!name) e.target.value = f.name;
                                    else if (name !== f.name) commit(renameFeature(project, f.id, name));
                                  }} />
                                {/* Kept together when the row wraps. */}
                                <span className="kml-row__buttons kml-row__end">
                                  {f.geom === 'Line' && (
                                    <button type="button" className="icon-button" aria-label={`Download ${f.name} as GPX`} title="Download as GPX"
                                      onClick={() => void saveGpx(f)}>
                                      <Icon d={DOWNLOAD} />
                                    </button>
                                  )}
                                  <button type="button" className="icon-button" aria-label={`Show ${f.name} on the map`}
                                    title={f.coords ? 'Show on the map' : 'This shape is not drawn on the map'} disabled={!f.coords} onClick={() => showOnMap(f)}>
                                    <Icon d="M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v4M12 18v4M2 12h4M18 12h4" />
                                  </button>
                                  <button type="button" className="icon-button" aria-label={`Delete ${f.name}`} title="Delete item" data-del={`item-${f.id}`}
                                    onClick={() => deleteItem(source, l, i)}>
                                    <Icon d={TRASH} />
                                  </button>
                                </span>
                              </li>
                              );
                            })}
                          </ul>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </section>

            <section className="prose" aria-label="Tracks">
              <div className="kml-row kml-file">
                <h3 className="prose__title kml-row__name">Tracks</h3>
                <button type="button" className="icon-button kml-row__end" aria-label="Edit points" title="Type the place of the picked line's points, or split the line at one"
                  ref={editButton} aria-pressed={panelOpen} disabled={!edited}
                  onClick={() => {
                    setPanelFor(panelOpen ? undefined : edited?.id);
                    if (!panelOpen) mapRef.current?.scrollIntoView?.({ block: 'start' });
                  }}>
                  <Icon d="M4 20l4-1L19 8l-3-3L5 16l-1 4zM14 7l3 3" />
                </button>
                <button type="button" className="icon-button" aria-label="Undo point edit" title="Take back the last point moved or removed"
                  disabled={!canUndoEdit} onClick={undoEdit}>
                  <Icon d="M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3" />
                </button>
                <button type="button" className="icon-button" aria-label="Split shared roads" title="Split shared roads"
                  disabled={liveSel.length < 2} onClick={() => setPicking('split')}>
                  <Icon d="M6 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM20 4L8.1 15.9M14.5 14.5L20 20M8.1 8.1L12 12" />
                </button>
                <button type="button" className="icon-button" aria-label="Join into a track" title="Join into a track"
                  disabled={!liveSel.length} onClick={() => setPicking('join')}>
                  <Icon d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7" />
                </button>
                <button type="button" className="icon-button" aria-label="Open in Route Builder"
                  title="Open the picked lines, joined, in the Route Builder, looking up any elevation they lack."
                  disabled={!picked || lookingUp} onClick={() => (useRouteDraftStore.getState().draft?.points.length ? setHandOver(true) : void openInBuilder(false))}>
                  <Icon d="M6 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM18 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM7.5 15.5C12 13 8 10 16.5 9" />
                </button>
                <button type="button" className="icon-button" aria-label="Clear picks" title="Clear picks"
                  disabled={!liveSel.length} onClick={() => setSelLines([])}>
                  <Icon d="M18 6L6 18M6 6l12 12" />
                </button>
                <button type="button" className="icon-button" aria-label="Delete picked lines" title="Delete picked lines"
                  disabled={!liveSel.length} onClick={() => { commit(deleteFeatures(project, liveSel)); setSelLines([]); }}>
                  <Icon d={TRASH} />
                </button>
              </div>
              {lookingUp && <p role="status">Looking up the track’s elevation…</p>}
              <p>Pick lines here, on the map, or by their icon in an opened layer. The number is the order Join follows. With one line picked, drag its points on the map to move them, or press one and then Delete to remove it; Edit points types their places, or splits the line at one. A right-click on a line splits it there. Open in Route Builder leaves this page as it is, to come back to; a track without elevation has it looked up from online terrain tiles, unless basemap tiles are off in Settings.</p>
              <ul className="kml-list">
                {lines.map(({ feature: f, layer: l }) => {
                  const n = liveSel.indexOf(f.id);
                  return (
                    <li key={f.id} className="kml-row">
                      {/* Picked, the colour box gives way to the order Join follows. */}
                      <span className="kml-row__slot">
                        {n >= 0 ? <span className="kml-row__order">{n + 1}</span> : <span className="kml-row__swatch" style={{ background: lineColor(f.id) }} />}
                      </span>
                      <input type="checkbox" id={`kml-line-${f.id}`} checked={n >= 0} onChange={() => toggleLine(f.id)} />
                      <label className="kml-row__name" htmlFor={`kml-line-${f.id}`}>
                        <span className="kml-row__title">{f.name}</span>
                        <span className="kml-row__sub">{l.name} · {f.coords!.length} pts</span>
                      </label>
                      <button type="button" className="icon-button" aria-label={`Zoom to ${f.name}`} title="Zoom to" onClick={() => showOnMap(f)}>
                        <Icon d="M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.3-4.3" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          </>
        )}
      </div>
    </main>
  );
}
