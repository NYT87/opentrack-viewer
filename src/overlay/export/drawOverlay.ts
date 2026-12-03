import type { Activity } from '../../domain/activity';
import type { UnitSystem } from '../../domain/units';
import { BASE_FONT_CQW } from '../presets';
import { climbShading, climbToTopText, projectProfile, type ProjectedProfile } from '../elevationProfile';
import { findClimbs } from '../../domain/climbs';
import { computeDistance } from '../../domain/stats';
import type { ProjectedSeries } from '../series';
import { projectRoute, type ProjectedRoute } from '../routeProjection';
import { keptRoute, markerVisible, sampleActivityMs } from '../privacyTrim';
import { FIGURE_MIN_TOP_EMS, figureLayout, haloShadow } from '../figureLayout';
import { fontStack } from '../fonts';
import { drawShape } from '../shapes';
import { createInsetModels } from '../insetCamera';
import { drawInset, drawInsetBorder, drawInsetGates, drawInsetGhost, insetPath, type InsetMapSource } from './drawInset';

import { extractRoute } from '../routeImage';
import { layoutStillText, stillValue, type PlannedStillItem } from '../staticImage';
import {
  DEFAULT_OVERLAY_STYLE,
  STILL_IMAGE_COMPONENT_TYPES,
  needsHalo,
  resolveOverlayComponent,
  type OverlayComponent,
  type OverlayTemplate,
  type PersonalFigures,
  type ResolvedOverlayComponent,
} from '../template';
import type { OverlaySample, OverlayTimeline } from '../timeline';
import { DEFAULT_CHART } from '../template';
import { visibilityAt } from '../visibility';
import { imageRect } from '../imageSetting';
import { chartMoment, chartSeriesOf } from '../chart';
import { drawChart, drawSeries } from './drawChart';
import { drawCompass } from './drawCompass';
import { drawDial } from './drawDial';
import { drawGradient } from './drawGradient';
import { drawVerticalBar } from './drawBar';
import { drawSteering } from './drawSteering';
import { drawGForce } from './drawGForce';
import { drawLapTimer } from './drawLapTimer';
import { drawSectorTimes } from './drawSectorTimes';
import { drawLapDelta } from './drawLapDelta';
import { drawZones } from './drawZones';
import { createZoneTimes } from '../zones';
import { drawSplits } from './drawSplits';
import { createSplitTimes, splitEveryMeters, splitsRate, splitsView, unitMeters } from '../splits';

/**
 * AV-1006. Draws a template on a canvas, at any resolution, on a transparent
 * background — the picture an editor lays over the video.
 *
 * It is the preview's drawing (`OverlayLayer`) again, from the same resolved
 * components and the same type sizing: type is `2.2%` of the frame width at
 * scale 1, a tile's padding and gauge track are fractions of that, and a
 * component whose data is missing is not drawn. Works on a `<canvas>` context
 * and an `OffscreenCanvas` one alike, because the export runs in a worker.
 */

export type OverlayContext2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** Type size in frame widths at scale 1: the preview's `2.2cqw`, from the same constant. */
export const BASE_FONT_FRACTION = BASE_FONT_CQW / 100;

export interface OverlayRendererInput {
  template: OverlayTemplate;
  timeline: OverlayTimeline;
  activity: Activity | undefined;
  units: UnitSystem;
  width: number;
  height: number;
  /**
   * AV-1011. The reader's time zone, for a date on the canvas; the browser's
   * own by default (a worker's is the same as its page's).
   */
  readerTimeZone?: string;
  /**
   * AV-1018 (TD-086). The reader's own maximum heart rate and FTP, which a zones
   * component measured in percent needs. Held in memory for the session and
   * given to the renderer by every caller; never stored, logged or sent.
   */
  personal?: PersonalFigures;
  /**
   * AV-1030 (TD-102). The decoded picture of each image component, by component id, from `decodeTemplateImages`.
   * One missing draws nothing (the editor's preview draws a placeholder). The caller owns the bitmaps and closes them.
   */
  images?: ReadonlyMap<string, CanvasImageSource>;
  /**
   * AV-1030. The width of the frame this canvas is a scaled copy of (a preview), when it is not the canvas's own:
   * an image at *Original size* is its pixels in that frame, so it is drawn at the same share of it.
   */
  frameWidth?: number;
}

