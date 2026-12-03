import type { Activity } from '../domain/activity';
import { ActivityError, toActivityError, type ActivityErrorCode } from '../domain/errors';
import { assertUsableActivity } from '../domain/validation';
import { detectSupportedFormat, type FormatDetection } from './detectFormat';
import { parseGpx } from './gpx/parseGpx';
import { parseTcx } from './tcx/parseTcx';
import { parseKml } from './kml/parseKml';
import { assertFileSize, MAX_LOG_FILE_BYTES } from './limits';
import { extensionOf } from './detectFormat';

const LOG_NAMES = ['csv', 'tsv', 'txt', 'log', 'vbo', 'nmea', 'brd'];
import { readCsvHead } from './csv/parseCsv';
import { readLog } from './logs/readLog';
import { requestMapping } from '../state/columnMappingStore';

export { detectFormat, detectSupportedFormat, SUPPORTED_FORMATS } from './detectFormat';
export type { FormatDetection } from './detectFormat';

/**
 * Parser registry. Every entry is async so a parser can move to a Web Worker
 * (plan §14) without touching callers.
 */
type ParserFn = (file: File, options: ParseActivityFileOptions) => Promise<Activity>;

const REGISTRY: Partial<Record<FormatDetection['format'], ParserFn>> = {
  gpx: async (file, options) => {
    const text = await readText(file);
    options.onPhase?.('processing');
    return parseGpx(text, { fileName: file.name, fileSizeBytes: file.size });
  },
  // AV-751. XML like GPX, so it needs no library and loads with the app.
  tcx: async (file, options) => {
    const text = await readText(file);
    options.onPhase?.('processing');
    return parseTcx(text, { fileName: file.name, fileSizeBytes: file.size });
  },
  // AV-761. XML again, and read into the same `Activity` as everything else:
  // a KML route is converted by the exporter registry, never by a KML-specific
  // path (TD-033). No URL the file names is ever requested.
  kml: async (file, options) => {
    const text = await readText(file);
    options.onPhase?.('processing');
    return parseKml(text, { fileName: file.name, fileSizeBytes: file.size });
  },
  // AV-1302 (TD-110). Data logs are read in a worker, with progress and a stop. A CSV first asks which
  // column is what, through the one mapping step every caller shares: cancelling it ends the parse.
  csv: async (file, options) => {
    const head = readCsvHead((await readText(file.slice(0, 80_000))).replace(/^\uFEFF/, ''));
    const mapping = await requestMapping({ fileName: file.name, ...head }, options.signal);
    if (options.signal?.aborted) throw new ActivityError('extraction_cancelled', 'Reading the log was stopped.');
    if (!mapping) throw new ActivityError('mapping_cancelled', 'Column mapping cancelled.');
    options.onPhase?.('processing');
    return readLog({ kind: 'csv', file, mapping }, options);
  },
  vbo: async (file, options) => {
    options.onPhase?.('processing');
    return readLog({ kind: 'vbo', file }, options);
  },
  nmea: async (file, options) => {
    options.onPhase?.('processing');
    return readLog({ kind: 'nmea', file }, options);
  },
  // AV-1306 (TD-114). A DriftBox export, read by the same worker as the other logs.
  brd: async (file, options) => {
    options.onPhase?.('processing');
    return readLog({ kind: 'brd', file }, options);
  },
  // No `gopro` entry: video is read on its own route (`AV-907`), not through
  // the generic intake, because it needs progress and cancellation. See
  // `SUPPORTED_FORMATS`.
  // AV-702. Imported lazily so the FIT library — ~61 KB gzipped — stays off the
  // initial page load and out of the main bundle (TD-018). It is still
  // precached by the service worker afterwards, in the background, so that
  // opening a .fit file works offline; the same is true of the map chunk.
  fit: async (file, options) => {
    const { parseFit } = await import('./fit/parseFit');
    const buffer = await file.arrayBuffer();
    options.onPhase?.('processing');
    return parseFit(buffer, { fileName: file.name, fileSizeBytes: file.size });
  },
};

/** How a parser's own failure is reported when it throws something untyped. */
const PARSE_FAILURE: Partial<Record<FormatDetection['format'], ActivityErrorCode>> = {
  gpx: 'invalid_gpx_xml',
  fit: 'fit_parse_failed',
  tcx: 'invalid_tcx_xml',
  kml: 'invalid_kml_xml',
  csv: 'invalid_log',
  vbo: 'invalid_log',
  nmea: 'invalid_log',
  brd: 'invalid_log',
};

/** Files above this size get a "slow parse" heads-up warning (plan §15). */
const LARGE_FILE_BYTES = 15 * 1024 * 1024;

export interface ParseFileResult {
  activity: Activity;
  detection: FormatDetection;
}

export type ParsePhase = 'reading' | 'processing';

export interface ParseActivityFileOptions {
  /** Reports which wait the user is currently in (AV-004). */
  onPhase?: (phase: ParsePhase) => void;
  /** AV-1302. How far a log has been read, 0 to 1; only the data logs (CSV, VBO, NMEA) report it. */
  onProgress?: (fraction: number) => void;
  /** AV-1302. Aborting stops a log's read (its worker is terminated) and the parse ends as stopped. */
  signal?: AbortSignal;
}

/**
 * Full intake pipeline (plan §7): detect → parse → validate. All of it runs in
 * the browser; nothing here performs a network request.
 */
export async function parseActivityFile(
  file: File,
  options: ParseActivityFileOptions = {},
): Promise<ParseFileResult> {
  // A data log may be larger than any other file. Only a file named like one is let past 32 MiB unsniffed,
  // and it must then turn out to be one.
  if (LOG_NAMES.includes(extensionOf(file.name))) {
    if (!(file.size <= MAX_LOG_FILE_BYTES)) {
      throw new ActivityError('import_limit_exceeded', 'Data logs must be 128 MiB or smaller. Split this log into smaller files before opening it.');
    }
  } else assertFileSize(file.size);
  options.onPhase?.('reading');
  const detection = await detectSupportedFormat(file);
  if (!['csv', 'vbo', 'nmea', 'brd'].includes(detection.format)) assertFileSize(file.size);
  const parser = REGISTRY[detection.format];

  if (!parser) {
    throw new ActivityError(
      'unsupported_format',
      `No parser is registered for ${detection.format.toUpperCase()} files.`,
    );
  }

  let activity: Activity;
  try {
    activity = await parser(file, options);
  } catch (error) {
    throw toActivityError(error, PARSE_FAILURE[detection.format] ?? 'invalid_gpx_xml');
  }

  const validation = assertUsableActivity(activity);
  activity.warnings.push(...validation.warnings);

  if (file.size > LARGE_FILE_BYTES) {
    activity.warnings.push({
      code: 'large_file_slow_parse',
      message: 'This is a large file; interaction may be slower than usual.',
      severity: 'info',
    });
  }

  return { activity, detection };
}

async function readText(file: Blob): Promise<string> {
  try {
    return await file.text();
  } catch (error) {
    throw new ActivityError('file_read_failed', 'The file could not be read.', { cause: error });
  }
}
