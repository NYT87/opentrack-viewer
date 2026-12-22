import { useEffect, useRef, useState } from 'react';
import { Map as MapLibreMap, NavigationControl, Popup, type GeoJSONSource, type MapLayerMouseEvent, type MapLayerTouchEvent } from 'maplibre-gl';
import type { FeatureCollection } from 'geojson';
// Importing ActivityMap also registers MapLibre's worker URL and its CSS, which this map needs as much.
import { DEFAULT_BASEMAP_STYLE, fitToBounds, nearestCoordinateIndex, withBasemapVisibility, wrapLongitude } from './ActivityMap';
import { dragPoint, lineData } from './dragPoint';
import type { KmlCoord } from '../kml/kmlGeometry';
import { POINT_COLOR } from '../kml/kmlLayers';

const SOURCE = 'kml-features';
const LINE_LAYER = 'kml-lines';
const POINT_LAYER = 'kml-points';
const MARKER_SOURCE = 'kml-marker';
const MARKER_LAYER = 'kml-marker-point';
const HANDLE_SOURCE = 'kml-handles';
const HANDLE_LAYER = 'kml-handle-points';
/** The selected point, or while it is dragged the line to its neighbours. */
const GRAB_SOURCE = 'kml-grab';
const NO_MARKER: FeatureCollection = { type: 'FeatureCollection', features: [] };
const markerData = (at?: [number, number]): FeatureCollection =>
  at ? { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: at } }] } : NO_MARKER;

const selectedData = (edit?: KmlMapEdit) => markerData(edit?.coords[edit.selected ?? -1] as [number, number] | undefined);

/** A line whose points are being edited: a handle on each, pressed to select it and dragged to move it. */
export interface KmlMapEdit {
  coords: KmlCoord[];
  selected?: number;
  onSelect: (index: number) => void;
  onMove: (index: number, at: [number, number]) => void;
}

export interface KmlMapProps {
  /** Lines carry `id`, `color` and `selected`; points carry `name`, shown when pressed. */
  data: FeatureCollection;
  basemapEnabled: boolean;
  /** Where to look: a new `key` moves the camera to `box` ([west, south, east, north]). */
  view?: { key: number; box: [number, number, number, number] };
  onLineClick: (id: number) => void;
  /** A press on a point, with its `id`. */
  onPointClick?: (id: number) => void;
  /** A right-click (or long press) on the map, with the place, `[lon, lat]`, and the line under it if any. */
  onContextMenu?: (at: [number, number], lineId?: number) => void;
  /** AV-1503. A place to mark, drawn as the viewer's map marker is (the elevation chart's cursor); none when left out. */
  marker?: [number, number];
  /** Centres the map here, `[lon, lat]`, keeping the zoom, each time a new one is given. */
  centerOn?: [number, number];
  edit?: KmlMapEdit;
}

