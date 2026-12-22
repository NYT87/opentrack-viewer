import { ActivityError } from '../domain/errors';
import { assertXmlInput, assertXmlStructure } from '../parsers/limits';
import { cutLine, joinPieces, splitCommon, type KmlCoord } from './kmlGeometry';

/**
 * The KML layers page's model: the folders of every KML file opened, as
 * layers of placemarks, and the operations on them (merge, split off, split
 * shared roads, join, delete). Every operation returns a new project and
 * leaves the old one alone.
 */
export type KmlGeom = 'Point' | 'Line' | 'Other';

export interface KmlFeature {
  id: number;
  name: string;
  geom: KmlGeom;
  /** `null` for geometry the page cannot draw (polygons, multi-geometry). */
  coords: KmlCoord[] | null;
  /** The original `<Placemark>`, written back as-is on export; absent for lines made here. */
  xml?: string;
  /** Unticked: not drawn, and not moved by Move. */
  hidden?: boolean;
}

export interface KmlLayer {
  id: number;
  name: string;
  /** The file it belongs to, one of `KmlProject.sources`. */
  source: string;
  /** Unticked: none of it drawn, and left out of Merge and Move. */
  hidden?: boolean;
  open?: boolean;
  features: KmlFeature[];
}

export interface KmlProject {
  layers: KmlLayer[];
  /** Shared `<Style>` and `<StyleMap>` elements, ids prefixed per file. */
  styles: string[];
  nextId: number;
  files: number;
  /** The files, in order: opened ones and new ones. A file can have no layers yet. */
  sources: string[];
}

export const EMPTY_PROJECT: KmlProject = { layers: [], styles: [], nextId: 1, files: 0, sources: [] };

const KML_NS = 'http://www.opengis.net/kml/2.2';

/** Line colours, by feature id. Hex so they convert to KML's `aabbggrr`. */
const PALETTE = ['#e6194b', '#3cb44b', '#4363d8', '#f58231', '#911eb4', '#42d4f4', '#f032e6', '#9a6324'];
export const lineColor = (id: number) => PALETTE[id % PALETTE.length]!;
/** Every point is drawn in this one colour. */
export const POINT_COLOR = '#1565c0';
const kmlColor = (hex: string) => `ff${hex.slice(5, 7)}${hex.slice(3, 5)}${hex.slice(1, 3)}`;

const childText = (el: Element, tag: string) =>
  [...el.children].find((c) => c.localName === tag)?.textContent?.trim() || undefined;
const parseCoords = (s: string): KmlCoord[] =>
  s.trim().split(/\s+/).map((t) => t.split(',').map(Number)).filter((c) => c.length >= 2 && c.every(Number.isFinite));
const escapeXml = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export interface OpenedKml {
  project: KmlProject;
  /** NetworkLink targets: the file holds only a link to data online, which a browser cannot fetch from here. */
  links: string[];
}

/**
 * Adds a KML file's folders to the project as layers, one per element that
 * holds placemarks. Style ids are prefixed per file so two files' styles
 * cannot collide on export.
 */
export function openKml(project: KmlProject, text: string, fileName: string): OpenedKml {
  assertXmlInput(text, 'invalid_kml_xml');
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.querySelector('parsererror')) throw new ActivityError('invalid_kml_xml', `${fileName} is not valid XML.`);
  assertXmlStructure(doc);

  const files = project.files + 1;
  let nextId = project.nextId;
  const pre = `f${files}-`;
  doc.querySelectorAll('Style[id], StyleMap[id]').forEach((s) => s.setAttribute('id', pre + s.getAttribute('id')));
  doc.querySelectorAll('styleUrl').forEach((u) => {
    const ref = u.textContent?.trim() ?? '';
    if (ref.startsWith('#')) u.textContent = `#${pre}${ref.slice(1)}`;
  });
  const ser = new XMLSerializer();
  const styles = [...doc.querySelectorAll('Document > Style, Document > StyleMap, kml > Style')].map((s) => ser.serializeToString(s));

  const root = doc.documentElement;
  const docName = childText(root.querySelector('Document') ?? root, 'name') ?? fileName;
  const groups = new Map<Element, Element[]>();
  doc.querySelectorAll('Placemark').forEach((pm) => {
    const folder = pm.parentElement ?? root;
    const group = groups.get(folder);
    if (group) group.push(pm);
    else groups.set(folder, [pm]);
  });

  const source = `${fileName} · ${docName}`;
  const layers: KmlLayer[] = [];
  for (const [folder, pms] of groups) {
    layers.push({
      id: nextId++,
      name: childText(folder, 'name') ?? docName,
      source,
      features: pms.map((pm) => {
        const multi = pm.querySelector('MultiGeometry');
        const ls = multi ? null : pm.querySelector('LineString coordinates');
        const pt = multi ? null : pm.querySelector('Point coordinates');
        const geom: KmlGeom = ls ? 'Line' : pt ? 'Point' : 'Other';
        const coords = ls || pt ? parseCoords((ls ?? pt)!.textContent ?? '') : null;
        const drawable = coords && coords.length >= (geom === 'Line' ? 2 : 1);
        return {
          id: nextId++,
          name: childText(pm, 'name') ?? '(unnamed)',
          geom: drawable ? geom : 'Other',
          coords: drawable ? coords : null,
          xml: ser.serializeToString(pm),
        };
      }),
    });
  }

  const links = [...doc.querySelectorAll('NetworkLink href')]
    .map((h) => h.textContent?.trim() ?? '')
    // Only web links are shown as links: a `javascript:` href in a file must not become clickable.
    .filter((h) => /^https?:\/\//i.test(h));

  return {
    project: withSource({ layers: [...project.layers, ...layers], styles: [...project.styles, ...styles], nextId, files, sources: project.sources }, source),
    links,
  };
}