export interface OverlayRenderer {
  /**
   * Draws the overlay as it is at this video time. By default the context is
   * cleared first, so what is not overlay is transparent; a burned-in render
   * passes `clear: false` to draw over a video frame already on the canvas.
   * AV-1023: `maps` is what stands behind the route insets that have a basemap.
   * AV-1029: `ghostHidden` (the canvas editor's preview only, never an export) draws a component outside its window faded, with a dashed outline.
   * AV-1030: `placeholders` (previews only) is the ids of the images known to be unreadable: each is drawn as a box saying so (an image still decoding draws nothing).
   */
  drawFrame(ctx: OverlayContext2D, videoTimeSeconds: number, options?: { clear?: boolean; maps?: InsetMapSource; ghostHidden?: boolean; placeholders?: ReadonlySet<string> }): void;
  /**
   * AV-1023 (TD-092). The route insets that need a basemap picture for this moment, by component id: those
   * with a map that are drawn here. Empty when none is, so an export asks its page for nothing.
   */
  insetsAt(videoTimeSeconds: number): string[];
}

type Ready = Extract<ResolvedOverlayComponent, { status: 'ready' }>;

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

function roundedRect(ctx: OverlayContext2D, box: Box, radius: number): void {
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') ctx.roundRect(box.x, box.y, box.w, box.h, radius);
  else ctx.rect(box.x, box.y, box.w, box.h);
}

/** AV-1029. How faded the editor's preview draws a component outside its window. */
const GHOST_ALPHA = 0.3;

/**
 * AV-1029 (TD-101). A context whose `globalAlpha` writes are multiplied by `alpha`, because the draw
 * helpers set their own (0.75 for a label, 1 to finish) and a plain write would undo the fade.
 * `save`/`restore` act on the real context, so the stack still balances.
 */
