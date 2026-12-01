import { describe, expect, it } from 'vitest';
import { buildOverlayTimeline, canSmooth, dataSourceId } from './timeline';
import { canvasElementChoices, newCanvasComponent } from './customCanvas';
import { formatMetricWith, resolveOverlayComponent, DEFAULT_OVERLAY_STYLE, OVERLAY_TEMPLATE_VERSION, type OverlayTemplate } from './template';
import { METRIC_MISSING } from './missingData';
import { figuresOf, EDITOR_FIGURES } from './editorData/frames';
import { extractRoute } from './routeImage';
import { makeActivity } from '../test/helpers/activity';

const T0 = Date.UTC(2024, 0, 1, 10);
const at = (s: number) => new Date(T0 + s * 1000);
const METRICS = ['engineRpm', 'gear', 'throttle', 'brakePressure', 'brakeSwitch', 'steering', 'lateralG', 'longitudinalG'] as const;

const recorded = () =>
  makeActivity([
    { time: at(0), lat: 40, lon: -3, engineRpm: 3000, gear: 2, throttlePercent: 20, brakeBar: 0, brakeOn: false, steeringDegrees: -10, lateralG: -0.5, longitudinalG: 0.4 },
    { time: at(2), lat: 40.001, lon: -3, engineRpm: 5000, gear: 3, throttlePercent: 100, brakeBar: 40, brakeOn: true, steeringDegrees: 10, lateralG: 0.5, longitudinalG: -1.2 },
  ]);

const circle = () => {
  const activity = makeActivity(
    Array.from({ length: 30 }, (_, i) => {
      const angle = (20 / 80) * i;
      const north = 80 * Math.cos(angle) - 80;
      const east = 80 * Math.sin(angle);
      return { time: at(i), lat: 40 + north / 111_195, lon: -3 + east / (111_195 * Math.cos((40 * Math.PI) / 180)) };
    }),
  );
  activity.metadata.sport = 'motorsport';
  return activity;
};

