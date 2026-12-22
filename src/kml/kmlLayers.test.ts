import { describe, expect, it } from 'vitest';
import { readFixture } from '../test/helpers/fixtures';
import {
  EMPTY_PROJECT,
  addLayer,
  addPointFeature,
  addSource,
  addTrackFile,
  allLines,
  deleteFeatures,
  deleteSource,
  renameFeature,
  reorderFeature,
  renameSource,
  splitLineAt,
  splitTracks,
  exportKml,
  joinTracks,
  mergeLayers,
  moveLinePoint,
  removeLinePoint,
  moveTicked,
  openKml,
  type KmlProject,
} from './kmlLayers';

const route = readFixture('route-linestring.kml');
const twoFiles = () => openKml(openKml(EMPTY_PROJECT, route, 'a.kml').project, route, 'b.kml').project;
const tick = (p: KmlProject, pick: (layerIndex: number) => boolean): KmlProject => ({
  ...p,
  layers: p.layers.map((l, i) => ({ ...l, hidden: !pick(i) })),
});

describe('KML layers', () => {
  it('opens each file as layers, with style ids kept apart per file', () => {
    const p = twoFiles();
    expect(p.layers).toHaveLength(2);
    expect(p.layers[0]!.features[0]).toMatchObject({ name: 'Riverside loop', geom: 'Line' });
    expect(p.layers[0]!.features[0]!.coords).toHaveLength(5);
    expect(p.styles.join()).toContain('id="f1-route"');
    expect(p.styles.join()).toContain('id="f2-route"');
    expect(p.layers[1]!.features[0]!.xml).toContain('#f2-route');
  });

  it('refuses a file with a DTD, and broken XML', () => {
    expect(() => openKml(EMPTY_PROJECT, '<!DOCTYPE x><kml/>', 'x.kml')).toThrow();
    expect(() => openKml(EMPTY_PROJECT, '<kml><Document>', 'x.kml')).toThrow();
  });

  it('lists only web links from a NetworkLink file', () => {
    const kml = (href: string) => `<kml xmlns="http://www.opengis.net/kml/2.2"><Document><NetworkLink><Link><href>${href}</href></Link></NetworkLink></Document></kml>`;
    expect(openKml(EMPTY_PROJECT, kml('https://example.com/a.kml'), 'n.kml').links).toEqual(['https://example.com/a.kml']);
    expect(openKml(EMPTY_PROJECT, kml('javascript:alert(1)'), 'n.kml').links).toEqual([]);
  });

  it('merges ticked layers into a new layer in a file, or into an existing layer', () => {
    const p = twoFiles();
    const toNew = mergeLayers(tick(p, () => true), { source: p.sources[1]! });
    expect(toNew.layers).toHaveLength(1);
    expect(toNew.layers[0]).toMatchObject({ name: p.layers[0]!.name, source: p.sources[1] });
    expect(toNew.layers[0]!.features).toHaveLength(2);
    // Into a layer that is itself ticked: its items are not doubled.
    const intoTicked = mergeLayers(tick(p, () => true), { layerId: p.layers[1]!.id });
    expect(intoTicked.layers.map((l) => [l.id, l.features.length])).toEqual([[p.layers[1]!.id, 2]]);
    // Into an unticked layer.
    const intoOther = mergeLayers(tick(p, (i) => i === 0), { layerId: p.layers[1]!.id });
    expect(intoOther.layers.map((l) => [l.id, l.features.length])).toEqual([[p.layers[1]!.id, 2]]);
  });

  it('moves ticked items to a new layer in a file, or into an existing layer, and drops the emptied one', () => {
    const p = twoFiles();
    // Only the first layer is ticked, so only its item moves.
    const ticked = tick(p, (i) => i === 0);
    const toNew = moveTicked(ticked, { source: p.sources[1]! });
    expect(toNew.layers.map((l) => [l.source, l.name, l.features.length])).toEqual([
      [p.sources[1], p.layers[1]!.name, 1],
      [p.sources[1], 'New layer', 1],
    ]);
    const toExisting = moveTicked(ticked, { layerId: p.layers[1]!.id });
    expect(toExisting.layers).toHaveLength(1);
    // Moved into an unticked layer, which is shown again so the items do not vanish.
    expect(toExisting.layers[0]).toMatchObject({ hidden: false });
    expect(toExisting.layers[0]!.features).toHaveLength(2);
  });

  it('joins lines into a new "My tracks" layer in a file, or into an existing layer, and deletes features', () => {
    const p = twoFiles();
    const ids = allLines(p).map((x) => x.feature.id);
    const joined = joinTracks(p, ids, { source: p.sources[0]! });
    const mine = joined.layers.find((l) => l.name === 'My tracks')!;
    expect(mine).toMatchObject({ source: p.sources[0] });
    expect(mine.features[0]).toMatchObject({ name: 'My track', geom: 'Line' });
    expect(deleteFeatures(joined, ids).layers.map((l) => l.name)).toEqual(['My tracks']);
    const intoExisting = joinTracks(p, ids, { layerId: p.layers[1]!.id });
    expect(intoExisting.layers[1]!.features.map((f) => f.name)).toEqual(['Riverside loop', 'My track']);
  });

  it('splits picked lines into "Track pieces" in a file, and can remove the originals', () => {
    const p = twoFiles();
    const ids = allLines(p).map((x) => x.feature.id);
    // Two copies of one route: one shared piece.
    const { project: split, pieces } = splitTracks(p, ids, { source: p.sources[1]! }, 20, true);
    expect(pieces).toBe(1);
    expect(split.layers.map((l) => [l.source, l.name, l.features.length])).toEqual([[p.sources[1], 'Track pieces', 1]]);
    expect(split.layers[0]!.features[0]!.name).toBe('1. common: Riverside loop + Riverside loop');
  });

  it('exports a KML that opens again with the same layers', () => {
    const p = joinTracks(twoFiles(), allLines(twoFiles()).map((x) => x.feature.id), { source: 'b' }, 'Ride & <co>');
    const again = openKml(EMPTY_PROJECT, exportKml(p), 'merged.kml').project;
    expect(again.layers.map((l) => [l.name, l.features.length])).toEqual(p.layers.map((l) => [l.name, l.features.length]));
    expect(again.layers[2]!.features[0]!.name).toBe('Ride & <co>');
  });

  it('deletes one item, keeps the rest in order, and drops a layer whose last item goes (AV-1502)', () => {
    const p = openKml(EMPTY_PROJECT, readFixture('multi-segment.kml'), 'm.kml').project;
    const names = (q: KmlProject) => q.layers.map((l) => [l.name, l.features.map((f) => f.name)]);
    const [first, second] = p.layers[0]!.features;
    expect(names(deleteFeatures(p, [first!.id]))).toEqual([['Legs', [second!.name]], ['Three-part route', ['Café']]]);
    expect(names(deleteFeatures(p, [p.layers[1]!.features[0]!.id]))).toEqual([['Legs', [first!.name, second!.name]]]);
  });

  it('adds an empty file and a layer in it, which a later delete does not sweep away', () => {
    const p = addLayer(addSource(twoFiles()), 'New group 1');
    expect(p.sources.at(-1)).toBe('New group 1');
    expect(p.layers.at(-1)).toMatchObject({ name: 'New layer', source: 'New group 1', features: [] });
    expect(deleteFeatures(p, [allLines(p)[0]!.feature.id]).layers.at(-1)!.source).toBe('New group 1');
    expect(addSource(addSource(EMPTY_PROJECT)).sources).toEqual(['New group 1', 'New group 2']);
  });

  it('puts a new layer after its file\'s last layer, and deletes a file with its layers', () => {
    const p = twoFiles();
    const added = addLayer(p, p.sources[0]!);
    expect(added.layers.map((l) => l.source)).toEqual([p.sources[0], p.sources[0], p.sources[1]]);
    const gone = deleteSource(added, p.sources[0]!);
    expect(gone.sources).toEqual([p.sources[1]]);
    expect(gone.layers).toHaveLength(1);
  });

  it('renames a file with its layers, refusing an empty or taken name', () => {
    const p = twoFiles();
    const renamed = renameSource(p, p.sources[0]!, '  Rides  ');
    expect(renamed.sources[0]).toBe('Rides');
    expect(renamed.layers[0]!.source).toBe('Rides');
    expect(renameSource(p, p.sources[0]!, ' ')).toBe(p);
    expect(renameSource(p, p.sources[0]!, p.sources[1]!)).toBe(p);
  });
});

