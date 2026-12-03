import type { UnitSystem } from '../domain/units';
import { emHeight, newCanvasComponent, newDialComponent, newSplitsComponent, newZonesComponent, canvasTemplate, type CanvasElementKey } from './customCanvas';
import { freshComponentId } from './staticImage';
import { activityRange } from './dial';
import { DEFAULT_SHIFT_COLOR } from './motorsport';
import { DEFAULT_ROUTE_INSET } from './routeInset';
import { METRIC_MISSING, NO_ROUTE, ELEVATION_MISSING, SPLITS_MISSING, LAPS_MISSING, SECTORS_MISSING } from './missingData';
import { splitsUnavailableReason } from './splits';
import { OVERLAY_PRESETS, type OverlayPresetId } from './presets';
import { ID_LAPS, ID_LAP_SECTORS, SMOOTHING_LIMITS, canSmooth, type OverlayMetricKey, type OverlayTimeline } from './timeline';
import { normalizeRect, type OverlayComponent, type OverlayRect, type OverlayTemplate } from './template';

/**
 * AV-1016 (TD-084). The registry of predefined components: ready-made figures,
 * gauges and profiles for a sport, each a name, a sport, the data it needs and
 * a builder that makes ordinary components with a default look, size and
 * smoothing. Once added a component is like any other (saved in the layout,
 * edited with the usual controls, drawn by the one renderer), so the registry
 * is plain data: a sport is added by adding entries here, and the editor, which
 * only reads `PREDEFINED_ENTRIES`, does not change.
 *
 * Zones came with AV-1018 (TD-086), the dial, the chart, the gradient
 * indicator and the compass with AV-1019 (TD-087), splits with AV-1021
 * (TD-090), and the figures so far (maxima, averages, vertical speed, the
 * lowest and highest elevation, a stopwatch and a clock) with AV-1025 (TD-094).
 */

export type PredefinedSport = 'cycling' | 'running' | 'motorsport' | 'any';

export interface PredefinedEntry {
  /** Stable, `sport.name`: what the add list and a test refer to. */
  id: string;
  name: string;
  sport: PredefinedSport;
  /**
   * Data source ids the activity must have: `metric:power`, `route`, `splits` (laps with start times, or a distance), or
   * (AV-1304) `laps` and `lapSectors`; one that names several with a bar, `metric:a|metric:b`, needs any of them.
   * Empty needs nothing.
   */
  needs: string[];
  /** Why the entry is offered disabled, in the Add list's own wording. */
  missing: string;
  /** Ordinary components, the first of which is the one selected after adding. */
  build: (
    template: OverlayTemplate,
    size: { width: number; height: number },
    timeline: OverlayTimeline,
    /** AV-1020. The reader's units, which a dial's range is rounded in. */
    units?: UnitSystem,
  ) => OverlayComponent[];
}

/** Whether this activity can supply an entry's data. */
export function predefinedAvailability(entry: PredefinedEntry, timeline: OverlayTimeline): boolean {
  if (timeline.unavailable) return false;
  return entry.needs.every((need) =>
    need === 'route'
      ? timeline.hasRoute
      : need === 'splits'
        ? splitsUnavailableReason(false, timeline.splitSources) === undefined
        : need.split('|').some((id) => timeline.available.has(id)),
  );
}

export function predefinedEntry(id: string): PredefinedEntry | undefined {
  return PREDEFINED_ENTRIES.find((entry) => entry.id === id);
}

type Build = PredefinedEntry['build'];

