import { FIGURE_MIN_TOP_EMS, figureLayout, haloShadow } from '../figureLayout';
import { needsHalo, type ResolvedOverlayComponent } from '../template';
import type { Box, OverlayContext2D } from './drawOverlay';

/**
 * AV-1304 (TD-112). A bar gauge standing up: the label over a track that fills from the bottom to the
 * value's fraction, and the value under it, all centred. This is the pedal bar of a motorsport overlay
 * (throttle, brake); the horizontal bar is `drawFigure`'s track, as it always was. The caller has
 * clipped to the box and painted its background. The fill is a plain rectangle, so what is drawn can be
 * read back and tested.
 */

type Ready = Extract<ResolvedOverlayComponent, { status: 'ready' }>;

export function drawVerticalBar(ctx: OverlayContext2D, box: Box, ready: Ready, em: number, frameWidth: number): void {
  const figure = ready.component.figure;
  const showValue = ready.component.bar?.showValue !== false && Boolean(ready.text);
  const layout = figureLayout({ em, frameWidth, label: ready.label, value: ready.text ?? '', figure, fontFamily: ready.style.fontFamily, track: false });
  const cx = box.x + box.w / 2;
  const maxWidth = Math.max(1, box.w - 2 * layout.padX);
  const shadow = needsHalo(ready.style) ? haloShadow(figure) : undefined;
  const top = box.y + FIGURE_MIN_TOP_EMS * em;
  const bottom = box.y + box.h - FIGURE_MIN_TOP_EMS * em;
  let trackTop = top;
  let trackBottom = bottom;

  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  if (shadow) {
    ctx.shadowColor = shadow;
    ctx.shadowBlur = 0.2 * em;
  }
  if (layout.showLabel && ready.label) {
    ctx.globalAlpha = 0.75;
    ctx.fillStyle = figure?.labelColor ?? ready.style.textColor;
    ctx.font = layout.labelFont;
    ctx.fillText(ready.label.toUpperCase(), cx, top, maxWidth);
    ctx.globalAlpha = 1;
    trackTop = top + layout.labelAdvance;
  }
  if (showValue) {
    const y = bottom - layout.valueSize * 1.1;
    ctx.fillStyle = ready.style.textColor;
    ctx.font = layout.valueFont;
    ctx.fillText(ready.text ?? '', cx, y, maxWidth);
    trackBottom = y - 0.2 * em;
  }
  if (shadow) {
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
  }

  // The track, as wide as a pedal: a share of the box, never wider than a line of type.
  const height = trackBottom - trackTop;
  if (!(height > 2)) return;
  const width = Math.max(2, Math.min(0.4 * box.w, 1.2 * em));
  const x = cx - width / 2;
  const fraction = Math.min(1, Math.max(0, ready.fraction ?? 0));
  ctx.fillStyle = 'rgb(255 255 255 / 0.25)';
  ctx.fillRect(x, trackTop, width, height);
  ctx.fillStyle = ready.style.accentColor;
  ctx.fillRect(x, trackBottom - height * fraction, width, height * fraction);
}
