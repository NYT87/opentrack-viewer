import { formatLapDelta, formatLapTime } from '../../domain/units';
import { FIGURE_MIN_TOP_EMS, figureLayout, haloShadow } from '../figureLayout';
import { DEFAULT_LAP_DELTA, deltaFraction } from '../motorsport';
import { needsHalo, type ResolvedOverlayComponent } from '../template';
import type { Box, OverlayContext2D } from './drawOverlay';

/**
 * AV-1304 (TD-112). Draws the delta bar in its box: the label, the signed gap to the best lap so far written
 * ("−0.42": ahead is negative) in the colour for it, and under them a track with a mark at its centre and a bar
 * from the centre to the gap's side, as long as the gap is of the range (pinned at the range). Ahead of the best
 * lap the bar runs to the left in the ahead colour, behind it to the right in the behind colour, so the sign
 * written is the way the bar goes. The predicted lap time is written beside the label when asked. The caller has
 * clipped to the box and painted its background.
 */

type Ready = Extract<ResolvedOverlayComponent, { status: 'ready' }>;

export function drawLapDelta(ctx: OverlayContext2D, box: Box, ready: Ready, em: number, frameWidth: number): void {
  const delta = ready.lap?.delta;
  if (!delta) return;
  const setting = ready.component.lapDelta ?? DEFAULT_LAP_DELTA;
  const figure = ready.component.figure;
  const text = formatLapDelta(delta.gapSeconds);
  // By the figure as written: a gap that rounds to nothing is neither ahead nor behind.
  const sign = Math.sign(Math.round(delta.gapSeconds * 100));
  const color = sign < 0 ? setting.aheadColor : sign > 0 ? setting.behindColor : ready.style.textColor;
  const layout = figureLayout({ em, frameWidth, label: ready.label, value: text, figure, fontFamily: ready.style.fontFamily, track: true });
  const left = box.x + layout.padX;
  const right = box.x + box.w - layout.padX;
  const inner = Math.max(1, right - left);
  const shadow = needsHalo(ready.style) ? haloShadow(figure) : undefined;
  let y = box.y + Math.max(FIGURE_MIN_TOP_EMS * em, (box.h - layout.contentHeight) / 2);

  ctx.textBaseline = 'top';
  if (shadow) {
    ctx.shadowColor = shadow;
    ctx.shadowBlur = 0.2 * em;
  }
  if (layout.showLabel && ready.label) {
    ctx.globalAlpha = 0.75;
    ctx.fillStyle = figure?.labelColor ?? ready.style.textColor;
    ctx.font = layout.labelFont;
    ctx.textAlign = 'left';
    ctx.fillText(ready.label.toUpperCase(), left, y, inner * 0.5);
    if (setting.showPredicted) {
      ctx.textAlign = 'right';
      ctx.fillText(`Pred ${formatLapTime(delta.predictedSeconds)}`, right, y, inner * 0.5);
    }
    ctx.globalAlpha = 1;
    y += layout.labelAdvance;
  } else if (setting.showPredicted) {
    ctx.globalAlpha = 0.75;
    ctx.fillStyle = ready.style.textColor;
    ctx.font = layout.labelFont;
    ctx.textAlign = 'right';
    ctx.fillText(`Pred ${formatLapTime(delta.predictedSeconds)}`, right, y, inner * 0.5);
    ctx.globalAlpha = 1;
  }
  ctx.fillStyle = color;
  ctx.font = layout.valueFont;
  ctx.textAlign = 'left';
  ctx.fillText(text, left, y, inner);
  y += layout.valueSize * 1.1 + layout.trackGap;
  if (shadow) {
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
  }

  // The track, its centre, and the bar from the centre by how much of the range the gap is.
  const centre = left + inner / 2;
  ctx.fillStyle = 'rgb(255 255 255 / 0.25)';
  ctx.fillRect(left, y, inner, layout.track);
  const fraction = deltaFraction(delta.gapSeconds, setting.range);
  const run = (inner / 2) * Math.abs(fraction);
  if (run > 0 && sign !== 0) {
    ctx.fillStyle = color;
    ctx.fillRect(fraction < 0 ? centre - run : centre, y, run, layout.track);
  }
  ctx.fillStyle = ready.style.textColor;
  const mark = Math.max(1, 0.2 * layout.track);
  ctx.fillRect(centre - mark / 2, y - 0.15 * layout.track, mark, layout.track * 1.3);
}
