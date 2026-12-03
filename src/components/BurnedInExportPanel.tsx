import { useOverlayLapSource } from './useOverlayLapSource';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { Activity } from '../domain/activity';
import { formatDuration, type UnitSystem } from '../domain/units';
import {
  inspectBurnSource,
  probeExportStorage,
  startBurnedInExport,
  type ExportJob,
  type ExportOutput,
} from '../overlay/export/client';
import { isOverlayExportError } from '../overlay/export/errors';
import { planBurn } from '../overlay/export/burnPlan';
import { describeBurnReadiness, getBurnSupport, type BurnSupport } from '../overlay/export/burnSupport';
import { EXPORT_HEIGHT_PRESETS, exportDimensions, formatBytes } from '../overlay/export/plan';
import type { ArchiveStorage, BurnSourceInfo } from '../overlay/export/protocol';
import { buildOverlay, type OverlayControls } from '../overlay/presets';
import { drawnWithoutTelemetry, type OverlayTemplate } from '../overlay/template';
import { buildOverlayTimeline, type VideoTimeWarp } from '../overlay/timeline';
import { activityCoversPart, trimRange, uncoveredNotice, type VideoTrim } from '../overlay/trim';
import type { OverlayMedia, OverlayVideo } from '../state/overlayStore';
import { usePersonalStore } from '../state/personalStore';
import { useMapVideoStore } from '../state/mapVideoStore';
import { checkInsetExportCached } from '../overlay/insetExportCheck';
import { hasMapInset } from '../overlay/insetCamera';
import { InsetExportNotes, InsetWaiting } from './InsetExportNotes';
import { closeImages, imageRefusal } from '../overlay/images';
import { needsPreparing, prepareExportInputs } from '../overlay/prepare';
import type { FontBytes } from '../overlay/fonts';
import { CleanupNote } from './CleanupPanel';
import { TimecodeNote } from './TimecodeNote';
import { addSeconds } from '../overlay/timecode';

interface BurnedInExportPanelProps {
  video: OverlayVideo;
  activity: Activity;
  controls: OverlayControls;
  /** AV-1011. A layout made on the custom canvas, drawn as it is instead of one built from the controls. */
  template?: OverlayTemplate;
  /**
   * AV-1011. The canvas's resolution. The video is rendered at it, so the
   * canvas must have the video's shape: a picture is never stretched.
   */
  size?: { width: number; height: number };
  offsetSeconds: number;
  /** AV-1027. How video seconds become activity seconds; absent is real time. */
  videoWarp?: VideoTimeWarp;
  /** TD-081. The part of the video rendered; absent, the whole. */
  trim?: VideoTrim;
  units: UnitSystem;
  media: OverlayMedia | undefined;
  /** Injected by tests; the page uses the real worker and the real browser. */
  start?: typeof startBurnedInExport;
  inspect?: typeof inspectBurnSource;
  probeStorage?: () => Promise<ArchiveStorage>;
  freeSpace?: () => Promise<number | undefined>;
  support?: BurnSupport;
  /** Told whether a finished file is waiting to be downloaded, so Start over can ask first. */
  onFinishedChange?: (finished: boolean) => void;
}

/** What was learned about the video, and for which picture size and file it was asked. */
type Inspected =
  | { key: string; status: 'ready'; info: BurnSourceInfo }
  | { key: string; status: 'failed'; message: string };
type Source = { status: 'checking' } | Inspected;

type Phase =
  | { status: 'idle' }
  | { status: 'running'; fraction: number; seconds: number }
  | {
      status: 'done';
      url: string;
      fileName: string;
      bytes: number;
      notes: string[];
      made: { signature: string; activity: Activity; file: File };
    }
  | { status: 'stopped' }
  | { status: 'discarded' }
  | { status: 'error'; message: string };

const NATIVE = 'native';
const baseName = (fileName: string) => fileName.replace(/\.[^.]+$/, '') || 'video';

async function browserFreeSpace(): Promise<number | undefined> {
  try {
    const { quota, usage } = (await navigator.storage?.estimate?.()) ?? {};
    return quota !== undefined && usage !== undefined ? quota - usage : undefined;
  } catch {
    return undefined;
  }
}

