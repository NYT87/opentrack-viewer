import { ActivityError } from '../../domain/errors';
import { sniffDelimiter } from '../detectFormat';
import { progressEvery, LogSink, type LogSample } from '../logs/sink';
import { unitFactor, type ColumnMapping, type CsvField } from './fields';
import type { Activity } from '../../domain/activity';

export const CSV_PARSER_VERSION = '1.0.0';

/** A longer field is no data log: it is a file with no line ends, or a quote that never closes. */
const MAX_FIELD_CHARS = 10_000;
const MAX_COLUMNS = 512;
/** How much of the file the mapping step reads: the header and the rows it shows. */
export const PREVIEW_CHARS = 64 * 1024;

/**
 * AV-1302 (TD-110). The rows of a delimited text, with quoted fields (a delimiter or a line break inside
 * quotes belongs to the field, `""` is a quote). Lazy, so a large file is never held as rows; bounded, so
 * a file that is one endless line, or an unclosed quote, ends in an error rather than in memory.
 */
export function* csvRows(text: string, delimiter: string): Generator<{ cells: string[]; end: number }> {
  let cells: string[] = [];
  let field = '';
  let quoted = false;
  let i = 0;
  const tooBig = () =>
    new ActivityError('invalid_log', 'This file has a field or a line that is far too long for a data log.');
  while (i < text.length) {
    const char = text[i]!;
    if (quoted) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        quoted = false;
      } else field += char;
      i += 1;
    } else if (char === '"' && field === '') {
      quoted = true;
      i += 1;
    } else if (char === delimiter) {
      cells.push(field);
      field = '';
      i += 1;
      if (cells.length > MAX_COLUMNS) throw tooBig();
    } else if (char === '\n' || char === '\r') {
      i += char === '\r' && text[i + 1] === '\n' ? 2 : 1;
      cells.push(field);
      field = '';
      // A blank line is not a row.
      if (cells.length > 1 || cells[0]!.trim() !== '') yield { cells, end: i };
      cells = [];
    } else {
      field += char;
      i += 1;
    }
    if (field.length > MAX_FIELD_CHARS) throw tooBig();
  }
  if (field !== '' || cells.length > 0) {
    cells.push(field);
    yield { cells, end: text.length };
  }
}

/** The first rows of a text as the dialog shows them. */
export function previewRows(headText: string, delimiter: string, limit = 11): string[][] {
  const rows: string[][] = [];
  try {
    for (const row of csvRows(headText, delimiter)) {
      rows.push(row.cells);
      if (rows.length >= limit) break;
    }
  } catch {
    // The head of a file that is not a log: whatever was read is shown, and the reader can cancel.
  }
  return rows;
}

export interface CsvHead {
  headText: string;
  delimiter: string;
  decimal: '.' | ',';
}

/** A comma is a decimal separator only where it cannot be the delimiter: `12,5` against `12.5` in the rows. */
export function detectDecimal(headText: string, delimiter: string): '.' | ',' {
  if (delimiter === ',') return '.';
  let comma = 0;
  let dot = 0;
  for (const row of previewRows(headText, delimiter).slice(1)) {
    for (const cell of row) {
      if (/^\s*[+-]?\d+,\d+\s*$/.test(cell)) comma += 1;
      else if (/^\s*[+-]?\d+\.\d+\s*$/.test(cell)) dot += 1;
    }
  }
  return comma > dot ? ',' : '.';
}

/** The start of the file, its delimiter and its decimal separator, as far as they can be told. */
export function readCsvHead(text: string): CsvHead {
  let headText = text.slice(0, PREVIEW_CHARS);
  if (text.length > PREVIEW_CHARS) headText = headText.slice(0, headText.lastIndexOf('\n') + 1 || PREVIEW_CHARS);
  const lines = headText.split(/\r?\n/).filter((line) => line.trim() !== '').slice(0, 6);
  const delimiter = sniffDelimiter(lines) ?? ',';
  return { headText, delimiter, decimal: detectDecimal(headText, delimiter) };
}

const NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;

/** A number, `undefined` for an empty cell, `NaN` for text that is not one. */
export function readNumber(cell: string | undefined, decimal: '.' | ','): number | undefined {
  const text = (cell ?? '').trim();
  if (text === '') return undefined;
  const value = NUMBER.test(decimal === ',' ? text.replace(',', '.') : text) ? Number(decimal === ',' ? text.replace(',', '.') : text) : NaN;
  return Number.isFinite(value) ? value : NaN;
}

const DATE_TIME = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2}([.,]\d+)?)?\s*(Z|[+-]\d{2}:?\d{2})?$/i;