/** The KML layers page's map: every visible line and point, with a press on a line to select it. */
export function KmlMap({ data, basemapEnabled, view, onLineClick, onPointClick, onContextMenu, marker, centerOn, edit }: KmlMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const [ready, setReady] = useState(false);
  const markerRef = useRef(marker);
  const clickRef = useRef(onLineClick);
  const pointRef = useRef(onPointClick);
  const contextRef = useRef(onContextMenu);
  const editRef = useRef(edit);
  useEffect(() => {
    editRef.current = edit;
    clickRef.current = onLineClick;
    pointRef.current = onPointClick;
    contextRef.current = onContextMenu;
  }, [onLineClick, onPointClick, onContextMenu, edit]);

  useEffect(() => {
    const map = new MapLibreMap({
      container: containerRef.current!,
      style: withBasemapVisibility(DEFAULT_BASEMAP_STYLE, basemapEnabled),
      center: [0, 20],
      zoom: 1,
      attributionControl: { compact: true },
    });
    mapRef.current = map;
    map.addControl(new NavigationControl({ showCompass: false }), 'top-right');
    map.on('load', () => {
      map.addSource(SOURCE, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      map.addLayer({
        id: LINE_LAYER,
        type: 'line',
        source: SOURCE,
        filter: ['==', ['geometry-type'], 'LineString'],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': ['case', ['get', 'selected'], '#ffd600', ['get', 'color']],
          'line-width': ['case', ['get', 'selected'], 8, 4],
          'line-opacity': 0.9,
        },
      });
      map.addLayer({
        id: POINT_LAYER,
        type: 'circle',
        source: SOURCE,
        filter: ['==', ['geometry-type'], 'Point'],
        paint: { 'circle-radius': 5, 'circle-color': POINT_COLOR, 'circle-stroke-color': '#fff', 'circle-stroke-width': 1 },
      });
      map.addSource(MARKER_SOURCE, { type: 'geojson', data: markerData(markerRef.current) });
      map.addLayer({
        id: MARKER_LAYER,
        type: 'circle',
        source: MARKER_SOURCE,
        paint: { 'circle-radius': 6, 'circle-color': '#e6edf3', 'circle-stroke-color': '#0b0f14', 'circle-stroke-width': 2 },
      });
      map.addSource(HANDLE_SOURCE, { type: 'geojson', data: NO_MARKER });
      map.addLayer({
        id: HANDLE_LAYER,
        type: 'circle',
        source: HANDLE_SOURCE,
        // A light rim: a dark one merges into a black band over the line where the points are close together.
        paint: { 'circle-radius': 5, 'circle-color': '#fff', 'circle-stroke-color': '#ffd600', 'circle-stroke-width': 1.5 },
      });
      map.addSource(GRAB_SOURCE, { type: 'geojson', data: NO_MARKER });
      map.addLayer({ id: 'kml-grab-line', type: 'line', source: GRAB_SOURCE, paint: { 'line-color': '#d50000', 'line-width': 3 } });
      map.addLayer({
        id: 'kml-grab-point',
        type: 'circle',
        source: GRAB_SOURCE,
        paint: { 'circle-radius': 7, 'circle-color': '#d50000', 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 },
      });
      const grab = (event: MapLayerMouseEvent | MapLayerTouchEvent) => {
        const { originalEvent } = event;
        const { coords, onSelect } = editRef.current ?? {};
        if (!coords || !onSelect || ('button' in originalEvent ? originalEvent.button !== 0 : originalEvent.touches.length > 1)) return;
        // Handles overlap when zoomed out: the one nearest the press, not the one drawn on top.
        const under = (event.features ?? []).map((f) => f.properties.index as number);
        const index = under[nearestCoordinateIndex(under.map((i) => coords[i] ?? []), [wrapLongitude(event.lngLat.lng), event.lngLat.lat]) ?? 0];
        if (index === undefined) return;
        onSelect(index);
        const preview = (data: FeatureCollection) => (map.getSource(GRAB_SOURCE) as GeoJSONSource).setData(data);
        dragPoint(
          map,
          event,
          (at) => preview(lineData([...coords.slice(Math.max(0, index - 1), index), at, ...coords.slice(index + 1, index + 2)])),
          (at) => {
            if (!mapRef.current) return;
            if (at) editRef.current?.onMove(index, at);
            else preview(selectedData(editRef.current));
          },
        );
      };
      map.on('mousedown', HANDLE_LAYER, grab);
      map.on('touchstart', HANDLE_LAYER, grab);
      map.on('click', LINE_LAYER, (event: MapLayerMouseEvent) => {
        // A press on a handle is the point's, not its line's.
        if (editRef.current && map.queryRenderedFeatures(event.point, { layers: [HANDLE_LAYER] }).length > 0) return;
        const id = event.features?.[0]?.properties?.id;
        if (typeof id === 'number') clickRef.current(id);
      });
      map.on('click', POINT_LAYER, (event: MapLayerMouseEvent) => {
        const point = event.features?.[0];
        const id = point?.properties?.id;
        if (typeof id === 'number') pointRef.current?.(id);
        const name = point?.properties?.name;
        if (point?.geometry.type !== 'Point' || typeof name !== 'string' || !name) return;
        // setText, not setHTML: the name comes from the file.
        new Popup({ offset: 8 }).setLngLat(point.geometry.coordinates as [number, number]).setText(name).addTo(map);
      });
      map.on('contextmenu', (event) => {
        event.preventDefault();
        const lineId = map.queryRenderedFeatures(event.point, { layers: [LINE_LAYER] })[0]?.properties?.id;
        contextRef.current?.([wrapLongitude(event.lngLat.lng), event.lngLat.lat], typeof lineId === 'number' ? lineId : undefined);
      });
      for (const layer of [LINE_LAYER, POINT_LAYER, HANDLE_LAYER]) {
        map.on('mouseenter', layer, () => { map.getCanvas().style.cursor = 'pointer'; });
        map.on('mouseleave', layer, () => { map.getCanvas().style.cursor = ''; });
      }
      setReady(true);
    });
    return () => {
      map.remove();
      mapRef.current = null;
    };
    // Basemap changes are applied in place below, not by recreating the map.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    (map.getSource(SOURCE) as GeoJSONSource | undefined)?.setData(data);
  }, [data, ready]);

  const editCoords = edit?.coords;
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    (map.getSource(HANDLE_SOURCE) as GeoJSONSource | undefined)?.setData({
      type: 'FeatureCollection',
      features: (editCoords ?? []).map((coordinates, index) => ({ type: 'Feature', properties: { index }, geometry: { type: 'Point', coordinates } })),
    });
  }, [editCoords, ready]);

  const editSelected = edit?.selected;
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    (map.getSource(GRAB_SOURCE) as GeoJSONSource | undefined)?.setData(selectedData(editRef.current));
  }, [editCoords, editSelected, ready]);

  useEffect(() => {
    markerRef.current = marker;
    const map = mapRef.current;
    if (!map || !ready) return;
    (map.getSource(MARKER_SOURCE) as GeoJSONSource | undefined)?.setData(markerData(marker));
  }, [marker, ready]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    for (const layer of DEFAULT_BASEMAP_STYLE.layers) {
      if (layer.type !== 'background') map.setLayoutProperty(layer.id, 'visibility', basemapEnabled ? 'visible' : 'none');
    }
  }, [basemapEnabled, ready]);

  useEffect(() => {
    const map = mapRef.current;
    if (map && ready && view) fitToBounds(map, view.box, 300);
  }, [view, ready]);

  useEffect(() => {
    const map = mapRef.current;
    if (map && ready && centerOn) map.easeTo({ center: centerOn, duration: 300 });
  }, [centerOn, ready]);

  return (
    <div className="map" data-testid="kml-map">
      <div ref={containerRef} className="map__canvas" />
    </div>
  );
}
