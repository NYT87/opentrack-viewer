import { describe, expect, it } from 'vitest';
import {
  PREDEFINED_ENTRIES,
  START_LAYOUTS,
  componentsFromMotorsportLayout,
  componentsFromSportLayout,
  predefinedAvailability,
  predefinedEntry,
} from './predefined';
import { canvasElementChoices, canvasTemplate, componentsFromStart, newCanvasComponent, newCanvasComponents } from './customCanvas';
import { parseOverlayTemplate, serializeOverlayTemplate, type OverlayComponent, type OverlayRect } from './template';
import { buildOverlayTimeline } from './timeline';
import { extractRoute } from './routeImage';
import { makeActivity } from '../test/helpers/activity';
import { MOTORSPORT_LINES, motorsportRun } from '../test/helpers/lapRoute';
import type { Activity, ActivityPoint } from '../domain/activity';

const T0 = Date.parse('2026-09-24T08:00:00Z');
/** A full ride: positions, speed, power, both cadences, heart rate, grade and a climb. */
const full = (drop: (keyof ActivityPoint)[] = []): Activity =>
  makeActivity(
    Array.from({ length: 61 }, (_, i) => {
      const point: Partial<ActivityPoint> = {
        time: new Date(T0 + i * 1000),
        lat: 46 + (i * 5) / 111_320,
        lon: 7,
        elevationMeters: 100 + i,
        speedMetersPerSecond: 4 + 0.1 * i,
        powerWatts: 150 + 2 * i,
        cyclingCadenceRpm: 80 + (i % 5),
        runningCadenceSpm: 160,
        heartRateBpm: 120 + i / 2,
        gradePercent: 3 + (i % 3),
      };
      for (const key of drop) delete point[key];
      return point;
    }),
  );
const timelineOf = (activity: Activity) => buildOverlayTimeline(activity, { video: { durationSeconds: 60 } });
const still = (activity: Activity) => ({ activity, route: extractRoute(activity), units: 'metric' as const, readerTimeZone: 'UTC' });
const SIZES = [
  { width: 1920, height: 1080 },
  { width: 1080, height: 1920 },
  { width: 1080, height: 1080 },
  // The most the canvas allows either way: 25.6:1 and 1:25.6.
  { width: 4096, height: 160 },
  { width: 160, height: 4096 },
];

const overlaps = (a: OverlayRect, b: OverlayRect) =>
  a.x < b.x + b.width - 1e-9 && b.x < a.x + a.width - 1e-9 && a.y < b.y + b.height - 1e-9 && b.y < a.y + a.height - 1e-9;

