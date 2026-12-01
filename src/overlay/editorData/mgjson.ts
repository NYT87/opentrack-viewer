import { ZipWriter } from '../export/zip';
import { writeNumber, type EditorFigure, type FrameRow } from './frames';

/**
 * AV-1033 (TD-105). After Effects data (mgJSON). Adobe publishes no full specification; the shape
 * follows the gopro-telemetry package's `toMgjson` preset (ISC licence) and the minimal example it
 * links (github.com/JuanIrache/mgjson): a `dataOutline` of one dynamic stream per figure, and
 * `dataDynamicSamples` holding each stream's samples, numbers as signed zero-padded strings whose
 * pattern and range the outline states. Written here from that description, not copied from it.
 */

/** After Effects reads no larger number. */
const LARGEST = 2147483648;
/** A part holds at most this much video. */
export const MGJSON_PART_SECONDS = 3 * 3600;

export interface MgjsonOptions {
  figures: readonly EditorFigure[];
  /** Latitude and longitude streams; the rows carry them only where the privacy trim allows. */
  positions: boolean;
  fps: number;
  /** The name the file states and its parts take. */
  name: string;
}

interface Stream {
  id: string;
  displayName: string;
  at: (row: FrameRow) => number | undefined;
}

const decimalsOf = (text: string) => (text.includes('.') ? text.length - text.indexOf('.') - 1 : 0);
const integersOf = (text: string) => text.replace('-', '').split('.')[0]!.length;

function padded(text: string, integers: number, decimals: number): string {
  const sign = text.startsWith('-') ? '-' : '+';
  const [whole = '0', fraction = ''] = text.replace('-', '').split('.');
  return `${sign}${whole.padStart(integers, '0')}${decimals > 0 ? `.${fraction.padEnd(decimals, '0')}` : ''}`;
}

const staticText = (matchName: string, displayName: string, value: string) => ({
  objectType: 'dataStatic',
  displayName,
  dataType: { type: 'string', paddedStringProperties: { maxLen: value.length, maxDigitsInStrLength: String(value.length).length, eventMarkerB: false } },
  matchName,
  value,
});

const staticNumber = (matchName: string, displayName: string, written: number) => {
  const text = writeNumber(written);
  const value = Number(text);
  return {
    objectType: 'dataStatic',
    displayName,
    dataType: {
      type: 'number',
      numberStringProperties: {
        pattern: { isSigned: true, digitsInteger: integersOf(text), digitsDecimal: decimalsOf(text) },
        range: { occuring: { min: value, max: value }, legal: { min: -LARGEST, max: LARGEST } },
      },
    },
    matchName,
    value,
  };
};

/** One part's file: samples from 0, in the file's own clock. */
function partJson(rows: readonly FrameRow[], streams: readonly Stream[], options: MgjsonOptions): string {
  const first = rows[0]!.frame;
  const outline: object[] = [staticText('filename', 'File name', options.name)];
  const sets: object[] = [];
  for (const stream of streams) {
    const samples: { time: string; text: string }[] = [];
    let min = Infinity;
    let max = -Infinity;
    let integers = 1;
    let decimals = 0;
    for (const row of rows) {
      const value = stream.at(row);
      if (value === undefined || Math.abs(value) >= LARGEST) continue;
      const text = writeNumber(value);
      // The range is of what is written, the rounded number.
      min = Math.min(min, Number(text));
      max = Math.max(max, Number(text));
      integers = Math.max(integers, integersOf(text));
      decimals = Math.max(decimals, decimalsOf(text));
      samples.push({ time: new Date(Math.round(((row.frame - first) / options.fps) * 1000)).toISOString(), text });
    }
    // A figure with no value in this part has no stream in it: nothing is made up.
    if (samples.length === 0) continue;
    outline.push({
      objectType: 'dataDynamic',
      displayName: stream.displayName,
      sampleSetID: stream.id,
      dataType: {
        type: 'numberString',
        numberStringProperties: {
          pattern: { digitsInteger: integers, digitsDecimal: decimals, isSigned: true },
          range: { occuring: { min, max }, legal: { min, max } },
        },
      },
      interpolation: 'linear',
      // Spelled as After Effects spells it.
      hasExpectedFrequecyB: false,
      sampleCount: samples.length,
      matchName: stream.id,
    });
    sets.push({ sampleSetID: stream.id, samples: samples.map((sample) => ({ time: sample.time, value: padded(sample.text, integers, decimals) })) });
  }
  outline.push(staticNumber('framerate', 'Frame rate', options.fps));
  return JSON.stringify({
    version: 'MGJSON2.0.0',
    creator: 'OpenTrack Viewer',
    dynamicSamplesPresentB: sets.length > 0,
    ...(sets.length > 0 ? { dynamicDataInfo: { useTimecodeB: false, utcInfo: { precisionLength: 3, isGMT: true } } } : {}),
    dataOutline: outline,
    ...(sets.length > 0 ? { dataDynamicSamples: sets } : {}),
  });
}

export interface MgjsonFile {
  fileName: string;
  json: string;
}

/** The file, or the parts of at most 3 hours of video each, their starts in their names; each is made when asked for, so a long export holds one at a time. */
export function* mgjsonParts(rows: readonly FrameRow[], options: MgjsonOptions): Generator<MgjsonFile> {
  const streams: Stream[] = [
    ...options.figures.map((figure) => ({
      id: `stream_${figure.key}`,
      displayName: `${figure.label} [${figure.unit}]`,
      at: (row: FrameRow) => row.values[figure.key],
    })),
    ...(options.positions
      ? [
          { id: 'stream_latitude', displayName: 'Latitude [degrees]', at: (row: FrameRow) => row.latitude },
          { id: 'stream_longitude', displayName: 'Longitude [degrees]', at: (row: FrameRow) => row.longitude },
        ]
      : []),
  ];
  const perPart = Math.floor(MGJSON_PART_SECONDS * options.fps + 1e-6);
  if (rows.length <= perPart) {
    yield { fileName: `${options.name}.mgjson`, json: partJson(rows, streams, options) };
    return;
  }
  for (let from = 0, part = 1; from < rows.length; from += perPart, part += 1) {
    const slice = rows.slice(from, from + perPart);
    // The minute nearest the part's start: 3 h less a frame is still "3h00m".
    const minutes = Math.round(slice[0]!.exportSeconds / 60);
    const stamp = `${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, '0')}m`;
    yield { fileName: `${options.name}-part${part}-${stamp}.mgjson`, json: partJson(slice, streams, options) };
  }
}

export const mgjsonFiles = (rows: readonly FrameRow[], options: MgjsonOptions): MgjsonFile[] => [...mgjsonParts(rows, options)];

/** The ZIP of several files, held in memory (a few MB of text). */
export async function zipFiles(files: Iterable<MgjsonFile>): Promise<Uint8Array<ArrayBuffer>> {
  const chunks: Uint8Array[] = [];
  const zip = new ZipWriter({ write: (chunk) => void chunks.push(chunk) });
  for (const file of files) await zip.add(file.fileName, new TextEncoder().encode(file.json));
  await zip.finish();
  const out = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0));
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
}