/** An ordinary figure or gauge, with smoothing and display settings put on it. */
function figure(
  key: CanvasElementKey,
  extra: { smoothing?: number; label?: string; decimals?: 0 | 1 | 2; ofTotal?: boolean } = {},
): Build {
  return (template, size, timeline, units) => {
    const component = newCanvasComponent(template, key, size, timeline, units);
    const seconds = Math.min(SMOOTHING_LIMITS.max, extra.smoothing ?? 0);
    if (seconds > 0 && canSmooth(component.source)) component.smoothing = { windowSeconds: seconds };
    const display: NonNullable<OverlayComponent['display']> = {};
    if (extra.label) display.label = extra.label;
    if (extra.decimals !== undefined) display.decimals = extra.decimals;
    if (extra.ofTotal) display.ofTotal = true;
    if (Object.keys(display).length > 0) component.display = display;
    if (extra.ofTotal) {
      // "12.40 / 42.20 km" is about twice as wide as a plain figure.
      component.rect = normalizeRect({ ...component.rect, width: Math.min(0.5, component.rect.width * 1.7) });
    }
    return [component];
  };
}

/** AV-1018. A zones component with its source's default zones; power is smoothed over 3 s. */
const zones =
  (source: 'heartRate' | 'power'): Build =>
  (template, size) => [newZonesComponent(template, source, size)];

/** AV-1021. Splits, with the rate a sport reads: a runner's pace, a rider's speed. */
const splits =
  (rate: 'pace' | 'speed'): Build =>
  (template, size) => [newSplitsComponent(template, size, rate)];

const plain =
  (key: CanvasElementKey): Build =>
  (template, size, timeline, units) => [newCanvasComponent(template, key, size, timeline, units)];

/** AV-1036 (TD-108). The predefined profile marks the climbs; the plain one from the Add list does not. */
const profileWithClimbs: Build = (template, size, timeline, units) => [{ ...newCanvasComponent(template, 'elevationProfile', size, timeline, units), elevationProfile: { climbs: true } }];

/**
 * AV-1304 (TD-112). The tachometer: a dial of engine RPM over the activity's own range, with a red zone from 95 % of the
 * highest RPM it reached and a shift light at 90 % of it, both to the nearest hundred.
 */
const tachometer: Build = (template, size, timeline, units) => {
  const dial = newDialComponent(template, 'engineRpm', size, timeline, units);
  dial.display = { label: 'RPM' };
  const reached = timeline.rangeOf?.({ kind: 'metric', metric: 'engineRpm' })?.max;
  if (reached !== undefined && reached > 0) {
    const hundred = (share: number) => Math.round((reached * share) / 100) * 100;
    dial.dial = { ...dial.dial!, redFrom: hundred(0.95), shiftLight: { at: hundred(0.9), color: DEFAULT_SHIFT_COLOR } };
  }
  return [dial];
};

/** A pedal: a bar standing up that fills from the bottom, with its value, in the pedal's colour. */
const pedalBar =
  (name: string, colour: string, pedal: 'throttle' | 'brake'): Build =>
  (template, size, timeline, units) => {
    // The brake reads its pressure where the logger has one, else its switch (off is the bottom, on the top).
    const metric: OverlayMetricKey = pedal === 'throttle' ? 'throttle' : timeline.available.has('metric:brakePressure') ? 'brakePressure' : 'brakeSwitch';
    const dataSource = { kind: 'metric' as const, metric };
    const range = metric === 'brakeSwitch' ? { min: 0, max: 1 } : (activityRange(timeline, dataSource, units) ?? { min: 0, max: 100 });
    return [
      {
        id: freshComponentId(template, `${name.toLowerCase()}-bar`),
        type: 'gauge',
        visible: true,
        unitMode: 'auto',
        style: { accentColor: colour },
        rect: normalizeRect({ x: 0.04, y: 0.04, width: 0.092, height: emHeight(7.5, size) }),
        source: dataSource,
        range: metric === 'throttle' ? { min: 0, max: 100 } : range,
        display: { label: name },
        bar: { orientation: 'vertical', showValue: true },
      },
    ];
  };

