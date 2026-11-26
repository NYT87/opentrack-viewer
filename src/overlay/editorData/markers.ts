import type { UnitSystem } from '../../domain/units';
import { buildSplits, unitMeters } from '../splits';
import {
  addSeconds,
  frameCountToTimecode,
  makeSourceTimecode,
  rateFromFps,
  type SourceTimecode,
} from '../timecode';
import { unwarpVideoSeconds, warpVideoSeconds, type OverlayTimeline } from '../timeline';

/**
 * AV-1033 (TD-105). Markers for an editor: the activity's laps and its splits every kilometre or mile
 * (AV-1021), at the video time where each falls and only those inside the cut, counted from the
 * export's first frame so they land on an overlay placed at the cut's start. FCPXML (Final Cut Pro,
 * DaVinci Resolve), FCP 7 XML (Premiere Pro reads its markers) and a Resolve EDL of markers.
 */

export interface EditorMarker {
  name: string;
  /** Seconds from the export's first frame. */
  seconds: number;
}

export function editorMarkers(options: {
  timeline: Pick<OverlayTimeline, 'alignment' | 'splitStreams' | 'splitSources'>;
  units: UnitSystem;
  videoDurationSeconds: number;
  trimStartSeconds: number;
  exportSeconds: number;
}): EditorMarker[] {
  const { timeline, units, videoDurationSeconds, trimStartSeconds, exportSeconds } = options;
  const { alignment, splitStreams, splitSources } = timeline;
  if (!alignment || !splitStreams || !splitSources) return [];
  const streams = splitStreams();
  const found: { name: string; activitySeconds: number }[] = [];
  if (splitSources.laps) streams.laps.forEach((lap, index) => found.push({ name: `Lap ${index + 1}`, activitySeconds: lap.startSeconds }));
  if (splitSources.distance) {
    const every = unitMeters(units);
    const times = buildSplits(streams, { source: 'distance', everyMeters: every, time: 'elapsed', unitMeters: every });
    // The last, shorter split ends at the activity's end, not at a kilometre.
    for (const split of times?.splits ?? []) {
      if (split.meters !== undefined && split.meters >= every - 1e-6) found.push({ name: `${split.number} ${units === 'imperial' ? 'mi' : 'km'}`, activitySeconds: split.endSeconds });
    }
  }
  const reach = warpVideoSeconds(alignment.warp, videoDurationSeconds);
  return found
    .flatMap(({ name, activitySeconds }) => {
      const into = activitySeconds - alignment.videoStartInActivity;
      // Before the video starts or after it ends the moment is not in the video at all.
      if (into < -1e-6 || into > reach + 1e-6) return [];
      const videoSeconds = unwarpVideoSeconds(alignment.warp, into, videoDurationSeconds);
      const seconds = videoSeconds - trimStartSeconds;
      return seconds >= -1e-6 && seconds < exportSeconds - 1e-6 ? [{ name, seconds: Math.max(0, seconds) }] : [];
    })
    .sort((a, b) => a.seconds - b.seconds);
}

export interface MarkerFileOptions {
  name: string;
  markers: readonly EditorMarker[];
  fps: number;
  frameCount: number;
  /** The video's picture size, for the Final Cut format. */
  width?: number;
  height?: number;
  startTimecode?: SourceTimecode;
}

/** Control characters XML 1.0 forbids are dropped, the rest escaped. */
const xml = (text: string) =>
  // eslint-disable-next-line no-control-regex
  text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '').replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

/**
 * The frame each marker lands on, held inside the export. An editor keeps one marker a frame, so a lap and a
 * split on the same frame would lose one: the later takes the next free frame.
 */
function framesOf(options: MarkerFileOptions): number[] {
  const { fps, frameCount } = options;
  const taken = new Set<number>();
  return options.markers.map((marker) => {
    let frame = Math.min(frameCount - 1, Math.max(0, Math.round(marker.seconds * fps)));
    // Forward to the next free frame; at the end of the export, back to the nearest free one.
    while (taken.has(frame) && frame < frameCount - 1) frame += 1;
    while (taken.has(frame) && frame > 0) frame -= 1;
    taken.add(frame);
    return frame;
  });
}

/** A count of frames as FCPXML writes a time: rational seconds at the export's rate. */
function rational(frames: number, fps: number): string {
  const rate = rateFromFps(fps) ?? { numerator: Math.round(fps), denominator: 1 };
  return `${frames * rate.denominator}/${rate.numerator}s`;
}

