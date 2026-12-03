import { create } from 'zustand';
import type { Activity, ActivitySport } from '../domain/activity';
import { ActivityError, toActivityError } from '../domain/errors';
import { parseActivityFile } from '../parsers';
import { useInteractionStore } from './interactionStore';

export type LoadStatus = 'empty' | 'readingFile' | 'processingFile' | 'ready' | 'error';

/**
 * AV-004. The explicit layout states from the plan (§8.1). The viewer renders
 * from this rather than inferring a state from a scatter of optional fields,
 * so a failed parse can never half-reveal the ready layout.
 */
export type ActivityViewerState =
  | { status: 'empty' }
  | { status: 'readingFile'; fileName?: string }
  | { status: 'processingFile'; fileName?: string; progress?: number }
  | { status: 'error'; error: ActivityError; fileName?: string }
  | { status: 'ready'; activity: Activity };

/** The data half of the store, without the actions. */
export interface ActivitySnapshot {
  status: LoadStatus;
  activity?: Activity;
  error?: ActivityError;
  /** File name shown in the UI. Never persisted (privacy constraint §5). */
  fileName?: string;
  /** AV-1302. How far a data log has been read, 0 to 1; absent for the formats that read at once. */
  readProgress?: number;
}

interface ActivityState extends ActivitySnapshot {
  loadFile: (file: File) => Promise<void>;
  /**
   * AV-907. Hands an already-parsed activity to the viewer — the video
   * telemetry page does its own reading, so it has an `Activity` rather than a
   * file. In memory only: a reload leaves the viewer empty, which is the
   * behaviour that task asks for and the privacy model requires (§5).
   */
  setActivity: (activity: Activity) => void;
  /**
   * TD-056. Opens a file in place of the activity already open, but only once
   * it has parsed: until then, and if it fails, the open activity is left
   * exactly as it was. Resolves to the error when it fails, for the caller to
   * show beside the activity it kept.
   */
  replaceFile: (file: File) => Promise<ActivityError | undefined>;
  /**
   * AV-1301 (TD-109). Sets the open activity's sport for the session, for a file that did not say or
   * said it wrongly. Replaces `metadata.sport` on the in-memory activity; the file is never touched, and
   * every page that reads the activity (charts, stats, overlay, exports) follows.
   */
  setSport: (sport: ActivitySport) => void;
  clear: () => void;
  /** AV-1302 (TD-110). Stops the read of a data log in progress; the viewer goes back to empty. */
  stopLoad: () => void;
}

/**
 * AV-1401 (TD-115). A store of one open activity, made by a function so the viewer and the Track session page
 * each have their own: opening a file on one never replaces the other's. The load bookkeeping below is each
 * store's own for the same reason.
 */
export function createActivityStore() {
  // Invalidated by every new intent, including closing and explicit handoffs.
  let loadGeneration = 0;
  /** AV-1302. Stops the read in progress, if it is one that can be stopped. */
  let loadAbort: AbortController | undefined;

  return create<ActivityState>((set) => ({
    status: 'empty',

    async loadFile(file: File) {
      const generation = ++loadGeneration;
      // Loading a new file resets every derived interaction (AV-601).
      useInteractionStore.getState().reset();
      loadAbort?.abort();
      const abort = (loadAbort = new AbortController());
      set({ status: 'readingFile', error: undefined, activity: undefined, fileName: file.name, readProgress: undefined });

      try {
        const { activity } = await parseActivityFile(file, {
          signal: abort.signal,
          onProgress: (fraction) => {
            if (generation === loadGeneration) set({ readProgress: fraction });
          },
          // Reading bytes and parsing them are separate waits; a large file
          // spends most of its time in the second.
          onPhase: (phase) => {
            if (generation === loadGeneration) {
              set({ status: phase === 'reading' ? 'readingFile' : 'processingFile' });
            }
          },
        });
        if (generation !== loadGeneration) return;
        set({ status: 'ready', activity, error: undefined, readProgress: undefined });
      } catch (error) {
        if (generation !== loadGeneration) return;
        // Stopping a read is the reader's choice, not a failure: the viewer is as it was before the file.
        if (error instanceof ActivityError && error.code === 'extraction_cancelled') {
          set({ status: 'empty', activity: undefined, error: undefined, fileName: undefined, readProgress: undefined });
          return;
        }
        set({
          readProgress: undefined,
          status: 'error',
          activity: undefined,
          error: toActivityError(error, 'unsupported_format'),
        });
      }
    },

    async replaceFile(file: File) {
      const generation = ++loadGeneration;
      loadAbort?.abort();
      const abort = (loadAbort = new AbortController());
      try {
        const { activity } = await parseActivityFile(file, { signal: abort.signal });
        if (generation !== loadGeneration) return undefined;
        useInteractionStore.getState().reset();
        set({ status: 'ready', activity, error: undefined, fileName: file.name });
        return undefined;
      } catch (error) {
        if (generation !== loadGeneration) return undefined;
        return toActivityError(error, 'unsupported_format');
      }
    },

    setActivity(activity: Activity) {
      loadAbort?.abort();
      loadGeneration += 1;
      useInteractionStore.getState().reset();
      set({ status: 'ready', activity, error: undefined, fileName: activity.source.fileName });
    },

    setSport(sport: ActivitySport) {
      set((state) =>
        state.activity ? { activity: { ...state.activity, metadata: { ...state.activity.metadata, sport } } } : state,
      );
    },

    stopLoad() {
      loadAbort?.abort();
    },

    clear() {
      loadAbort?.abort();
      loadGeneration += 1;
      useInteractionStore.getState().reset();
      set({ status: 'empty', activity: undefined, error: undefined, fileName: undefined });
    },
  }));
}

export type ActivityStore = ReturnType<typeof createActivityStore>;

/** The viewer's open activity. */
export const useActivityStore = createActivityStore();

/**
 * Narrows the store's fields into the discriminated state the UI renders from.
 * A plain function rather than a store selector: it builds a fresh object, and
 * zustand needs a referentially stable snapshot, so callers memoize it.
 */
export function selectViewerState(state: ActivitySnapshot): ActivityViewerState {
  if (state.status === 'ready' && state.activity) {
    return { status: 'ready', activity: state.activity };
  }
  if (state.status === 'error' && state.error) {
    return { status: 'error', error: state.error, fileName: state.fileName };
  }
  if (state.status === 'readingFile' || state.status === 'processingFile') {
    return state.status === 'processingFile'
      ? { status: state.status, fileName: state.fileName, progress: state.readProgress }
      : { status: state.status, fileName: state.fileName };
  }
  return { status: 'empty' };
}
