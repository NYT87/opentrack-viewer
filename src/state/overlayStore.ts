import { create } from 'zustand';
import type { VideoTimeWarp } from '../overlay/timeline';
import type { VideoTrim } from '../overlay/trim';
import type { SourceTimecode } from '../overlay/timecode';
import type { Activity } from '../domain/activity';
import { DEFAULT_OVERLAY_CONTROLS, type OverlayControls } from '../overlay/presets';
import { EMPTY_CANVAS_DRAFT, type CanvasDraft } from '../overlay/customCanvas';
import type { StartLayoutId } from '../overlay/predefined';
import type { OverlayLapOrigin, OverlayLapSource } from '../overlay/laps';

/**
 * What the overlay page knows about a video's clock, as its container states
 * it. Video time `t` corresponds to wall-clock `start + t`, which is how an
 * activity's timestamped points will be lined up against the picture.
 */
export interface OverlayVideoTiming {
  durationSeconds: number;
  /** Seconds between frames. */
  frameIntervalSeconds: number;
  /** Wall-clock time of the first frame, where the container states one. */
  start?: Date;
  /** AV-1027 (TD-099). The camera's own timing when it runs at least 1.25x faster than the video. */
  warp?: VideoTimeWarp;
}

/** AV-1027. The reader's choice of video speed; absent is the video's default. */
export type OverlaySpeed = { mode: 'camera' } | { mode: 'factor'; factor: number };

export interface OverlayVideo {
  /** The local file itself, so a later preview can play it. Never uploaded. */
  file: File;
  /** Absent for a video whose container carried no telemetry track. */
  timing?: OverlayVideoTiming;
  /**
   * AV-1026. The video's timecode, from its timecode track or the container's
   * creation time; absent when it has neither. Read where the telemetry is, so
   * it is known even for a video that has no telemetry track.
   */
  timecode?: SourceTimecode;
  /**
   * Why this video supplies no activity of its own, when it does not: no
   * telemetry track, or a track with no usable fix. Shown beside the file, so
   * the reader knows an activity file has to come from elsewhere.
   */
  telemetryNote?: string;
}

/**
 * What the video element reports once it has read the file: the picture's
 * size and the true length. The export sizes its frames from the first and,
 * where the container stated no clock, takes its length from the second.
 */
export interface OverlayMedia {
  width: number;
  height: number;
  durationSeconds: number;
}

/**
 * Where the activity came from. `hand` is a file the reader chose; `video` is
 * the telemetry of the video beside it. The difference decides what a new
 * video may replace (TD-040): a reader's choice, never; the previous video's
 * track, always — it belonged to that video, not to this one.
 */
export type OverlayActivityOrigin = 'hand' | 'video';

/**
 * AV-1002. What the overlay page works from: a local video, a normalized
 * activity — which carries the auxiliary camera streams (`sensorStreams`) and
 * its warnings with it — or both.
 *
 * In memory only, like the viewer's activity (TD-025, §5). The extraction page
 * writes it on "Create overlays"; the overlay page writes it when files are
 * chosen by hand; a reload leaves it empty, and the page says so.
 */
export interface OverlaySource {
  video?: OverlayVideo;
  activity?: Activity;
  activityOrigin?: OverlayActivityOrigin;
  /**
   * AV-1009. The activity is the viewer's focused section, handed over on
   * purpose, not the whole recording. Said beside the activity so a route image
   * of a part is never taken for the ride.
   */
  focusedSection?: boolean;
}

interface OverlayState {
  source: OverlaySource;
  /**
   * AV-1004. Seconds the telemetry is late against the video (see
   * `OverlayTimelineOptions.offsetSeconds`). It describes how this video and
   * this activity disagree, so it is forgotten when either is replaced.
   */
  offsetSeconds: number;
  setOffsetSeconds: (seconds: number) => void;
  /** AV-1027. The video's, like the trim: forgotten when the video is replaced, kept when the activity is; undefined is the video's default. */
  speed: OverlaySpeed | undefined;
  setSpeed: (speed: OverlaySpeed | undefined) => void;
  /**
   * TD-081. The part of the video exported. It belongs to the video, so it is
   * forgotten when the video is replaced, and kept when the activity is.
   */
  trim: VideoTrim | undefined;
  setTrim: (trim: VideoTrim | undefined) => void;
  /**
   * AV-1005. Template, component, layout and style choices. Kept for the
   * session — across template switches and replaced files, so a reader's
   * accent colour is not lost with the video — and in memory only, like the
   * rest: nothing but the theme is ever written to storage.
   */
  controls: OverlayControls;
  /**
   * AV-1011. Whether the reader is making a custom canvas, and the canvas
   * itself with its undo. Kept for the session like the controls, so Sync,
   * the other mode and Start over leave it as it was.
   */
  canvasMode: boolean;
  setCanvasMode: (canvasMode: boolean) => void;
  canvasDraft: CanvasDraft;
  setCanvasDraft: (draft: CanvasDraft) => void;
  /**
   * AV-1403 (TD-121). A starting layout a hand-over asks the canvas for: the canvas
   * applies it once to an empty draft, shows it in *Start from*, and clears this.
   */
  pendingStartLayout: StartLayoutId | undefined;
  setPendingStartLayout: (id: StartLayoutId | undefined) => void;
  /**
   * AV-1403 (TD-121). The laps a hand-over resolved on its own page, for that activity only (keyed by the
   * object): the overlay uses them while that activity is its own, since leaving the page lets its lines go.
   */
  handedLaps: { activity: Activity; source: OverlayLapSource | undefined; from: OverlayLapOrigin } | undefined;
  setHandedLaps: (laps: NonNullable<OverlayState['handedLaps']>) => void;
  /** AV-1006. Reported by the preview; forgotten with the video. */
  media: OverlayMedia | undefined;
  setMedia: (media: OverlayMedia | undefined) => void;
  setControls: (patch: Partial<OverlayControls>) => void;
  /**
   * Sets the video. Replacing or removing a video takes with it an activity
   * that was that video's own telemetry; one chosen by hand stays.
   */
  setVideo: (video: OverlayVideo | undefined) => void;
  /** Sets the activity, recording where it came from and whether it is a focused section. */
  setActivity: (
    activity: Activity,
    origin: OverlayActivityOrigin,
    options?: { focusedSection?: boolean },
  ) => void;
  clearActivity: () => void;
  /**
   * AV-1009. The viewer's "Create route overlay": the activity on its own, for a
   * route image. A video already held here is let go, with its offset and its
   * measurements: the page would otherwise open the video workflow and not the
   * route image the reader asked for.
   */
  setStandaloneActivity: (activity: Activity, options?: { focusedSection?: boolean }) => void;
  /**
   * Offers a video's own telemetry as the activity. Taken when the slot is
   * empty or holds a previous video's telemetry; declined when the reader
   * chose an activity by hand. Returns whether it was taken.
   */
  offerVideoActivity: (activity: Activity) => boolean;
  /**
   * TD-059. Lets go of both files, the offset and the measurements, and keeps
   * the overlay settings: they are the reader's choices, not the files' (the
   * rule TD-043 already set for replaced files). Returns what it let go of, so
   * it can be put back.
   */
  clear: () => OverlaySnapshot;
  /** Puts back what `clear` let go of: the undo for Start over. */
  restore: (snapshot: OverlaySnapshot) => void;
}

