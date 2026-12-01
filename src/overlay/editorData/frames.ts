import type { OverlayMetricKey, OverlayTimeline } from '../timeline';
import { addSeconds, formatStartTimecode, type SourceTimecode } from '../timecode';
import { markerVisible, sampleActivityMs, type KeptRoute, type TooShortRoute } from '../privacyTrim';
import { frameVideoTime } from '../export/plan';
import { DERIVED_SUFFIX } from '../../domain/charts';

/**
 * AV-1033 (TD-105). The overlay's numbers as data for an editor's own graphics: the figures sampled at
 * the frame times the PNG export draws, through the one timeline (offset TD-059, cut TD-081, speed
 * TD-099), so a value in a file is the value on the frame. Pure; the formats below only write rows.
 */

export interface EditorFigure {
  metric: OverlayMetricKey;
  /** The name in the JSON and the column; stable. */
  key: string;
  label: string;
  /** The stored unit, stated in every file. */
  unit: string;
}

/** The figures offered, in the stored units (not the reader's): the files carry numbers, captions carry words. */
export const EDITOR_FIGURES: readonly EditorFigure[] = [
  { metric: 'speed', key: 'speed', label: 'Speed', unit: 'm/s' },
  { metric: 'pace', key: 'pace', label: 'Pace', unit: 's/km' },
  { metric: 'distance', key: 'distance', label: 'Distance', unit: 'm' },
  { metric: 'elapsed', key: 'elapsed', label: 'Elapsed time', unit: 's' },
  { metric: 'moving', key: 'moving', label: 'Moving time', unit: 's' },
  { metric: 'elevation', key: 'elevation', label: 'Elevation', unit: 'm' },
  { metric: 'climb', key: 'climb', label: 'Climb', unit: 'm' },
  { metric: 'heartRate', key: 'heartRate', label: 'Heart rate', unit: 'bpm' },
  { metric: 'runningCadence', key: 'runningCadence', label: 'Running cadence', unit: 'spm' },
  { metric: 'cyclingCadence', key: 'cyclingCadence', label: 'Pedal cadence', unit: 'rpm' },
  { metric: 'power', key: 'power', label: 'Power', unit: 'W' },
  { metric: 'temperature', key: 'temperature', label: 'Temperature', unit: '°C' },
  { metric: 'grade', key: 'grade', label: 'Grade', unit: '%' },
  { metric: 'heading', key: 'heading', label: 'Heading', unit: 'degrees' },
  // AV-1301 (TD-109). A motorsport editor's channels: gear 0 neutral and -1 reverse, brake switch 1 on, steering and G positive to the right.
  { metric: 'engineRpm', key: 'engineRpm', label: 'Engine RPM', unit: 'rpm' },
  { metric: 'gear', key: 'gear', label: 'Gear', unit: 'gear' },
  { metric: 'throttle', key: 'throttle', label: 'Throttle', unit: '%' },
  { metric: 'brakePressure', key: 'brakePressure', label: 'Brake pressure', unit: 'bar' },
  { metric: 'brakeSwitch', key: 'brakeSwitch', label: 'Brake switch', unit: 'on=1' },
  { metric: 'steering', key: 'steering', label: 'Steering', unit: 'degrees' },
  { metric: 'lateralG', key: 'lateralG', label: 'Lateral G', unit: 'g' },
  { metric: 'longitudinalG', key: 'longitudinalG', label: 'Longitudinal G', unit: 'g' },
];

/** The figures the timeline has a value for somewhere. */
export const figuresOf = (timeline: Pick<OverlayTimeline, 'available' | 'derivedMetrics'>): EditorFigure[] =>
  EDITOR_FIGURES.filter((figure) => timeline.available.has(`metric:${figure.metric}`)).map((figure) =>
    // AV-1301. A derived figure says so in the file as it does on the overlay.
    timeline.derivedMetrics?.has(`metric:${figure.metric}`) ? { ...figure, label: `${figure.label}${DERIVED_SUFFIX}` } : figure,
  );

/** A number as a file writes it: six decimals at most, no exponent, no trailing zeros. */
export const writeNumber = (value: number): string => String(Number(value.toFixed(6)));

export interface FrameRow {
  /** From 1, as the PNG sequence numbers its files. */
  frame: number;
  /** Seconds from the export's first frame. */
  exportSeconds: number;
  /** Seconds in the source video: the cut's start added. */
  videoSeconds: number;
  /** The source's timecode at this frame, where the video has one. */
  timecode?: string;
  /** By figure key; absent where the activity has no value (outside it, or a gap). */
  values: Partial<Record<string, number>>;
  latitude?: number;
  longitude?: number;
}

export interface FrameRowsOptions {
  timeline: Pick<OverlayTimeline, 'sampleAt' | 'activityStartMs'>;
  figures: readonly EditorFigure[];
  fps: number;
  frameCount: number;
  /** TD-081. Where in the video the first frame is. */
  trimStartSeconds: number;
  /** The source timecode at the first frame, the cut's start already added (AV-1026). */
  startTimecode?: SourceTimecode;
  /**
   * TD-091. Absent: no position is written. Present: a position only at a moment the privacy trim
   * keeps, and none at all where the route is too short to trim.
   */
  positions?: KeptRoute | TooShortRoute;
  onProgress?: (done: number, total: number) => void;
}

/** Frames drawn between two yields to the page. */
const CHUNK = 2000;
const yieldToPage = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** The rows of the export, one per frame, built in chunks so a long cut does not freeze the page. */
export async function buildFrameRows(options: FrameRowsOptions): Promise<FrameRow[]> {
  const { timeline, figures, fps, frameCount, trimStartSeconds, startTimecode, positions } = options;
  const rows: FrameRow[] = [];
  for (let index = 0; index < frameCount; index += 1) {
    const exportSeconds = frameVideoTime(index, fps);
    const videoSeconds = trimStartSeconds + exportSeconds;
    const sample = timeline.sampleAt(videoSeconds);
    const row: FrameRow = { frame: index + 1, exportSeconds, videoSeconds, values: {} };
    if (startTimecode) row.timecode = formatStartTimecode(addSeconds(startTimecode, exportSeconds));
    if (sample) {
      for (const figure of figures) {
        const value = sample.values[`metric:${figure.metric}`];
        // Pace at a standstill is the overlay's 0, which a file would read as infinitely fast: no value.
        if (typeof value === 'number' && Number.isFinite(value) && !(figure.metric === 'pace' && value <= 0)) row.values[figure.key] = value;
      }
      if (positions) {
        if (!positions.tooShort && sample.position && markerVisible(positions, sampleActivityMs(timeline, sample))) {
          row.latitude = sample.position.lat;
          row.longitude = sample.position.lon;
        } else {
          // With positions on, a hidden moment's heading would let the hidden stretch be walked back from the first kept position.
          delete row.values.heading;
        }
      }
    }
    rows.push(row);
    if ((index + 1) % CHUNK === 0) {
      options.onProgress?.(index + 1, frameCount);
      await yieldToPage();
    }
  }
  return rows;
}
