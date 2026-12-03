import type { ComponentDraw, SteeringProps } from '../../../src/overlay/contract';

/**
 * A steering wheel: a rim, and a spoke through the hub turned to `props.wheelAngleDegrees`
 * (clockwise from straight, held at the lock), with the angle written below if asked. AV-1304.
 */
export const draw: ComponentDraw<SteeringProps> = (ctx, props) => {
  const { box, fontPx, style, text, showAngle, wheelAngleDegrees, wheelColor } = props;
  const room = showAngle ? 1.4 * fontPx : 0;
  const cx = box.x + box.width / 2;
  const cy = box.y + (box.height - room) / 2;
  const radius = Math.max(1, Math.min(box.width, box.height - room) / 2 - 0.2 * fontPx);
  const at = (r: number, degrees: number) => [cx + r * Math.sin((degrees * Math.PI) / 180), cy - r * Math.cos((degrees * Math.PI) / 180)] as const;

  ctx.save();
  ctx.strokeStyle = wheelColor;
  ctx.lineWidth = Math.max(2, 0.1 * radius);
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.stroke();
  // The two side spokes and the lower one, turned with the wheel; the top is left open.
  ctx.beginPath();
  for (const turn of [90, 180, 270]) {
    const [x, y] = at(radius, wheelAngleDegrees + turn);
    ctx.moveTo(cx, cy);
    ctx.lineTo(x, y);
  }
  ctx.stroke();
  if (showAngle) {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillStyle = style.textColor;
    ctx.font = `700 ${fontPx}px system-ui, sans-serif`;
    ctx.fillText(text, cx, box.y + box.height - 1.2 * fontPx, box.width);
  }
  ctx.restore();
};