/** What Start over lets go of, held by the page until the reader undoes it or moves on. */
export interface OverlaySnapshot {
  source: OverlaySource;
  offsetSeconds: number;
  speed: OverlaySpeed | undefined;
  trim: VideoTrim | undefined;
  media: OverlayMedia | undefined;
}

export const useOverlayStore = create<OverlayState>((set, get) => ({
  source: {},
  offsetSeconds: 0,
  speed: undefined,
  trim: undefined,
  setTrim: (trim) => set({ trim }),
  controls: DEFAULT_OVERLAY_CONTROLS,
  canvasMode: false,
  // Leaving the canvas drops a layout request it never took (a video that never loaded).
  setCanvasMode: (canvasMode) => set(canvasMode ? { canvasMode } : { canvasMode, pendingStartLayout: undefined }),
  canvasDraft: EMPTY_CANVAS_DRAFT,
  setCanvasDraft: (canvasDraft) => set({ canvasDraft }),
  handedLaps: undefined,
  setHandedLaps: (handedLaps) => set({ handedLaps }),
  pendingStartLayout: undefined,
  setPendingStartLayout: (pendingStartLayout) => set({ pendingStartLayout }),
  media: undefined,

  setMedia: (media) =>
    set((state) => {
      const same =
        state.media?.width === media?.width &&
        state.media?.height === media?.height &&
        state.media?.durationSeconds === media?.durationSeconds;
      return same ? state : { media };
    }),

  setControls: (patch) => set((state) => ({ controls: { ...state.controls, ...patch } })),

  setOffsetSeconds: (seconds) => set({ offsetSeconds: Number.isFinite(seconds) ? seconds : 0 }),

  setSpeed: (speed) => set({ speed }),

  setVideo: (video) =>
    set((state) => {
      const keepsActivity = state.source.activityOrigin === 'hand';
      return {
        offsetSeconds: 0,
        speed: undefined,
        trim: undefined,
        media: undefined,
        source: {
          video,
          activity: keepsActivity ? state.source.activity : undefined,
          activityOrigin: keepsActivity ? 'hand' : undefined,
          ...(keepsActivity && state.source.focusedSection ? { focusedSection: true } : {}),
        },
      };
    }),

  setActivity: (activity, origin, options) =>
    set((state) => ({
      handedLaps: undefined,
      offsetSeconds: 0,
      source: {
        video: state.source.video,
        activity,
        activityOrigin: origin,
        ...(options?.focusedSection ? { focusedSection: true } : {}),
      },
    })),

  clearActivity: () =>
    set((state) => ({ offsetSeconds: 0, handedLaps: undefined, source: { video: state.source.video } })),

  setStandaloneActivity: (activity, options) =>
    set({
      handedLaps: undefined,
      offsetSeconds: 0,
      speed: undefined,
      trim: undefined,
      media: undefined,
      source: {
        activity,
        activityOrigin: 'hand',
        ...(options?.focusedSection ? { focusedSection: true } : {}),
      },
    }),

  offerVideoActivity: (activity) => {
    if (get().source.activityOrigin === 'hand') return false;
    get().setActivity(activity, 'video');
    return true;
  },

  clear: () => {
    const { source, offsetSeconds, speed, trim, media } = get();
    set({ source: {}, offsetSeconds: 0, speed: undefined, trim: undefined, media: undefined, pendingStartLayout: undefined, handedLaps: undefined });
    return { source, offsetSeconds, speed, trim, media };
  },

  restore: (snapshot) => set({ ...snapshot }),
}));

/** Whether there is anything on the page to make an overlay from. */
export function hasOverlaySource(source: OverlaySource): boolean {
  return Boolean(source.video || source.activity);
}
