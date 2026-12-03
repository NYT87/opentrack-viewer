import type { ActivitySourceFormat } from '../domain/activity';
import { ActivityError } from '../domain/errors';

export interface FormatDetection {
  format: ActivitySourceFormat;
  /** How the format was determined, for diagnostics and tests. */
  via: 'extension' | 'xml-root' | 'signature' | 'content';
}

/** Bytes read from the head of the file for signature sniffing. */
const SIGNATURE_BYTES = 512;

/**
 * AV-902. How much of a video's tail to sniff for GoPro's markers.
 *
 * A camera writes `moov` — and with it the `gpmd` track and GoPro's `udta`
 * atoms — at the *end* of the file, so the head cannot answer the question. 64
 * KiB of a multi-gigabyte recording is still the minimum needed to identify it,
 * and it is read only once the head has already said this is a video.
 */
const VIDEO_TAIL_BYTES = 64 * 1024;

const EXTENSION_FORMATS: Record<string, ActivitySourceFormat> = {
  gpx: 'gpx',
  fit: 'fit',
  tcx: 'tcx',
  kml: 'kml',
  geojson: 'geojson',
  json: 'geojson',
  csv: 'csv',
  tsv: 'csv',
  // AV-1302 (TD-110). `.txt` and `.log` are read only when their content is a table, a VBO or NMEA: a
  // plain text file with that name is not offered a column mapping.
  vbo: 'vbo',
  nmea: 'nmea',
  // AV-1306 (TD-114). A DriftBox export.
  brd: 'brd',
  mp4: 'video',
  mov: 'video',
};

/**
 * Formats the generic file intake accepts.
 *
 * `gopro` is deliberately absent even though `extractGpmf` and `parseGopro`
 * can read one: `AV-907` gives video its own route, because pulling telemetry
 * out of a multi-gigabyte file needs progress and cancellation that the plain
 * drop zone has nowhere to put. Adding it here would build the thing that task
 * exists to avoid.
 */
export const SUPPORTED_FORMATS: ActivitySourceFormat[] = ['gpx', 'fit', 'tcx', 'kml', 'csv', 'vbo', 'nmea', 'brd'];

/** AV-1302. Other extensions a data log goes by: they are read as CSV when their content says so. */
export const LOG_TEXT_EXTENSIONS = ['tsv', 'txt', 'log'];

/** AV-1302. Proprietary binary logs, refused with how to get a file this app can read. */
const BINARY_LOG_EXTENSIONS: Record<string, string> = {
  ld: 'MoTeC i2',
  xrk: 'AiM Race Studio',
};

export function extensionOf(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  return dot === -1 ? '' : fileName.slice(dot + 1).toLowerCase();
}

/**
 * AV-103. Async by contract so binary signature checks (FIT header at byte 8,
 * `.FIT`) can be added without changing every caller.
 */
export async function detectFormat(file: File): Promise<FormatDetection> {
  const head = await readHead(file);

  // FIT: byte 8..11 spell ".FIT" in the file header. Checked before extension
  // so a mislabelled file is still routed to the right parser.
  if (isFitSignature(head)) return { format: 'fit', via: 'signature' };

  // AV-902. An ISO base media container announces itself in its first box, so
  // a video is identified from the head alone. Only then is its tail read, to
  // ask the more expensive question of whether it carries telemetry.
  if (isIsoBaseMediaSignature(head)) {
    const gopro = (await hasGoProMarkers(file, head)) ? 'gopro' : 'video';
    return { format: gopro, via: 'signature' };
  }

  const xmlRoot = detectXmlRoot(head);
  if (xmlRoot) return { format: xmlRoot, via: 'xml-root' };

  const extension = extensionOf(file.name);
  const binaryOwner = BINARY_LOG_EXTENSIONS[extension];
  if (binaryOwner) {
    throw new ActivityError(
      'unsupported_format',
      `".${extension}" is a ${binaryOwner} binary log, which this app cannot read. In ${binaryOwner}, export the session as CSV and open that file instead.`,
    );
  }

  // AV-1302 (TD-110). A data log is told by what it holds before what it is called.
  const logHead = await readLogHead(file);
  const logFormat = detectLogFormat(logHead);
  if (logFormat) return { format: logFormat, via: 'content' };

  const byExtension = EXTENSION_FORMATS[extension];
  // A name is not enough for a text log when what is inside is binary (a spreadsheet, UTF-16) or nothing.
  if (['csv', 'vbo', 'nmea', 'brd'].includes(byExtension ?? '') && (logHead === '\0' || logHead.trim() === '')) {
    throw new ActivityError('unsupported_format', `"${file.name}" is not a text log: it looks like ${describeContent(logHead)}.`);
  }
  if (byExtension) return { format: byExtension, via: 'extension' };

  throw new ActivityError(
    'unsupported_format',
    `"${file.name}" is not a recognized activity file: it looks like ${describeContent(logHead)}.`,
  );
}

