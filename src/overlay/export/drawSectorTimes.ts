import { formatLapTime } from '../../domain/units';
import { fontStack } from '../fonts';
import { FIGURE_MIN_TOP_EMS, figureLayout, haloShadow } from '../figureLayout';
import { DEFAULT_SECTOR_TIMES, sectorVerdict, type SectorVerdict } from '../motorsport';
import { needsHalo, type ResolvedOverlayComponent } from '../template';
import type { Box, OverlayContext2D } from './drawOverlay';

/**
 * AV-1304 (TD-112). Draws the sector times in its box: under the label, one row for each sector of the current
 * lap that has been finished, a number, its time and, against the best of that sector in the laps before, the word
 * "faster" or "slower" (the first lap has nothing to be compared with, and a tie says nothing), in the colour for
 * it, so the colour is never all there is. A row that does not fit the box is left off. The caller has clipped
 * to the box and painted its background.
 */

type Ready = Extract<ResolvedOverlayComponent, { status: 'ready' }>;

const WORDS: Record<SectorVerdict, string> = { faster: 'faster', slower: 'slower', same: '' };

export function drawSectorTimes(ctx: OverlayContext2D, box: Box, ready: Ready, em: number, frameWidth: number): void {
  const lap = ready.lap;
  if (!lap) return;
  const setting = ready.component.sectorTimes ?? DEFAULT_SECTOR_TIMES;
  const figure = ready.component.figure;
  const layout = figureLayout({ em, frameWidth, label: ready.label, value: '', figure, fontFamily: ready.style.fontFamily, track: false });
  const left = box.x + layout.padX;
  const right = box.x + box.w - layout.padX;
  const inner = Math.max(1, right - left);
  const labelColor = figure?.labelColor ?? ready.style.textColor;
  const shadow = needsHalo(ready.style) ? haloShadow(figure) : undefined;
  const stack = fontStack(ready.style.fontFamily);
  const rowSize = layout.valueSize * 0.6;
  let y = box.y + Math.max(FIGURE_MIN_TOP_EMS * em, 0.3 * em);

  ctx.textBaseline = 'top';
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

  if (layout.showLabel && ready.label) {
    write(ready.label.toUpperCase(), left, y, layout.labelFont, labelColor, 0.75, 'left', inner);
    y += layout.labelAdvance;
  }
  for (const sector of lap.sectors) {
    if (y + rowSize > box.y + box.h) break;
    const verdict = sectorVerdict(sector.seconds, sector.bestSeconds);
    const color = verdict === 'faster' ? setting.fasterColor : verdict === 'slower' ? setting.slowerColor : ready.style.textColor;
    write(`S${sector.number}`, left, y, `${rowSize}px ${stack}`, labelColor, 0.75, 'left', inner * 0.2);
    write(formatLapTime(sector.seconds), left + inner * 0.2, y, `bold ${rowSize}px ${stack}`, color, 1, 'left', inner * 0.5);
    if (verdict && WORDS[verdict]) write(WORDS[verdict], right, y + rowSize * 0.12, `${rowSize * 0.75}px ${stack}`, color, 1, 'right', inner * 0.3);
    y += rowSize * 1.35;
  }
  ctx.globalAlpha = 1;
  ctx.textAlign = 'left';
  if (shadow) {
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
  }
}
