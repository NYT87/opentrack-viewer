import type { ComponentDraw, SectorTimesProps } from '../../../src/overlay/contract';

/**
 * The sector times: one line for each sector finished in this lap, green where it beat the best
 * before it and red where it did not (`verdict`), the text colour otherwise. AV-1304.
 */
export const draw: ComponentDraw<SectorTimesProps> = (ctx, props) => {
  const { box, fontPx, style, sectors, fasterColor, slowerColor, lapKind } = props;
  ctx.save();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.font = `700 ${fontPx}px system-ui, sans-serif`;
  if (lapKind === 'out' || lapKind === 'in') {
    ctx.fillStyle = style.textColor;
    ctx.fillText(lapKind === 'out' ? 'Out lap' : 'In lap', box.x, box.y, box.width);
  }
  sectors.forEach((sector, i) => {
    ctx.fillStyle = sector.verdict === 'faster' ? fasterColor : sector.verdict === 'slower' ? slowerColor : style.textColor;
    ctx.fillText(`S${sector.number} ${sector.seconds.toFixed(2)}`, box.x, box.y + i * 1.3 * fontPx, box.width);
  });
  ctx.restore();
};