/** The gear as a large letter or number, centred. */
const gear: Build = (template, size, timeline, units) => {
  const component = newCanvasComponent(template, 'metric:gear', size, timeline, units);
  return [{ ...component, rect: normalizeRect({ x: 0.04, y: 0.04, width: 0.143, height: emHeight(5.8, size) }), figure: { valueScale: 3.2, align: 'center' } }];
};

/** The track map: the route inset with the timing lines marked. */
const trackMap: Build = (template, size, timeline, units) => {
  const inset = newCanvasComponent(template, 'route', size, timeline, units);
  return [{ ...inset, routeInset: { ...DEFAULT_ROUTE_INSET, gates: true } }];
};

/**
 * AV-1305 (TD-113). Lap comparison: the delta bar over the track map, the map with the timing lines marked and the ghost of
 * the best lap on. Two components, the delta bar first (the one selected after adding), each as the Add list would make it.
 */
const lapComparison: Build = (template, size, timeline, units) => {
  const [delta] = plain('lapDelta')(template, size, timeline, units);
  const [map] = trackMap(canvasTemplate([...template.components, delta!]), size, timeline, units);
  const aspect = size.width / size.height;
  // A square 30 % of the frame's height (or of its width, in portrait), a gap below the delta bar on the same margin.
  const width = Math.min(0.3, 0.3 / aspect);
  const below = delta!.rect.y + delta!.rect.height + 0.02;
  map!.rect =
    below + width * aspect <= 1
      ? normalizeRect({ ...map!.rect, x: delta!.rect.x, y: below, width, height: width * aspect })
      : // A strip has no room under it: the map goes beside the bar, the height of the frame less its margins.
        normalizeRect({ ...map!.rect, x: delta!.rect.x + delta!.rect.width + 0.012, y: delta!.rect.y, width: (1 - 2 * delta!.rect.y) / aspect, height: 1 - 2 * delta!.rect.y });
  map!.routeInset = { ...map!.routeInset!, ghost: true };
  return [delta!, map!];
};