export function markersFcpxml(options: MarkerFileOptions): string {
  const { name, markers, fps, frameCount, width, height } = options;
  const rate = rateFromFps(fps) ?? { numerator: Math.round(fps), denominator: 1 };
  const total = rational(frameCount, fps);
  const frames = framesOf(options);
  const items = markers
    .map((marker, index) => `              <marker start="${rational(frames[index]!, fps)}" duration="${rational(1, fps)}" value="${xml(marker.name)}"/>`)
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE fcpxml>
<fcpxml version="1.9">
  <resources>
    <format id="r1" frameDuration="${rate.denominator}/${rate.numerator}s"${width && height ? ` width="${width}" height="${height}"` : ''}/>
  </resources>
  <library>
    <event name="${xml(name)}">
      <project name="${xml(name)}">
        <sequence format="r1" duration="${total}" tcStart="0s" tcFormat="NDF">
          <spine>
            <gap name="Overlay data" offset="0s" start="0s" duration="${total}">
${items}
            </gap>
          </spine>
        </sequence>
      </project>
    </event>
  </library>
</fcpxml>
`;
}

export function markersXmeml(options: MarkerFileOptions): string {
  const { name, markers, fps, frameCount } = options;
  const rate = rateFromFps(fps) ?? { numerator: Math.round(fps), denominator: 1 };
  const rateXml = `<rate><timebase>${Math.round(fps)}</timebase><ntsc>${rate.denominator === 1001 ? 'TRUE' : 'FALSE'}</ntsc></rate>`;
  const frames = framesOf(options);
  const items = markers
    .map((marker, index) => `    <marker><name>${xml(marker.name)}</name><comment></comment><in>${frames[index]}</in><out>-1</out></marker>`)
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE xmeml>
<xmeml version="4">
  <sequence id="sequence-1">
    <name>${xml(name)}</name>
    <duration>${frameCount}</duration>
    ${rateXml}
${items}
    <media>
      <video>
        <track>
          <generatoritem id="generatoritem-1">
            <name>Overlay data</name>
            <duration>${frameCount}</duration>
            ${rateXml}
            <start>0</start>
            <end>${frameCount}</end>
            <in>0</in>
            <out>${frameCount}</out>
            <effect>
              <name>Slug</name>
              <effectid>Slug</effectid>
              <effectcategory>Generators</effectcategory>
              <effecttype>generator</effecttype>
              <mediatype>video</mediatype>
            </effect>
          </generatoritem>
        </track>
      </video>
    </media>
  </sequence>
</xmeml>
`;
}

/** The EDL's clock: the export's start timecode, else 01:00:00:00 at the export's rate. */
function edlClock(options: MarkerFileOptions): SourceTimecode {
  if (options.startTimecode) return options.startTimecode;
  const rate = rateFromFps(options.fps) ?? { numerator: Math.round(options.fps), denominator: 1 };
  const timebase = Math.round(options.fps);
  return makeSourceTimecode({ startFrame: 3600 * timebase, rate, timebase, dropFrame: false, source: 'creation-time' })!;
}

export function markersEdl(options: MarkerFileOptions): string {
  const clock = edlClock(options);
  const lines = [`TITLE: ${options.name.replace(/[\r\n]+/g, ' ')}`, `FCM: ${clock.dropFrame ? 'DROP FRAME' : 'NON-DROP FRAME'}`, ''];
  const frames = framesOf(options);
  const counters = new Set<number>();
  options.markers.forEach((marker, index) => {
    // De-collided again on the timecode's own frames: its rate may differ from the export's.
    let at = addSeconds(clock, frames[index]! / options.fps).startFrame;
    while (counters.has(at)) at += 1;
    counters.add(at);
    const from = frameCountToTimecode(at, clock);
    const to = frameCountToTimecode(at + 1, clock);
    // `|` ends a field in the marker line, so a name has none.
    const label = marker.name.replace(/\s*[|\r\n]+\s*/g, ' ');
    lines.push(`${String(index + 1).padStart(3, '0')}  001      V     C        ${from} ${to} ${from} ${to}  `, ` |C:ResolveColorBlue |M:${label} |D:1`, '');
  });
  return lines.join('\n');
}
