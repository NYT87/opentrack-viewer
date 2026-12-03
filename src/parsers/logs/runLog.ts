import type { Activity } from '../../domain/activity';
import { ActivityError } from '../../domain/errors';
import type { ColumnMapping } from '../csv/fields';
import { parseCsv } from '../csv/parseCsv';
import { parseBrd } from '../brd/parseBrd';
import { parseNmea } from '../nmea/parseNmea';
import { parseVbo } from '../vbo/parseVbo';

/** AV-1302 (TD-110). What the log worker is asked to read: the file itself, and for a CSV the reader's mapping. */
export type LogRequest =
  | { kind: 'csv'; file: File; mapping: ColumnMapping }
  | { kind: 'vbo' | 'nmea' | 'brd'; file: File };

/** The whole read: the same function runs in the worker and, where there is none, in the page. */
export async function runLog(
  request: LogRequest,
  onProgress?: (fraction: number) => void,
  signal?: AbortSignal,
): Promise<Activity> {
  const { file } = request;
  let text: string;
  try {
    text = await file.text();
  } catch (error) {
    throw new ActivityError('file_read_failed', 'The file could not be read.', { cause: error });
  }
  const options = { fileName: file.name, fileSizeBytes: file.size, onProgress, signal };
  const activity =
    request.kind === 'csv'
      ? parseCsv(text, request.mapping, options)
      : request.kind === 'vbo'
        ? parseVbo(text, options)
        : request.kind === 'brd'
          ? parseBrd(text, options)
          : parseNmea(text, options);
  onProgress?.(1);
  return activity;
}
