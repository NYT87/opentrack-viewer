import { fontStack } from '../fonts';
import { FIGURE_MIN_TOP_EMS, figureLayout, haloShadow } from '../figureLayout';
import { gPlotPoint, gRings } from '../motorsport';
import { needsHalo, type ResolvedOverlayComponent } from '../template';
import type { Box, OverlayContext2D } from './drawOverlay';
import { drawLabelValue } from './drawText';

/**
 * AV-1304 (TD-112). Draws the G-force plot in its box: a friction circle with a ring every half a g out to its
 * range, a cross for the axes, the whole-g rings written in g along the right-hand axis, the point where the
 * car is now (lateral G across, positive to the right; longitudinal G up, positive forwards, so braking is
 * down) and a trail of where it was, fading with age. It says "derived" under the circle when either G is
 * derived from speed and heading rather than recorded (TD-109). A point beyond the range is held on the outer
 * ring. All of it is points, so what is drawn can be read back and tested. The caller has clipped to the box
 * and painted its background.
 */

type Ready = Extract<ResolvedOverlayComponent, { status: 'ready' }>;

export const DERIVED_WORD = 'derived';

export function drawGForce(ctx: OverlayContext2D, box: Box, ready: Ready, em: number, frameWidth: number): void {
  const resolved = ready.gForce;
  if (!resolved) return;
  const { setting, lateral, longitudinal, trail, derived } = resolved;
  const layout = figureLayout({ em, frameWidth, label: ready.label, value: '', figure: ready.component.figure, fontFamily: ready.style.fontFamily, track: false });
  const showLabel = layout.showLabel && Boolean(ready.label);
  const noteSize = Math.max(0.4 * em, layout.labelSize * 0.9);
  const top = box.y + FIGURE_MIN_TOP_EMS * em;
  const bottom = box.y + box.h - FIGURE_MIN_TOP_EMS * em;
  const labelHeight = showLabel ? layout.labelAdvance : 0;
  const noteHeight = derived ? noteSize * 1.3 : 0;
  const available = bottom - top - labelHeight - noteHeight;
  const cx = box.x + box.w / 2;
  const R = Math.max(3, Math.min(box.w / 2 - 0.3 * em, available / 2));
  const cy = top + labelHeight + available / 2;
  const shadow = needsHalo(ready.style) ? haloShadow(ready.component.figure) : undefined;
  const point = (g: { lateral: number; longitudinal: number }): [number, number] => {
    const p = gPlotPoint(g.lateral, g.longitudinal, setting.range);
    return [cx + p.x * R, cy - p.y * R];
  };

  if (showLabel) drawLabelValue(ctx, { ...ready, text: '' }, layout, em, { x: cx, top, align: 'center', maxWidth: Math.max(1, box.w - 2 * layout.padX) });

  // The rings, every half a g (the outer one is the range), and the axes across them.
  ctx.strokeStyle = setting.ringColor;
  ctx.lineWidth = Math.max(1, 0.012 * R);
  const rings = gRings(setting.range);
  for (const ring of rings) {
    ctx.globalAlpha = Number.isInteger(Math.round(ring * setting.range * 1e6) / 1e6) ? 0.9 : 0.45;
    ctx.beginPath();
    ctx.arc(cx, cy, ring * R, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.globalAlpha = 0.6;
  ctx.beginPath();
  ctx.moveTo(cx - R, cy);
  ctx.lineTo(cx + R, cy);
  ctx.moveTo(cx, cy - R);
  ctx.lineTo(cx, cy + R);
  ctx.stroke();
  ctx.globalAlpha = 1;

  // The whole-g rings written along the right-hand axis, just above it; only the outer one where they would touch.
  const wholes = rings.filter((ring) => Number.isInteger(Math.round(ring * setting.range * 1e6) / 1e6));
  const labelled = R / setting.range >= 2.4 * noteSize ? wholes : wholes.slice(-1);
  if (noteSize >= 4) {
    ctx.font = `${noteSize}px ${fontStack(ready.style.fontFamily)}`;
    ctx.fillStyle = ready.style.textColor;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    if (shadow) {
      ctx.shadowColor = shadow;
      ctx.shadowBlur = 0.2 * em;
    }
    ctx.globalAlpha = 0.8;
    for (const ring of labelled) ctx.fillText(`${Number((ring * setting.range).toFixed(1))} g`, cx + ring * R - 0.1 * noteSize, cy - 0.1 * noteSize);
    ctx.globalAlpha = 1;
    if (derived) {
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(DERIVED_WORD, cx, bottom - noteSize * 1.1);
    }
    if (shadow) {
      ctx.shadowColor = 'transparent';
      ctx.shadowBlur = 0;
    }
  }

  // The trail, oldest first, each leg fading in with its age; then the point itself.
  const path = [...trail, { lateral, longitudinal }];
  ctx.strokeStyle = setting.pointColor;
  ctx.lineWidth = Math.max(1.5, 0.035 * R);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (let i = 1; i < path.length; i += 1) {
    const [x1, y1] = point(path[i - 1]!);
    const [x2, y2] = point(path[i]!);
    ctx.globalAlpha = 0.1 + 0.7 * (i / (path.length - 1));
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  const [px, py] = point({ lateral, longitudinal });
  ctx.fillStyle = setting.pointColor;
  ctx.beginPath();
  ctx.arc(px, py, Math.max(2, 0.07 * R), 0, Math.PI * 2);
  ctx.fill();
}
