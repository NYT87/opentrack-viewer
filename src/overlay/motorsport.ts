import type {
  OverlayBarSetting,
  OverlayGForceSetting,
  OverlayLapDeltaSetting,
  OverlayLapTimerSetting,
  OverlaySectorTimesSetting,
  OverlayShiftLight,
  OverlaySteeringSetting,
} from './template';

/**
 * AV-1304 (TD-112). The motorsport components: the pure part. Their defaults and limits, and the
 * geometry the renderer, the editor, the layout parser and the contract all share, so none of them
 * can disagree about where a wheel points, where the G point sits or how far the delta bar runs.
 * Nothing here draws.
 */

/** The wheel turns by the steering angle up to a lock: a reading beyond it is drawn at it. */
export const STEERING_LOCK_DEGREES = 540;

export const DEFAULT_STEERING: OverlaySteeringSetting = { wheelColor: '#ffffff', angle: true };

/** The angle a wheel is drawn at, in degrees clockwise (positive is right), held at the lock. */
export function wheelAngle(degrees: number): number {
  return Number.isFinite(degrees) ? Math.min(STEERING_LOCK_DEGREES, Math.max(-STEERING_LOCK_DEGREES, degrees)) : 0;
}

/** The G plot's rings are every half a g to its range, which is 1 to 5 g; the trail is 0 to 10 seconds. */
export const G_FORCE_LIMITS = { range: { min: 1, max: 5 }, trailSeconds: { min: 0, max: 10 } } as const;
export const G_RING_STEP = 0.5;
/** The seconds between two points of the trail: 40 of them at most. */
export const G_TRAIL_STEP_SECONDS = 0.25;

export const DEFAULT_G_FORCE: OverlayGForceSetting = {
  range: 2,
  trailSeconds: 3,
  ringColor: '#6b7280',
  pointColor: '#ff6a00',
};

/**
 * Where a pair of G readings is on the plot, as shares of its radius with x to the right and y up: the lateral G
 * (positive is right) across, the longitudinal (positive is forwards, braking is negative) up. A reading beyond the
 * range is held on the outer ring at the same bearing, never off the plot.
 */
export function gPlotPoint(lateral: number, longitudinal: number, range: number): { x: number; y: number } {
  const x = lateral / range;
  const y = longitudinal / range;
  const length = Math.hypot(x, y);
  return !(length > 1) ? { x, y } : { x: x / length, y: y / length };
}

/** The radii of the plot's rings as shares of its radius: every half g up to the range. */
export function gRings(range: number): number[] {
  const rings: number[] = [];
  for (let g = G_RING_STEP; g <= range + 1e-9; g += G_RING_STEP) rings.push(Math.min(1, g / range));
  // The outer ring is the range itself, even where it is not a whole number of half gs.
  if (rings.at(-1) !== 1) rings.push(1);
  return rings;
}

export const DEFAULT_LAP_TIMER: OverlayLapTimerSetting = { showLast: true, showBest: true };

/** The splits' own greens and reds. */
export const DEFAULT_SECTOR_TIMES: OverlaySectorTimesSetting = { fasterColor: '#4ade80', slowerColor: '#f87171' };

export const LAP_DELTA_LIMITS = { range: { min: 0.5, max: 10 } } as const;

export const DEFAULT_LAP_DELTA: OverlayLapDeltaSetting = {
  range: 2,
  showPredicted: false,
  aheadColor: '#4ade80',
  behindColor: '#f87171',
};

/**
 * How far the delta bar runs from its centre, -1 to 1: a figure behind the best lap (positive) runs to the right and
 * one ahead (negative) to the left, so the sign written beside it is the way the bar goes. Pinned at the range.
 */
export function deltaFraction(gapSeconds: number, range: number): number {
  return Number.isFinite(gapSeconds) && range > 0 ? Math.min(1, Math.max(-1, gapSeconds / range)) : 0;
}

/** How a finished sector compares with the best before it, by the hundredth of a second the figures are written to. */
export type SectorVerdict = 'faster' | 'slower' | 'same';
export function sectorVerdict(seconds: number, bestSeconds: number | undefined): SectorVerdict | undefined {
  if (bestSeconds === undefined) return undefined;
  const gap = Math.round((seconds - bestSeconds) * 100);
  return gap < 0 ? 'faster' : gap > 0 ? 'slower' : 'same';
}

/** A bar gauge's orientation and whether it writes its value; absent in a layout is a horizontal bar with the value, as it always was. */
export const DEFAULT_BAR: OverlayBarSetting = { orientation: 'horizontal', showValue: true };

/** The lamp of a shift light is lit from this value on, in the dial's stored unit. */
export const isShiftLit = (value: number, light: OverlayShiftLight): boolean => value >= light.at;

export const DEFAULT_SHIFT_COLOR = '#ef4444';
/** The red zone's colour. */
export const RED_ZONE_COLOR = '#dc2626';
