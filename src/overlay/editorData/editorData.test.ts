import { describe, expect, it } from 'vitest';
import type { Activity } from '../../domain/activity';
import { makeActivity } from '../../test/helpers/activity';
import { readZip } from '../../test/helpers/zipReader';
import { keptRoute } from '../privacyTrim';
import { makeSourceTimecode } from '../timecode';
import { buildOverlayTimeline, type VideoTimeWarp } from '../timeline';
import { captionCues, captionsSrt, captionsVtt } from './captions';
import { buildFrameRows, EDITOR_FIGURES, figuresOf, type FrameRow } from './frames';
import { editorMarkers, markersEdl, markersFcpxml, markersXmeml } from './markers';
import { MGJSON_PART_SECONDS, mgjsonFiles, zipFiles } from './mgjson';
import { framesCsv, framesJson } from './table';

/** AV-1033 (TD-105). The data written for editors: the frames' moments, the formats, the privacy rules. */

const T0 = new Date('2026-10-01T08:00:00Z');
const at = (seconds: number) => new Date(T0.getTime() + seconds * 1000);
const figure = (key: string) => EDITOR_FIGURES.find((candidate) => candidate.key === key)!;

/** One point a second for 700 s at 5 m/s: 3.5 km, three laps of 300 s (the last of 100), and a heart rate that climbs. */
const ride: Activity = {
  ...makeActivity(
    Array.from({ length: 701 }, (_, s) => ({
      time: at(s),
      lat: 10 + s * 0.00001,
      lon: 20 + s * 0.00001,
      distanceMeters: 5 * s,
      speedMetersPerSecond: 5,
      heartRateBpm: 100 + s / 10,
    })),
  ),
  laps: [0, 300, 600].map((start, index) => ({ index, startTime: at(start) })),
};

const timelineOf = (options: { offset?: number; warp?: VideoTimeWarp; duration?: number } = {}) =>
  buildOverlayTimeline(ride, { video: { durationSeconds: options.duration ?? 700, start: T0, warp: options.warp }, offsetSeconds: options.offset ?? 0 });

describe('the values at the frames’ moments', () => {
  it('are read through the offset, the cut and the speed, as the frames are drawn', async () => {
    // Video second t shows activity second 2t - 2 (factor 2, offset 2); the cut starts at video 4; 10 fps.
    const timeline = timelineOf({ offset: 2, warp: { kind: 'factor', factor: 2 } });
    const rows = await buildFrameRows({ timeline, figures: [figure('distance')], fps: 10, frameCount: 3, trimStartSeconds: 4 });
    expect(rows.map((row) => row.frame)).toEqual([1, 2, 3]);
    expect(rows.map((row) => row.exportSeconds)).toEqual([0, 0.1, 0.2]);
    expect(rows.map((row) => row.videoSeconds)).toEqual([4, 4.1, 4.2]);
    // Distance is 5 m a second: activity 6, 6.2, 6.4 s.
    expect(rows.map((row) => row.values.distance)).toEqual([expect.closeTo(30, 6), expect.closeTo(31, 6), expect.closeTo(32, 6)]);
  });

  it('are absent, not made up, for a frame outside the activity', async () => {
    // The telemetry is 5 s late: video 0 to 5 shows nothing yet.
    const rows = await buildFrameRows({ timeline: timelineOf({ offset: 5 }), figures: [figure('speed'), figure('heartRate')], fps: 1, frameCount: 7, trimStartSeconds: 0 });
    expect(rows.slice(0, 5).map((row) => row.values)).toEqual([{}, {}, {}, {}, {}]);
    expect(rows[5]!.values.speed).toBe(5);
    expect(rows[6]!.values.speed).toBe(5);
  });

  it('carry the source timecode, moved on by each frame, when the video has one', async () => {
    const startTimecode = makeSourceTimecode({ startFrame: 25 * 3600, rate: { numerator: 25, denominator: 1 }, timebase: 25, dropFrame: false, source: 'timecode-track' })!;
    const rows = await buildFrameRows({ timeline: timelineOf(), figures: [figure('speed')], fps: 25, frameCount: 26, trimStartSeconds: 0, startTimecode });
    expect(rows[0]!.timecode).toBe('01:00:00:00');
    expect(rows[25]!.timecode).toBe('01:00:01:00');
    const without = await buildFrameRows({ timeline: timelineOf(), figures: [figure('speed')], fps: 25, frameCount: 1, trimStartSeconds: 0 });
    expect(without[0]!.timecode).toBeUndefined();
  });

  it('offers the figures the activity has', () => {
    expect(figuresOf(timelineOf()).map((candidate) => candidate.key)).toEqual(expect.arrayContaining(['speed', 'distance', 'elapsed', 'heartRate']));
    expect(figuresOf(timelineOf()).map((candidate) => candidate.key)).not.toContain('power');
  });
});