export const PREDEFINED_ENTRIES: readonly PredefinedEntry[] = [
  // Cycling
  { id: 'cycling.speed', name: 'Speed', sport: 'cycling', needs: ['metric:speed'], missing: METRIC_MISSING.speed, build: figure('metric:speed', { smoothing: 2 }) },
  { id: 'cycling.speed-gauge', name: 'Speed gauge', sport: 'cycling', needs: ['metric:speed'], missing: METRIC_MISSING.speed, build: figure('gauge:speed', { smoothing: 2 }) },
  { id: 'cycling.power', name: 'Power', sport: 'cycling', needs: ['metric:power'], missing: METRIC_MISSING.power, build: plain('metric:power') },
  { id: 'cycling.power-3s', name: 'Power, 3 s average', sport: 'cycling', needs: ['metric:power'], missing: METRIC_MISSING.power, build: figure('metric:power', { smoothing: 3, label: 'Power 3s' }) },
  { id: 'cycling.cadence', name: 'Cadence', sport: 'cycling', needs: ['metric:cyclingCadence'], missing: METRIC_MISSING.cyclingCadence, build: figure('metric:cyclingCadence', { smoothing: 3, label: 'Cadence' }) },
  // AV-1019. The gradient indicator replaces the plain gradient figure, under the same id: a layout stores components, not entries. It has the derived grade, so most files have one.
  { id: 'cycling.gradient', name: 'Gradient indicator', sport: 'cycling', needs: ['metric:grade'], missing: METRIC_MISSING.grade, build: plain('gradient') },
  { id: 'cycling.speedometer', name: 'Speedometer', sport: 'cycling', needs: ['metric:speed'], missing: METRIC_MISSING.speed, build: figure('dial:speed', { smoothing: 2 }) },
  { id: 'cycling.cadence-dial', name: 'Cadence dial', sport: 'cycling', needs: ['metric:cyclingCadence'], missing: METRIC_MISSING.cyclingCadence, build: figure('dial:cyclingCadence', { smoothing: 3, label: 'Cadence' }) },
  { id: 'cycling.power-zones', name: 'Power zones', sport: 'cycling', needs: ['metric:power'], missing: METRIC_MISSING.power, build: zones('power') },
  { id: 'cycling.heart-rate-zones', name: 'Heart rate zones', sport: 'cycling', needs: ['metric:heartRate'], missing: METRIC_MISSING.heartRate, build: zones('heartRate') },
  { id: 'cycling.climb', name: 'Climb so far', sport: 'cycling', needs: ['metric:climb'], missing: METRIC_MISSING.climb, build: plain('metric:climb') },
  // AV-1025 (TD-094). The figures so far, by sport.
  { id: 'cycling.max-speed', name: 'Max speed so far', sport: 'cycling', needs: ['metric:maxSpeed'], missing: METRIC_MISSING.maxSpeed, build: plain('metric:maxSpeed') },
  { id: 'cycling.average-speed', name: 'Average speed so far', sport: 'cycling', needs: ['metric:averageSpeed'], missing: METRIC_MISSING.averageSpeed, build: plain('metric:averageSpeed') },
  { id: 'cycling.vertical-speed', name: 'Vertical speed', sport: 'cycling', needs: ['metric:verticalSpeed'], missing: METRIC_MISSING.verticalSpeed, build: figure('metric:verticalSpeed', { smoothing: 5 }) },
  { id: 'cycling.elevation-profile', name: 'Elevation profile', sport: 'cycling', needs: ['metric:elevation'], missing: ELEVATION_MISSING, build: profileWithClimbs },
  { id: 'cycling.splits', name: 'Splits', sport: 'cycling', needs: ['splits'], missing: SPLITS_MISSING, build: splits('speed') },
  // Running
  { id: 'running.pace', name: 'Pace', sport: 'running', needs: ['metric:pace'], missing: METRIC_MISSING.pace, build: figure('metric:pace', { smoothing: 5 }) },
  { id: 'running.heart-rate', name: 'Heart rate', sport: 'running', needs: ['metric:heartRate'], missing: METRIC_MISSING.heartRate, build: plain('metric:heartRate') },
  { id: 'running.heart-rate-zones', name: 'Heart rate zones', sport: 'running', needs: ['metric:heartRate'], missing: METRIC_MISSING.heartRate, build: zones('heartRate') },
  { id: 'running.cadence', name: 'Running cadence', sport: 'running', needs: ['metric:runningCadence'], missing: METRIC_MISSING.runningCadence, build: figure('metric:runningCadence', { smoothing: 3 }) },
  { id: 'running.splits', name: 'Splits', sport: 'running', needs: ['splits'], missing: SPLITS_MISSING, build: splits('pace') },
  { id: 'running.average-pace', name: 'Average pace so far', sport: 'running', needs: ['metric:averagePace'], missing: METRIC_MISSING.averagePace, build: plain('metric:averagePace') },
  { id: 'running.distance-total', name: 'Distance of the total', sport: 'running', needs: ['metric:distance'], missing: METRIC_MISSING.distance, build: figure('metric:distance', { ofTotal: true }) },
  // AV-1304 (TD-112). Motorsport: the logger's channels and the laps, as a video of a session shows them.
  { id: 'motorsport.tachometer', name: 'Tachometer', sport: 'motorsport', needs: ['metric:engineRpm'], missing: METRIC_MISSING.engineRpm, build: tachometer },
  { id: 'motorsport.gear', name: 'Gear', sport: 'motorsport', needs: ['metric:gear'], missing: METRIC_MISSING.gear, build: gear },
  { id: 'motorsport.throttle', name: 'Throttle bar', sport: 'motorsport', needs: ['metric:throttle'], missing: METRIC_MISSING.throttle, build: pedalBar('Throttle', '#22c55e', 'throttle') },
  { id: 'motorsport.brake', name: 'Brake bar', sport: 'motorsport', needs: ['metric:brakePressure|metric:brakeSwitch'], missing: 'This activity has no brake pressure or brake switch.', build: pedalBar('Brake', '#ef4444', 'brake') },
  { id: 'motorsport.steering', name: 'Steering wheel', sport: 'motorsport', needs: ['metric:steering'], missing: METRIC_MISSING.steering, build: plain('steering') },
  { id: 'motorsport.g-force', name: 'G-force plot', sport: 'motorsport', needs: ['metric:lateralG', 'metric:longitudinalG'], missing: METRIC_MISSING.lateralG, build: plain('gForce') },
  { id: 'motorsport.lap-timer', name: 'Lap timer', sport: 'motorsport', needs: [ID_LAPS], missing: LAPS_MISSING, build: plain('lapTimer') },
  { id: 'motorsport.sector-times', name: 'Sector times', sport: 'motorsport', needs: [ID_LAPS, ID_LAP_SECTORS], missing: SECTORS_MISSING, build: plain('sectorTimes') },
  { id: 'motorsport.delta', name: 'Delta bar', sport: 'motorsport', needs: [ID_LAPS], missing: LAPS_MISSING, build: plain('lapDelta') },
  { id: 'motorsport.lap-comparison', name: 'Lap comparison', sport: 'motorsport', needs: [ID_LAPS, 'route'], missing: LAPS_MISSING, build: lapComparison },
  { id: 'motorsport.track-map', name: 'Track map', sport: 'motorsport', needs: ['route'], missing: NO_ROUTE, build: trackMap },
  // Any sport
  { id: 'any.speed-chart', name: 'Speed against time', sport: 'any', needs: ['metric:speed'], missing: METRIC_MISSING.speed, build: plain('chart:speed') },
  { id: 'any.heart-rate-chart', name: 'Heart rate against time', sport: 'any', needs: ['metric:heartRate'], missing: METRIC_MISSING.heartRate, build: plain('chart:heartRate') },
  { id: 'any.max-heart-rate', name: 'Max heart rate so far', sport: 'any', needs: ['metric:maxHeartRate'], missing: METRIC_MISSING.maxHeartRate, build: plain('metric:maxHeartRate') },
  { id: 'any.lowest-elevation', name: 'Lowest elevation so far', sport: 'any', needs: ['metric:elevationLowest'], missing: METRIC_MISSING.elevationLowest, build: plain('metric:elevationLowest') },
  { id: 'any.highest-elevation', name: 'Highest elevation so far', sport: 'any', needs: ['metric:elevationHighest'], missing: METRIC_MISSING.elevationHighest, build: plain('metric:elevationHighest') },
  { id: 'any.stopwatch', name: 'Stopwatch', sport: 'any', needs: ['metric:stopwatch'], missing: METRIC_MISSING.stopwatch, build: plain('metric:stopwatch') },
  { id: 'any.clock', name: 'Clock', sport: 'any', needs: ['metric:clock'], missing: METRIC_MISSING.clock, build: plain('metric:clock') },
  // AV-1036 (TD-108). Counted down on a climb; offered wherever there is elevation and distance, drawn only on a climb.
  { id: 'any.climb-distance-left', name: 'Distance to the top', sport: 'any', needs: ['metric:climbDistanceLeft'], missing: METRIC_MISSING.climbDistanceLeft, build: plain('metric:climbDistanceLeft') },
  { id: 'any.climb-height-left', name: 'Height to the top', sport: 'any', needs: ['metric:climbHeightLeft'], missing: METRIC_MISSING.climbHeightLeft, build: plain('metric:climbHeightLeft') },
  { id: 'any.compass', name: 'Compass', sport: 'any', needs: ['metric:heading'], missing: METRIC_MISSING.heading, build: plain('compass') },
  { id: 'any.elevation-profile', name: 'Elevation profile', sport: 'any', needs: ['metric:elevation'], missing: ELEVATION_MISSING, build: profileWithClimbs },
  { id: 'any.progress', name: 'Progress bar', sport: 'any', needs: [], missing: '', build: plain('progress') },
  { id: 'any.route', name: 'Route inset', sport: 'any', needs: ['route'], missing: NO_ROUTE, build: plain('route') },
];