/** A date-time cell as UTC milliseconds: ISO text (taken as UTC where it states no zone), or epoch seconds or milliseconds. */
export function readDateTime(cell: string | undefined): number | undefined {
  const text = (cell ?? '').trim();
  if (text === '') return undefined;
  if (NUMBER.test(text)) {
    const value = Number(text);
    // Seconds (2001 to 5138) or milliseconds (to 2286); anything else is no time this app can date.
    return value >= 1e11 && value < 1e14 ? value : value >= 1e9 && value < 1e11 ? value * 1000 : NaN;
  }
  if (!DATE_TIME.test(text)) return NaN;
  const iso = text.replace(/\s+(?=[Z+-])/i, '').replace(' ', 'T').replace(',', '.');
  return Date.parse(/(Z|[+-]\d{2}:?\d{2})$/i.test(iso) ? iso : `${iso}Z`);
}

function readBoolean(cell: string | undefined, decimal: '.' | ','): boolean | undefined {
  const text = (cell ?? '').trim().toLowerCase();
  if (text === '') return undefined;
  if (['1', 'true', 'on', 'yes', 'y'].includes(text)) return true;
  if (['0', 'false', 'off', 'no', 'n'].includes(text)) return false;
  const value = readNumber(text, decimal);
  return value === undefined || Number.isNaN(value) ? undefined : value > 0;
}

/** Sets a value on a sample by what the column is, in the stored unit (`stored`; a position and the integers are as read). */
export function applyField(sample: LogSample, field: CsvField, value: number, stored: number): void {
  switch (field) {
    case 'lat': sample.lat = value; break;
    case 'lon': sample.lon = value; break;
    case 'speed': sample.speedMetersPerSecond = stored; break;
    case 'elevation': sample.elevationMeters = stored; break;
    case 'distance': sample.distanceMeters = stored; break;
    case 'heartRate': sample.heartRateBpm = value; break;
    case 'rpm': sample.engineRpm = value; break;
    case 'gear': sample.gear = value; break;
    case 'throttle': sample.throttlePercent = stored; break;
    case 'brake': sample.brakeBar = stored; break;
    case 'steering': sample.steeringDegrees = stored; break;
    case 'lateralG': sample.lateralG = stored; break;
    case 'longitudinalG': sample.longitudinalG = stored; break;
  }
}

export interface ParseCsvOptions {
  fileName?: string;
  fileSizeBytes?: number;
  onProgress?: (fraction: number) => void;
  signal?: AbortSignal;
}

/**
 * AV-1302 (TD-110). A CSV or TSV as an activity, with the columns the reader mapped. The first row is the
 * header. Units are converted on the way in; a value that is not a number is counted, not guessed at.
 */
export function parseCsv(text: string, mapping: ColumnMapping, options: ParseCsvOptions = {}): Activity {
  const sink = new LogSink();
  const tick = progressEvery(20_000, options.onProgress, options.signal);
  const columns = mapping.columns.map((choice, index) => ({
    index,
    field: choice.field,
    factor: unitFactor(choice.field, choice.unit),
  })).filter((column) => column.field !== 'ignore');
  const absolute = columns.some((column) => column.field === 'timeAbsolute');
  let first = true;
  let firstSeconds: number | undefined;

  for (const { cells, end } of csvRows(text.replace(/^\uFEFF/, ''), mapping.delimiter)) {
    if (first) {
      first = false;
      continue;
    }
    tick(end, text.length);
    const sample: LogSample = {};
    for (const { index, field, factor } of columns) {
      const cell = cells[index];
      if (field === 'timeAbsolute') {
        const ms = readDateTime(cell);
        if (Number.isNaN(ms)) sink.drop('unreadable');
        else if (ms !== undefined) sample.timeMs = ms;
        continue;
      }
      if (field === 'brakeOn') {
        const on = readBoolean(cell, mapping.decimal);
        if (on !== undefined) sample.brakeOn = on;
        continue;
      }
      const value = readNumber(cell, mapping.decimal);
      if (value === undefined) continue;
      if (Number.isNaN(value)) {
        sink.drop('unreadable');
        continue;
      }
      const stored = value * factor;
      if (field === 'timeSeconds') {
        if (!absolute) {
          firstSeconds ??= stored;
          sample.seconds = stored - firstSeconds;
        }
      } else applyField(sample, field, value, stored);
    }
    sink.add(sample);
  }

  return sink.finish({
    format: 'csv',
    parserVersion: CSV_PARSER_VERSION,
    fileName: options.fileName,
    fileSizeBytes: options.fileSizeBytes,
    sport: mapping.sport,
    relativeTime: !absolute && columns.some((column) => column.field === 'timeSeconds'),
  });
}
