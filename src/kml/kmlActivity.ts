import { computeStreams, type Activity, type ActivityPoint } from '../domain/activity';
import { withDerivedStats } from '../domain/stats';
import { joinPieces, type KmlCoord } from './kmlGeometry';
import { allLines, type KmlProject } from './kmlLayers';

/** What the Route Builder's source list shows for a track that came from the KML layers page (AV-1504). */
export const KML_LAYERS_SOURCE = 'KML layers';

/** Google My Maps writes altitude 0 for a line it has no height for: a line all at 0 has none. */
const withoutZeros = (coords: KmlCoord[]) => (coords.every((c) => !c[2]) ? coords.map((c) => c.slice(0, 2)) : coords);

/**
 * AV-1503 / AV-1504 (TD-118, TD-119). The picked lines, in pick order, joined as *Join* joins them
 * (`joinPieces`), as one untimed `Activity`: each KML altitude that is a number is the point's
 * elevation. The elevation chart and the hand-over to the Route Builder both use it. Ids that no
 * longer name a line are left out; `undefined` when none does.
 */
export function pickedLinesToActivity(project: KmlProject, ids: number[]): Activity | undefined {
  const all = allLines(project);
  const picked = ids.flatMap((id) => all.find((x) => x.feature.id === id)?.feature ?? []).filter((f) => f.coords?.length);
  if (!picked.length) return undefined;
  const points: ActivityPoint[] = joinPieces(picked.map((f) => withoutZeros(f.coords!))).map(([lon, lat, alt], index) => ({
    index,
    lat,
    lon,
    ...(Number.isFinite(alt) ? { elevationMeters: alt } : {}),
  }));
  const name = picked.length === 1 ? picked[0]!.name : `${picked[0]!.name} and ${picked.length - 1} more`;
  return withDerivedStats({
    id: 'kml-layers',
    source: { format: 'kml', fileName: KML_LAYERS_SOURCE, parserVersion: 'kml-layers-1' },
    metadata: { name },
    points,
    streams: computeStreams(points),
    warnings: [],
  });
}

/** An activity's located points as KML lines, one per recorded segment: `[lon, lat]`, with elevation when known. */
export function activityToKmlLines(activity: Activity): KmlCoord[][] {
  const lines: KmlCoord[][] = [];
  let segment: number | undefined;
  for (const p of activity.points) {
    if (p.lat === undefined || p.lon === undefined || !Number.isFinite(p.lat) || !Number.isFinite(p.lon)) continue;
    const coord = p.elevationMeters === undefined ? [p.lon, p.lat] : [p.lon, p.lat, p.elevationMeters];
    if (lines.length === 0 || (p.segmentIndex ?? 0) !== segment) lines.push([coord]);
    else lines[lines.length - 1]!.push(coord);
    segment = p.segmentIndex ?? 0;
  }
  return lines;
}