/**
 * AV-1007. Renders a copy of the video with the overlay drawn into the picture:
 * every frame is decoded, the overlay is drawn over it, and the result is
 * encoded as H.264 in an MP4, with the sound carried over where it can be. The original file is only
 * read — never changed — and the new one goes to the reader as a download.
 *
 * Everything happens in a worker on this device. Before a render is offered the
 * panel looks at the video and the browser and says, in words, what will happen
 * and what stands in the way.
 */
export function BurnedInExportPanel({
  video,
  activity,
  controls,
  template: customTemplate,
  size,
  offsetSeconds,
  videoWarp,
  trim,
  units,
  media,
  start = startBurnedInExport,
  inspect = inspectBurnSource,
  probeStorage = probeExportStorage,
  freeSpace = browserFreeSpace,
  support = getBurnSupport(),
  onFinishedChange,
}: BurnedInExportPanelProps) {
  const id = useId();
  const [heightChoice, setHeightChoice] = useState<string>(NATIVE);
  const [phase, setPhase] = useState<Phase>({ status: 'idle' });
  // AV-1023. Why a route inset's map is waiting.
  const [waiting, setWaiting] = useState<'tiles' | 'hidden' | undefined>(undefined);
  const [inspected, setInspected] = useState<Inspected | undefined>(undefined);
  const [storage, setStorage] = useState<ArchiveStorage | undefined>(undefined);
  const [freeBytes, setFreeBytes] = useState<number | undefined>(undefined);
  const job = useRef<ExportJob | undefined>(undefined);
  const output = useRef<ExportOutput | undefined>(undefined);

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

  const ready = media !== undefined && durationSeconds !== undefined && durationSeconds > 0;
  // TD-081. The part kept: the render is cut to it, sound and all.
  const range = trimRange(trim, durationSeconds ?? 0);
  const height = heightChoice === NATIVE ? (media?.height ?? 1080) : Number(heightChoice);
  const { width: outWidth, height: outHeight } =
    size ?? exportDimensions(media ? media.width / media.height : 16 / 9, height);
  // A canvas of another shape than the video would stretch the picture: refused, with the reason.
  const shapeMismatch =
    size !== undefined && media !== undefined && Math.abs(size.width / size.height - media.width / media.height) > 0.01;
  const frameRate =
    video.timing && video.timing.frameIntervalSeconds > 0
      ? Math.round(10 / video.timing.frameIntervalSeconds) / 10
      : undefined;

  const built = useMemo(
    () => (customTemplate ? { template: customTemplate } : buildOverlay(controls, timeline, outWidth / outHeight)),
    [customTemplate, controls, timeline, outWidth, outHeight],
  );
  // AV-1030 (TD-102). An image that cannot be drawn stops the export before it starts, with the reason.
  const imageProblem = useMemo(() => imageRefusal(built.template.components), [built.template]);
  // AV-1018 (TD-086). The reader's figures go with the request only when a zones component can use them.
  const sessionFigures = usePersonalStore((state) => state.personal);
  const personal = built.template.components.some((component) => component.type === 'zones') ? sessionFigures : {};
  // AV-1023 (TD-092). A map in a route inset: what the render asks of the provider, counted before it starts. A video's frames are its own, at its own rate.
  const maptilerKey = useMapVideoStore((state) => state.maptilerKey);
  const insetCheck = hasMapInset(built.template)
    ? checkInsetExportCached({
        template: built.template,
        activity,
        timeline,
        width: outWidth,
        height: outHeight,
        fps: frameRate ?? 30,
        frameCount: Math.ceil(range.length * (frameRate ?? 30)),
        trimStartSeconds: range.trimmed ? range.start : 0,
        kind: 'burned',
        maptilerKey,
      })
    : undefined;
  // The answer belongs to the file and size it was asked for: any other is a question not yet answered.
  const inspectKey = `${video.file.name}:${video.file.size}:${video.file.lastModified}:${outWidth}x${outHeight}:${frameRate}`;
  const source: Source =
    inspected && inspected.key === inspectKey ? inspected : { status: 'checking' };
  const plan = planBurn({
    videoDurationSeconds: range.length,
    width: outWidth,
    height: outHeight,
    frameRate,
    hasAudio: source.status === 'ready' && source.info.audio !== undefined,
  });

  // Look at the video, once the target size is known: what is in it, whether
  // this browser can decode it and encode the result. Reads only the index.
  const bitrate = plan.bitrate;
  useEffect(() => {
    if (!support.supported || !ready) return;
    let current = true;
    inspect(video.file, { width: outWidth, height: outHeight, bitrate, frameRate }).then(
      (info) => current && setInspected({ key: inspectKey, status: 'ready', info }),
      (error: unknown) =>
        current &&
        setInspected({
          key: inspectKey,
          status: 'failed',
          message: error instanceof Error ? error.message : 'The video could not be read.',
        }),
    );
    return () => {
      current = false;
    };
  }, [support.supported, ready, video.file, outWidth, outHeight, bitrate, frameRate, inspect, inspectKey]);

  useEffect(() => {
    if (!support.supported) return;
    let current = true;
    probeStorage().then(
      (kind) => current && setStorage(kind),
      () => current && setStorage('memory'),
    );
    void freeSpace().then((bytes) => current && setFreeBytes(bytes));
    return () => {
      current = false;
    };
  }, [support.supported, probeStorage, freeSpace]);

  // The rendered file is stored until the reader has it; leaving the page frees it.
  // AV-1030. Whether the panel has gone, so pictures decoded for a render that never starts are let go.
  const gone = useRef(false);
  /** A stop pressed while the images decode: nothing has started to cancel, so the start is dropped. */
  const stopped = useRef(false);
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
    };
  }, []);
  useEffect(
    () => () => {
      job.current?.cancel();
      job.current = undefined;
      void output.current?.dispose();
    },
    [],
  );
  useEffect(
    () => () => {
      if (phase.status === 'done') URL.revokeObjectURL(phase.url);
    },
    [phase],
  );

  const isFinished = phase.status === 'done';
  // Told when the file is finished or let go, and, as the panel goes, that it
  // is gone with it. Through the latest listener, so a listener that is new on
  // every render is not told anything twice.
  const finishedListener = useRef(onFinishedChange);
  useEffect(() => {
    finishedListener.current = onFinishedChange;
  }, [onFinishedChange]);
  useEffect(() => {
    finishedListener.current?.(isFinished);
  }, [isFinished]);
  useEffect(() => () => finishedListener.current?.(false), []);

  if (timeline.unavailable) return null;

  /*
   * TD-059. A video the activity covers none of would export an empty overlay:
   * blocked like "nothing switched on", with the way out named. Asked of the
   * part exported, not the whole video (TD-081).
   */
  const outsideActivity = activityCoversPart(timeline.alignment, range) === false;
  // AV-1011. Shapes and texts for the whole activity are drawn on every frame, covered or not.
  const drawnAnyway = built.template.components.some((component) => component.visible && drawnWithoutTelemetry(component));
  const noOverlap = outsideActivity && !drawnAnyway;

  const signature = JSON.stringify([built.template, personal, units, offsetSeconds, videoWarp, range.start, range.end, outWidth, outHeight]);
  const running = phase.status === 'running';
  const nothingOn = built.template.components.length === 0;
  const readiness =
    source.status === 'ready' && storage !== undefined
      ? describeBurnReadiness({
          info: source.info,
          tooLarge: plan.tooLarge,
          estimatedBytes: plan.estimatedBytes,
          freeBytes,
          fileStorage: storage === 'opfs',
        })
      : undefined;
  // AV-1030 (TD-102). An image that cannot be drawn stops the render before it starts, with the reason.
  const blocked = (readiness?.errors.length ?? 1) > 0 || nothingOn || noOverlap || shapeMismatch || insetCheck?.refusal !== undefined || imageProblem !== undefined;

  const begin = () => {
    if (!ready || running || blocked) return;
    void output.current?.dispose();
    output.current = undefined;
    setWaiting(undefined);
    setPhase({ status: 'running', fraction: 0, seconds: 0 });
    stopped.current = false;
    if (!needsPreparing(built.template)) {
      launch();
      return;
    }
    // Each image is decoded once, here, and transferred to the worker, which closes it. AV-1031: the fonts' bytes go with it, to be registered before the first frame.
    void prepareExportInputs(built.template, { width: outWidth, height: outHeight }).then((prepared) => {
      if (gone.current || stopped.current || !prepared.ok) {
        if (prepared.ok) closeImages(Object.values(prepared.images ?? {}));
        if (!gone.current) setPhase(stopped.current ? { status: 'stopped' } : { status: 'error', message: prepared.ok ? '' : prepared.message });
        return;
      }
      launch(prepared.images, prepared.fonts);
    });
  };
  const launch = (images?: Record<string, ImageBitmap>, fonts?: FontBytes[]) => {

    let active: ExportJob;
    try {
      active = start(
        {
          file: video.file,
          width: outWidth,
          height: outHeight,
          bitrate: plan.bitrate,
          frameRate,
          videoDurationSeconds: durationSeconds ?? 0,
          videoStart: video.timing?.start,
          ...(videoWarp ? { videoWarp } : {}),
          offsetSeconds,
          ...(laps ? { laps } : {}),
          ...(range.trimmed ? { trim: { start: range.start, end: range.end } } : {}),
          units,
          template: built.template,
          activity,
          ...(Object.keys(personal).length > 0 ? { personal } : {}),
          ...(images ? { images } : {}),
          ...(fonts ? { fonts } : {}),
        },
        (fraction, seconds) => setPhase({ status: 'running', fraction, seconds }),
        // AV-1023. The key stays on the page, where the maps are; it goes with the render only when a route inset has a map.
        ...(insetCheck ? [{ maptilerKey, onWaiting: setWaiting }] : []),
      );
    } catch (error) {
      closeImages(Object.values(images ?? {}));
      setPhase({
        status: 'error',
        message: error instanceof Error ? error.message : 'The render could not be started.',
      });
      return;
    }
    job.current = active;

    active.done.then(
      (result) => {
        if (job.current !== active) { void result.dispose(); return; }
        job.current = undefined;
        output.current = result;
        setPhase({
          status: 'done',
          url: URL.createObjectURL(result.file),
          fileName: `${baseName(video.file.name)}-with-overlay.mp4`,
          bytes: result.bytes,
          notes: result.notes ?? [],
          made: { signature, activity, file: video.file },
        });
      },
      (error: unknown) => {
        if (job.current !== active) return;
        job.current = undefined;
        if (isOverlayExportError(error) && error.code === 'cancelled') setPhase({ status: 'stopped' });
        else {
          setPhase({
            status: 'error',
            message: error instanceof Error ? error.message : 'The video could not be rendered.',
          });
        }
      },
    );
  };

  const stale =
    phase.status === 'done' &&
    (phase.made.signature !== signature || phase.made.activity !== activity || phase.made.file !== video.file);

  return (
    <section className="prose overlay-export overlay-export--burned" aria-label="Export video with the overlay">
      <h3 className="prose__title">Export video with the overlay</h3>
      <p>
        Renders a copy of your video with the overlay drawn into the picture: an MP4 with H.264
        video, carrying your video&apos;s sound over where it can (what will happen to yours is
        said below). Your original file is only read, never changed. The render happens on this
        device; nothing is uploaded. Desktop browsers only.
      </p>

      {!support.supported && <p role="alert">{support.reason}</p>}
      {support.supported && !ready && (
        <p role="status">Waiting for the video to load so its size and length are known.</p>
      )}
      {support.supported && ready && source.status === 'checking' && (
        <p role="status">Checking what this browser can do with this video…</p>
      )}
      {support.supported && ready && source.status === 'failed' && (
        <p role="alert">{source.message}</p>
      )}

      {support.supported && ready && media && source.status === 'ready' && (
        <>
          <div className="overlay-export__settings">
            {size ? (
              <p className="overlay-controls__hint">
                Picture size: {size.width} × {size.height}, the canvas’s.
              </p>
            ) : (
            <div className="overlay-controls__field">
              <label htmlFor={`${id}-size`}>Picture size</label>
              <select
                className="select"
                id={`${id}-size`}
                value={heightChoice}
                disabled={running}
                onChange={(event) => setHeightChoice(event.target.value)}
              >
                <option value={NATIVE}>
                  Same as the video ({exportDimensions(media.width / media.height, media.height).width}
                  {' × '}
                  {exportDimensions(media.width / media.height, media.height).height})
                </option>
                {EXPORT_HEIGHT_PRESETS.filter((preset) => preset !== media.height).map((preset) => (
                  <option key={preset} value={preset}>
                    {preset}p ({exportDimensions(media.width / media.height, preset).width} × {preset})
                  </option>
                ))}
              </select>
            </div>
            )}
          </div>
          {shapeMismatch && size && (
            <p role="status">
              The canvas is {size.width} × {size.height}, which is not the video’s shape ({media.width} × {media.height}),
              so the video cannot be rendered at it without stretching the picture. Choose a resolution of the video’s
              shape on the canvas, or export the overlay as a PNG sequence.
            </p>
          )}

          {readiness && readiness.errors.length > 0 && (
            <div role="alert">
              {readiness.errors.map((error) => (
                <p key={error}>{error}</p>
              ))}
            </div>
          )}
          {/*
            The blocker comes first, and the plan only when it can be followed:
            promising "10x faster than playing it" just above "cannot render"
            put the reassurance before the refusal.
          */}
          {!(readiness && readiness.errors.length > 0) && (
            <>
              <p data-testid="burn-plan">
                {outWidth} × {outHeight}, H.264 at about {(plan.bitrate / 1e6).toFixed(1)} Mbps — roughly{' '}
                {formatBytes(plan.estimatedBytes)}. Rendering takes roughly{' '}
                {formatDuration(Math.max(1, plan.estimatedSeconds))} for {formatDuration(range.length)}{' '}
                of video{range.trimmed ? `, from ${formatDuration(range.start)} to ${formatDuration(range.end)}` : ''} (about {plan.realtimeMultiple.toFixed(1)}× faster than playing it).
              </p>

              {readiness && readiness.notes.length > 0 && (
                <ul aria-label="About this render">
                  {readiness.notes.map((note) => (
                    <li key={note}>{note}</li>
                  ))}
                </ul>
              )}
            </>
          )}
          {/* AV-1026. The MP4 mediabunny writes has no timecode track: said, not implied. */}
          <TimecodeNote
            timecode={video.timecode ? addSeconds(video.timecode, range.trimmed ? range.start : 0) : undefined}
            kind="burned-in"
          />
          {nothingOn && (
            <p role="status">No component is switched on, so there is nothing to draw.</p>
          )}
          <InsetExportNotes check={insetCheck} />
          {imageProblem && <p role="alert">{imageProblem}</p>}
          <CleanupNote activity={activity} exporting />
          {outsideActivity && <p role="status">{uncoveredNotice(range, drawnAnyway)}</p>}

          <p className="video__actions">
            {running ? (
              <button type="button" className="button" onClick={() => {
                  stopped.current = true;
                  job.current?.cancel();
                }}>
                Stop render
              </button>
            ) : (
              <button
                type="button"
                // Secondary: the PNG sequence is the page's one primary action.
                className="button"
                onClick={begin}
                disabled={blocked || storage === undefined}
              >
                {stale ? 'Render again' : 'Render video with overlay'}
              </button>
            )}
          </p>
        </>
      )}

      {phase.status === 'running' && (
        <p>
          <progress
            aria-label="Render progress"
            value={Math.round(phase.fraction * 100)}
            max={100}
            className="overlay-export__progress"
          />{' '}
          {Math.round(phase.fraction * 100)}% — {formatDuration(phase.seconds)} of{' '}
          {formatDuration(range.length)}
        </p>
      )}
      {phase.status === 'running' && <InsetWaiting waiting={waiting} />}
      {phase.status === 'running' && (
        <p className="visually-hidden" role="status">
          Rendering: {Math.floor(phase.fraction * 4) * 25}% done.
        </p>
      )}
      {stale && (
          <p role="alert">
            This video was rendered with earlier settings, and no longer matches the preview. Render
            again to match it.
          </p>
        )}
      {phase.status === 'done' && (
        <p role="status">
          Done: {formatBytes(phase.bytes)}.{' '}
          {/* A stale file is still offered, but not as the thing to do next. */}
          <a className={stale ? 'button' : 'button button--primary'} href={phase.url} download={phase.fileName}>
            Download {phase.fileName}
          </a>{' '}
          <button type="button" className="button" onClick={() => {
            void output.current?.dispose();
            output.current = undefined;
            setPhase({ status: 'discarded' });
          }}>
            Discard export
          </button>
        </p>
      )}
      {phase.status === 'done' &&
        phase.notes.map((note) => (
          <p key={note} role="status">
            {note}
          </p>
        ))}
      {phase.status === 'discarded' && <p role="status">Temporary export discarded. Copies already downloaded are kept.</p>}
      {phase.status === 'stopped' && <p role="status">Render stopped. Nothing was saved.</p>}
      {phase.status === 'error' && <p role="alert">{phase.message}</p>}
    </section>
  );
}
