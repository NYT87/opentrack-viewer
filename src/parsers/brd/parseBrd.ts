import type { Activity, ActivityLap } from '../../domain/activity';
import { LogSink, progressEvery, textLines, type LogSample } from '../logs/sink';

export const BRD_PARSER_VERSION = '1.0.0';

export interface ParseBrdOptions {
  fileName?: string;
  fileSizeBytes?: number;
  onProgress?: (fraction: number) => void;
  signal?: AbortSignal;
}

/** `mm:ss.ss` as seconds, or `undefined` where it is not a lap time. */
function lapTime(cell: string): number | undefined {
  const match = /^(\d+):(\d\d(?:\.\d+)?)$/.exec(cell);
  return match ? Number(match[1]) * 60 + Number(match[2]) : undefined;
}

/**
 * AV-1306 (TD-114). A DriftBox `.brd` export: no header, tab separated, 25 fields a row. Read: lap number (1),
 * lap time `mm:ss.ss` since the lap began (2), longitudinal G, positive forwards (3), lateral G, positive right
 * (4), speed km/h (5), latitude and longitude in degrees (8, 9) and height in metres (10). The heading (6), the
 * yaw rate (7), the unused inputs and the five sector times (20 to 24) are not read: an activity point has no
 * heading, and sectors need lines (TD-111). A lap begins where its number changes, at the previous lap's start
 * plus that lap's last lap time, so the times run on from lap 1 at 0.
 */
export function parseBrd(text: string, options: ParseBrdOptions = {}): Activity {
  const sink = new LogSink();
  const tick = progressEvery(20_000, options.onProgress, options.signal);
  const laps: ActivityLap[] = [];
  let lapNumber: number | undefined;
  let start = 0;
  let last = 0;

  const close = () => {
    const lap = laps[laps.length - 1];
    if (!lap) return;
    lap.endTime = new Date(Math.round((start + last) * 1000));
    lap.durationSeconds = last;
  };

  for (const entry of textLines(text)) {
    if (!entry) {
      sink.drop('unreadable');
      continue;
    }
    if (entry.line.trim() === '') continue;
    tick(entry.end, text.length);
    const cells = entry.line.split('\t');
    const number = /^\d+$/.test(cells[0]!) ? Number(cells[0]) : 0;
    const reading = lapTime(cells[1] ?? '');
    if (cells.length < 10 || number < 1 || reading === undefined) {
      sink.drop('unreadable');
      continue;
    }
    // A new lap is a new number with the lap time starting over: one row with a stray number is not a lap.
    if (number !== lapNumber && (lapNumber === undefined || reading < last)) {
      if (lapNumber !== undefined) {
        close();
        start += last;
      }
      laps.push({ index: laps.length, startTime: new Date(Math.round(start * 1000)) });
      lapNumber = number;
    }
    last = reading;
    const read = (at: number): number | undefined => {
      const value = Number(cells[at]);
      if (cells[at]!.trim() !== '' && Number.isFinite(value)) return value;
      sink.drop('unreadable');
      return undefined;
    };
    const sample: LogSample = { seconds: start + reading };
    sample.longitudinalG = read(2);
    sample.lateralG = read(3);
    const kmh = read(4);
    if (kmh !== undefined) sample.speedMetersPerSecond = kmh / 3.6;
    const lat = read(7);
    const lon = read(8);
    // A receiver with no fix writes 0, 0.
    if (lat !== undefined && lon !== undefined && (lat !== 0 || lon !== 0)) {
      sample.lat = lat;
      sample.lon = lon;
    }
    sample.elevationMeters = read(9);
    sink.add(sample);
  }
  close();
  // The last lap ends with the log, not at a line: listed, but not a candidate for the best lap.
  if (laps.length > 0) laps[laps.length - 1]!.partial = true;

  return sink.finish({
    format: 'brd',
    parserVersion: BRD_PARSER_VERSION,
    fileName: options.fileName,
    fileSizeBytes: options.fileSizeBytes,
    sport: 'motorsport',
    relativeTime: true,
    laps,
  });
}