/** Detects and rejects formats that are recognized but not yet parseable. */
export async function detectSupportedFormat(file: File): Promise<FormatDetection> {
  const detection = await detectFormat(file);
  if (!SUPPORTED_FORMATS.includes(detection.format)) {
    throw new ActivityError('unsupported_format', unsupportedMessage(detection.format));
  }
  return detection;
}

/**
 * AV-902. A video is turned away for a different reason than a spreadsheet is,
 * and saying which is the difference between a clear refusal and a shrug.
 */
function unsupportedMessage(format: ActivitySourceFormat): string {
  if (format === 'gopro') {
    return 'This looks like a GoPro video with telemetry, but reading it is not available yet.';
  }
  if (format === 'video') {
    return 'This is a video file. Only GoPro videos carry the telemetry this app can read, and ' +
      'support for them is not available yet.';
  }
  return (
    `${format.toUpperCase()} files are not supported yet. This build reads GPX, FIT, TCX, KML, CSV, VBO, NMEA and BRD.`
  );
}

export async function readHead(file: File): Promise<Uint8Array> {
  const slice = file.slice(0, SIGNATURE_BYTES);
  return new Uint8Array(await slice.arrayBuffer());
}

export function isFitSignature(head: Uint8Array): boolean {
  if (head.length < 12) return false;
  return (
    head[8] === 0x2e && head[9] === 0x46 && head[10] === 0x49 && head[11] === 0x54 // ".FIT"
  );
}

/**
 * An ISO base media file (MP4, MOV) opens with a box whose type is `ftyp`,
 * four bytes in — after the box's own length.
 */
export function isIsoBaseMediaSignature(head: Uint8Array): boolean {
  if (head.length < 12) return false;
  return (
    head[4] === 0x66 && head[5] === 0x74 && head[6] === 0x79 && head[7] === 0x70 // "ftyp"
  );
}

/**
 * AV-902. Whether a video looks like it carries GoPro telemetry.
 *
 * `gpmd` is the handler and codec name of the metadata track; `GoPro`, `GPRO`,
 * `HERO`, `FIRM`, `GPS5` and `GPS9` appear in camera atoms or the GPMF stream
 * itself, depending on model and where `moov` was written. Any of them is
 * enough to route the file hopefully — `AV-903` is what decides definitively,
 * by actually finding the track.
 *
 * Deliberately "when possible", as the task puts it: a `moov` too far from
 * either end goes unrecognized and the file is treated as ordinary video,
 * which is the honest answer rather than a guess.
 */
async function hasGoProMarkers(file: File, head: Uint8Array): Promise<boolean> {
  if (containsGoProMarker(head)) return true;

  const tailStart = Math.max(SIGNATURE_BYTES, file.size - VIDEO_TAIL_BYTES);
  if (tailStart >= file.size) return false;

  const tail = new Uint8Array(await file.slice(tailStart).arrayBuffer());
  return containsGoProMarker(tail);
}

function containsGoProMarker(bytes: Uint8Array): boolean {
  // latin1 so arbitrary binary decodes without loss or replacement characters.
  const text = new TextDecoder('latin1').decode(bytes);
  return /gpmd|GoPro|GPRO|HERO|FIRM|GPS[59]/.test(text);
}

export function detectXmlRoot(head: Uint8Array): ActivitySourceFormat | undefined {
  const text = new TextDecoder('utf-8', { fatal: false }).decode(head).toLowerCase();
  if (!text.includes('<')) return undefined;
  if (text.includes('<gpx')) return 'gpx';
  if (text.includes('<trainingcenterdatabase')) return 'tcx';
  if (text.includes('<kml')) return 'kml';
  return undefined;
}

/** AV-1302. Enough of a log's start for its sections to be seen: a VBO's comments can run long. */
const LOG_HEAD_BYTES = 64 * 1024;

async function readLogHead(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.slice(0, LOG_HEAD_BYTES).arrayBuffer());
  // A binary file has NUL bytes; it is never one of the text logs, and it is said to be binary.
  if (bytes.includes(0)) return '\0';
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes).replace(/^\uFEFF/, '');
}

