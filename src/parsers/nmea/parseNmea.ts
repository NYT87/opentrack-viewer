import type { Activity, ActivityWarning } from '../../domain/activity';
import { nmeaChecksumOk } from '../detectFormat';
import { LogSink, progressEvery, textLines } from '../logs/sink';

export const NMEA_PARSER_VERSION = '1.0.0';

export interface ParseNmeaOptions {
  fileName?: string;
  fileSizeBytes?: number;
  onProgress?: (fraction: number) => void;
  signal?: AbortSignal;
}

const KNOT_MPS = 1852 / 3600;

/** `ddmm.mmmm` (or `dddmm.mmmm`) and its hemisphere as signed degrees; `undefined` where it is not a position. */
function degrees(value: string | undefined, hemisphere: string | undefined, negative: string): number | undefined {
  if (!value || !/^\d+(\.\d*)?$/.test(value)) return undefined;
  const number = Number(value);
  const whole = Math.floor(number / 100);
  const minutes = number - whole * 100;
  if (minutes >= 60 || (hemisphere !== 'N' && hemisphere !== 'S' && hemisphere !== 'E' && hemisphere !== 'W')) return undefined;
  return (whole + minutes / 60) * (hemisphere === negative ? -1 : 1);
}

/** `hhmmss.ss` as seconds into the day. */
function secondsOfDay(time: string | undefined): number | undefined {
  const match = /^(\d{2})(\d{2})(\d{2}(?:\.\d+)?)$/.exec(time ?? '');
  if (!match) return undefined;
  const [h, m, s] = [Number(match[1]), Number(match[2]), Number(match[3])];
  return h > 23 || m > 59 || s >= 61 ? undefined : h * 3600 + m * 60 + s;
}

/** `ddmmyy`, the year read as 2000 and over unless 80 or more. */
function rmcDate(value: string | undefined): number | undefined {
  const match = /^(\d{2})(\d{2})(\d{2})$/.exec(value ?? '');
  if (!match) return undefined;
  const [day, month, yy] = [Number(match[1]), Number(match[2]), Number(match[3])];
  if (day < 1 || day > 31 || month < 1 || month > 12) return undefined;
  return Date.UTC(yy >= 80 ? 1900 + yy : 2000 + yy, month - 1, day);
}

interface Epoch {
  seconds: number;
  /** The date its RMC gave (UTC midnight, ms). */
  date?: number;
  lat?: number;
  lon?: number;
  speed?: number;
  altitude?: number;
}

/**
 * AV-1302 (TD-110). NMEA 0183 sentences as an activity: RMC (time, status `A` only, position, speed over
 * ground in knots, date) and GGA (time, fix quality above 0, position, altitude in metres). A point for
 * each distinct time; a GGA's altitude joins the RMC of the same time. A sentence with a bad checksum,
 * and one with no fix, is dropped and counted in one warning. Time is absolute when an RMC gives the
 * date and counts from the first epoch otherwise (a GGA-only log).
 */
export function parseNmea(text: string, options: ParseNmeaOptions = {}): Activity {
  const tick = progressEvery(20_000, options.onProgress, options.signal);
  const epochs = new Map<string, Epoch>();
  let date: number | undefined;
  /** Times of day only repeat across midnight: the clock going back is another day, and another set of epochs. */
  let wraps = 0;
  let lastSeconds: number | undefined;
  let badChecksum = 0;
  let noFix = 0;

  for (const entry of textLines(text, 1000)) {
    if (!entry) continue;
    const line = entry.line.trim();
    tick(entry.end, text.length);
    const type = /^\$G[PNL](RMC|GGA),/.exec(line)?.[1];
    if (!type) continue;
    if (!nmeaChecksumOk(line)) {
      badChecksum += 1;
      continue;
    }
    const fields = line.slice(1, line.indexOf('*')).split(',');
    // No fix is counted whatever else is missing: a receiver sends these, with no time, before its first fix.
    if (type === 'RMC' ? fields[2] !== 'A' : !(Number(fields[6]) > 0)) {
      noFix += 1;
      continue;
    }
    const seconds = secondsOfDay(fields[1]);
    if (seconds === undefined) continue;
    if (lastSeconds !== undefined && seconds < lastSeconds - 12 * 3600) wraps += 1;
    lastSeconds = seconds;
    let key = `${wraps}|${fields[1]}`;
    if (type === 'RMC') {
      const day = rmcDate(fields[9]);
      date ??= day;
      // The same time on another date is another moment (a log of several days, run on).
      const known = epochs.get(key);
      if (known?.date !== undefined && day !== undefined && known.date !== day) {
        wraps += 1;
        key = `${wraps}|${fields[1]}`;
      }
      const epoch = epochs.get(key) ?? { seconds };
      // An RMC dates its epoch, whichever of the two sentences came first.
      epoch.date = day ?? epoch.date;
      epoch.lat = degrees(fields[3], fields[4], 'S');
      epoch.lon = degrees(fields[5], fields[6], 'W');
      const knots = fields[7] === '' ? NaN : Number(fields[7]);
      if (Number.isFinite(knots)) epoch.speed = knots * KNOT_MPS;
      epochs.set(key, epoch);
    } else {
      const epoch = epochs.get(key) ?? { seconds };
      epoch.lat ??= degrees(fields[2], fields[3], 'S');
      epoch.lon ??= degrees(fields[4], fields[5], 'W');
      const altitude = fields[9] === '' ? NaN : Number(fields[9]);
      if (Number.isFinite(altitude)) epoch.altitude = altitude;
      epochs.set(key, epoch);
    }
  }

  const sink = new LogSink();
  let day = 0;
  let previous: number | undefined;
  let first: number | undefined;
  for (const epoch of epochs.values()) {
    // The clock starts over at midnight UTC; a date of its own says which day, and without one a day is added.
    if (epoch.date === undefined && previous !== undefined && epoch.seconds < previous - 12 * 3600) day += 1;
    previous = epoch.seconds;
    const sinceMidnight = (epoch.date === undefined ? day * 86_400 : 0) + epoch.seconds;
    first ??= sinceMidnight;
    const base = epoch.date ?? date;
    sink.add({
      ...(base !== undefined ? { timeMs: base + sinceMidnight * 1000 } : { seconds: sinceMidnight - first }),
      lat: epoch.lat,
      lon: epoch.lon,
      speedMetersPerSecond: epoch.speed,
      elevationMeters: epoch.altitude,
    });
  }

  const warnings: ActivityWarning[] = [];
  if (badChecksum + noFix > 0) {
    warnings.push({
      code: 'nmea_sentences_dropped',
      message: `Sentences left out: ${badChecksum} with a bad checksum, ${noFix} with no fix.`,
      severity: 'warning',
    });
  }
  return sink.finish({
    format: 'nmea',
    parserVersion: NMEA_PARSER_VERSION,
    fileName: options.fileName,
    fileSizeBytes: options.fileSizeBytes,
    relativeTime: date === undefined,
    warnings,
  });
}
