import { formatLapTime } from '../../domain/units';
import { fontStack } from '../fonts';
import { FIGURE_MIN_TOP_EMS, figureLayout, haloShadow } from '../figureLayout';
import { DEFAULT_LAP_TIMER } from '../motorsport';
import { needsHalo, type ResolvedOverlayComponent } from '../template';
import type { Box, OverlayContext2D } from './drawOverlay';

/**
 * AV-1304 (TD-112). Draws the lap timer in its box: the lap's number over the time it has run, then, where the
 * reader asked, the last lap and the best lap so far, each a word and a time. An out lap or an in lap is
 * never timed: it is the words "Out lap" or "In lap" and nothing else. Times are to the millisecond. The
 * caller has clipped to the box and painted its background.
 */

type Ready = Extract<ResolvedOverlayComponent, { status: 'ready' }>;

/** What the timer says for a lap that is not timed. */
export const UNTIMED_WORDS = { out: 'Out lap', in: 'In lap' } as const;

export function drawLapTimer(ctx: OverlayContext2D, box: Box, ready: Ready, em: number, frameWidth: number): void {
  const lap = ready.lap;
  if (!lap) return;
  const setting = ready.component.lapTimer ?? DEFAULT_LAP_TIMER;
  const figure = ready.component.figure;
  const layout = figureLayout({ em, frameWidth, label: ready.label, value: '', figure, fontFamily: ready.style.fontFamily, track: false });
  const left = box.x + layout.padX;
  const right = box.x + box.w - layout.padX;
  const inner = Math.max(1, right - left);
  const labelColor = figure?.labelColor ?? ready.style.textColor;
  const shadow = needsHalo(ready.style) ? haloShadow(figure) : undefined;
  const stack = fontStack(ready.style.fontFamily);
  const timed = lap.kind === 'lap' || lap.kind === 'run';
  const lineSize = layout.valueSize * 0.55;
  let y = box.y + Math.max(FIGURE_MIN_TOP_EMS * em, 0.3 * em);

  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  if (shadow) {
    ctx.shadowColor = shadow;
    ctx.shadowBlur = 0.2 * em;
  }
  const write = (text: string, x: number, at: number, font: string, color: string, alpha: number, align: 'left' | 'right', maxWidth: number) => {
    ctx.font = font;
    ctx.fillStyle = color;
    ctx.globalAlpha = alpha;
    ctx.textAlign = align;
    ctx.fillText(text, x, at, Math.max(1, maxWidth));
  };

  if (timed) {
    if (layout.showLabel && ready.label) {
      write(`${ready.label} ${lap.number ?? ''}`.trim().toUpperCase(), left, y, layout.labelFont, labelColor, 0.75, 'left', inner);
      y += layout.labelAdvance;
    }
    write(formatLapTime(lap.seconds), left, y, layout.valueFont, ready.style.textColor, 1, 'left', inner);
    y += layout.valueSize * 1.1;
    // The last lap and the best so far, a word at the left and its time at the right, where there is one.
    const rows = [
      ...(setting.showLast && lap.lastSeconds !== undefined ? [['Last', lap.lastSeconds] as const] : []),
      ...(setting.showBest && lap.bestSeconds !== undefined ? [['Best', lap.bestSeconds] as const] : []),
    ];
    y += rows.length > 0 ? 0.3 * em : 0;
    for (const [word, seconds] of rows) {
      write(word.toUpperCase(), left, y + (lineSize - layout.labelSize) * 0.8, layout.labelFont, labelColor, 0.75, 'left', inner * 0.4);
      write(formatLapTime(seconds), right, y, `bold ${lineSize}px ${stack}`, ready.style.textColor, 1, 'right', inner * 0.6);
      y += lineSize * 1.3;
    }
  } else {
    write(UNTIMED_WORDS[lap.kind as 'out' | 'in'], left, y, layout.valueFont, ready.style.textColor, 1, 'left', inner);
  }
  ctx.globalAlpha = 1;
  ctx.textAlign = 'left';
  if (shadow) {
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
  }
}