export function allLines(project: KmlProject) {
  return project.layers.flatMap((layer) =>
    layer.features.filter((f) => f.geom === 'Line').map((feature) => ({ feature, layer })),
  );
}

function lineCoords(project: KmlProject, id: number): KmlCoord[] {
  const found = allLines(project).find((x) => x.feature.id === id);
  if (!found) throw new Error(`No line ${id}`);
  return found.feature.coords!;
}

/** The layer `target` names, making it first when it is a new layer in a group. */
function resolveTarget(project: KmlProject, target: MoveTarget, newLayerName: string): [KmlProject, number] {
  return 'source' in target ? [addLayer(project, target.source, newLayerName), project.nextId] : [project, target.layerId];
}

/** Adds features (ids already taken) to `target`; a new layer for them is named `newLayerName`. */
function addFeatures(project: KmlProject, target: MoveTarget, newLayerName: string, features: KmlFeature[]): KmlProject {
  const [p, layerId] = resolveTarget(project, target, newLayerName);
  return { ...p, layers: p.layers.map((l) => (l.id === layerId ? { ...l, open: true, features: [...l.features, ...features] } : l)) };
}

/** Lists `source` among the files, at the end, if it is not there yet. */
const withSource = (project: KmlProject, source: string): KmlProject =>
  project.sources.includes(source) ? project : { ...project, sources: [...project.sources, source] };

/** Drops the layers an operation emptied; a layer that was already empty (just added) stays. */
const dropEmptied = (before: KmlLayer[], after: KmlLayer[]) =>
  after.filter((l, i) => l.features.length > 0 || before[i]!.features.length === 0);

/**
 * A track file (GPX, TCX, FIT…) added as a file of its own with one layer, a
 * line per recorded segment. `lines` are KML coordinates, `[lon, lat, ele?]`.
 */
export function addTrackFile(project: KmlProject, fileName: string, name: string, lines: KmlCoord[][]): KmlProject {
  let nextId = project.nextId;
  const drawn = lines.filter((coords) => coords.length >= 2);
  const source = `${fileName} · ${name}`;
  const layer: KmlLayer = {
    id: nextId++,
    name,
    source,
    open: true,
    features: drawn.map((coords, i) => ({ id: nextId++, geom: 'Line', coords, name: drawn.length > 1 ? `${name} (${i + 1})` : name })),
  };
  return withSource({ ...project, nextId, files: project.files + 1, layers: [...project.layers, layer] }, source);
}

/** A new, empty group at the end of the list, named "New group N". */
export function addSource(project: KmlProject): KmlProject {
  let n = 1;
  while (project.sources.includes(`New group ${n}`)) n++;
  return withSource(project, `New group ${n}`);
}

/** A new, empty layer at the end of `source`'s layers. */
export function addLayer(project: KmlProject, source: string, name = 'New layer'): KmlProject {
  const layer: KmlLayer = { id: project.nextId, name, source, open: true, features: [] };
  const lastOfSource = project.layers.map((l) => l.source).lastIndexOf(source);
  const layers = [...project.layers];
  layers.splice(lastOfSource + 1 || layers.length, 0, layer);
  return { ...project, nextId: project.nextId + 1, layers };
}

export function deleteLayers(project: KmlProject, ids: number[]): KmlProject {
  return { ...project, layers: project.layers.filter((l) => !ids.includes(l.id)) };
}

/** Renames a file; an empty name, or one another file has, changes nothing. */
export function renameSource(project: KmlProject, from: string, to: string): KmlProject {
  const name = to.trim();
  if (!name || project.sources.includes(name)) return project;
  return {
    ...project,
    sources: project.sources.map((s) => (s === from ? name : s)),
    layers: project.layers.map((l) => (l.source === from ? { ...l, source: name } : l)),
  };
}