describe('the motorsport overlay metrics (AV-1301)', () => {
  it('has availability for each channel, and none where the activity has none', () => {
    const present = buildOverlayTimeline(recorded());
    for (const metric of METRICS) expect(present.available.has(`metric:${metric}`), metric).toBe(true);
    const absent = buildOverlayTimeline(makeActivity([{ time: at(0) }, { time: at(1) }]));
    for (const metric of METRICS) expect(absent.available.has(`metric:${metric}`), metric).toBe(false);
  });

  it('samples a gear and the switch as held, never blended, and the rest as a line', () => {
    const sample = buildOverlayTimeline(recorded()).sampleAt(1)!;
    expect(sample.values['metric:gear']).toBe(2);
    expect(sample.values['metric:brakeSwitch']).toBe(0);
    expect(sample.values['metric:throttle']).toBeCloseTo(60);
    expect(sample.values['metric:steering']).toBeCloseTo(0);
  });

  it('holds a gear logged on every other row through the rows between', () => {
    const sparse = makeActivity([
      { time: at(0), lat: 40, lon: -3, gear: 2 },
      { time: at(1), lat: 40.0001, lon: -3 },
      { time: at(2), lat: 40.0002, lon: -3, gear: 3 },
    ]);
    const timeline = buildOverlayTimeline(sparse);
    for (const t of [0.5, 1, 1.5]) expect(timeline.sampleAt(t)!.values['metric:gear'], String(t)).toBe(2);
    expect(timeline.sampleAt(2)!.values['metric:gear']).toBe(3);
  });

  it('reads recorded G before derived, and derives it for motorsport only', () => {
    const timeline = buildOverlayTimeline(recorded());
    expect(timeline.sampleAt(0)!.values['metric:lateralG']).toBe(-0.5);
    expect(timeline.derivedMetrics?.has('metric:lateralG')).toBe(false);

    const derived = buildOverlayTimeline(circle());
    expect(derived.available.has('metric:lateralG')).toBe(true);
    expect(derived.derivedMetrics?.has('metric:lateralG')).toBe(true);
    expect(derived.sampleAt(15)!.values['metric:lateralG']).toBeCloseTo(0.5, 1);

    const ride = circle();
    ride.metadata.sport = 'cycling';
    expect(buildOverlayTimeline(ride).available.has('metric:lateralG')).toBe(false);
  });

  it('does not offer smoothing for RPM, gear, brake pressure or the switch, and does for G, steering and throttle', () => {
    for (const metric of ['engineRpm', 'gear', 'brakePressure', 'brakeSwitch'] as const) {
      expect(canSmooth({ kind: 'metric', metric }), metric).toBe(false);
    }
    for (const metric of ['lateralG', 'longitudinalG', 'steering', 'throttle'] as const) {
      expect(canSmooth({ kind: 'metric', metric }), metric).toBe(true);
    }
  });

  it('writes each figure as a driver reads it, in both unit systems', () => {
    const write = (metric: (typeof METRICS)[number], value: number, units: 'metric' | 'imperial' = 'metric') => formatMetricWith(metric, value, units, 1);
    expect(write('engineRpm', 7250.4)).toBe('7250 rpm');
    expect(write('gear', -1)).toBe('R');
    expect(write('gear', 0)).toBe('N');
    expect(write('gear', 4)).toBe('4');
    expect(write('throttle', 55.5)).toBe('56%');
    expect(write('brakePressure', 10)).toBe('10.0 bar');
    expect(write('brakePressure', 10, 'imperial')).toBe('145.0 psi');
    expect(write('brakeSwitch', 1)).toBe('On');
    expect(write('brakeSwitch', 0)).toBe('Off');
    expect(write('steering', 30)).toBe('30° R');
    expect(write('steering', -30, 'imperial')).toBe('30° L');
    expect(write('lateralG', 0.52)).toBe('+0.5 g');
    expect(write('longitudinalG', -1.04)).toBe('-1.0 g');
  });

  it('offers a plain figure for each in the Motorsport group, disabled with the reason when absent', () => {
    const activity = recorded();
    const choices = canvasElementChoices(buildOverlayTimeline(activity), { activity, route: extractRoute(activity), units: 'metric' });
    for (const metric of METRICS) expect(choices.find((choice) => choice.key === `metric:${metric}`), metric).toMatchObject({ group: 'Motorsport', available: true });

    const bare = makeActivity([{ time: at(0) }, { time: at(1) }]);
    const none = canvasElementChoices(buildOverlayTimeline(bare), { activity: bare, route: extractRoute(bare), units: 'metric' });
    for (const metric of METRICS) expect(none.find((choice) => choice.key === `metric:${metric}`), metric).toMatchObject({ available: false, reason: METRIC_MISSING[metric] });
  });

  it('says derived on the Add list, the figure label and the editor data, never for recorded G', () => {
    const activity = circle();
    const timeline = buildOverlayTimeline(activity);
    const choices = canvasElementChoices(timeline, { activity, route: extractRoute(activity), units: 'metric' });
    expect(choices.find((choice) => choice.key === 'metric:lateralG')?.label).toBe('Lateral G (derived)');

    const template: OverlayTemplate = {
      version: OVERLAY_TEMPLATE_VERSION,
      name: 'T',
      style: DEFAULT_OVERLAY_STYLE,
      components: [newCanvasComponent({ version: OVERLAY_TEMPLATE_VERSION, name: 'T', style: DEFAULT_OVERLAY_STYLE, components: [] }, 'metric:lateralG', { width: 1920, height: 1080 }, timeline)],
    };
    const ready = resolveOverlayComponent(template, template.components[0]!, timeline.sampleAt(15)!, timeline, 'metric');
    expect(ready).toMatchObject({ status: 'ready', label: 'Lateral G (derived)', text: expect.stringMatching(/^\+0\.\d g$/) });

    expect(figuresOf(timeline).find((figure) => figure.key === 'lateralG')?.label).toBe('Lateral G (derived)');
    const plain = figuresOf(buildOverlayTimeline(recorded()));
    expect(plain.find((figure) => figure.key === 'lateralG')?.label).toBe('Lateral G');
    expect(dataSourceId({ kind: 'metric', metric: 'lateralG' })).toBe('metric:lateralG');
  });

  it('lists each channel among the editor data figures, in stored units', () => {
    const keys = EDITOR_FIGURES.map((figure) => figure.key);
    for (const metric of METRICS) expect(keys).toContain(metric);
    expect(EDITOR_FIGURES.find((figure) => figure.key === 'brakePressure')?.unit).toBe('bar');
  });
});