describe('positions', () => {
  const figures = [figure('speed')];
  it('are absent unless asked for', async () => {
    const rows = await buildFrameRows({ timeline: timelineOf(), figures, fps: 1, frameCount: 5, trimStartSeconds: 0 });
    expect(rows.every((row) => row.latitude === undefined && row.longitude === undefined)).toBe(true);
    expect(framesCsv(rows, { figures, frameRate: 1, positions: false })).not.toMatch(/latitude/);
    expect(framesJson(rows, { figures, frameRate: 1, positions: false })).not.toMatch(/latitude|longitude/);
    expect(mgjsonFiles(rows, { figures, positions: false, fps: 1, name: 'x' })[0]!.json).not.toMatch(/atitude/);
  });

  it('are written when asked for, with no trim', async () => {
    const rows = await buildFrameRows({ timeline: timelineOf(), figures, fps: 1, frameCount: 3, trimStartSeconds: 0, positions: keptRoute(ride, undefined) });
    expect(rows.map((row) => row.latitude)).toEqual([expect.closeTo(10, 6), expect.closeTo(10.00001, 6), expect.closeTo(10.00002, 6)]);
  });

  it('are left out where the privacy trim hides the route, and nowhere else', async () => {
    // 10 % hidden at each end: the first 70 s and the last 70 s.
    const positions = keptRoute(ride, { start: 0.1, end: 0.1 });
    const rows = await buildFrameRows({ timeline: timelineOf(), figures, fps: 1, frameCount: 700, trimStartSeconds: 0, positions });
    const withPosition = rows.filter((row) => row.latitude !== undefined);
    expect(withPosition[0]!.frame).toBeGreaterThan(60);
    expect(withPosition[0]!.frame).toBeLessThan(80);
    expect(withPosition[withPosition.length - 1]!.frame).toBeGreaterThan(620);
    expect(withPosition[withPosition.length - 1]!.frame).toBeLessThan(640);
    expect(rows.slice(0, 60).every((row) => row.latitude === undefined && row.longitude === undefined)).toBe(true);
    expect(rows.slice(640).every((row) => row.latitude === undefined && row.longitude === undefined)).toBe(true);
    // And what is written has none of the hidden stretch's coordinates.
    const lines = framesCsv(rows, { figures, frameRate: 1, positions: true }).split('\r\n');
    expect(lines[1]!.endsWith('5,,')).toBe(true);
    expect(lines.slice(1, 61).every((line) => line.endsWith(',,'))).toBe(true);
  });

  it('take the heading of a hidden moment with them, so the hidden stretch cannot be walked back', async () => {
    const heading = figure('heading');
    const positions = keptRoute(ride, { start: 0.2, end: 0 });
    const rows = await buildFrameRows({ timeline: timelineOf(), figures: [heading, figure('distance')], fps: 1, frameCount: 300, trimStartSeconds: 0, positions });
    const hidden = rows.filter((row) => row.latitude === undefined);
    expect(hidden.length).toBeGreaterThan(100);
    expect(hidden.every((row) => row.values.heading === undefined)).toBe(true);
    const shown = rows.filter((row) => row.latitude !== undefined);
    expect(shown.every((row) => row.values.heading !== undefined)).toBe(true);
    // Without positions the heading is a figure like another.
    const plain = await buildFrameRows({ timeline: timelineOf(), figures: [heading], fps: 1, frameCount: 300, trimStartSeconds: 0 });
    expect(plain.filter((row) => row.values.heading !== undefined).length).toBeGreaterThan(250);
  });

  it('leave a standstill’s pace empty', async () => {
    const still = makeActivity(Array.from({ length: 11 }, (_, s) => ({ time: at(s), lat: 10, lon: 20, distanceMeters: 0, speedMetersPerSecond: 0 })));
    const timeline = buildOverlayTimeline(still, { video: { durationSeconds: 10, start: T0 } });
    const rows = await buildFrameRows({ timeline, figures: [figure('pace'), figure('speed')], fps: 1, frameCount: 5, trimStartSeconds: 0 });
    expect(rows.every((row) => row.values.pace === undefined)).toBe(true);
  });

  it('are all left out where the route is too short to trim', async () => {
    const still = makeActivity([{ time: at(0), lat: 10, lon: 20, distanceMeters: 0 }, { time: at(10), lat: 10, lon: 20, distanceMeters: 0 }]);
    const timeline = buildOverlayTimeline(still, { video: { durationSeconds: 10, start: T0 } });
    const rows = await buildFrameRows({ timeline, figures: [], fps: 1, frameCount: 5, trimStartSeconds: 0, positions: keptRoute(still, { start: 0.1, end: 0 }) });
    expect(rows.every((row) => row.latitude === undefined)).toBe(true);
  });
});

