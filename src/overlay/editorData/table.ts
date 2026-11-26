import { writeNumber, type EditorFigure, type FrameRow } from './frames';

/** AV-1033 (TD-105). Per-frame CSV and JSON, in stored units, the units stated in the header or the `units` object. */

export interface TableOptions {
  figures: readonly EditorFigure[];
  frameRate: number;
  /** Whether the rows may carry positions (the columns exist; a trimmed moment's cells are empty). */
  positions: boolean;
}

const hasTimecode = (rows: readonly FrameRow[]) => rows.some((row) => row.timecode !== undefined);

export function framesCsv(rows: readonly FrameRow[], { figures, positions }: TableOptions): string {
  const timecode = hasTimecode(rows);
  const header = [
    'frame',
    'export_seconds',
    'video_seconds',
    ...(timecode ? ['timecode'] : []),
    ...figures.map((figure) => `${figure.key} (${figure.unit})`),
    ...(positions ? ['latitude (degrees)', 'longitude (degrees)'] : []),
  ];
  const lines = [header.join(',')];
  for (const row of rows) {
    const cell = (value: number | undefined) => (value === undefined ? '' : writeNumber(value));
    lines.push(
      [
        String(row.frame),
        writeNumber(row.exportSeconds),
        writeNumber(row.videoSeconds),
        ...(timecode ? [row.timecode ?? ''] : []),
        ...figures.map((figure) => cell(row.values[figure.key])),
        ...(positions ? [cell(row.latitude), cell(row.longitude)] : []),
      ].join(','),
    );
  }
  return `${lines.join('\r\n')}\r\n`;
}

export function framesJson(rows: readonly FrameRow[], { figures, frameRate, positions }: TableOptions): string {
  const timecode = hasTimecode(rows);
  const units: Record<string, string> = {
    exportSeconds: 's',
    videoSeconds: 's',
    ...Object.fromEntries(figures.map((figure) => [figure.key, figure.unit])),
    ...(positions ? { latitude: 'degrees', longitude: 'degrees' } : {}),
  };
  const frames = rows.map((row) => ({
    frame: row.frame,
    exportSeconds: Number(writeNumber(row.exportSeconds)),
    videoSeconds: Number(writeNumber(row.videoSeconds)),
    ...(timecode ? { timecode: row.timecode ?? null } : {}),
    values: Object.fromEntries(figures.map((figure) => [figure.key, row.values[figure.key] === undefined ? null : Number(writeNumber(row.values[figure.key]!))])),
    ...(positions
      ? { latitude: row.latitude === undefined ? null : Number(writeNumber(row.latitude)), longitude: row.longitude === undefined ? null : Number(writeNumber(row.longitude)) }
      : {}),
  }));
  return JSON.stringify({ format: 'opentrack-frames', frameRate, frameCount: rows.length, units, frames });
}