describe('the registry of predefined components (AV-1016)', () => {
  it('holds each entry once, by a stable id, with a sport, the data it needs and a reason', () => {
    const ids = PREDEFINED_ENTRIES.map((entry) => entry.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const entry of PREDEFINED_ENTRIES) {
      expect(entry.id.startsWith(`${entry.sport}.`)).toBe(true);
      expect(['cycling', 'running', 'motorsport', 'any']).toContain(entry.sport);
      // Something to say when the activity cannot supply it, unless it needs nothing.
      if (entry.needs.length > 0) expect(entry.missing).not.toBe('');
    }
    expect(PREDEFINED_ENTRIES.filter((entry) => entry.sport === 'cycling').map((entry) => entry.name)).toEqual([
      'Speed',
      'Speed gauge',
      'Power',
      'Power, 3 s average',
      'Cadence',
      'Gradient indicator',
      'Speedometer',
      'Cadence dial',
      'Power zones',
      'Heart rate zones',
      'Climb so far',
      'Max speed so far',
      'Average speed so far',
      'Vertical speed',
      'Elevation profile',
      'Splits',
    ]);
    expect(PREDEFINED_ENTRIES.filter((entry) => entry.sport === 'running').map((entry) => entry.name)).toEqual([
      'Pace',
      'Heart rate',
      'Heart rate zones',
      'Running cadence',
      'Splits',
      'Average pace so far',
      'Distance of the total',
    ]);
    expect(PREDEFINED_ENTRIES.filter((entry) => entry.sport === 'any').map((entry) => entry.name)).toEqual([
      'Speed against time',
      'Heart rate against time',
      'Max heart rate so far',
      'Lowest elevation so far',
      'Highest elevation so far',
      'Stopwatch',
      'Clock',
      'Distance to the top',
      'Height to the top',
      'Compass',
      'Elevation profile',
      'Progress bar',
      'Route inset',
    ]);
  });

  it('builds valid components for every entry, at every shape, that survive a layout file', () => {
    const activity = full();
    const timeline = timelineOf(activity);
    for (const size of SIZES) {
      // AV-1304. The motorsport entries are built from a log's own channels, in motorsport.test.ts.
      for (const entry of PREDEFINED_ENTRIES.filter((each) => each.sport !== 'motorsport')) {
        expect(predefinedAvailability(entry, timeline), entry.id).toBe(true);
        const built = entry.build(canvasTemplate([]), size, timeline);
        expect(built.length, entry.id).toBeGreaterThan(0);
        const template = canvasTemplate(built);
        for (const component of template.components) {
          expect(component.rect.x + component.rect.width, entry.id).toBeLessThanOrEqual(1 + 1e-9);
          expect(component.rect.y + component.rect.height, entry.id).toBeLessThanOrEqual(1 + 1e-9);
          expect(component.visible).toBe(true);
        }
        // What is saved reads back the same, with nothing dropped.
        expect(parseOverlayTemplate(serializeOverlayTemplate(template)), entry.id).toEqual({ ok: true, template, warnings: [] });
      }
    }
  });

  it('gives each entry its default look and smoothing', () => {
    const timeline = timelineOf(full());
    const one = (id: string) => predefinedEntry(id)!.build(canvasTemplate([]), SIZES[0]!, timeline)[0]!;
    const window = (id: string) => one(id).smoothing?.windowSeconds;
    expect(window('cycling.speed')).toBe(2);
    expect(window('cycling.speed-gauge')).toBe(2);
    expect(window('cycling.power')).toBeUndefined();
    expect(window('cycling.power-3s')).toBe(3);
    expect(window('cycling.cadence')).toBe(3);
    expect(window('cycling.gradient')).toBe(5);
    expect(window('running.pace')).toBe(5);
    expect(window('running.cadence')).toBe(3);
    expect(window('running.heart-rate')).toBeUndefined();
    // Totals are never smoothed.
    expect(window('cycling.climb')).toBeUndefined();
    expect(window('running.distance-total')).toBeUndefined();
    expect(one('cycling.power-3s').display?.label).toBe('Power 3s');
    // AV-1019. The gradient indicator replaces the plain figure under its id; the dials, charts and the compass join it.
    expect(one('cycling.gradient')).toMatchObject({ type: 'gradient', source: { metric: 'grade' } });
    expect(window('cycling.speedometer')).toBe(2);
    expect(window('cycling.cadence-dial')).toBe(3);
    expect(window('any.compass')).toBe(3);
    expect(one('cycling.speedometer')).toMatchObject({ type: 'dial', source: { metric: 'speed' } });
    expect(one('cycling.cadence-dial')).toMatchObject({ type: 'dial', source: { metric: 'cyclingCadence' }, display: { label: 'Cadence' } });
    expect(one('any.speed-chart')).toMatchObject({ type: 'chart', source: { metric: 'speed' }, chart: { axis: 'time' } });
    expect(one('any.heart-rate-chart')).toMatchObject({ type: 'chart', source: { metric: 'heartRate' } });
    expect(one('any.compass')).toMatchObject({ type: 'compass', source: { metric: 'heading' }, compass: { style: 'rose', labels: true } });
    expect(window('any.speed-chart')).toBeUndefined();
    expect(one('running.distance-total').display?.ofTotal).toBe(true);
    expect(one('cycling.speed-gauge')).toMatchObject({ type: 'gauge', source: { metric: 'speed' } });
    // The gauge's range comes from the activity's top speed, as a plain gauge's does.
    expect(one('cycling.speed-gauge').range).toEqual(newCanvasComponent(canvasTemplate([]), 'gauge:speed', SIZES[0]!, timeline).range);
    // AV-1018. Zones: their own zones, power smoothed over 3 s and heart rate not at all.
    expect(window('cycling.power-zones')).toBe(3);
    expect(window('cycling.heart-rate-zones')).toBeUndefined();
    expect(window('running.heart-rate-zones')).toBeUndefined();
    expect(one('cycling.power-zones')).toMatchObject({ type: 'zones', source: { metric: 'power' }, zones: { source: 'power', basis: 'percent', shape: 'horizontal' } });
    expect(one('cycling.power-zones').zones!.zones).toHaveLength(7);
    expect(one('running.heart-rate-zones').zones!.zones).toHaveLength(5);
    expect(one('cycling.climb').source).toEqual({ kind: 'metric', metric: 'climb' });
    expect(one('any.elevation-profile').type).toBe('elevationProfile');
    // AV-1036. The predefined profiles mark the climbs; the figures are ordinary ones.
    expect(one('any.elevation-profile').elevationProfile).toEqual({ climbs: true });
    expect(one('cycling.elevation-profile').elevationProfile).toEqual({ climbs: true });
    expect(one('any.climb-distance-left').source).toEqual({ kind: 'metric', metric: 'climbDistanceLeft' });
    expect(one('any.climb-height-left').source).toEqual({ kind: 'metric', metric: 'climbHeightLeft' });
  });

  it('marks the climbs on a profile from a sport’s layout, and not on a plain one from the Add list (AV-1036)', () => {
    const timeline = timelineOf(full());
    expect(newCanvasComponent(canvasTemplate([]), 'elevationProfile', SIZES[0]!, timeline).elevationProfile).toBeUndefined();
    for (const sport of ['cycling', 'running'] as const) {
      const profile = componentsFromSportLayout(sport, timeline, SIZES[0]!).find((component) => component.type === 'elevationProfile');
      expect(profile?.elevationProfile).toEqual({ climbs: true });
    }
  });

  it('offers the two climb figures with elevation and distance, and disabled with the reason without (AV-1036)', () => {
    const offered = (activity: Activity) => canvasElementChoices(timelineOf(activity), still(activity)).filter((choice) => /climb-(distance|height)-left/.test(choice.key));
    const withBoth = offered(full());
    expect(withBoth.map((choice) => [choice.label, choice.group, choice.available])).toEqual([['Distance to the top (Any sport)', 'Any sport', true], ['Height to the top (Any sport)', 'Any sport', true]]);
    for (const choice of offered(full(['elevationMeters']))) expect(choice).toMatchObject({ available: false, reason: expect.stringContaining('elevation and distance') });
  });

  it('builds through the canvas’s own adding, with a fresh id each time', () => {
    const timeline = timelineOf(full());
    const first = newCanvasComponents(canvasTemplate([]), 'predefined:cycling.power-3s', SIZES[0]!, timeline);
    const second = newCanvasComponents(canvasTemplate(first), 'predefined:cycling.power-3s', SIZES[0]!, timeline);
    expect(first[0]!.id).not.toBe(second[0]!.id);
    expect(newCanvasComponent(canvasTemplate([]), 'predefined:cycling.power-3s', SIZES[0]!, timeline).smoothing).toEqual({ windowSeconds: 3 });
    expect(newCanvasComponents(canvasTemplate([]), 'metric:speed', SIZES[0]!, timeline)).toHaveLength(1);
  });

  it('offers each entry under its sport, and one the activity lacks disabled with its reason', () => {
    const activity = full(['powerWatts', 'gradePercent', 'elevationMeters']);
    const choices = canvasElementChoices(timelineOf(activity), still(activity));
    const of = (id: string) => choices.find((choice) => choice.key === `predefined:${id}`)!;
    expect(choices.filter((choice) => choice.group === 'Cycling')).toHaveLength(16);
    expect(choices.filter((choice) => choice.group === 'Running')).toHaveLength(7);
    expect(choices.filter((choice) => choice.group === 'Any sport')).toHaveLength(13);
    expect(of('cycling.speed')).toMatchObject({ available: true, group: 'Cycling' });
    expect(of('cycling.power-3s')).toMatchObject({ available: false, reason: 'This activity has no power.' });
    expect(of('cycling.gradient')).toMatchObject({ available: false, reason: expect.stringContaining('This activity has no gradient') });
    expect(of('cycling.climb')).toMatchObject({ available: false, reason: 'This activity has no elevation.' });
    expect(of('any.elevation-profile')).toMatchObject({ available: false, reason: 'This activity has no elevation.' });
    expect(of('any.progress').available).toBe(true);
    expect(of('running.distance-total').available).toBe(true);
    // The same reason the plain figure gives.
    expect(choices.find((choice) => choice.key === 'metric:power')!.reason).toBe(of('cycling.power').reason);
    // Every option reads differently, so a reader (and a test) can tell them apart.
    const labels = choices.map((choice) => choice.label);
    expect(new Set(labels).size).toBe(labels.length);
    expect(of('cycling.speed').label).toBe('Speed (Cycling)');
    // AV-1018. Zones are in the registry and in the plain list; the registry's are told apart by sport.
    expect(of('cycling.heart-rate-zones')).toMatchObject({ available: true, label: 'Heart rate zones (Cycling)' });
    expect(of('running.heart-rate-zones').label).toBe('Heart rate zones (Running)');
    expect(of('cycling.power-zones')).toMatchObject({ available: false, reason: 'This activity has no power.' });
    expect(choices.find((choice) => choice.key === 'zones:heartRate')).toMatchObject({ available: true, label: 'Heart rate zones', group: 'Live figures' });
    expect(choices.find((choice) => choice.key === 'zones:power')).toMatchObject({ available: false, reason: 'This activity has no power.' });
    expect(of('cycling.power-3s').label).toBe('Power, 3 s average');
    // AV-1021. Splits are in both sports' groups, told apart by sport from the plain element, and need laps or a distance.
    expect(of('cycling.splits')).toMatchObject({ available: true, label: 'Splits (Cycling)', group: 'Cycling' });
    expect(of('running.splits')).toMatchObject({ available: true, label: 'Splits (Running)', group: 'Running' });
    expect(choices.find((choice) => choice.key === 'splits')).toMatchObject({ available: true, label: 'Splits', group: 'Live figures' });
  });

  it('offers the figures so far by sport, each with the reason it is disabled (AV-1025)', () => {
    const lacking = full(['speedMetersPerSecond', 'heartRateBpm', 'elevationMeters']);
    const choices = canvasElementChoices(timelineOf(lacking), still(lacking));
    const of = (id: string) => choices.find((choice) => choice.key === `predefined:${id}`)!;
    // The reader's own wording where this activity can supply them: they all come from positions, times and a clock.
    for (const id of ['cycling.max-speed', 'cycling.average-speed', 'running.average-pace', 'any.stopwatch', 'any.clock']) expect(of(id), id).toMatchObject({ available: true });
    expect(of('cycling.max-speed').label).toBe('Max speed so far (Cycling)');
    expect(of('running.average-pace')).toMatchObject({ label: 'Average pace so far (Running)', group: 'Running' });
    expect(of('any.clock')).toMatchObject({ label: 'Clock (Any sport)', group: 'Any sport' });
    expect(of('any.max-heart-rate')).toMatchObject({ available: false, reason: 'This activity has no heart rate.' });
    for (const id of ['cycling.vertical-speed', 'any.lowest-elevation', 'any.highest-elevation']) {
      expect(of(id), id).toMatchObject({ available: false, reason: 'This activity has no elevation.' });
    }
    // The plain list has them too, with the same reasons and each told apart from its entry.
    expect(choices.find((choice) => choice.key === 'metric:elevationLowest')).toMatchObject({ available: false, label: 'Lowest elevation so far', reason: 'This activity has no elevation.' });
    expect(choices.find((choice) => choice.key === 'metric:maxHeartRate')).toMatchObject({ available: false, reason: 'This activity has no heart rate.' });
    expect(choices.find((choice) => choice.key === 'metric:stopwatch')).toMatchObject({ available: true, label: 'Stopwatch', group: 'Live figures' });
    const labels = choices.map((choice) => choice.label);
    expect(new Set(labels).size).toBe(labels.length);

    // None of them can be offered for an activity with no timestamps.
    const untimed = makeActivity([{ lat: 1, lon: 1 }, { lat: 1.001, lon: 1 }]);
    const none = canvasElementChoices(buildOverlayTimeline(untimed), still(untimed));
    expect(none.find((choice) => choice.key === 'predefined:any.clock')).toMatchObject({ available: false, reason: expect.stringContaining('no timestamps') });
    expect(none.find((choice) => choice.key === 'predefined:any.stopwatch')?.available).toBe(false);
  });

  it('builds the figures so far as ordinary figures, the vertical speed smoothed and the elevations of the total on request (AV-1025)', () => {
    const timeline = timelineOf(full());
    const one = (id: string) => predefinedEntry(id)!.build(canvasTemplate([]), SIZES[0]!, timeline)[0]!;
    expect(one('cycling.max-speed')).toMatchObject({ type: 'text', source: { kind: 'metric', metric: 'maxSpeed' } });
    expect(one('cycling.vertical-speed').smoothing).toEqual({ windowSeconds: 5 });
    expect(one('running.average-pace').source).toEqual({ kind: 'metric', metric: 'averagePace' });
    // A total has no smoothing to offer, and none is set.
    expect(one('any.lowest-elevation').smoothing).toBeUndefined();
    expect(one('any.stopwatch').source).toEqual({ kind: 'metric', metric: 'stopwatch' });
    expect(one('any.clock').source).toEqual({ kind: 'metric', metric: 'clock' });
  });

  it('builds splits with the rate a sport reads, and offers them only where the activity can be split (AV-1021)', () => {
    const timeline = timelineOf(full());
    const one = (id: string) => predefinedEntry(id)!.build(canvasTemplate([]), SIZES[0]!, timeline)[0]!;
    expect(one('running.splits')).toMatchObject({ type: 'splits', splits: { rate: 'pace', source: 'laps', time: 'moving', showLast: true, list: 0 } });
    expect(one('cycling.splits')).toMatchObject({ type: 'splits', splits: { rate: 'speed' } });
    const bare = makeActivity(Array.from({ length: 4 }, (_, i) => ({ time: new Date(Date.parse('2024-01-01T10:00:00Z') + i * 10_000) })));
    const bareTimeline = timelineOf(bare);
    const choices = canvasElementChoices(bareTimeline, still(bare));
    const reason = 'This activity has no distance, and no laps with start times, to split by.';
    for (const id of ['cycling.splits', 'running.splits']) {
      expect(predefinedAvailability(predefinedEntry(id)!, bareTimeline), id).toBe(false);
      expect(choices.find((choice) => choice.key === `predefined:${id}`)).toMatchObject({ available: false, reason });
    }
    expect(choices.find((choice) => choice.key === 'splits')).toMatchObject({ available: false, reason: 'This activity has no distance to split by.' });
  });

  it('offers nothing when the timeline cannot sample', () => {
    const none = buildOverlayTimeline(makeActivity([{ lat: 1, lon: 1 }]));
    for (const entry of PREDEFINED_ENTRIES) expect(predefinedAvailability(entry, none), entry.id).toBe(false);
  });
});