describe('the per-frame table', () => {
  const rows: FrameRow[] = [
    { frame: 1, exportSeconds: 0, videoSeconds: 4, timecode: '01:00:04:00', values: { speed: 5, heartRate: 120.5 } },
    { frame: 2, exportSeconds: 0.5, videoSeconds: 4.5, timecode: '01:00:04:12', values: { speed: 5.25 } },
  ];
  const figures = [figure('speed'), figure('heartRate')];

  it('CSV states each unit in its header and leaves a missing value empty', () => {
    expect(framesCsv(rows, { figures, frameRate: 2, positions: false })).toBe(
      ['frame,export_seconds,video_seconds,timecode,speed (m/s),heartRate (bpm)', '1,0,4,01:00:04:00,5,120.5', '2,0.5,4.5,01:00:04:12,5.25,', ''].join('\r\n'),
    );
  });

  it('CSV has no timecode column when the video has none', () => {
    const plain = rows.map(({ timecode: _timecode, ...row }) => row);
    expect(framesCsv(plain, { figures, frameRate: 2, positions: false }).split('\r\n')[0]).toBe('frame,export_seconds,video_seconds,speed (m/s),heartRate (bpm)');
  });

  it('JSON has a units object and null for a missing value', () => {
    const parsed = JSON.parse(framesJson(rows, { figures, frameRate: 2, positions: true }));
    expect(parsed.units).toEqual({ exportSeconds: 's', videoSeconds: 's', speed: 'm/s', heartRate: 'bpm', latitude: 'degrees', longitude: 'degrees' });
    expect(parsed.frameRate).toBe(2);
    expect(parsed.frames[1]).toEqual({ frame: 2, exportSeconds: 0.5, videoSeconds: 4.5, timecode: '01:00:04:12', values: { speed: 5.25, heartRate: null }, latitude: null, longitude: null });
  });
});

