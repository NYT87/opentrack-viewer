import { describe, expect, it } from 'vitest';
import { createOverlayRenderer, type OverlayContext2D } from './drawOverlay';
import { canvasTemplate } from '../customCanvas';
import { componentsFromMotorsportLayout } from '../predefined';
import { DEFAULT_DIAL } from '../dial';
import { DEFAULT_OVERLAY_STYLE, type OverlayComponent } from '../template';
import { buildOverlayTimeline } from '../timeline';
import { MOTORSPORT_LINES, motorsportRun } from '../../test/helpers/lapRoute';

/**
 * AV-1304 (TD-112). The motorsport components drawn by the one renderer, at fixed moments of a three-lap run: the
 * display list (every canvas call), as the other goldens, and a few lines said in words that the list must hold.
 */
const run = motorsportRun();
const span = (run.points.at(-1)!.time!.getTime() - run.points[0]!.time!.getTime()) / 1000;
const timeline = buildOverlayTimeline(run, { video: { durationSeconds: span }, laps: { kind: 'lines', lines: MOTORSPORT_LINES } });

const round = (value: unknown): string => (typeof value === 'number' ? String(Math.round(value * 100) / 100) : JSON.stringify(value));

function displayList(draw: (ctx: OverlayContext2D) => void): string {
  const lines: string[] = [];
  const state: Record<string, unknown> = {
    font: '10px sans-serif',
    fillStyle: '#000000',
    strokeStyle: '#000000',
    globalAlpha: 1,
    lineWidth: 1,
    textAlign: 'start',
    textBaseline: 'alphabetic',
    measureText: (text: string) => ({ width: text.length * Number(/([\d.]+)px/.exec(String(state.font))?.[1] ?? 10) * 0.55 }),
  };
  const stateful = new Set(['fillText', 'fillRect', 'fill', 'stroke', 'arc']);
  const ctx = new Proxy(state, {
    get(target, key: string) {
      if (key in target) return target[key];
      return (...args: unknown[]) => {
        const call = `${key}(${args.map(round).join(', ')})`;
        if (!stateful.has(key)) return void lines.push(call);
        const style = key === 'stroke' ? `stroke=${round(target.strokeStyle)} width=${round(target.lineWidth)}` : `fill=${round(target.fillStyle)}`;
        const font = key === 'fillText' ? ` font=${round(target.font)}` : '';
        lines.push(`${call} ${style}${font} alpha=${round(target.globalAlpha)}`);
      };
    },
    set(target, key: string, value) {
      target[key] = value;
      return true;
    },
  }) as unknown as OverlayContext2D;
  draw(ctx);
  return `${lines.join('\n')}\n`;
}

const frame = (components: OverlayComponent[], seconds: number, size: [number, number] = [1280, 720]) => {
  const [width, height] = size;
  const template = { ...canvasTemplate(components), style: DEFAULT_OVERLAY_STYLE };
  const renderer = createOverlayRenderer({ template, timeline, activity: run, units: 'metric', width, height, readerTimeZone: 'UTC' });
  return displayList((ctx) => renderer.drawFrame(ctx, seconds));
};
const layout = (size: [number, number]) => componentsFromMotorsportLayout(timeline, { width: size[0], height: size[1] });
const base = (id: string, type: OverlayComponent['type'], extra: Partial<OverlayComponent> = {}): OverlayComponent => ({
  id,
  type,
  visible: true,
  rect: { x: 0.05, y: 0.05, width: 0.4, height: 0.3 },
  unitMode: 'auto',
  style: {},
  ...extra,
});
const inLap2 = span * 0.55;