describe('a starting layout per sport (AV-1016)', () => {
  const metricsOf = (components: OverlayComponent[]) =>
    components.map((component) => (component.source?.kind === 'metric' ? component.source.metric : component.type));

  it('is offered beside the three templates', () => {
    expect(START_LAYOUTS.map((layout) => layout.name)).toEqual(['Compact HUD', 'Route inset', 'Metric strip', 'Cycling', 'Running', 'Motorsport']);
  });

  it('lays cycling out from the registry: speed, power 3 s, cadence, gradient, and the profile', () => {
    const components = componentsFromSportLayout('cycling', timelineOf(full()), SIZES[0]!);
    expect(metricsOf(components)).toEqual(['speed', 'power', 'cyclingCadence', 'grade', 'elevationProfile']);
    expect(components.find((component) => component.source?.kind === 'metric' && component.source.metric === 'power')?.smoothing).toEqual({ windowSeconds: 3 });
    expect(componentsFromStart('cycling', timelineOf(full()), SIZES[0]!)).toEqual(components);
  });

  it('lays running out: pace, heart rate, cadence, distance of the total, and the profile', () => {
    const components = componentsFromSportLayout('running', timelineOf(full()), SIZES[0]!);
    expect(metricsOf(components)).toEqual(['pace', 'heartRate', 'runningCadence', 'distance', 'elevationProfile']);
    expect(components.find((component) => component.source?.kind === 'metric' && component.source.metric === 'distance')?.display?.ofTotal).toBe(true);
  });

  it('keeps everything inside the frame, with nothing overlapping, in landscape, portrait and square', () => {
    for (const sport of ['cycling', 'running'] as const) {
      for (const dropped of [[], ['gradePercent'], ['powerWatts', 'heartRateBpm'], ['elevationMeters']] as (keyof ActivityPoint)[][]) {
        const timeline = timelineOf(full(dropped));
        for (const size of SIZES) {
          const components = componentsFromSportLayout(sport, timeline, size);
          const label = `${sport} ${size.width}x${size.height} without ${dropped.join(', ') || 'nothing'}`;
          const ids = components.map((component) => component.id);
          expect(new Set(ids).size, label).toBe(ids.length);
          for (const { rect } of components) {
            expect(rect.x, label).toBeGreaterThanOrEqual(0);
            expect(rect.y, label).toBeGreaterThanOrEqual(0);
            expect(rect.x + rect.width, label).toBeLessThanOrEqual(1 + 1e-9);
            expect(rect.y + rect.height, label).toBeLessThanOrEqual(1 + 1e-9);
          }
          components.forEach((a, i) => components.slice(i + 1).forEach((b) => expect(overlaps(a.rect, b.rect), `${label}: ${a.id} / ${b.id}`).toBe(false)));
          // A layout is a saved layout: it reads back whole.
          const template = canvasTemplate(components);
          expect(parseOverlayTemplate(serializeOverlayTemplate(template)), label).toEqual({ ok: true, template, warnings: [] });
        }
      }
    }
  });

  it('puts the figures along the bottom-left and the profile bottom-right in landscape, and a lower third in portrait', () => {
    const timeline = timelineOf(full());
    const landscape = componentsFromSportLayout('cycling', timeline, SIZES[0]!);
    const profile = landscape.find((component) => component.type === 'elevationProfile')!;
    const figures = landscape.filter((component) => component.type === 'text');
    expect(profile.rect.x).toBeGreaterThan(0.5);
    expect(profile.rect.y + profile.rect.height).toBeGreaterThan(0.9);
    for (const { rect } of figures) {
      expect(rect.x + rect.width).toBeLessThan(profile.rect.x);
      expect(rect.y).toBeGreaterThan(0.6);
    }
    const portrait = componentsFromSportLayout('cycling', timeline, SIZES[1]!);
    for (const { rect } of portrait) expect(rect.y).toBeGreaterThan(0.66);
    // A very wide frame still has its bottom: the figures are not pushed to the top.
    const wide = componentsFromSportLayout('cycling', timeline, SIZES[3]!);
    expect(Math.max(...wide.map((component) => component.rect.y + component.rect.height))).toBeGreaterThan(0.85);
    const foot = portrait.find((component) => component.type === 'elevationProfile')!;
    for (const { rect } of portrait.filter((component) => component !== foot)) expect(rect.y + rect.height).toBeLessThanOrEqual(foot.rect.y);
  });

  it('leaves out what the activity cannot supply, falls back to climb without a gradient, and closes up', () => {
    // No positions: no distance, so no derived grade either (AV-1019), but there is still a climb.
    const noGrade = componentsFromSportLayout('cycling', timelineOf(full(['gradePercent', 'lat'])), SIZES[0]!);
    expect(metricsOf(noGrade)).toEqual(['speed', 'power', 'cyclingCadence', 'climb', 'elevationProfile']);
    const noPower = componentsFromSportLayout('cycling', timelineOf(full(['powerWatts', 'cyclingCadenceRpm'])), SIZES[0]!);
    expect(metricsOf(noPower)).toEqual(['speed', 'grade', 'elevationProfile']);
    // The remaining figures stand at the left edge of the first row.
    expect(Math.min(...noPower.map((component) => component.rect.x))).toBeCloseTo(0.04, 6);
    const flat = componentsFromSportLayout('running', timelineOf(full(['elevationMeters', 'heartRateBpm'])), SIZES[0]!);
    expect(metricsOf(flat)).toEqual(['pace', 'runningCadence', 'distance']);
    // Nothing to lay out is an empty layout, not an error.
    expect(componentsFromSportLayout('running', buildOverlayTimeline(undefined), SIZES[0]!)).toEqual([]);
  });
});