describe('a point placed by hand', () => {
  it('goes into the chosen layer, and is written as a KML point that opens again', () => {
    const p = addPointFeature(twoFiles(), { layerId: twoFiles().layers[0]!.id }, 'Camp & café', [1.5, 2.5]);
    const point = p.layers[0]!.features.at(-1)!;
    expect(point).toMatchObject({ geom: 'Point', name: 'Camp & café', coords: [[1.5, 2.5]] });
    const reopened = openKml(EMPTY_PROJECT, exportKml(p), 'out.kml').project;
    expect(reopened.layers.flatMap((l) => l.features).find((f) => f.name === 'Camp & café')).toMatchObject({ geom: 'Point', coords: [[1.5, 2.5]] });
  });
});

describe('splitting a line where it was pressed', () => {
  it('replaces it with two halves in its place, the first keeping its id', () => {
    const p = twoFiles();
    const { feature, layer } = allLines(p)[0]!;
    const mid = feature.coords![Math.floor(feature.coords!.length / 2)]!;
    const next = splitLineAt(p, feature.id, mid);
    const halves = next.layers.find((l) => l.id === layer.id)!.features.filter((f) => f.name.startsWith(feature.name));
    expect(halves.map((f) => f.name)).toEqual([`${feature.name} (1)`, `${feature.name} (2)`]);
    expect(halves[0]!.id).toBe(feature.id);
    expect(halves[0]!.coords!.at(-1)).toEqual(halves[1]!.coords![0]);
    expect(halves.every((f) => f.xml === undefined)).toBe(true);
    expect(splitLineAt(p, feature.id, feature.coords![0]!)).toBe(p);
  });
});

