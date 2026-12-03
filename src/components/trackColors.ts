import type { Feature, LineString } from 'geojson';
import type { ActivityPoint } from '../domain/activity';
import { toValidCoordinate } from '../domain/activity';
import { positionAt, type ComparisonLap, type LapComparison } from '../domain/laps/compare';
import { COLOR_BY_PALETTE } from '../mapVideo/style';
import type { ColoredSegments } from './ActivityMap';

/** AV-1401 (TD-115). What the Track session's map colours the route by. */
export type ColorBy = 'plain' | 'speed' | 'gap';

/** The palette as a CSS gradient, low to high, for the legend's bar. */
export const PALETTE_GRADIENT = `linear-gradient(to right, ${COLOR_BY_PALETTE.join(', ')})`;

const bin = (value: number, min: number, max: number) =>
  Math.min(COLOR_BY_PALETTE.length - 1, Math.max(0, Math.floor(((value - min) / (max - min)) * COLOR_BY_PALETTE.length)));

/** AV-1402. The palette's colour for a value between `min` and `max` (the same bands the map's speed colouring uses). */
export const paletteColor = (value: number, min: number, max: number): string => COLOR_BY_PALETTE[bin(value, min, max)]!;

/**
 * Stretches of one colour from places with a value each: a stretch goes on while the value stays in one band of
 * the palette and ends at a gap (`undefined`, or a new `segment`). Each stretch starts where the last one ended,
 * so the line has no hole between two colours.
 */
function stretches(
  places: { lat: number; lon: number; value?: number; segment: number }[],
  min: number,
  max: number,
): ColoredSegments {
  const features: Feature<LineString, { color: string }>[] = [];
  let run: { band: number; coordinates: [number, number][] } | undefined;
  const close = () => {
    if (run && run.coordinates.length >= 2) {
      features.push({ type: 'Feature', properties: { color: COLOR_BY_PALETTE[run.band]! }, geometry: { type: 'LineString', coordinates: run.coordinates } });
    }
    run = undefined;
  };
  places.forEach((place, i) => {
    const before = places[i - 1];
    if (place.value === undefined || !before || before.segment !== place.segment) {
      close();
      return;
    }
    const band = bin(place.value, min, max);
    if (!run || run.band !== band) {
      close();
      run = { band, coordinates: [[before.lon, before.lat]] };
    }
    run.coordinates.push([place.lon, place.lat]);
  });
  close();
  return { type: 'FeatureCollection', features };
}

/** The slowest and fastest of the speeds there are (metres per second), or undefined with none. */
export function speedRange(speeds: (number | undefined)[]): { min: number; max: number; top: number } | undefined {
  const known = speeds.filter((speed): speed is number => speed !== undefined && Number.isFinite(speed));
  if (known.length === 0) return undefined;
  // A loop, not `Math.min(...known)`: a long log would overflow the argument list.
  let min = Infinity;
  let max = -Infinity;
  for (const speed of known) {
    if (speed < min) min = speed;
    if (speed > max) max = speed;
  }
  // `max` is where the palette ends (a level log still has a scale); `top` is the true fastest.
  return { min, max: max > min ? max : min + 1, top: max };
}

/** The route coloured by speed: slow to fast along the palette. */
export function speedSegments(points: ActivityPoint[], speeds: (number | undefined)[], range: { min: number; max: number }): ColoredSegments {
  const places = points.flatMap((point, i) => {
    const coordinate = toValidCoordinate(point.lat, point.lon);
    return coordinate ? [{ ...coordinate, value: speeds[i], segment: point.segmentIndex ?? 0 }] : [];
  });
  return stretches(places, range.min, range.max);
}

/** The largest gap, in seconds, either way, of a comparison (at least a hundredth, so a level pair has a scale). */
export const gapExtent = (aligned: LapComparison): number => Math.max(0.01, ...aligned.rows.map((row) => Math.abs(row.deltaSeconds)));

/**
 * The compared lap coloured by its gap to the reference lap at each distance: the palette's blue end where it is
 * ahead, its red end where it is behind, `extent` seconds either way.
 */
export function gapSegments(aligned: LapComparison, compared: ComparisonLap, extent: number): ColoredSegments {
  const places = aligned.rows.flatMap((row) => {
    const place = positionAt(compared, row.meters);
    return place ? [{ ...place, value: row.deltaSeconds, segment: 0 }] : [];
  });
  return stretches(places, -extent, extent);
}