describe('the motorsport starting layout (AV-1304)', () => {
  const lines = { kind: 'lines' as const, lines: MOTORSPORT_LINES };
  const timelineWith = (drop: (keyof ActivityPoint)[] = [], laps = true) => buildOverlayTimeline(motorsportRun(drop), { laps: laps ? lines : undefined });
  const ids = (components: OverlayComponent[]) => components.map((component) => component.id.replace(/-\d+$/, ''));

  it('lays out the track map, lap timer, delta, tachometer, gear, G plot and the two pedal bars, from the registry', () => {
    const components = componentsFromMotorsportLayout(timelineWith(), SIZES[0]!);
    expect(components.map((component) => component.type).sort()).toEqual(['dial', 'gForce', 'gauge', 'gauge', 'lapDelta', 'lapTimer', 'routeInset', 'text'].sort());
    expect(componentsFromStart('motorsport', timelineWith(), SIZES[0]!)).toEqual(components);
  });

  it('keeps a place empty for what the log cannot supply, and the rest stay where they were', () => {
    const whole = componentsFromMotorsportLayout(timelineWith(), SIZES[0]!);
    const without = componentsFromMotorsportLayout(timelineWith(['engineRpm', 'gear']), SIZES[0]!);
    expect(without.length).toBe(whole.length - 2);
    for (const kept of without) expect(kept.rect, kept.id).toEqual(whole.find((each) => each.id === kept.id)!.rect);
    expect(componentsFromMotorsportLayout(timelineWith([], false), SIZES[0]!).some((each) => each.type === 'lapTimer' || each.type === 'lapDelta')).toBe(false);
  });

  it('keeps everything inside the frame, with nothing overlapping, whatever the log has, at every shape', () => {
    const drops: (keyof ActivityPoint)[][] = [[], ['engineRpm'], ['gear', 'throttlePercent'], ['brakeBar', 'brakeOn'], ['lateralG', 'longitudinalG'], ['engineRpm', 'gear', 'throttlePercent', 'brakeBar', 'brakeOn', 'steeringDegrees']];
    for (const dropped of drops) {
      for (const laps of [true, false]) {
        const timeline = timelineWith(dropped, laps);
        for (const size of [...SIZES, { width: 1440, height: 1080 }, { width: 1080, height: 1350 }, { width: 2560, height: 1080 }, { width: 3000, height: 1000 }, { width: 3840, height: 1000 }, { width: 1000, height: 2400 }]) {
          const components = componentsFromMotorsportLayout(timeline, size);
          const label = `${size.width}x${size.height} without ${dropped.join(', ') || 'nothing'}${laps ? '' : ', no laps'}`;
          expect(new Set(ids(components)).size, label).toBe(components.length);
          for (const { rect } of components) {
            expect(rect.x, label).toBeGreaterThanOrEqual(0);
            expect(rect.y, label).toBeGreaterThanOrEqual(0);
            expect(rect.x + rect.width, label).toBeLessThanOrEqual(1 + 1e-9);
            expect(rect.y + rect.height, label).toBeLessThanOrEqual(1 + 1e-9);
          }
          components.forEach((a, i) => components.slice(i + 1).forEach((b) => expect(overlaps(a.rect, b.rect), `${label}: ${a.id} / ${b.id}`).toBe(false)));
          const template = canvasTemplate(components);
          expect(parseOverlayTemplate(serializeOverlayTemplate(template)), label).toEqual({ ok: true, template, warnings: [] });
        }
      }
    }
  });

  it('offers the lap components only where laps were timed, and the sector times only where there is a sector line', () => {
    const entry = (id: string) => predefinedEntry(id)!;
    expect(predefinedAvailability(entry('motorsport.lap-timer'), timelineWith())).toBe(true);
    expect(predefinedAvailability(entry('motorsport.sector-times'), timelineWith())).toBe(true);
    expect(predefinedAvailability(entry('motorsport.lap-timer'), timelineWith([], false))).toBe(false);
    const noSectors = buildOverlayTimeline(motorsportRun(), { laps: { kind: 'lines', lines: { ...MOTORSPORT_LINES, sectors: [] } } });
    expect(predefinedAvailability(entry('motorsport.lap-timer'), noSectors)).toBe(true);
    expect(predefinedAvailability(entry('motorsport.sector-times'), noSectors)).toBe(false);
  });

  it('adds a Lap comparison: the delta bar and the track map with the timing lines and the ghost, inside the frame, apart', () => {
    const entry = predefinedEntry('motorsport.lap-comparison')!;
    expect(entry.name).toBe('Lap comparison');
    expect(predefinedAvailability(entry, timelineWith())).toBe(true);
    expect(predefinedAvailability(entry, timelineWith([], false))).toBe(false);
    for (const size of [...SIZES, { width: 1440, height: 1080 }, { width: 1080, height: 1350 }]) {
      const label = `${size.width}x${size.height}`;
      const [delta, map, ...rest] = entry.build(canvasTemplate([]), size, timelineWith());
      expect(rest, label).toEqual([]);
      expect(delta!.type, label).toBe('lapDelta');
      expect(map!.type, label).toBe('routeInset');
      expect(map!.routeInset, label).toMatchObject({ gates: true, ghost: true });
      expect(new Set([delta!.id, map!.id]).size, label).toBe(2);
      for (const { rect } of [delta!, map!]) {
        expect(rect.x + rect.width, label).toBeLessThanOrEqual(1 + 1e-9);
        expect(rect.y + rect.height, label).toBeLessThanOrEqual(1 + 1e-9);
      }
      expect(overlaps(delta!.rect, map!.rect), label).toBe(false);
      const template = canvasTemplate([delta!, map!]);
      expect(parseOverlayTemplate(serializeOverlayTemplate(template)), label).toEqual({ ok: true, template, warnings: [] });
    }
    // Added from the list it is both, with the delta bar the one selected.
    const added = newCanvasComponents(canvasTemplate([]), 'predefined:motorsport.lap-comparison', SIZES[0]!, timelineWith());
    expect(added.map((component) => component.type)).toEqual(['lapDelta', 'routeInset']);
  });
});