describe('the motorsport layout, drawn (AV-1304)', () => {
  it('draws the landscape layout in the second lap', async () => {
    const list = frame(layout([1280, 720]), inLap2);
    expect(list).toContain('fillText("LAP 2"');
    await expect(list).toMatchFileSnapshot('./__golden__/motorsport-landscape-lap2.txt');
  });

  it('draws no empty line for the G plot, which has a label and no value', () => {
    expect(frame(layout([1280, 720]), inLap2)).not.toContain('fillText("",');
  });

  it('draws the portrait layout in the second lap', async () => {
    await expect(frame(layout([720, 1280]), inLap2, [720, 1280])).toMatchFileSnapshot('./__golden__/motorsport-portrait-lap2.txt');
  });

  it('draws an out lap as the words and no delta bar', () => {
    const list = frame(layout([1280, 720]), span * 0.02);
    expect(list).toMatch(/fillText\("Out lap"/);
    expect(list).not.toMatch(/fillText\("[+−]\d/);
  });

  it('draws nothing of a lap component on a run with no laps', () => {
    const bare = buildOverlayTimeline(run, { video: { durationSeconds: span } });
    const template = canvasTemplate([base('timer', 'lapTimer'), base('delta', 'lapDelta')]);
    const renderer = createOverlayRenderer({ template, timeline: bare, activity: run, units: 'metric', width: 1280, height: 720 });
    expect(displayList((ctx) => renderer.drawFrame(ctx, inLap2))).toBe('clearRect(0, 0, 1280, 720)\n');
  });
});

describe('the steering wheel, the G plot and the delta bar, drawn (AV-1304)', () => {
  it('turns the wheel with the angle and writes it with its side', () => {
    const list = frame([base('wheel', 'steering', { source: { kind: 'metric', metric: 'steering' } })], span * 0.3);
    expect(list).toMatch(/fillText\("\d+° [LR]"/);
    expect(list).toContain('arc(');
  });

  it('draws the G plot: rings, a trail and the point', () => {
    const list = frame([base('plot', 'gForce', { gForce: { range: 2, trailSeconds: 3, ringColor: '#6b7280', pointColor: '#ff6a00' } })], span * 0.3);
    expect(list.match(/stroke\(\) stroke="#6b7280"/g)!.length).toBeGreaterThanOrEqual(4);
    expect(list).toContain('fill="#ff6a00"');
  });

  it('draws the delta bar to the left when ahead of the best lap and writes the gap with its sign', () => {
    const list = frame([base('delta', 'lapDelta', { lapDelta: { range: 2, showPredicted: false, aheadColor: '#00ff00', behindColor: '#ff0000' } })], span * 0.65);
    expect(list).toMatch(/fillText\("−\d\.\d\d"/);
    expect(list).toContain('fill="#00ff00"');
    expect(list).not.toContain('fill="#ff0000"');
  });
});

describe('the sector times and the shift light, drawn (AV-1304)', () => {
  it('writes a finished sector against the best before it, in the faster colour and with a word', () => {
    // Lap 2 is quicker than lap 1; its sector line is half way round, so at three quarters of the lap the first sector is in.
    const list = frame([base('sectors', 'sectorTimes', { sectorTimes: { fasterColor: '#00ff00', slowerColor: '#ff0000' } })], span * 0.58);
    expect(list).toContain('fillText("S1"');
    expect(list).toMatch(/fillText\("\d:\d\d\.\d+", [^\n]*fill="#00ff00"/);
    expect(list).not.toContain('"#ff0000"');
    // At the start of the first lap there is no sector to write.
    expect(frame([base('sectors', 'sectorTimes')], span * 0.1)).not.toContain('fillText("S1"');
  });

  it('lights the shift lamp from its figure on and leaves it dark below', () => {
    const dial = (at: number) => base('tach', 'dial', { source: { kind: 'metric', metric: 'engineRpm' }, range: { min: 0, max: 8000 }, dial: { ...DEFAULT_DIAL, shiftLight: { at, color: '#ef4444' } } });
    const lamp = (list: string) => /arc\([^\n]*\n(?:[^\n]*\n)?fill\(\) fill="#ef4444" alpha=([\d.]+)/.exec(list)?.[1];
    expect(lamp(frame([dial(1)], span * 0.3))).toBe('1');
    expect(lamp(frame([dial(99_999)], span * 0.3))).toBe('0.2');
  });
});