describe('After Effects data (mgJSON)', () => {
  it('has the structure of the published examples', () => {
    const rows: FrameRow[] = [
      { frame: 1, exportSeconds: 0, videoSeconds: 0, values: { speed: 5.5 } },
      { frame: 2, exportSeconds: 0.5, videoSeconds: 0.5, values: { speed: -12.25 } },
      { frame: 3, exportSeconds: 1, videoSeconds: 1, values: {} },
    ];
    const [file] = mgjsonFiles(rows, { figures: [figure('speed')], positions: false, fps: 2, name: 'GH010042' });
    expect(file!.fileName).toBe('GH010042.mgjson');
    // Written from the gopro-telemetry preset's output and its linked example: numbers are signed padded strings, the outline states the pattern and the range.
    expect(JSON.parse(file!.json)).toEqual({
      version: 'MGJSON2.0.0',
      creator: 'OpenTrack Viewer',
      dynamicSamplesPresentB: true,
      dynamicDataInfo: { useTimecodeB: false, utcInfo: { precisionLength: 3, isGMT: true } },
      dataOutline: [
        {
          objectType: 'dataStatic',
          displayName: 'File name',
          dataType: { type: 'string', paddedStringProperties: { maxLen: 8, maxDigitsInStrLength: 1, eventMarkerB: false } },
          matchName: 'filename',
          value: 'GH010042',
        },
        {
          objectType: 'dataDynamic',
          displayName: 'Speed [m/s]',
          sampleSetID: 'stream_speed',
          dataType: {
            type: 'numberString',
            numberStringProperties: {
              pattern: { digitsInteger: 2, digitsDecimal: 2, isSigned: true },
              range: { occuring: { min: -12.25, max: 5.5 }, legal: { min: -12.25, max: 5.5 } },
            },
          },
          interpolation: 'linear',
          hasExpectedFrequecyB: false,
          sampleCount: 2,
          matchName: 'stream_speed',
        },
        {
          objectType: 'dataStatic',
          displayName: 'Frame rate',
          dataType: {
            type: 'number',
            numberStringProperties: {
              pattern: { isSigned: true, digitsInteger: 1, digitsDecimal: 0 },
              range: { occuring: { min: 2, max: 2 }, legal: { min: -2147483648, max: 2147483648 } },
            },
          },
          matchName: 'framerate',
          value: 2,
        },
      ],
      dataDynamicSamples: [
        {
          sampleSetID: 'stream_speed',
          samples: [
            { time: '1970-01-01T00:00:00.000Z', value: '+05.50' },
            { time: '1970-01-01T00:00:00.500Z', value: '-12.25' },
          ],
        },
      ],
    });
  });

  it('has no dynamic data when no frame has a value', () => {
    const [file] = mgjsonFiles([{ frame: 1, exportSeconds: 0, videoSeconds: 0, values: {} }], { figures: [figure('speed')], positions: false, fps: 1, name: 'x' });
    const parsed = JSON.parse(file!.json);
    expect(parsed.dynamicSamplesPresentB).toBe(false);
    expect(parsed.dataDynamicSamples).toBeUndefined();
  });

  it('adds latitude and longitude streams when positions are included', () => {
    const rows: FrameRow[] = [{ frame: 1, exportSeconds: 0, videoSeconds: 0, values: {}, latitude: 41.5, longitude: -2.25 }];
    const parsed = JSON.parse(mgjsonFiles(rows, { figures: [], positions: true, fps: 1, name: 'x' })[0]!.json);
    expect(parsed.dataOutline.map((child: { displayName: string }) => child.displayName)).toEqual(['File name', 'Latitude [degrees]', 'Longitude [degrees]', 'Frame rate']);
    expect(parsed.dataDynamicSamples[1].samples[0].value).toBe('-2.25');
  });

  it('is one file up to 3 hours and parts of at most 3 hours in a ZIP beyond, each part’s start in its name', async () => {
    const make = (count: number): FrameRow[] => Array.from({ length: count }, (_, i) => ({ frame: i + 1, exportSeconds: i, videoSeconds: i, values: { speed: 1 } }));
    const options = { figures: [figure('speed')], positions: false, fps: 1, name: 'ride' };
    expect(mgjsonFiles(make(MGJSON_PART_SECONDS), options).map((file) => file.fileName)).toEqual(['ride.mgjson']);
    const parts = mgjsonFiles(make(MGJSON_PART_SECONDS * 2 + 61), options);
    expect(parts.map((file) => file.fileName)).toEqual(['ride-part1-0h00m.mgjson', 'ride-part2-3h00m.mgjson', 'ride-part3-6h00m.mgjson']);
    const counts = parts.map((file) => JSON.parse(file.json).dataDynamicSamples[0].samples.length);
    expect(counts).toEqual([MGJSON_PART_SECONDS, MGJSON_PART_SECONDS, 61]);
    // Each part's clock starts at 0.
    expect(JSON.parse(parts[1]!.json).dataDynamicSamples[0].samples[0].time).toBe('1970-01-01T00:00:00.000Z');
    const entries = readZip(await zipFiles(parts));
    expect(entries.map((entry) => entry.name)).toEqual(parts.map((file) => file.fileName));
    expect(new TextDecoder().decode(entries[2]!.data)).toBe(parts[2]!.json);
  });

  it('names the start of a part by the nearest minute at 29.97 fps', () => {
    const fps = 30000 / 1001;
    const count = Math.floor(MGJSON_PART_SECONDS * fps) + 5;
    const rows: FrameRow[] = Array.from({ length: count }, (_, i) => ({ frame: i + 1, exportSeconds: i / fps, videoSeconds: i / fps, values: { speed: 1 } }));
    expect(mgjsonFiles(rows, { figures: [figure('speed')], positions: false, fps, name: 'n' }).map((file) => file.fileName)).toEqual(['n-part1-0h00m.mgjson', 'n-part2-3h00m.mgjson']);
  });
});

