import { describe, expect, it } from 'vitest';
import { deltaFraction, gPlotPoint, gRings, isShiftLit, sectorVerdict, wheelAngle } from './motorsport';
import {
  parseBarSetting,
  parseGForceSetting,
  parseLapDeltaSetting,
  parseLapTimerSetting,
  parseOverlayTemplate,
  parseSectorTimesSetting,
  parseSteeringSetting,
  serializeOverlayTemplate,
} from './template';
import { canvasTemplate, newCanvasComponent } from './customCanvas';
import { buildOverlayTimeline } from './timeline';
import { formatLapDelta } from '../domain/units';
import { MOTORSPORT_LINES, motorsportRun } from '../test/helpers/lapRoute';

describe('the motorsport geometry (AV-1304)', () => {
  it('holds the wheel at its lock, either way, and straight for a reading that is not a number', () => {
    expect(wheelAngle(90)).toBe(90);
    expect(wheelAngle(900)).toBe(540);
    expect(wheelAngle(-900)).toBe(-540);
    expect(wheelAngle(Number.NaN)).toBe(0);
  });

  it('puts a G pair on the plot, braking down, and holds one beyond the range on the outer ring at its bearing', () => {
    expect(gPlotPoint(1, 0, 2)).toEqual({ x: 0.5, y: 0 });
    expect(gPlotPoint(0, -1, 2)).toEqual({ x: 0, y: -0.5 });
    const held = gPlotPoint(6, 8, 5);
    expect(Math.hypot(held.x, held.y)).toBeCloseTo(1, 9);
    expect(held.y / held.x).toBeCloseTo(8 / 6, 9);
    expect(gPlotPoint(0, 0, 2)).toEqual({ x: 0, y: 0 });
  });

  it('rings every half g up to the range, the last on the edge', () => {
    expect(gRings(2)).toEqual([0.25, 0.5, 0.75, 1]);
    expect(gRings(1)).toEqual([0.5, 1]);
    expect(gRings(1.25)).toEqual([0.4, 0.8, 1]);
  });

  it('runs the delta bar to the right when behind, to the left when ahead, and pins it at the range', () => {
    expect(deltaFraction(1, 2)).toBe(0.5);
    expect(deltaFraction(-1, 2)).toBe(-0.5);
    expect(deltaFraction(10, 2)).toBe(1);
    expect(deltaFraction(-10, 2)).toBe(-1);
    expect(deltaFraction(Number.NaN, 2)).toBe(0);
  });

  it('writes the gap with its sign, to the hundredth', () => {
    expect(formatLapDelta(0.424)).toBe('+0.42');
    expect(formatLapDelta(-0.424)).toBe('−0.42');
    expect(formatLapDelta(0.001)).toBe('0.00');
    expect(formatLapDelta(undefined)).not.toMatch(/\d/);
  });

  it('judges a sector against the best before it by the hundredth the figures are written to', () => {
    expect(sectorVerdict(10.0, undefined)).toBeUndefined();
    expect(sectorVerdict(9.98, 10)).toBe('faster');
    expect(sectorVerdict(10.02, 10)).toBe('slower');
    expect(sectorVerdict(10.004, 10)).toBe('same');
  });

  it('lights the shift light from its value on', () => {
    expect(isShiftLit(7999, { at: 8000, color: '#ef4444' })).toBe(false);
    expect(isShiftLit(8000, { at: 8000, color: '#ef4444' })).toBe(true);
  });
});

describe('the motorsport settings in a layout file (AV-1304)', () => {
  it('keeps each setting to its limits and its colours to #rrggbb', () => {
    expect(parseGForceSetting({ range: 99, trailSeconds: -4, ringColor: 'red', pointColor: '#AABBCC' })).toMatchObject({ range: 5, trailSeconds: 0, pointColor: expect.stringMatching(/^#[0-9a-f]{6}$/) });
    expect(parseGForceSetting({ range: 0 }).range).toBe(1);
    expect(parseLapDeltaSetting({ range: 100 }).range).toBe(10);
    expect(parseLapDeltaSetting({ range: 0.1 }).range).toBe(0.5);
    expect(parseLapDeltaSetting('junk')).toMatchObject({ range: 2, showPredicted: false });
    expect(parseLapTimerSetting({ showLast: false })).toEqual({ showLast: false, showBest: true });
    expect(parseSteeringSetting({ angle: false }).angle).toBe(false);
    expect(parseSectorTimesSetting(null).fasterColor).toMatch(/^#/);
  });

  it('reads a bar that is plain as no setting, so a layout from before is unchanged', () => {
    expect(parseBarSetting(undefined)).toBeUndefined();
    expect(parseBarSetting({ orientation: 'horizontal', showValue: true })).toBeUndefined();
    expect(parseBarSetting({ orientation: 'vertical' })).toEqual({ orientation: 'vertical', showValue: true });
    expect(parseBarSetting({ showValue: false })).toEqual({ orientation: 'horizontal', showValue: false });
  });

  it('saves and reads back each new component with its settings, whole', () => {
    const timeline = buildOverlayTimeline(motorsportRun(), { laps: { kind: 'lines', lines: MOTORSPORT_LINES } });
    const size = { width: 1920, height: 1080 };
    const components = (['steering', 'gForce', 'lapTimer', 'sectorTimes', 'lapDelta'] as const).map((key) => newCanvasComponent(canvasTemplate([]), key, size, timeline)!);
    const template = canvasTemplate(components);
    expect(template.components.map((component) => component.type)).toEqual(['steering', 'gForce', 'lapTimer', 'sectorTimes', 'lapDelta']);
    expect(parseOverlayTemplate(serializeOverlayTemplate(template))).toEqual({ ok: true, template, warnings: [] });
  });
});