// ---------------------------------------------------------------------------
// Starting layouts

/** What the canvas's Start from can lay out: a built-in template, or a sport. */
export type StartLayoutId = OverlayPresetId | 'cycling' | 'running' | 'motorsport';

export const START_LAYOUTS: readonly { id: StartLayoutId; name: string }[] = [
  ...OVERLAY_PRESETS.map(({ id, name }) => ({ id, name })),
  { id: 'cycling', name: 'Cycling' },
  { id: 'running', name: 'Running' },
  { id: 'motorsport', name: 'Motorsport' },
];

/** Which entries make a sport's layout, in reading order; the first of a pair that the activity can supply is taken. */
const SPORT_LAYOUTS: Record<'cycling' | 'running', { figures: string[][]; profile: string }> = {
  cycling: {
    figures: [['cycling.speed'], ['cycling.power-3s'], ['cycling.cadence'], ['cycling.gradient', 'cycling.climb']],
    profile: 'cycling.elevation-profile',
  },
  running: {
    figures: [['running.pace'], ['running.heart-rate'], ['running.cadence'], ['running.distance-total']],
    profile: 'any.elevation-profile',
  },
};

/** The space around the layout, and between its figures, as shares of the frame's width. */
const MARGIN = 0.04;
const GAP = 0.01;

