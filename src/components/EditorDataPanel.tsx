import { useOverlayLapSource } from './useOverlayLapSource';
import { useId, useMemo, useState } from 'react';
import type { Activity } from '../domain/activity';
import type { UnitSystem } from '../domain/units';
import { captionCues, captionsSrt, captionsVtt } from '../overlay/editorData/captions';
import { buildFrameRows, figuresOf, type FrameRow } from '../overlay/editorData/frames';
import { editorMarkers, markersEdl, markersFcpxml, markersXmeml } from '../overlay/editorData/markers';
import { mgjsonParts, zipFiles } from '../overlay/editorData/mgjson';
import { framesCsv, framesJson } from '../overlay/editorData/table';
import { nearestFrameRate, planExport } from '../overlay/export/plan';
import { keptRoute, type PrivacyTrim } from '../overlay/privacyTrim';
import { addSeconds } from '../overlay/timecode';
import { buildOverlayTimeline, type VideoTimeWarp } from '../overlay/timeline';
import { trimRange, type VideoTrim } from '../overlay/trim';
import type { OverlayMedia, OverlayVideo } from '../state/overlayStore';
import { GUIDES_INDEX_HREF } from '../guides/guides';
import { download } from './ExportPanel';

interface EditorDataPanelProps {
  video: OverlayVideo;
  activity: Activity;
  offsetSeconds: number;
  videoWarp?: VideoTimeWarp;
  trim?: VideoTrim;
  /** TD-091. The privacy trim: positions are written only where it keeps them. */
  privacyTrim?: PrivacyTrim;
  units: UnitSystem;
  media: OverlayMedia | undefined;
  /** Injected by tests; the page uses the browser's download. */
  save?: (blob: Blob, fileName: string) => void;
}

/** What the figures start as: the ones most videos want, where the activity has them. */
const DEFAULT_FIGURES = ['speed', 'distance', 'elevation', 'heartRate'];

const NO_MARKERS = 'This activity has no laps or distance splits inside the cut.';

