import type { ComponentDraw, LapDeltaProps } from '../../../src/overlay/contract';

/**
 * The delta bar: a bar from its centre, to the right where this lap is behind the best and to the
 * left where it is ahead (`fraction`, -1 to 1), with the signed gap written above it. AV-1304.
 */
export const draw: ComponentDraw<LapDeltaProps> = (ctx, props) => {
  const { box, fontPx, style, text, fraction, aheadColor, behindColor, showPredicted, predictedSeconds } = props;
  const half = box.width / 2;
  const top = box.y + 1.4 * fontPx;
  const height = Math.max(2, box.height - 1.4 * fontPx);
  const colour = fraction < 0 ? aheadColor : fraction > 0 ? behindColor : style.textColor;

  ctx.save();
  ctx.fillStyle = colour;
  ctx.fillRect(fraction < 0 ? box.x + half + fraction * half : box.x + half, top, Math.abs(fraction) * half, height);
  ctx.fillStyle = style.textColor;
  ctx.fillRect(box.x + half - 1, top, 2, height);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.font = `700 ${fontPx}px system-ui, sans-serif`;
  ctx.fillText(showPredicted ? `${text}  ${predictedSeconds.toFixed(2)}` : text, box.x + half, box.y, box.width);
  ctx.restore();
};