/**
 * AV-1016 (TD-084). A sport's starting layout, built from the registry's
 * entries and laid out for the frame's shape. Landscape (or square): the
 * figures in rows along the bottom-left, as many to a row as fit beside the
 * elevation profile, which takes the bottom-right. Portrait: the profile
 * across the bottom and the figures in rows above it, a lower third. Entries
 * the activity cannot supply are left out and the rest close up. Everything is
 * inside the frame and nothing overlaps.
 */
export function componentsFromSportLayout(
  sport: 'cycling' | 'running',
  timeline: OverlayTimeline,
  size: { width: number; height: number },
  units: UnitSystem = 'metric',
): OverlayComponent[] {
  const layout = SPORT_LAYOUTS[sport];
  const aspect = size.width / size.height;
  const landscape = aspect >= 1;
  const supplied = (id: string) => {
    const entry = predefinedEntry(id);
    return entry && predefinedAvailability(entry, timeline) ? entry : undefined;
  };
  // Built one by one against what is already built, so each gets its own id.
  const built: OverlayComponent[] = [];
  const make = (entry: PredefinedEntry) => {
    const [component] = entry.build(canvasTemplate(built), size, timeline, units);
    if (component) built.push(component);
    return component;
  };
  const figures: OverlayComponent[] = [];
  for (const choices of layout.figures) {
    const entry = choices.map(supplied).find(Boolean);
    const component = entry && make(entry);
    if (component) figures.push(component);
  }
  const profileEntry = supplied(layout.profile);
  const profile = profileEntry && make(profileEntry);

  // The profile's box: beside the figures in landscape, across the foot in portrait.
  if (profile) {
    const width = landscape ? profile.rect.width : 1 - 2 * MARGIN;
    const height = (width * aspect) / 4;
    profile.rect = normalizeRect({ x: 1 - MARGIN - width, y: 1 - Math.min(MARGIN * aspect, 0.1) - height, width, height });
  }

  // Rows of figures: as few as fit the room, filled evenly.
  const room = landscape ? 1 - 2 * MARGIN - (profile ? profile.rect.width + MARGIN : 0) : 1 - 2 * MARGIN;
  const widthOf = (items: OverlayComponent[]) =>
    items.reduce((total, item) => total + item.rect.width, 0) + GAP * Math.max(0, items.length - 1);
  const rowsAt = (perRow: number) => {
    const rows: OverlayComponent[][] = [];
    for (let i = 0; i < figures.length; i += perRow) rows.push(figures.slice(i, i + perRow));
    return rows;
  };
  let rows: OverlayComponent[][] = [];
  for (let perRow = figures.length; perRow >= 1; perRow -= 1) {
    rows = rowsAt(perRow);
    if (rows.every((row) => widthOf(row) <= room + 1e-9)) {
      // The fewest rows that fit; then the most even split into that many.
      const even = rowsAt(Math.ceil(figures.length / rows.length));
      if (even.every((row) => widthOf(row) <= room + 1e-9)) rows = even;
      break;
    }
  }
  const rowHeight = figures.reduce((tallest, item) => Math.max(tallest, item.rect.height), 0);
  // The margin and gap are the same in pixels on every side, but never more than a tenth of the frame's height, so a very wide frame still has a bottom.
  const marginY = Math.min(MARGIN * aspect, 0.1);
  const gapY = Math.min(GAP * aspect, 0.02);
  const blockHeight = rows.length * rowHeight + Math.max(0, rows.length - 1) * gapY;
  const floor = profile && !landscape ? profile.rect.y - gapY : 1 - marginY;
  const top = floor - blockHeight;
  rows.forEach((row, r) => {
    let x = MARGIN;
    for (const item of row) {
      item.rect = normalizeRect({ ...item.rect, x, y: top + r * (rowHeight + gapY), height: rowHeight });
      x += item.rect.width + GAP;
    }
  });
  return built;
}

