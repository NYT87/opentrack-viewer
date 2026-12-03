import { computeStreams, type Activity, type ActivityPoint } from '../domain/activity';
import { withDerivedStats } from '../domain/stats';
import { joinPieces } from './kmlGeometry';
import { allLines, type KmlProject } from './kmlLayers';

/** What the Route Builder's source list shows for a track that came from the KML layers page (AV-1504). */
export const KML_LAYERS_SOURCE = 'KML layers';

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
  const points: ActivityPoint[] = joinPieces(picked.map((f) => f.coords!)).map(([lon, lat, alt], index) => ({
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