function describeContent(head: string): string {
  if (head === '\0') return 'binary data';
  return head.trim() === '' ? 'an empty file' : 'text that is not a table, a VBO, NMEA or BRD log';
}

/** AV-1302. The checksum of a sentence: XOR of the characters between `$` and `*`, as two hex digits. */
export function nmeaChecksumOk(line: string): boolean {
  const match = /^\$([^*]{1,200})\*([0-9A-Fa-f]{2})\s*$/.exec(line);
  if (!match) return false;
  let sum = 0;
  for (const char of match[1]!) sum ^= char.charCodeAt(0);
  return sum === parseInt(match[2]!, 16);
}

const NMEA_SENTENCE = /^\$G[PNL][A-Z]{3},/;

/** Fields in a line, a delimiter inside quotes not counting. */
function countFields(line: string, delimiter: string): number {
  let count = 1;
  let quoted = false;
  for (const char of line) {
    if (char === '"') quoted = !quoted;
    else if (char === delimiter && !quoted) count += 1;
  }
  return count;
}

/** AV-1302 (TD-110). The delimiter that gives the same field count, two or more, over the first rows. */
export function sniffDelimiter(lines: string[]): string | undefined {
  let best: { delimiter: string; count: number } | undefined;
  for (const delimiter of [',', ';', '\t']) {
    const counts = lines.map((line) => countFields(line, delimiter));
    // The delimiter that splits most, where every row splits the same: a `,` inside `12,5` splits less than the `;` around it.
    if (counts[0]! >= 2 && counts.every((count) => count === counts[0]) && counts[0]! > (best?.count ?? 0)) {
      best = { delimiter, count: counts[0]! };
    }
  }
  return best?.delimiter;
}

const BRD_LAP_TIME = /^\d+:\d\d\.\d+$/;

/**
 * AV-1306 (TD-114). A DriftBox `.brd` row: 20 or more tab fields, a lap number, a lap time `mm:ss.ss`, and a
 * decimal latitude and longitude in fields 8 and 9. The layout is read from one session's export.
 */
function isBrdRow(line: string): boolean {
  const cells = line.split('\t');
  if (cells.length < 20 || !/^\d+$/.test(cells[0]!) || Number(cells[0]) < 1 || !BRD_LAP_TIME.test(cells[1]!)) return false;
  const decimal = (cell: string, limit: number) => /^-?\d+(\.\d+)?$/.test(cell) && Math.abs(Number(cell)) <= limit;
  return decimal(cells[7]!, 90) && decimal(cells[8]!, 180);
}

/**
 * AV-1302 (TD-110). VBO by its `[header]` and `[data]`/`[column names]` lines; NMEA by a `$GP`/`$GN`/`$GL`
 * sentence whose checksum holds, among the first lines; BRD by its first rows (AV-1306); CSV or TSV by a header row (some cell not a number)
 * and a delimiter that gives every row of the first few the same number of fields.
 */
export function detectLogFormat(head: string): 'vbo' | 'nmea' | 'brd' | 'csv' | undefined {
  if (head === '\0') return undefined;
  const lines = head.split(/\r?\n/).slice(0, 200).map((line) => line.slice(0, 2000));
  const trimmed = lines.map((line) => line.trim().toLowerCase());
  if (trimmed.includes('[header]') && (trimmed.includes('[data]') || trimmed.includes('[column names]'))) {
    return 'vbo';
  }
  const first = lines.filter((line) => line.trim() !== '').slice(0, 20);
  if (first.some((line) => NMEA_SENTENCE.test(line) && nmeaChecksumOk(line.trim()))) return 'nmea';
  // AV-1306. A `.brd` has no header row, so the CSV sniffer would take its first row for names: asked first.
  if (first.length > 0 && first.slice(0, 5).every(isBrdRow)) return 'brd';
  const rows = first.slice(0, 6);
  if (rows.length >= 2) {
    const delimiter = sniffDelimiter(rows);
    const header = delimiter ? rows[0]!.split(delimiter) : [];
    const isNumber = (cell: string) => {
      const bare = cell.trim().replace(/^"(.*)"$/, '$1').trim();
      return bare !== '' && Number.isFinite(Number(bare.replace(',', '.')));
    };
    // A header row of names, then rows that hold numbers: prose and JSON lines can match the field counts and still are not a log.
    if (delimiter && header.some((cell) => cell.trim() !== '' && !isNumber(cell)) && rows.slice(1).some((row) => row.split(delimiter).some(isNumber))) {
      return 'csv';
    }
  }
  return undefined;
}
