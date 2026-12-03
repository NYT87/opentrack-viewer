# Motorsport

AV-1304 (TD-112). Five sections for a data log from a car or a bike: `steering` (`SteeringProps`), `gForce` (`GForceProps`), `lapTimer`
(`LapTimerProps`), `sectorTimes` (`SectorTimesProps`) and `lapDelta` (`LapDeltaProps`). The tachometer, the pedal bars and the gear
need no section of their own: they are the [dial](dials.md) (a red zone and a shift light) and the [gauge](gauges.md) (a bar that stands
up) with more in them. The shared props are in the [README](README.md): `section`, `box` (`x`, `y`, `width`, `height`), `frame`, `fontPx`,
`style` (`textColor`, `accentColor`, `backgroundOpacity`, `fontScale`), `videoTimeSeconds` and `activityElapsedSeconds`.

The laps come from the file when it states two or more (a motorsport log), else from the lines the viewer drew in *Lap timing* or the set
saved for this place (TD-111). A component with no laps to read is not drawn, and the overlay page says where its laps came from.

## Steering

| Prop | Unit | Changes | Meaning |
| --- | --- | --- | --- |
| `value` | degrees | every frame | The steering angle, positive to the right. The trailing mean when `smoothingWindowSeconds` is present. |
| `label` | | never | The figure's name as the reader sees it. |
| `text` | | every frame | `value` formatted for reading ("12° R", "8° L", "0°"). Draw this. |
| `wheelAngleDegrees` | degrees | every frame | Where the wheel is turned to, clockwise from straight: `value` held to the lock, 540 degrees either way. |
| `showAngle` | | never | Whether the reader asked for the angle to be written. |
| `wheelColor` | `#rrggbb` | never | The rim and the spokes. |
| `smoothingWindowSeconds` | s | never | Above 0, up to 30. Present only when `value` is a trailing mean over that window. |
| `figure` | | never | The reader's styling of the label and the value, as for a figure. Absent when the reader set none. |

It must draw the wheel turned to `wheelAngleDegrees` (do not work it out again from `value`) and, if `showAngle`, `text`, inside `box`.
[`examples/steering.ts`](examples/steering.ts)

```ts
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
```

## G plot

| Prop | Unit | Changes | Meaning |
| --- | --- | --- | --- |
| `label` | | never | The figure's name as the reader sees it. |
| `lateral` | g | every frame | The lateral G, positive to the right. The trailing mean when `smoothingWindowSeconds` is present. |
| `longitudinal` | g | every frame | The longitudinal G, positive forwards, so braking is negative. |
| `derived` | | never | True when either G was worked out from speed and heading rather than recorded (TD-109): the plot says "derived". |
| `rangeG` | g | never | The reader's range, 1 to 5: the outer ring. |
| `rings` | share | never | The radii of the rings as shares of the plot's radius, every half a g, ascending; the last is 1. |
| `point` | share | every frame | Where the G is, as shares of the radius (`x` right, `y` up), held on the outer ring at the same bearing beyond the range. |
| `trailSeconds` | s | never | The seconds of trail the reader asked for, 0 to 10. |
| `trail` | share | every frame | The trail, oldest first, one point every 0.25 s back from now, as shares like `point`. Empty for no trail. |
| `ringColor` | `#rrggbb` | never | The rings and the cross. |
| `pointColor` | `#rrggbb` | never | The point and the trail. |
| `smoothingWindowSeconds` | s | never | Above 0, up to 30. Present only when the values are trailing means over that window. |
| `figure` | | never | As for the steering wheel. |

It must draw the rings, the trail and the point, and "derived" where `derived`, inside `box`. A share of `x` is drawn at the centre plus
`x` times the radius and of `y` at the centre minus `y` times the radius: the plot is never drawn with the points flipped by braking.
[`examples/g-force.ts`](examples/g-force.ts)

```ts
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
```

## Lap timer, sector times and delta bar

All three carry the lap props:

| Prop | Unit | Changes | Meaning |
| --- | --- | --- | --- |
| `label` | | never | The figure's name as the reader sees it. |
| `lapKind` | | every frame | `lap` (a circuit), `run` (point to point), or `out` and `in`: before the first crossing and after the last, never timed. |
| `lapNumber` | | every frame | The timed lap's number from 1; absent for an out or an in lap. |
| `lapSeconds` | s | every frame | Seconds since the lap began. |
| `figure` | | never | As for the steering wheel. |

### Lap timer (`lapTimer`)

| Prop | Unit | Changes | Meaning |
| --- | --- | --- | --- |
| `lastSeconds` | s | every lap | The last lap that finished; absent before one has. |
| `bestSeconds` | s | every lap | The best lap that finished before this one; absent before one has. |
| `showLast` | | never | Whether the reader asked for the last lap to be shown. |
| `showBest` | | never | Whether the reader asked for the best lap to be shown. |

An out or an in lap is drawn as the words and nothing else. [`examples/lap-timer.ts`](examples/lap-timer.ts)

```ts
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
```

### Sector times (`sectorTimes`)

| Prop | Unit | Changes | Meaning |
| --- | --- | --- | --- |
| `sectorCount` | | never | How many sectors a lap has (the sector lines plus one). |
| `sectors` | | every sector | The sectors finished so far in this lap, in order; empty at the lap's start. Each has `number` (from 1), `seconds`, `bestSeconds` (the best before this lap; absent on the first timed lap) and `verdict` (`faster`, `slower` or `same` by the hundredth of a second; absent without a best). |
| `fasterColor` | `#rrggbb` | never | The colour of a `faster` sector. |
| `slowerColor` | `#rrggbb` | never | The colour of a `slower` one. A `same` sector, or one with no best, is `style.textColor`. |

[`examples/sector-times.ts`](examples/sector-times.ts)

```ts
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
```

### Delta bar (`lapDelta`)

Not given on the first timed lap, on an out or an in lap, or on a lap with a gap in it: it is not drawn there.

| Prop | Unit | Changes | Meaning |
| --- | --- | --- | --- |
| `gapSeconds` | s | every frame | Where this lap is heading against the best lap so far at the same distance: positive is behind, negative ahead. |
| `text` | | every frame | `gapSeconds` to the hundredth with its sign ("+0.42", "−0.42"). Draw this. |
| `predictedSeconds` | s | every frame | The lap time the gap predicts: the best lap plus the gap. |
| `rangeSeconds` | s | never | The seconds the bar's half runs to, 0.5 to 10. |
| `fraction` | | every frame | How far the bar runs from its centre, -1 to 1: `gapSeconds` over `rangeSeconds`, held at the ends. Negative (ahead) is to the left. |
| `showPredicted` | | never | Whether the reader asked for the predicted time to be written. |
| `aheadColor` | `#rrggbb` | never | The colour when ahead. |
| `behindColor` | `#rrggbb` | never | The colour when behind. A gap that rounds to nothing is `style.textColor`. |

[`examples/lap-delta.ts`](examples/lap-delta.ts)

```ts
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
```

## Lap comparison (an entry of the Add list)

*Lap comparison* (`motorsport.lap-comparison`, AV-1305, TD-113) is not a component of its own: it adds two, a [delta bar](#delta-bar-lapdelta) and
the route inset with the timing lines marked and *Ghost of the best lap* on (`routeInset: { gates: true, ghost: true }`), the bar over the map
on the left, or beside it in a strip too short to stack. Each is an ordinary component afterwards, edited and deleted on its own. It is offered
where the laps are timed and the activity has a route. The ghost is the app's drawing, not a prop of the contract: see
[along the route](along-the-route.md).

