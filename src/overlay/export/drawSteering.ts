import { FIGURE_MIN_TOP_EMS, figureLayout } from '../figureLayout';
import { DEFAULT_STEERING, wheelAngle } from '../motorsport';
import type { ResolvedOverlayComponent } from '../template';
import type { Box, OverlayContext2D } from './drawOverlay';
import { drawLabelValue } from './drawText';

/**
 * AV-1304 (TD-112). Draws a steering wheel in its box: a rim, a hub and three spokes (left, right and down,
 * like a driver's wheel), turned clockwise by the steering angle (positive is right), with a mark on the rim
 * at the top, and the angle written under it when the component asks. The label is over the wheel. The
 * turn is worked out in points, never a rotated context, so what is drawn can be read back and tested.
 * The caller has clipped to the box and painted its background.
 */

type Ready = Extract<ResolvedOverlayComponent, { status: 'ready' }>;

/** The rim's and the spokes' sizes as shares of the wheel's radius. */
export const WHEEL_GEOMETRY = { rim: 0.14, hub: 0.2, spoke: 0.11, mark: 0.26 } as const;

export function drawSteering(ctx: OverlayContext2D, box: Box, ready: Ready, em: number, frameWidth: number): void {
  const setting = ready.component.steering ?? DEFAULT_STEERING;
  if (ready.value === undefined) return;
  const degrees = wheelAngle(ready.value);
  const layout = figureLayout({ em, frameWidth, label: ready.label, value: ready.text ?? '', figure: ready.component.figure, fontFamily: ready.style.fontFamily, track: false });
  const showLabel = layout.showLabel && Boolean(ready.label);
  const top = box.y + FIGURE_MIN_TOP_EMS * em;
  const bottom = box.y + box.h - FIGURE_MIN_TOP_EMS * em;
  const labelHeight = showLabel ? layout.labelAdvance : 0;
  const valueHeight = setting.angle ? layout.valueSize * 1.1 + 0.2 * em : 0;
  const cx = box.x + box.w / 2;
  const available = bottom - top - labelHeight - valueHeight;
  const R = Math.max(2, Math.min(box.w / 2 - 0.3 * em, available / 2));
  const cy = top + labelHeight + available / 2;

  if (showLabel) drawLabelValue(ctx, { ...ready, text: '' }, layout, em, { x: cx, top, align: 'center', maxWidth: Math.max(1, box.w - 2 * layout.padX) });

  // A point at `r` from the hub, `a` degrees clockwise from up.
  const at = (r: number, a: number): [number, number] => [cx + r * Math.sin((a * Math.PI) / 180), cy - r * Math.cos((a * Math.PI) / 180)];
  const rim = WHEEL_GEOMETRY.rim * R;
  const rimRadius = R - rim / 2;
  ctx.strokeStyle = setting.wheelColor;
  ctx.fillStyle = setting.wheelColor;
  ctx.lineCap = 'round';
  ctx.lineWidth = Math.max(1.5, rim);
  ctx.beginPath();
  ctx.arc(cx, cy, rimRadius, 0, Math.PI * 2);
  ctx.stroke();
  // The spokes: right, left and down from the hub to the rim.
  ctx.lineWidth = Math.max(1.5, WHEEL_GEOMETRY.spoke * R);
  ctx.beginPath();
  for (const spoke of [90, -90, 180]) {
    const [x1, y1] = at(WHEEL_GEOMETRY.hub * R, degrees + spoke);
    const [x2, y2] = at(rimRadius, degrees + spoke);
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
  }
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, Math.max(2, WHEEL_GEOMETRY.hub * R), 0, Math.PI * 2);
  ctx.fill();
  // The top of the wheel, marked in the accent colour: where the turn is read.
  ctx.strokeStyle = ready.style.accentColor;
  ctx.lineWidth = Math.max(2, rim * 1.2);
  ctx.lineCap = 'butt';
  ctx.beginPath();
  const [mx1, my1] = at(rimRadius - WHEEL_GEOMETRY.mark * R * 0.5, degrees);
  const [mx2, my2] = at(rimRadius + WHEEL_GEOMETRY.mark * R * 0.5, degrees);
  ctx.moveTo(mx1, my1);
  ctx.lineTo(mx2, my2);
  ctx.stroke();

  if (setting.angle) {
    drawLabelValue(ctx, { ...ready, label: '' }, { ...layout, showLabel: false }, em, { x: cx, top: bottom - layout.valueSize * 1.1, align: 'center', maxWidth: Math.max(1, box.w - 2 * layout.padX) });
  }
}