/** Removes a file and every layer in it. */
export function deleteSource(project: KmlProject, source: string): KmlProject {
  return { ...project, sources: project.sources.filter((s) => s !== source), layers: project.layers.filter((l) => l.source !== source) };
}

/** The ticked (shown) layers' items all go into `target`, and those layers are removed. */
export function mergeLayers(project: KmlProject, target: MoveTarget): KmlProject {
  const sel = project.layers.filter((l) => !l.hidden);
  if (!sel.length) return project;
  // A new layer takes the first ticked layer's name.
  const [p, layerId] = resolveTarget(project, target, sel[0]!.name);
  const features = sel.flatMap((l) => l.features);
  return {
    ...p,
    layers: p.layers
      .filter((l) => l.hidden || l.id === layerId)
      // A ticked target already has its own items among `features`.
      .map((l) => (l.id === layerId ? { ...l, hidden: false, open: true, features: l.hidden ? [...l.features, ...features] : features } : l)),
  };
}

/** Where ticked items go: an existing layer, or a new layer in a file. */
export type MoveTarget = { layerId: number } | { source: string };

/** Whether an item is ticked: shown, in a shown layer. */
const ticked = (l: KmlLayer, f: KmlFeature) => !l.hidden && !f.hidden;

/** The ticked items leave their layers for `target`; a layer they leave empty is dropped. */
export function moveTicked(project: KmlProject, target: MoveTarget): KmlProject {
  const items = project.layers.flatMap((l) => l.features.filter((f) => ticked(l, f)));
  if (!items.length) return project;
  const [p, layerId] = resolveTarget(project, target, 'New layer');
  const layers = p.layers.map((l) => {
    const kept = l.features.filter((f) => !ticked(l, f));
    return l.id === layerId ? { ...l, hidden: false, open: true, features: [...kept, ...items] } : { ...l, features: kept };
  });
  return { ...p, layers: dropEmptied(p.layers, layers) };
}

/** Puts an item at place `to` (from 0) among its layer's items; past an end, at that end. */
export function reorderFeature(project: KmlProject, id: number, to: number): KmlProject {
  const layer = project.layers.find((l) => l.features.some((f) => f.id === id));
  if (!layer) return project;
  const from = layer.features.findIndex((f) => f.id === id);
  const at = Math.max(0, Math.min(layer.features.length - 1, to));
  if (at === from) return project;
  const features = layer.features.filter((f) => f.id !== id);
  features.splice(at, 0, layer.features[from]!);
  return { ...project, layers: project.layers.map((l) => (l === layer ? { ...l, features } : l)) };
}

/** Renames an item; an imported one has its kept `<Placemark>` renamed too, so export carries the new name. */
export function renameFeature(project: KmlProject, id: number, name: string): KmlProject {
  const rename = (f: KmlFeature): KmlFeature => {
    if (f.id !== id) return f;
    if (!f.xml) return { ...f, name };
    const doc = new DOMParser().parseFromString(f.xml, 'application/xml');
    const pm = doc.documentElement;
    const el = [...pm.children].find((c) => c.localName === 'name') ?? pm.insertBefore(doc.createElementNS(pm.namespaceURI, 'name'), pm.firstChild);
    el.textContent = name;
    return { ...f, name, xml: new XMLSerializer().serializeToString(doc) };
  };
  return { ...project, layers: project.layers.map((l) => ({ ...l, features: l.features.map(rename) })) };
}

/** Removes features by id, and any layer left empty. */
export function deleteFeatures(project: KmlProject, ids: number[]): KmlProject {
  return { ...project, layers: dropEmptied(project.layers, project.layers.map((l) => ({ ...l, features: l.features.filter((f) => !ids.includes(f.id)) }))) };
}

/**
 * Splits the selected lines where they share a road, into `target` (a new
 * layer is "Track pieces"). Each piece is named after the tracks along it.
 */
export function splitTracks(project: KmlProject, ids: number[], target: MoveTarget, tol: number, removeOriginals: boolean): { project: KmlProject; pieces: number } {
  const src = allLines(project).filter((x) => ids.includes(x.feature.id));
  const ordered = ids.map((id) => src.find((x) => x.feature.id === id)!);
  const pieces = splitCommon(ordered.map((x) => x.feature.coords!), tol);
  let nextId = project.nextId;
  const features: KmlFeature[] = pieces.map((p, i) => {
    const names = p.sources.map((s) => ordered[s]!.feature.name);
    return { id: nextId++, geom: 'Line', coords: p.coords, name: `${i + 1}. ${names.length > 1 ? 'common: ' : ''}${names.join(' + ')}` };
  });
  let next = addFeatures({ ...project, nextId }, target, 'Track pieces', features);
  if (removeOriginals) next = deleteFeatures(next, ids);
  return { project: next, pieces: pieces.length };
}

