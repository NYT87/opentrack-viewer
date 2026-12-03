import type { ComponentDraw, GForceProps } from '../../../src/overlay/contract';

/**
 * A friction circle: the rings, a trail of where the G has been and a point where it is now.
 * `props.rings`, `props.point` and `props.trail` are shares of the plot's radius, x right and y
 * up, so a share is drawn as `centre + share * radius` (y flipped). AV-1304.
 */
export const draw: ComponentDraw<GForceProps> = (ctx, props) => {
  const { box, fontPx, rings, point, trail, ringColor, pointColor, derived, style } = props;
  const room = derived ? 1.2 * fontPx : 0;
  const cx = box.x + box.width / 2;
  const cy = box.y + (box.height - room) / 2;
  const radius = Math.max(1, Math.min(box.width, box.height - room) / 2 - 0.1 * fontPx);
  const place = (share: { x: number; y: number }) => [cx + share.x * radius, cy - share.y * radius] as const;

  ctx.save();
  ctx.strokeStyle = ringColor;
  ctx.lineWidth = Math.max(1, 0.02 * radius);
  for (const ring of rings) {
    ctx.beginPath();
    ctx.arc(cx, cy, ring * radius, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(cx - radius, cy);
  ctx.lineTo(cx + radius, cy);
  ctx.moveTo(cx, cy - radius);
  ctx.lineTo(cx, cy + radius);
  ctx.stroke();

  if (trail.length > 1) {
    ctx.strokeStyle = pointColor;
    ctx.globalAlpha = 0.5;
    ctx.lineWidth = Math.max(1.5, 0.03 * radius);
    ctx.beginPath();
    trail.forEach((share, i) => (i === 0 ? ctx.moveTo(...place(share)) : ctx.lineTo(...place(share))));
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  const [px, py] = place(point);
  ctx.fillStyle = pointColor;
  ctx.beginPath();
  ctx.arc(px, py, Math.max(2, 0.07 * radius), 0, Math.PI * 2);
  ctx.fill();

  if (derived) {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillStyle = style.textColor;
    ctx.font = `${0.8 * fontPx}px system-ui, sans-serif`;
    ctx.fillText('derived', cx, box.y + box.height - fontPx, box.width);
  }
  ctx.restore();
};
