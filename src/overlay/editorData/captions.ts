import type { UnitSystem } from '../../domain/units';
import type { EditorFigure } from './frames';
import { formatSourceValue } from '../template';
import type { OverlayTimeline } from '../timeline';

/**
 * AV-1033 (TD-105). Captions for an editor: one cue per whole second of the exported part, the chosen
 * figures written as the overlay writes them, in the reader's units, joined with " · ". A second with
 * no value for any figure has no cue.
 */

export interface CaptionCue {
  /** Seconds from the export's first frame. */
  start: number;
  end: number;
  text: string;
}

export function captionCues(options: {
  timeline: Pick<OverlayTimeline, 'sampleAt' | 'sensorLabels'>;
  figures: readonly EditorFigure[];
  units: UnitSystem;
  trimStartSeconds: number;
  /** The exported part's length: frames over frame rate. */
  exportSeconds: number;
}): CaptionCue[] {
  const { timeline, figures, units, trimStartSeconds, exportSeconds } = options;
  const cues: CaptionCue[] = [];
  for (let second = 0; second < exportSeconds - 1e-6; second += 1) {
    const sample = timeline.sampleAt(trimStartSeconds + second);
    const parts = figures.flatMap((figure) => {
      const value = sample?.values[`metric:${figure.metric}`];
      return typeof value === 'number' && Number.isFinite(value) ? [formatSourceValue({ kind: 'metric', metric: figure.metric }, value, units, timeline)] : [];
    });
    if (parts.length > 0) cues.push({ start: second, end: Math.min(second + 1, exportSeconds), text: parts.join(' · ') });
  }
  return cues;
}

const pad = (value: number, width = 2) => String(value).padStart(width, '0');

function clock(seconds: number, separator: ',' | '.'): string {
  const ms = Math.round(seconds * 1000);
  return `${pad(Math.floor(ms / 3_600_000))}:${pad(Math.floor(ms / 60_000) % 60)}:${pad(Math.floor(ms / 1000) % 60)}${separator}${pad(ms % 1000, 3)}`;
}

export const captionsSrt = (cues: readonly CaptionCue[]): string =>
  cues.map((cue, index) => `${index + 1}\n${clock(cue.start, ',')} --> ${clock(cue.end, ',')}\n${cue.text}\n`).join('\n');

export const captionsVtt = (cues: readonly CaptionCue[]): string =>
  `WEBVTT\n\n${cues.map((cue) => `${clock(cue.start, '.')} --> ${clock(cue.end, '.')}\n${cue.text}\n`).join('\n')}`;
