import { ActivityError } from '../../domain/errors';
import { applyField } from '../csv/parseCsv';
import { suggestColumn, unitFactor, type CsvField } from '../csv/fields';
import { LogSink, progressEvery, textLines, type LogSample } from '../logs/sink';
import type { Activity, ActivityLap } from '../../domain/activity';

export const VBO_PARSER_VERSION = '1.0.0';

export interface ParseVboOptions {
  fileName?: string;
  fileSizeBytes?: number;
  onProgress?: (fraction: number) => void;
  signal?: AbortSignal;
}

/** Channels a VBO states no unit for (Racelogic: "standard channels"). */
const STANDARD = ['sats', 'satellites', 'heading', 'height', 'vert-vel', 'dgps'];

type Role = 'time' | 'lat' | 'long' | 'velocity' | { field: CsvField; factor: number } | undefined;

/** Speed units a standard velocity channel names in its header line, as a factor to m/s. */
function velocityFactor(name: string): number {
  const lower = name.toLowerCase();
  if (lower.includes('mph')) return 0.44704;
  if (lower.includes('knot')) return 1852 / 3600;
  if (lower.includes('m/s')) return 1;
  return 1 / 3.6;
}

/** `07/12/2014`: day first, as Racelogic's own example reads, unless the second number can only be a day. */
function fileDate(line: string): number | undefined {
  const match = /(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(line);
  if (!match) return undefined;
  const [a, b, year] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const [day, month] = b > 12 && a <= 12 ? [b, a] : [a, b];
  if (month < 1 || month > 12 || day < 1 || day > 31) return undefined;
  return Date.UTC(year, month - 1, day);
}

/** `hhmmss.ss` as seconds into the day, or `undefined` where it is not a time. */
function timeOfDay(value: number): number | undefined {
  const hours = Math.floor(value / 10_000);
  const minutes = Math.floor(value / 100) % 100;
  const seconds = value % 100;
  if (hours > 23 || minutes > 59 || seconds >= 61 || value < 0) return undefined;
  return hours * 3600 + minutes * 60 + seconds;
}

/** AV-1306 (TD-114). A lap of the file's own, in seconds from its start (rounded to the millisecond, as a point's time is). */
function lapOf(index: number, start: number, end: number): ActivityLap {
  const [from, to] = [Math.round(start * 1000), Math.round(end * 1000)];
  return { index, startTime: new Date(from), endTime: new Date(to), durationSeconds: (to - from) / 1000 };
}

/**
 * AV-1302 (TD-110). A Racelogic VBO file, from Racelogic's description of the format (developers.racelogic.co.uk,
 * "VBO file structure"): a date line, then `[header]`, `[channel units]`, `[column names]` and `[data]`
 * sections; columns separated by spaces. Time is `hhmmss.ss` UTC; latitude and longitude are minutes
 * (longitude positive west, so it is negated); speed is the channel's km/h, mph, knots or m/s. Any other
 * column whose name (with its unit from `[channel units]`) is one the CSV mapping knows is read the same way.
 */
export function parseVbo(text: string, options: ParseVboOptions = {}): Activity {
  const sink = new LogSink();
  const tick = progressEvery(20_000, options.onProgress, options.signal);
  let section = '';
  let date: number | undefined;
  const header: string[] = [];
  const units: string[] = [];
  let columnNames: string[] | undefined;
  let roles: Role[] | undefined;
  let day = 0;
  let previousSeconds: number | undefined;
  let firstSeconds: number | undefined;
  // AV-1306 (TD-114). A lap timer: each lap starts at the last one's start plus its last reading plus the
  // mean row step so far (most rows share a time at 0.1 s resolution, so a median step would be 0).
  let lap = 0;
  let lapStart = 0;
  let lastReading = 0;
  let stepSum = 0;
  let steps = 0;
  const laps: ActivityLap[] = [];

  const buildRoles = (): Role[] => {
    const names = columnNames ?? header.map((name) => name.toLowerCase().replace('latitude', 'lat').replace('longitude', 'long'));
    // The standard channels state no unit; the others, in order, take the unit lines in order.
    let custom = 0;
    return names.map((name): Role => {
      const lower = name.toLowerCase();
      if (lower === 'time') return 'time';
      if (lower === 'lat' || lower === 'latitude') return 'lat';
      if (lower === 'long' || lower === 'longitude') return 'long';
      if (lower === 'velocity' || lower === 'speed') return 'velocity';
      const standard = STANDARD.includes(lower) || /^(velocity|vertical)/.test(lower);
      const unit = standard ? undefined : units[custom++];
      const choice = suggestColumn(unit ? `${name} (${unit.trim()})` : name);
      return choice.field === 'ignore' ? undefined : { field: choice.field, factor: unitFactor(choice.field, choice.unit) };
    });
  };
  let velocity = 1 / 3.6;

  for (const entry of textLines(text)) {
    if (!entry) {
      sink.drop('unreadable');
      continue;
    }
    const line = entry.line.trim();
    // Blank lines are valid in `[channel units]` (a channel with no unit); the ones that end it are trimmed below.
    if (line === '') {
      if (section === 'channel units') units.push('');
      continue;
    }
    const heading = /^\[(.+)\]$/.exec(line);
    if (heading) {
      section = heading[1]!.toLowerCase();
      continue;
    }
    if (section === '') {
      date ??= /created/i.test(line) ? fileDate(line) : undefined;
    } else if (section === 'header') {
      header.push(line);
    } else if (section === 'channel units') {
      units.push(line);
    } else if (section === 'column names') {
      columnNames = line.split(/\s+/);
    } else if (section === 'data') {
      if (!roles) {
        roles = buildRoles();
        const at = roles.indexOf('velocity');
        if (at >= 0 && header.length === roles.length) velocity = velocityFactor(header[at]!);
      }
      tick(entry.end, text.length);
      const cells = line.split(/\s+/);
      if (cells.length < roles.length) {
        sink.drop('unreadable');
        continue;
      }
      const sample: LogSample = {};
      let lat: number | undefined;
      let long: number | undefined;
      roles.forEach((role, index) => {
        if (!role) return;
        const value = Number(cells[index]);
        if (!Number.isFinite(value)) {
          sink.drop('unreadable');
          return;
        }
        if (role === 'time') {
          const seconds = timeOfDay(value);
          if (seconds === undefined) {
            sink.drop('unreadable');
            return;
          }
          // A fall of over 5 s to under 5 s, from a reading `mmss.s` can hold, is a lap timer
          // starting its next lap, whatever date line the file has; a UTC clock that falls is not (past midnight it starts over).
          if (previousSeconds !== undefined && previousSeconds - seconds > 5 && seconds < 5 && previousSeconds < 3600) {
            const next = lapStart + lastReading + (steps ? stepSum / steps : 0);
            laps.push(lapOf(lap, lapStart, next));
            lapStart = next;
            // Lap 1's first reading is its time: the rows so far were counted from the first row.
            if (lap === 0) sink.shift(date === undefined ? firstSeconds! : -date / 1000);
            lap += 1;
          } else if (previousSeconds !== undefined && seconds < previousSeconds - 12 * 3600) day += 1;
          else if (previousSeconds !== undefined && seconds >= previousSeconds) {
            stepSum += seconds - previousSeconds;
            steps += 1;
          }
          lastReading = seconds;
          previousSeconds = seconds;
          const sinceMidnight = day * 86_400 + seconds;
          firstSeconds ??= sinceMidnight;
          if (date !== undefined && lap === 0) sample.timeMs = date + sinceMidnight * 1000;
          else sample.seconds = lap > 0 ? lapStart + seconds : sinceMidnight - firstSeconds;
        } else if (role === 'lat') lat = value / 60;
        else if (role === 'long') long = -value / 60;
        else if (role === 'velocity') sample.speedMetersPerSecond = value * velocity;
        else applyField(sample, role.field, value, value * role.factor);
      });
      if (lat !== undefined || long !== undefined) {
        sample.lat = lat;
        sample.lon = long;
      }
      sink.add(sample);
    }
  }

  if (header.length === 0 || roles === undefined) {
    throw new ActivityError('invalid_log', 'This VBO file has no [header] or no [data] section.');
  }
  // The last lap ends with the log, not at a line: listed, but not a candidate for the best lap.
  if (lap > 0 && lastReading > 0) laps.push({ ...lapOf(lap, lapStart, lapStart + lastReading), partial: true });

  return sink.finish({
    format: 'vbo',
    parserVersion: VBO_PARSER_VERSION,
    fileName: options.fileName,
    fileSizeBytes: options.fileSizeBytes,
    // A VBOX is a vehicle logger, and a car outruns the 35 m/s that every other sport's speeds are held to.
    sport: 'motorsport',
    relativeTime: (date === undefined && roles.includes('time')) || lap > 0,
    laps,
  });
}