describe('captions', () => {
  const cues = (over: Partial<Parameters<typeof captionCues>[0]> = {}) =>
    captionCues({ timeline: timelineOf(), figures: [figure('speed'), figure('heartRate')], units: 'metric', trimStartSeconds: 0, exportSeconds: 2.5, ...over });

  it('has one cue a second, the figures written as the overlay writes them, the last cut at the end', () => {
    expect(cues()).toEqual([
      { start: 0, end: 1, text: '18.0 km/h · 100 bpm' },
      { start: 1, end: 2, text: '18.0 km/h · 100 bpm' },
      { start: 2, end: 2.5, text: '18.0 km/h · 100 bpm' },
    ]);
  });

  it('writes the reader’s units', () => {
    expect(cues({ units: 'imperial', figures: [figure('speed')], exportSeconds: 1 })[0]!.text).toBe('11.2 mph');
  });

  it('follows the cut and the offset', () => {
    // Heart rate is 100 + s / 10: video second 50 shows activity second 40 with a 10 s offset.
    expect(captionCues({ timeline: timelineOf({ offset: 10 }), figures: [figure('heartRate')], units: 'metric', trimStartSeconds: 50, exportSeconds: 1 })[0]!.text).toBe('104 bpm');
  });

  it('has no cue for a second without a value', () => {
    // 3 s late: seconds 0 to 2 are before the activity.
    const result = cues({ timeline: timelineOf({ offset: 3 }), exportSeconds: 5 });
    expect(result.map((cue) => cue.start)).toEqual([3, 4]);
  });

  it('is written as SRT and as WebVTT', () => {
    const list = [{ start: 0, end: 1, text: 'a' }, { start: 3599.5, end: 3600.25, text: 'b · c' }];
    expect(captionsSrt(list)).toBe('1\n00:00:00,000 --> 00:00:01,000\na\n\n2\n00:59:59,500 --> 01:00:00,250\nb · c\n');
    expect(captionsVtt(list)).toBe('WEBVTT\n\n00:00:00.000 --> 00:00:01.000\na\n\n00:59:59.500 --> 01:00:00.250\nb · c\n');
  });
});