describe('reordering the items of a layer', () => {
  it('puts an item at a place in its own layer, stops at the ends, and the export follows', () => {
    const line = [[0, 0], [1, 1]];
    const p = addTrackFile(addTrackFile(EMPTY_PROJECT, 'a.gpx', 'A', [line, line, line]), 'b.gpx', 'B', [line]);
    const [first, , last] = p.layers[0]!.features;
    const names = (q: KmlProject) => q.layers[0]!.features.map((f) => f.name);
    const next = reorderFeature(p, first!.id, 1);
    expect(names(next)).toEqual(['A (2)', 'A (1)', 'A (3)']);
    expect(next.layers[1]).toBe(p.layers[1]);
    expect(names(reorderFeature(p, last!.id, -5))).toEqual(['A (3)', 'A (1)', 'A (2)']);
    expect(reorderFeature(p, last!.id, 9)).toBe(p);
    expect(names(openKml(EMPTY_PROJECT, exportKml(next), 'out.kml').project)).toEqual(names(next));
  });
});

describe('renaming an item', () => {
  it('renames an imported item in the export too, and one made here', () => {
    const opened = openKml(EMPTY_PROJECT, route, 'a.kml').project;
    const imported = opened.layers[0]!.features[0]!;
    let p = renameFeature(opened, imported.id, 'Café & <bar>');
    p = addPointFeature(p, { layerId: p.layers[0]!.id }, 'Old', [1, 2]);
    const made = p.layers[0]!.features.at(-1)!;
    p = renameFeature(p, made.id, 'New');

    const names = openKml(EMPTY_PROJECT, exportKml(p), 'out.kml').project.layers.flatMap((l) => l.features.map((f) => f.name));
    expect(names).toContain('Café & <bar>');
    expect(names).toContain('New');
    expect(names).not.toContain(imported.name);
  });
});

describe('editing the points of a line', () => {
  it('moves one point, keeping its altitude, and the export carries it with the placemark\'s style', () => {
    const p = openKml(EMPTY_PROJECT, route, 'a.kml').project;
    const line = p.layers[0]!.features[0]!;
    const next = moveLinePoint(p, line.id, 1, [2.5, 41.5]);
    const moved = [2.5, 41.5, ...line.coords![1]!.slice(2)];
    expect(next.layers[0]!.features[0]!.coords).toEqual(line.coords!.with(1, moved));
    expect(p.layers[0]!.features[0]).toBe(line);

    const saved = openKml(EMPTY_PROJECT, exportKml(next), 'out.kml').project.layers[0]!.features[0]!;
    expect(saved.coords).toEqual(line.coords!.with(1, moved));
    expect(saved.xml!.includes('styleUrl')).toBe(line.xml!.includes('styleUrl'));
  });

  it('removes one point, in the export too, and keeps two', () => {
    const p = openKml(EMPTY_PROJECT, route, 'a.kml').project;
    const { id, coords } = p.layers[0]!.features[0]!;
    let next = removeLinePoint(p, id, 1);
    expect(openKml(EMPTY_PROJECT, exportKml(next), 'o.kml').project.layers[0]!.features[0]!.coords).toEqual([coords![0], ...coords!.slice(2)]);
    next = removeLinePoint(removeLinePoint(next, id, 0), id, 0);
    expect(next.layers[0]!.features[0]!.coords).toHaveLength(2);
    expect(removeLinePoint(next, id, 0)).toBe(next);
  });

  it('splits at a numbered point, on the right pass of an out-and-back, and not at an end', () => {
    const coords = [[0, 0], [0, 1], [0, 2], [0, 1], [0, 0]];
    const p = addTrackFile(EMPTY_PROJECT, 'a.gpx', 'Out and back', [coords]);
    const { id } = p.layers[0]!.features[0]!;
    expect(splitLineAt(p, id, 3).layers[0]!.features.map((f) => f.coords)).toEqual([coords.slice(0, 4), coords.slice(3)]);
    expect(splitLineAt(p, id, 0)).toBe(p);
    expect(splitLineAt(p, id, 4)).toBe(p);
  });
});