function scaledAlpha(ctx: OverlayContext2D, alpha: number): OverlayContext2D {
  return new Proxy(ctx, {
    get(target, key) {
      if (key === 'globalAlpha') return target.globalAlpha / alpha;
      const value = Reflect.get(target, key, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },
    set(target, key, value) {
      Reflect.set(target, key, key === 'globalAlpha' ? value * alpha : value, target);
      return true;
    },
  });
}

/** AV-1030. What a preview draws for an image that could not be read: a dashed box with the words. */
function drawBrokenImage(ctx: OverlayContext2D, box: Box, frameWidth: number): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(box.x, box.y, box.w, box.h);
  ctx.clip();
  ctx.fillStyle = 'rgb(0 0 0 / 0.5)';
  ctx.fillRect(box.x, box.y, box.w, box.h);
  ctx.setLineDash?.([6, 4]);
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#f87171';
  ctx.strokeRect(box.x, box.y, box.w, box.h);
  ctx.fillStyle = '#ffffff';
  ctx.font = `${Math.max(10, BASE_FONT_FRACTION * frameWidth)}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('Image could not be read', box.x + box.w / 2, box.y + box.h / 2, Math.max(1, box.w - 8));
  ctx.restore();
}

export function createOverlayRenderer(input: OverlayRendererInput): OverlayRenderer {
  const { template, timeline, activity, units, width, height } = input;

  // The route is projected once per component: it does not change as time does.
  // AV-1022 (TD-091). It is the kept part of the route that is projected: the privacy trim cuts first, and too little left is no route.
  const kept = keptRoute(activity, template.privacyTrim);
  const routes = new Map<string, ProjectedRoute | undefined>();
  const routeFor = (component: OverlayComponent, box: Box): ProjectedRoute | undefined => {
    if (!routes.has(component.id)) {
      routes.set(component.id, kept && !kept.tooShort ? projectRoute(kept.activity, box.w / box.h) : undefined);
    }
    return routes.get(component.id);
  };

  // AV-1023 (TD-092). The insets that follow, round, border, trail or map: each with its camera, made from the same kept route.
  const insetModels = createInsetModels({ template, timeline, activity, width, height });

  // So is the elevation profile, which is in the same units whatever the box.
  let profile: ProjectedProfile | undefined | null = null;
  const profileOf = (): ProjectedProfile | undefined => {
    if (profile === null) profile = activity ? projectProfile(activity) : undefined;
    return profile;
  };

  // AV-1036 (TD-108). The climbs the profile marks, found once from the same points the profile is drawn from.
  let profileShading: ReturnType<typeof climbShading> | undefined;
  const shadingOf = (projected: ProjectedProfile) => {
    profileShading ??= activity ? climbShading(projected, findClimbs(activity.points, computeDistance(activity.points).cumulativeMeters)) : [];
    return profileShading;
  };

  // TD-088 (TD-086). The time in each zone, one accumulator for each zones component drawn, kept for this renderer's life.
  const zoneTimesOf = createZoneTimes(timeline);

  // AV-1021 (TD-090). The splits for each source, distance, clock and unit drawn, found once for this renderer and then looked up.
  const splitTimesOf = createSplitTimes(timeline.splitStreams);

  // AV-1019. A chart's series is made once per component, from the points the renderer was given (the map video's are the trimmed ones).
  const seriesOf = (component: OverlayComponent): ProjectedSeries | undefined =>
    activity && component.source ? chartSeriesOf(activity, component.source, (component.chart ?? DEFAULT_CHART).axis) : undefined;

  const boxOf = (component: OverlayComponent): Box => ({
    x: component.rect.x * width,
    y: component.rect.y * height,
    w: component.rect.width * width,
    h: component.rect.height * height,
  });

  function drawBackground(ctx: OverlayContext2D, box: Box, ready: Ready, em: number): void {
    if (ready.style.backgroundOpacity <= 0) return;
    roundedRect(ctx, box, 0.4 * em);
    ctx.fillStyle = `rgb(0 0 0 / ${ready.style.backgroundOpacity})`;
    ctx.fill();
  }

  function drawFigure(ctx: OverlayContext2D, box: Box, ready: Ready, em: number): void {
    const figure = ready.component.figure;
    const layout = figureLayout({
      em,
      frameWidth: width,
      label: ready.label,
      value: ready.text ?? '',
      figure,
      fontFamily: ready.style.fontFamily,
      track: ready.fraction !== undefined,
    });
    const { padX, track, trackGap } = layout;
    let y = box.y + Math.max(FIGURE_MIN_TOP_EMS * em, (box.h - layout.contentHeight) / 2);
    const x = layout.align === 'center' ? box.x + box.w / 2 : layout.align === 'right' ? box.x + box.w - padX : box.x + padX;
    const trackX = box.x + padX;

    ctx.textBaseline = 'top';
    ctx.textAlign = layout.align;
    // The preview's text-shadow, drawn: a dark halo under the type on a clear background.
    const shadow = needsHalo(ready.style) ? haloShadow(figure) : undefined;
    if (shadow) {
      ctx.shadowColor = shadow;
      ctx.shadowBlur = 0.2 * em;
    }

    if (layout.showLabel) {
      ctx.globalAlpha = 0.75;
      ctx.fillStyle = figure?.labelColor ?? ready.style.textColor;
      ctx.font = layout.labelFont;
      ctx.fillText((ready.label ?? '').toUpperCase(), x, y);
      ctx.globalAlpha = 1;
      y += layout.labelAdvance;
    }

    ctx.fillStyle = ready.style.textColor;
    ctx.font = layout.valueFont;
    ctx.fillText(ready.text ?? '', x, y);
    y += layout.valueSize * 1.1 + trackGap;
    if (shadow) {
      ctx.shadowColor = 'transparent';
      ctx.shadowBlur = 0;
    }

    if (ready.fraction !== undefined) {
      const trackWidth = box.w - 2 * padX;
      ctx.fillStyle = 'rgb(255 255 255 / 0.25)';
      ctx.fillRect(trackX, y, trackWidth, track);
      ctx.fillStyle = ready.style.accentColor;
      ctx.fillRect(trackX, y, trackWidth * ready.fraction, track);
    }
  }

  function drawRoute(
    ctx: OverlayContext2D,
    box: Box,
    ready: Ready,
    sample: NonNullable<ReturnType<OverlayTimeline['sampleAt']>>,
  ): void {
    const route = routeFor(ready.component, box);
    if (!route) return;
    ctx.strokeStyle = ready.style.textColor;
    ctx.globalAlpha = 0.8;
    ctx.lineWidth = 0.03 * box.h;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    for (const segment of route.segments) {
      ctx.beginPath();
      segment.forEach(([x, y], index) => {
        const px = box.x + x * box.w;
        const py = box.y + y * box.h;
        if (index === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    // No marker while the moment is in a hidden stretch: the kept route shows, and not where the activity is.
    if (sample.position && kept && !kept.tooShort && markerVisible(kept, sampleActivityMs(timeline, sample))) {
      const [x, y] = route.project(sample.position);
      ctx.fillStyle = ready.style.accentColor;
      ctx.beginPath();
      ctx.arc(box.x + x * box.w, box.y + y * box.h, 0.05 * box.h, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  /** AV-1211. The profile as the preview's `ElevationProfile` draws it: a soft fill, the line, and the cursor. */
  function drawProfile(ctx: OverlayContext2D, box: Box, ready: Ready, em: number, sample: OverlaySample): void {
    const projected = profileOf();
    if (!projected) return;
    const px = (x: number) => box.x + x * box.w;
    const py = (y: number) => box.y + y * box.h;
    // AV-1019. The same drawing of a series that a chart uses, with the profile's own look.
    drawSeries(ctx, box, projected.runs, {
      fillColor: ready.style.textColor,
      fillAlpha: 0.25,
      lineColor: ready.style.textColor,
      lineAlpha: 0.9,
      lineWidth: Math.max(1, 0.025 * box.h),
    });
    // AV-1036 (TD-108). Each climb's stretch shaded in the accent colour, under the line.
    const marking = ready.component.elevationProfile?.climbs === true;
    if (marking) {
      ctx.fillStyle = ready.style.accentColor;
      ctx.globalAlpha = 0.3;
      for (const shape of shadingOf(projected)) {
        ctx.beginPath();
        shape.forEach(([x, y], index) => (index === 0 ? ctx.moveTo(px(x), py(y)) : ctx.lineTo(px(x), py(y))));
        ctx.lineTo(px(shape[shape.length - 1]![0]), box.y + box.h);
        ctx.lineTo(px(shape[0]![0]), box.y + box.h);
        ctx.closePath();
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
    const progress = ready.fraction ?? 0;
    ctx.fillStyle = ready.style.accentColor;
    ctx.fillRect(px(progress) - Math.max(1, 0.01 * box.h), box.y, Math.max(2, 0.02 * box.h), box.h);
    const point = projected.at(progress);
    if (point) {
      ctx.beginPath();
      ctx.arc(px(point[0]), py(point[1]), 0.06 * box.h, 0, Math.PI * 2);
      ctx.fill();
    }
    // While the moment is on a climb: what is left to its top, beside the cursor, on the side with room (the box clips it).
    const distanceLeft = sample.values['metric:climbDistanceLeft'];
    const heightLeft = sample.values['metric:climbHeightLeft'];
    if (marking && distanceLeft !== undefined && heightLeft !== undefined) {
      const text = climbToTopText(distanceLeft, heightLeft, ready.component.unitMode === 'auto' ? units : ready.component.unitMode);
      const size = Math.min(0.45 * em, 0.3 * box.h);
      const gap = 0.02 * box.h + size * 0.5;
      const shadow = needsHalo(ready.style) ? haloShadow(ready.component.figure) : undefined;
      ctx.save();
      ctx.font = `${size}px ${fontStack(ready.style.fontFamily)}`;
      ctx.fillStyle = ready.style.textColor;
      ctx.textBaseline = 'top';
      if (shadow) {
        ctx.shadowColor = shadow;
        ctx.shadowBlur = 0.2 * em;
      }
      const textWidth = ctx.measureText(text).width;
      const onRight = px(progress) + gap + textWidth <= box.x + box.w;
      // Kept whole inside the box: a box too narrow for it on either side loses the end, never the start.
      const left = Math.max(box.x, Math.min(onRight ? px(progress) + gap : px(progress) - gap - textWidth, box.x + box.w - textWidth));
      ctx.textAlign = 'left';
      ctx.fillText(text, left, box.y + 0.06 * box.h);
      ctx.restore();
    }
  }

  /*
   * AV-1011. A text, a figure from the summary or the date describes the whole
   * activity, so it is the same in every frame: set once, by the still image's
   * own layout (AV-1010), measured by the canvas it is drawn on, and kept.
   */
  let stillTexts: Map<string, Extract<PlannedStillItem, { kind: 'text' }>> | undefined;
  const setStillTexts = (ctx: OverlayContext2D) => {
    const texts = new Map<string, Extract<PlannedStillItem, { kind: 'text' }>>();
    const anyStill = template.components.some((component) => STILL_IMAGE_COMPONENT_TYPES.includes(component.type));
    if (activity && anyStill) {
      const context = { activity, route: extractRoute(activity), units, readerTimeZone: input.readerTimeZone };
      const measure = (text: string, font: string) => {
        ctx.font = font;
        return ctx.measureText(text).width;
      };
      for (const component of template.components) {
        if (!component.visible || !STILL_IMAGE_COMPONENT_TYPES.includes(component.type)) continue;
        const value = stillValue(component, context);
        if (!value.ok) continue;
        const color = component.style.textColor ?? DEFAULT_OVERLAY_STYLE.textColor;
        texts.set(component.id, layoutStillText(component, value, color, { width, height }, measure, template.style.fontFamily));
      }
    }
    return texts;
  };

  /** AV-1030 (TD-102). An image: fitted into its box, clipped to it, its opacity multiplied into whatever alpha the context carries (a fade). */
  const drawImageComponent = (ctx: OverlayContext2D, component: OverlayComponent, placeholder: boolean) => {
    const setting = component.image;
    if (!setting) return;
    const box = boxOf(component);
    const picture = input.images?.get(component.id) as (CanvasImageSource & { width: number; height: number }) | undefined;
    if (!picture) {
      if (placeholder) drawBrokenImage(ctx, box, width);
      return;
    }
    // Pixels of the output frame: a scaled-down preview draws them scaled by the same share.
    const k = width / (input.frameWidth ?? width);
    const rects = imageRect(setting.fit, box, { w: picture.width * k, h: picture.height * k });
    if (!rects) return;
    ctx.save();
    ctx.beginPath();
    ctx.rect(box.x, box.y, box.w, box.h);
    ctx.clip();
    ctx.globalAlpha = ctx.globalAlpha * setting.opacity;
    ctx.drawImage(picture, rects.sx / k, rects.sy / k, rects.sw / k, rects.sh / k, rects.dx, rects.dy, rects.dw, rects.dh);
    ctx.restore();
  };

  return {
    insetsAt(videoTimeSeconds) {
      const ids: string[] = [];
      for (const [id, model] of insetModels) {
        if (model.hasMap && model.component.visible && visibilityAt(model.component.visibility, videoTimeSeconds) > 0 && model.momentAt(videoTimeSeconds)) ids.push(id);
      }
      return ids;
    },
    drawFrame(ctx, videoTimeSeconds, options) {
      // Transparent by construction: nothing but the components is ever painted.
      if (options?.clear !== false) ctx.clearRect(0, 0, width, height);
      // Where the activity does not reach, only what describes the whole of it is drawn.
      const sample = timeline.sampleAt(videoTimeSeconds);
      const texts = (stillTexts ??= setStillTexts(ctx));

      const drawComponent = (ctx: OverlayContext2D, component: OverlayComponent) => {
        if (component.type === 'shape') {
          if (component.shape) drawShape(ctx, boxOf(component), component.shape, Math.min(width, height));
          return;
        }
        if (component.type === 'image') {
          drawImageComponent(ctx, component, options?.placeholders?.has(component.id) === true);
          return;
        }
        const still = texts.get(component.id);
        if (still) {
          ctx.save();
          ctx.fillStyle = still.color;
          ctx.textBaseline = 'top';
          ctx.textAlign = still.align;
          for (const line of still.lines) {
            ctx.font = line.font;
            ctx.globalAlpha = line.caption ? 0.8 : 1;
            ctx.fillText(line.text, line.x, line.y);
          }
          ctx.restore();
          return;
        }
        if (!sample) return;
        const ready = resolveOverlayComponent(template, component, sample, timeline, units, input.personal, input.readerTimeZone);
        if (ready.status !== 'ready') return;

        const box = boxOf(component);
        const em = BASE_FONT_FRACTION * width * ready.style.fontScale;

        // A chart with no place on its axis at this moment (a dropout) draws nothing, background included, as the contract has no props for it.
        if (component.type === 'chart') {
          const chartSeries = seriesOf(component);
          if (!chartSeries || !component.source || chartMoment(chartSeries, component.source, sample, timeline).centre === undefined) return;
        }
        ctx.save();
        // Each component stays inside its own box, as the preview's tile does; a round inset inside its circle.
        const inset = component.type === 'routeInset' ? insetModels.get(component.id) : undefined;
        const moment = inset?.momentAt(videoTimeSeconds);
        if (inset) {
          insetPath(ctx, inset, box, em);
          ctx.clip();
          // A live map under the canvas (the preview) is not dimmed by the fill: the export's opaque picture covers it, so the two match.
          if (ready.style.backgroundOpacity > 0 && !options?.maps?.live?.has(component.id)) {
            ctx.fillStyle = `rgb(0 0 0 / ${ready.style.backgroundOpacity})`;
            ctx.fill();
          }
        } else {
          roundedRect(ctx, box, 0.4 * em);
          ctx.clip();
          drawBackground(ctx, box, ready, em);
        }

        if (inset) {
          if (moment) drawInset(ctx, inset, ready, em, moment, options?.maps);
          // AV-1304 (TD-112). The timing lines, across the route; not with a privacy trim, which would show where a hidden end is.
          if (moment && inset.setting.gates && timeline.lapLines && !template.privacyTrim) drawInsetGates(ctx, inset, ready, moment, timeline.lapLines);
          // AV-1305 (TD-113). The best lap's ghost; not with a privacy trim either.
          if (moment && inset.setting.ghost && sample.lap?.ghost && !template.privacyTrim) drawInsetGhost(ctx, inset, moment, sample.lap.ghost);
          drawInsetBorder(ctx, inset, box, em, Math.min(width, height));
        } else if (component.type === 'routeInset') {
          drawRoute(ctx, box, ready, sample);
        } else if (component.type === 'elevationProfile') {
          drawProfile(ctx, box, ready, em, sample);
        } else if (component.type === 'zones') {
          // The time in each zone is a pass over the activity, made once for these bounds and then looked up (`createZoneTimes`, kept with this renderer: TD-088).
          const resolved = ready.zones;
          const times =
            resolved?.setting.show.timeInZone && component.source
              ? zoneTimesOf(component.source, resolved.bounds)?.at(sample.activityElapsedSeconds)
              : undefined;
          drawZones(ctx, box, ready, em, width, times);
        } else if (component.type === 'splits') {
          const resolved = ready.splits;
          const times = resolved
            ? splitTimesOf({ source: resolved.source, everyMeters: splitEveryMeters(resolved.setting, resolved.unitSystem), time: resolved.setting.time, unitMeters: unitMeters(resolved.unitSystem) })
            : undefined;
          const view =
            resolved && times
              ? splitsView(times, times.at(sample.activityElapsedSeconds), resolved.setting, splitsRate(resolved.setting, activity?.metadata.sport), resolved.unitSystem)
              : undefined;
          drawSplits(ctx, box, ready, em, width, view);
        } else if (component.type === 'dial') {
          drawDial(ctx, box, ready, em, width);
        } else if (component.type === 'gradient') {
          drawGradient(ctx, box, ready, em, width);
        } else if (component.type === 'compass') {
          drawCompass(ctx, box, ready, em, width);
        } else if (component.type === 'steering') {
          drawSteering(ctx, box, ready, em, width);
        } else if (component.type === 'gForce') {
          drawGForce(ctx, box, ready, em, width);
        } else if (component.type === 'lapTimer') {
          drawLapTimer(ctx, box, ready, em, width);
        } else if (component.type === 'sectorTimes') {
          drawSectorTimes(ctx, box, ready, em, width);
        } else if (component.type === 'lapDelta') {
          drawLapDelta(ctx, box, ready, em, width);
        } else if (component.type === 'chart') {
          const series = seriesOf(component);
          if (series && component.source) drawChart(ctx, box, ready, em, series, chartMoment(series, component.source, sample, timeline), units, timeline);
        } else if (component.type === 'progress') {
          ctx.fillStyle = 'rgb(255 255 255 / 0.25)';
          ctx.fillRect(box.x, box.y, box.w, box.h);
          ctx.fillStyle = ready.style.accentColor;
          ctx.fillRect(box.x, box.y, box.w * (ready.fraction ?? 0), box.h);
        } else if (component.type === 'gauge' && component.bar?.orientation === 'vertical') {
          // AV-1304 (TD-112). A pedal bar standing up.
          drawVerticalBar(ctx, box, ready, em, width);
        } else {
          // A bar that writes no value draws its label and track alone.
          drawFigure(ctx, box, component.bar?.showValue === false ? { ...ready, text: '' } : ready, em);
        }
        ctx.restore();
      };
      for (const component of template.components) {
        if (!component.visible) continue;
        // AV-1029 (TD-101). Outside its window a component is not drawn (the editor's preview alone shows it faded); inside, what it draws is multiplied by the fade.
        const shown = visibilityAt(component.visibility, videoTimeSeconds);
        if (shown >= 1) drawComponent(ctx, component);
        else if (shown > 0 || options?.ghostHidden) {
          const alpha = shown > 0 ? shown : GHOST_ALPHA;
          ctx.save();
          ctx.globalAlpha = alpha;
          drawComponent(scaledAlpha(ctx, alpha), component);
          ctx.restore();
          if (shown === 0) {
            const box = boxOf(component);
            ctx.save();
            ctx.setLineDash?.([6, 4]);
            ctx.lineWidth = 1;
            ctx.strokeStyle = 'rgb(255 255 255 / 0.7)';
            ctx.strokeRect(box.x, box.y, box.w, box.h);
            ctx.restore();
          }
        }
      }
    },
  };
}
