import type { ComponentDraw, LapTimerProps } from '../../../src/overlay/contract';

const clock = (seconds: number) => {
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}.${String(Math.floor((seconds - whole) * 10))}`;
};

/**
 * A lap timer: the lap and the time it has run, and under it the last and the best lap if asked.
 * An out or an in lap is the word and nothing else. AV-1304.
 */
export const draw: ComponentDraw<LapTimerProps> = (ctx, props) => {
  const { box, fontPx, style, lapKind, lapNumber, lapSeconds, lastSeconds, bestSeconds, showLast, showBest } = props;
  ctx.save();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = style.textColor;
  if (lapKind === 'out' || lapKind === 'in') {
    ctx.font = `700 ${1.2 * fontPx}px system-ui, sans-serif`;
    ctx.fillText(lapKind === 'out' ? 'Out lap' : 'In lap', box.x, box.y, box.width);
  } else {
    ctx.font = `700 ${1.6 * fontPx}px system-ui, sans-serif`;
    ctx.fillText(`${lapKind === 'run' ? 'Run' : 'Lap'} ${lapNumber ?? ''} ${clock(lapSeconds)}`, box.x, box.y, box.width);
    ctx.font = `${fontPx}px system-ui, sans-serif`;
    let y = box.y + 1.9 * fontPx;
    if (showLast && lastSeconds !== undefined) {
      ctx.fillText(`Last ${clock(lastSeconds)}`, box.x, y, box.width);
      y += 1.2 * fontPx;
    }
    if (showBest && bestSeconds !== undefined) ctx.fillText(`Best ${clock(bestSeconds)}`, box.x, y, box.width);
  }
  ctx.restore();
};