/**
 * AV-1304 (TD-112). The motorsport starting layout, from the registry's entries, each in a place of its own: an entry the
 * activity cannot supply leaves its place empty and the rest stay put, so a layout is the same picture with
 * pieces missing, never one that rearranges. Everything is inside the frame and nothing overlaps (a test lays it out for
 * both shapes with every subset of what the activity can supply).
 *
 * Landscape (or square): the track map top-right, the lap timer over the delta bar top-left, the tachometer and the gear
 * bottom-left, the G plot and the two pedal bars bottom-right. Portrait: the lap timer and the delta bar side by
 * side across the top, the track map under them, and the tachometer, the gear, the G plot and the pedal bars in a
 * row in the lower third. A strip wider than 5:2 is one row. The steering wheel and the sector times are left to the Add list.
 */
export function componentsFromMotorsportLayout(
  timeline: OverlayTimeline,
  size: { width: number; height: number },
  units: UnitSystem = 'metric',
): OverlayComponent[] {
  const aspect = size.width / size.height;
  const landscape = aspect >= 1;
  const built: OverlayComponent[] = [];
  const make = (id: string): OverlayComponent | undefined => {
    const entry = predefinedEntry(id);
    if (!entry || !predefinedAvailability(entry, timeline)) return undefined;
    const [component] = entry.build(canvasTemplate(built), size, timeline, units);
    if (component) built.push(component);
    return component;
  };
  const map = make('motorsport.track-map');
  const timer = make('motorsport.lap-timer');
  const delta = make('motorsport.delta');
  const tach = make('motorsport.tachometer');
  const gear = make('motorsport.gear');
  const gForce = make('motorsport.g-force');
  const throttle = make('motorsport.throttle');
  const brake = make('motorsport.brake');

  // Margins and gaps are the same in pixels on every side (shares of the width, and of the height by the aspect).
  const mx = landscape ? 0.05 / aspect : 0.04;
  const my = mx * aspect;
  const gx = 0.012;
  const gy = gx * aspect;
  const place = (component: OverlayComponent | undefined, rect: Partial<OverlayRect> & { x: number; y: number }) => {
    if (component) component.rect = normalizeRect({ ...component.rect, ...rect });
  };
  /** A square of `side` frame heights (landscape) or widths (portrait): width and height shares. */
  const square = (side: number) => (landscape ? { width: side / aspect, height: side } : { width: side, height: side * aspect });

  if (aspect > 2.5) {
    // A strip (the canvas allows 25.6:1): one row, left to right, the pieces as wide as they were built, the height of the frame.
    const top = Math.min(my, 0.1);
    const row = [timer, delta, tach, gear, gForce, throttle, brake, map].filter((item): item is OverlayComponent => item !== undefined);
    // Narrowed together where they would not fit the width.
    const fit = Math.min(1, (1 - 2 * mx - gx * Math.max(0, row.length - 1)) / Math.max(1e-9, row.reduce((sum, item) => sum + item.rect.width, 0)));
    let x = mx;
    for (const item of row) {
      item.rect = normalizeRect({ ...item.rect, x, y: top, width: item.rect.width * fit, height: 1 - 2 * top });
      x += item.rect.width + gx;
    }
  } else if (landscape) {
    const bottom = (component: OverlayComponent | undefined, height = component?.rect.height ?? 0) => 1 - my - height;
    const mapSide = square(0.34);
    place(map, { ...mapSide, x: 1 - mx - mapSide.width, y: my });
    place(timer, { x: mx, y: my, width: 0.2 });
    place(delta, { x: mx, y: my + (timer?.rect.height ?? 0) + (timer ? gy : 0), width: 0.2 });
    // Squarer than 16:10 the round pieces shrink with the width, so the tachometer, the gear and the G plot still sit side by side.
    const shrink = Math.min(1, aspect / 1.6);
    const tachSide = square(0.36 * shrink);
    place(tach, { ...tachSide, x: mx, y: bottom(tach, tachSide.height) });
    place(gear, { x: mx + tachSide.width + gx, y: bottom(gear) });
    const barHeight = 0.3;
    const barWidth = brake?.rect.width ?? throttle?.rect.width ?? 0;
    place(brake, { x: 1 - mx - barWidth, y: bottom(brake, barHeight), height: barHeight });
    place(throttle, { x: 1 - mx - 2 * barWidth - gx, y: bottom(throttle, barHeight), height: barHeight });
    const gSide = square(0.3 * shrink);
    place(gForce, { ...gSide, x: 1 - mx - 2 * barWidth - 2 * gx - gSide.width, y: bottom(gForce, gSide.height) });
  } else {
    const half = (1 - 2 * mx - gx) / 2;
    place(timer, { x: mx, y: my, width: half });
    place(delta, { x: mx + half + gx, y: my, width: half });
    const rowHeight = Math.max(timer?.rect.height ?? 0, delta?.rect.height ?? 0);
    // No taller than 45 % of the frame, so a squarer portrait frame (4:5) leaves room for the lower third.
    const mapWidth = Math.min(0.8, 0.45 / aspect);
    place(map, { x: (1 - mapWidth) / 2, y: my + rowHeight + gy, width: mapWidth, height: mapWidth * aspect });
    // The lower third: one row, bottom aligned, left to right.
    const bottom = (component: OverlayComponent | undefined, height = component?.rect.height ?? 0) => 1 - my - height;
    const tachSide = square(0.3);
    place(tach, { ...tachSide, x: mx, y: bottom(tach, tachSide.height) });
    place(gear, { x: mx + tachSide.width + gx, y: bottom(gear) });
    const gSide = square(0.22);
    const barHeight = square(0.2).height;
    const barWidth = brake?.rect.width ?? throttle?.rect.width ?? 0;
    place(brake, { x: 1 - mx - barWidth, y: bottom(brake, barHeight), height: barHeight });
    place(throttle, { x: 1 - mx - 2 * barWidth - gx, y: bottom(throttle, barHeight), height: barHeight });
    place(gForce, { ...gSide, x: 1 - mx - 2 * barWidth - 2 * gx - gSide.width, y: bottom(gForce, gSide.height) });
  }
  return built;
}