describe('markers', () => {
  const base = { units: 'metric' as const, videoDurationSeconds: 700 };
  const markersOf = (over: { offset?: number; warp?: VideoTimeWarp; trimStartSeconds?: number; exportSeconds?: number; units?: 'metric' | 'imperial' } = {}) =>
    editorMarkers({ ...base, units: over.units ?? 'metric', timeline: timelineOf({ offset: over.offset, warp: over.warp }), trimStartSeconds: over.trimStartSeconds ?? 0, exportSeconds: over.exportSeconds ?? 700 });

  it('are the laps and the whole kilometres, not the short last split', () => {
    expect(markersOf()).toEqual([
      { name: 'Lap 1', seconds: 0 },
      { name: '1 km', seconds: expect.closeTo(200, 6) },
      { name: 'Lap 2', seconds: 300 },
      { name: '2 km', seconds: expect.closeTo(400, 6) },
      { name: 'Lap 3', seconds: 600 },
      { name: '3 km', seconds: expect.closeTo(600, 6) },
    ]);
  });

  it('are counted from the cut’s start and only those inside the cut are kept', () => {
    // The cut is video 250 to 650.
    expect(markersOf({ trimStartSeconds: 250, exportSeconds: 400 }).map((marker) => [marker.name, Math.round(marker.seconds)])).toEqual([
      ['Lap 2', 50],
      ['2 km', 150],
      ['Lap 3', 350],
      ['3 km', 350],
    ]);
  });

  it('move with the offset and with the speed', () => {
    // The telemetry 10 s late: activity second 300 is at video 310.
    expect(markersOf({ offset: 10 }).find((marker) => marker.name === 'Lap 2')!.seconds).toBeCloseTo(310, 6);
    // Twice as fast: activity second 300 is at video 150, and the 700 s of video reach activity second 1400, so every marker is there.
    const fast = markersOf({ warp: { kind: 'factor', factor: 2 } });
    expect(fast.find((marker) => marker.name === 'Lap 2')!.seconds).toBeCloseTo(150, 6);
    expect(fast.find((marker) => marker.name === '2 km')!.seconds).toBeCloseTo(200, 6);
    // Slowed to half: activity second 600 is at video 1200, beyond a 700 s video: no marker for it.
    const slow = markersOf({ warp: { kind: 'factor', factor: 0.5 } });
    expect(slow.map((marker) => marker.name)).not.toContain('Lap 3');
    expect(slow.find((marker) => marker.name === 'Lap 2')!.seconds).toBeCloseTo(600, 6);
  });

  it('follow the map warp through its inverse', () => {
    const warp: VideoTimeWarp = { kind: 'map', video: [0, 100, 700], real: [0, 100, 1300] };
    // After video 100 the video runs at 2x: activity second 300 is at video 200.
    expect(markersOf({ warp }).find((marker) => marker.name === 'Lap 2')!.seconds).toBeCloseTo(200, 4);
  });

  it('name the miles in the reader’s units', () => {
    expect(markersOf({ units: 'imperial' }).filter((marker) => marker.name.endsWith('mi')).map((marker) => marker.name)).toEqual(['1 mi', '2 mi']);
  });

  it('are none for a cut with no lap or split in it', () => {
    expect(markersOf({ trimStartSeconds: 210, exportSeconds: 50 })).toEqual([]);
  });

  const markers = [{ name: 'Lap 2 & "co"', seconds: 10 }, { name: '1 km', seconds: 12.4 }];
  const options = { name: 'GH<0>', markers, fps: 25, frameCount: 500 };
  const parse = (text: string, type: DOMParserSupportedType = 'application/xml') => {
    const doc = new DOMParser().parseFromString(text, type);
    expect(doc.getElementsByTagName('parsererror')).toHaveLength(0);
    return doc;
  };

  it('FCPXML is well formed, with the markers on one gap of the export’s length', () => {
    const doc = parse(markersFcpxml({ ...options, width: 1920, height: 1080 }));
    expect(doc.documentElement.tagName).toBe('fcpxml');
    expect(doc.documentElement.getAttribute('version')).toBe('1.9');
    expect(doc.getElementsByTagName('format')[0]!.getAttribute('frameDuration')).toBe('1/25s');
    expect(doc.getElementsByTagName('sequence')[0]!.getAttribute('duration')).toBe('500/25s');
    const gaps = doc.getElementsByTagName('gap');
    expect(gaps).toHaveLength(1);
    expect(gaps[0]!.getAttribute('duration')).toBe('500/25s');
    const found = Array.from(gaps[0]!.getElementsByTagName('marker')).map((marker) => [marker.getAttribute('value'), marker.getAttribute('start'), marker.getAttribute('duration')]);
    expect(found).toEqual([['Lap 2 & "co"', '250/25s', '1/25s'], ['1 km', '310/25s', '1/25s']]);
    expect(doc.getElementsByTagName('event')[0]!.getAttribute('name')).toBe('GH<0>');
  });

  it('FCPXML counts 29.97 fps in its own rational', () => {
    const doc = parse(markersFcpxml({ ...options, fps: 30000 / 1001, frameCount: 300, markers: [{ name: 'm', seconds: 1 }] }));
    expect(doc.getElementsByTagName('format')[0]!.getAttribute('frameDuration')).toBe('1001/30000s');
    expect(doc.getElementsByTagName('marker')[0]!.getAttribute('start')).toBe('30030/30000s');
  });

  it('xmeml has a sequence of the export’s length with its markers at their frames', () => {
    const doc = parse(markersXmeml({ ...options, fps: 30000 / 1001 }));
    expect(doc.documentElement.tagName).toBe('xmeml');
    expect(doc.documentElement.getAttribute('version')).toBe('4');
    const sequence = doc.getElementsByTagName('sequence')[0]!;
    expect(sequence.getElementsByTagName('duration')[0]!.textContent).toBe('500');
    expect(sequence.getElementsByTagName('timebase')[0]!.textContent).toBe('30');
    expect(sequence.getElementsByTagName('ntsc')[0]!.textContent).toBe('TRUE');
    const found = Array.from(sequence.getElementsByTagName('marker')).map((marker) => [marker.getElementsByTagName('name')[0]!.textContent, marker.getElementsByTagName('in')[0]!.textContent, marker.getElementsByTagName('out')[0]!.textContent]);
    expect(found).toEqual([['Lap 2 & "co"', '300', '-1'], ['1 km', '372', '-1']]);
    expect(sequence.getElementsByTagName('generatoritem')).toHaveLength(1);
  });

  it('two markers on one frame are moved one frame apart', () => {
    const both = { ...options, markers: [{ name: 'Lap 3', seconds: 10 }, { name: '3 km', seconds: 10.01 }] };
    const doc = parse(markersXmeml(both));
    expect(Array.from(doc.getElementsByTagName('marker')).map((node) => node.getElementsByTagName('in')[0]!.textContent)).toEqual(['250', '251']);
    expect(markersEdl(both)).toContain('01:00:10:01');
  });

  it('two markers on the last frame are kept apart', () => {
    const doc = parse(markersXmeml({ ...options, markers: [{ name: 'a', seconds: 19.99 }, { name: 'b', seconds: 19.99 }] }));
    expect(Array.from(doc.getElementsByTagName('marker')).map((node) => node.getElementsByTagName('in')[0]!.textContent)).toEqual(['499', '498']);
  });

  it('XML drops the control characters it forbids', () => {
    const doc = parse(markersXmeml({ ...options, markers: [{ name: 'a\u0001b', seconds: 0 }] }));
    expect(doc.getElementsByTagName('marker')[0]!.getElementsByTagName('name')[0]!.textContent).toBe('ab');
  });

  it('EDL starts at 01:00:00:00 with no timecode, one event and one marker line each', () => {
    const lines = markersEdl({ ...options, markers: [{ name: 'Lap | 2', seconds: 10 }, { name: '1 km', seconds: 18 }] }).split('\n');
    expect(lines.slice(0, 3)).toEqual(['TITLE: GH<0>', 'FCM: NON-DROP FRAME', '']);
    expect(lines[3]).toBe('001  001      V     C        01:00:10:00 01:00:10:01 01:00:10:00 01:00:10:01  ');
    expect(lines[4]).toBe(' |C:ResolveColorBlue |M:Lap 2 |D:1');
    expect(lines[6]).toBe('002  001      V     C        01:00:18:00 01:00:18:01 01:00:18:00 01:00:18:01  ');
  });

  it('EDL starts at the source’s timecode, drop-frame where it is', () => {
    const startTimecode = makeSourceTimecode({ startFrame: 108_000, rate: { numerator: 30000, denominator: 1001 }, timebase: 30, dropFrame: true, source: 'timecode-track' })!;
    const text = markersEdl({ ...options, fps: 30000 / 1001, markers: [{ name: 'a', seconds: 0 }], startTimecode });
    expect(text).toContain('FCM: DROP FRAME');
    expect(text).toMatch(/001 {2}001 {6}V {5}C {8}\d\d:\d\d:\d\d;\d\d /);
  });
});