/** A point placed by hand, `[lon, lat]`, added to `target` (a new layer is "My points"). */
export function addPointFeature(project: KmlProject, target: MoveTarget, name: string, at: KmlCoord): KmlProject {
  const point: KmlFeature = { id: project.nextId, geom: 'Point', coords: [at], name };
  return addFeatures({ ...project, nextId: project.nextId + 1 }, target, 'My points', [point]);
}

/** Gives a line other points; an imported line's kept `<Placemark>` follows, so export carries them. */
export function setLineCoords(project: KmlProject, id: number, coords: KmlCoord[]): KmlProject {
  const set = (f: KmlFeature): KmlFeature => {
    if (f.id !== id || f.geom !== 'Line') return f;
    if (!f.xml) return { ...f, coords };
    const doc = new DOMParser().parseFromString(f.xml, 'application/xml');
    doc.querySelector('LineString coordinates')!.textContent = coords.map((c) => c.join(',')).join(' ');
    return { ...f, coords, xml: new XMLSerializer().serializeToString(doc) };
  };
  return { ...project, layers: project.layers.map((l) => ({ ...l, features: l.features.map(set) })) };
}

/** Moves one point of a line, keeping its altitude. */
export const moveLinePoint = (project: KmlProject, id: number, index: number, [lon, lat]: [number, number]): KmlProject =>
  setLineCoords(project, id, lineCoords(project, id).map((c, i) => (i === index ? [lon, lat, ...c.slice(2)] : c)));

/** Takes one point out of a line, its neighbours joined. Unchanged when the line has only two. */
export function removeLinePoint(project: KmlProject, id: number, index: number): KmlProject {
  const coords = lineCoords(project, id);
  return coords.length > 2 && coords[index] ? setLineCoords(project, id, coords.filter((_, i) => i !== index)) : project;
}

/**
 * Splits a line in two in its own layer, where the place `at` falls on it or at
 * its point number `at` (a track can pass one place twice): the first half
 * keeps its id, the second takes a new one. Unchanged when `at` is at an end.
 */
export function splitLineAt(project: KmlProject, id: number, at: KmlCoord | number): KmlProject {
  let nextId = project.nextId;
  const layers = project.layers.map((l) => {
    const i = l.features.findIndex((f) => f.id === id && f.geom === 'Line');
    const f = l.features[i];
    const halves = f?.coords && (typeof at !== 'number' ? cutLine(f.coords, at)
      : at > 0 && at < f.coords.length - 1 ? [f.coords.slice(0, at + 1), f.coords.slice(at)] : undefined);
    if (!f || !halves) return l;
    // The file's own placemark no longer matches either half, so neither keeps it.
    const pieces: KmlFeature[] = halves.map((coords, k) => ({ id: k === 0 ? f.id : nextId++, geom: 'Line', coords, name: `${f.name} (${k + 1})`, hidden: f.hidden }));
    return { ...l, features: [...l.features.slice(0, i), ...pieces, ...l.features.slice(i + 1)] };
  });
  return nextId === project.nextId ? project : { ...project, layers, nextId };
}

/** Joins the selected lines, in the order picked, into one track added to `target` (a new layer is "My tracks"). */
export function joinTracks(project: KmlProject, ids: number[], target: MoveTarget, name = 'My track'): KmlProject {
  const coords = joinPieces(ids.map((id) => lineCoords(project, id)));
  const track: KmlFeature = { id: project.nextId, geom: 'Line', coords, name };
  return addFeatures({ ...project, nextId: project.nextId + 1 }, target, 'My tracks', [track]);
}

/** One KML document: every layer as a folder, every file's styles at the top. */
export function exportKml(project: KmlProject, name = 'Merged'): string {
  const body = project.layers
    .map((l) => {
      const placemarks = l.features.map((f) =>
        f.xml ??
        (f.geom === 'Point'
          ? `<Placemark><name>${escapeXml(f.name)}</name><Point><coordinates>${f.coords![0]!.join(',')}</coordinates></Point></Placemark>`
          : `<Placemark><name>${escapeXml(f.name)}</name><Style><LineStyle><color>${kmlColor(lineColor(f.id))}</color><width>4</width></LineStyle></Style>` +
          `<LineString><tessellate>1</tessellate><coordinates>${f.coords!.map((c) => c.join(',')).join(' ')}</coordinates></LineString></Placemark>`),
      );
      return `<Folder><name>${escapeXml(l.name)}</name>\n${placemarks.join('\n')}\n</Folder>`;
    })
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="${KML_NS}"><Document><name>${escapeXml(name)}</name>\n${project.styles.join('\n')}\n${body}\n</Document></kml>`;
}