/** A name fit for a file: the video's own, without what a file system refuses. */
const fileBase = (name: string) =>
  // eslint-disable-next-line no-control-regex
  (name.replace(/\.[^.]+$/, '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim() || 'video');

/**
 * AV-1033 (TD-105). The overlay's data for an editor's own graphics: per-frame values for After
 * Effects (mgJSON), CSV and JSON, captions, and markers for the laps and splits. Sampled at the same
 * frame times as the PNG sequence, through the same timeline. Made on this device; a position is
 * written only when asked for, and then only where the privacy trim keeps it.
 */
export function EditorDataPanel({ video, activity, offsetSeconds, videoWarp, trim, privacyTrim, units, media, save = download }: EditorDataPanelProps) {
  const id = useId();
  const durationSeconds = video.timing?.durationSeconds ?? media?.durationSeconds;
  // AV-1304 (TD-112). The laps the lap components time by, the same for the preview and every export.
  const { source: laps } = useOverlayLapSource(activity);
  const timeline = useMemo(
    () =>
      buildOverlayTimeline(activity, {
        video: { durationSeconds: durationSeconds ?? 0, start: video.timing?.start, warp: videoWarp },
        offsetSeconds,
        laps,
      }),
    [activity, durationSeconds, video.timing?.start, videoWarp, offsetSeconds, laps],
  );
  const figures = useMemo(() => figuresOf(timeline), [timeline]);
  const [chosen, setChosen] = useState<Set<string> | undefined>(undefined);
  const [positions, setPositions] = useState(false);
  const [busy, setBusy] = useState<string | undefined>(undefined);
  const [error, setError] = useState<string | undefined>(undefined);
  const [done, setDone] = useState<string | undefined>(undefined);

  const range = trimRange(trim, durationSeconds ?? 0);
  const fps = nearestFrameRate(video.timing?.frameIntervalSeconds);
  const frameCount = planExport({ videoDurationSeconds: range.length, fps, width: 2, height: 2 }).frameCount;
  const exportSeconds = frameCount / fps;
  const trimStartSeconds = range.trimmed ? range.start : 0;
  // AV-1026. The source's timecode at the first frame: the cut's start added.
  const startTimecode = video.timecode ? addSeconds(video.timecode, trimStartSeconds) : undefined;
  const picked = figures.filter((figure) => (chosen ?? new Set(DEFAULT_FIGURES)).has(figure.key));

  if (timeline.unavailable || !durationSeconds || durationSeconds <= 0 || figures.length === 0) return null;
  const markers = editorMarkers({ timeline, units, videoDurationSeconds: durationSeconds, trimStartSeconds, exportSeconds });

  const name = fileBase(video.file.name);
  const withPositions = positions && timeline.hasRoute;
  const needFigure = picked.length === 0 ? 'Choose at least one figure.' : undefined;
  const sendable = (fileName: string, text: BlobPart, type: string) => save(new Blob([text], { type }), fileName);

  const run = async (label: string, make: () => Promise<void> | void) => {
    if (busy) return;
    setBusy(label);
    setError(undefined);
    setDone(undefined);
    try {
      // Let the page paint "Preparing…" before the work starts.
      await new Promise((resolve) => setTimeout(resolve, 0));
      await make();
      setDone(`${label} saved.`);
    } catch (problem) {
      setError(problem instanceof RangeError ? 'This is too much data for one file. Choose fewer figures, or cut the video shorter.' : problem instanceof Error ? problem.message : 'The file could not be made.');
    } finally {
      setBusy(undefined);
    }
  };

  const rows = (): Promise<FrameRow[]> =>
    buildFrameRows({
      timeline,
      figures: picked,
      fps,
      frameCount,
      trimStartSeconds,
      startTimecode,
      ...(withPositions ? { positions: keptRoute(activity, privacyTrim) } : {}),
    });
  const tableOptions = { figures: picked, frameRate: fps, positions: withPositions };

  const formats: { label: string; reason: string | undefined; make: () => Promise<void> | void }[] = [
    {
      label: 'After Effects data (mgJSON)',
      reason: needFigure,
      make: async () => {
        const parts = mgjsonParts(await rows(), { figures: picked, positions: withPositions, fps, name });
        const first = parts.next().value!;
        const second = parts.next();
        if (second.done) sendable(first.fileName, first.json, 'application/json');
        else sendable(`${name}-mgjson.zip`, await zipFiles((function* () { yield first; yield second.value; yield* parts; })()), 'application/zip');
      },
    },
    { label: 'Per-frame CSV', reason: needFigure, make: async () => sendable(`${name}-frames.csv`, `\uFEFF${framesCsv(await rows(), tableOptions)}`, 'text/csv') },
    { label: 'Per-frame JSON', reason: needFigure, make: async () => sendable(`${name}-frames.json`, framesJson(await rows(), tableOptions), 'application/json') },
    {
      label: 'Captions (SRT)',
      reason: needFigure,
      make: () => sendable(`${name}.srt`, captionsSrt(captionCues({ timeline, figures: picked, units, trimStartSeconds, exportSeconds })), 'application/x-subrip'),
    },
    {
      label: 'Captions (WebVTT)',
      reason: needFigure,
      make: () => sendable(`${name}.vtt`, captionsVtt(captionCues({ timeline, figures: picked, units, trimStartSeconds, exportSeconds })), 'text/vtt'),
    },
  ];
  const markerOptions = { name, markers, fps, frameCount, width: media?.width, height: media?.height, startTimecode };
  const markerReason = markers.length === 0 ? NO_MARKERS : undefined;
  formats.push(
    { label: 'Markers for Final Cut and Resolve (FCPXML)', reason: markerReason, make: () => sendable(`${name}-markers.fcpxml`, markersFcpxml(markerOptions), 'application/xml') },
    { label: 'Markers for Premiere (XML)', reason: markerReason, make: () => sendable(`${name}-markers.xml`, markersXmeml(markerOptions), 'application/xml') },
    { label: 'Markers for Resolve (EDL)', reason: markerReason, make: () => sendable(`${name}-markers.edl`, markersEdl(markerOptions), 'text/plain') },
  );

  const toggle = (key: string) => {
    const next = new Set(chosen ?? DEFAULT_FIGURES);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setChosen(next);
  };
  const hasRoute = timeline.hasRoute;

  return (
    <section className="prose overlay-export" aria-label="Data for editors">
      <h3 className="prose__title" tabIndex={-1}>
        Data for editors
      </h3>
      <p>
        The overlay’s numbers for your editor’s own graphics, at the same moments as the exported
        frames: {frameCount} frames at {Number(fps.toFixed(3))} fps. A frame outside the activity has no value.
        Nothing is uploaded.{' '}
        <a className="link" href={GUIDES_INDEX_HREF} target="_blank" rel="noopener noreferrer">
          Guides for video editors<span className="visually-hidden"> (opens in a new tab)</span>
        </a>
        .
      </p>
      <fieldset className="editor__modes" disabled={busy !== undefined}>
        <legend className="summary__label">Figures</legend>
        {figures.map((figure) => (
          <label key={figure.key} className="editor__mode">
            <input
              type="checkbox"
              checked={picked.includes(figure)}
              onChange={() => toggle(figure.key)}
            />
            {figure.label}
          </label>
        ))}
      </fieldset>
      <fieldset className="editor__modes" disabled={busy !== undefined || !hasRoute}>
        <legend className="summary__label">Positions</legend>
        <label className="editor__mode">
          <input
            type="checkbox"
            checked={positions && hasRoute}
            aria-describedby={`${id}-positions`}
            onChange={(event) => setPositions(event.target.checked)}
          />
          Include positions
        </label>
        <p className="overlay-controls__hint" id={`${id}-positions`}>
          {hasRoute
            ? 'Latitude and longitude, off unless chosen. The privacy trim applies: a moment it hides has no position and no heading.'
            : 'This activity has no positions.'}
        </p>
      </fieldset>
      <p className="export__note">
        Files hold stored units (m/s, s/km, m, s, bpm, spm, rpm, W, °C, %, degrees), stated in each; captions use your units.
      </p>
      <div className="video__actions">
        {formats.map((format, index) => (
          <span key={format.label}>
            <button
              type="button"
              className="button"
              disabled={busy !== undefined || format.reason !== undefined}
              aria-describedby={format.reason ? `${id}-why${index}` : undefined}
              onClick={() => void run(format.label, format.make)}
            >
              {format.label}
            </button>
            {format.reason && (
              <span className="export__note" id={`${id}-why${index}`}>
                {' '}
                {format.reason}
              </span>
            )}{' '}
          </span>
        ))}
      </div>
      {busy && <p role="status">Preparing…</p>}
      {done && !busy && <p role="status">{done}</p>}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
