import { useEffect, useRef, useState } from 'react';
import { Map as MapLibreMap, NavigationControl, Popup, type GeoJSONSource, type MapLayerMouseEvent } from 'maplibre-gl';
import type { FeatureCollection } from 'geojson';
// Importing ActivityMap also registers MapLibre's worker URL and its CSS, which this map needs as much.
import { DEFAULT_BASEMAP_STYLE, fitToBounds, withBasemapVisibility, wrapLongitude } from './ActivityMap';
import { POINT_COLOR } from '../kml/kmlLayers';

const SOURCE = 'kml-features';
const LINE_LAYER = 'kml-lines';
const POINT_LAYER = 'kml-points';
const MARKER_SOURCE = 'kml-marker';
const MARKER_LAYER = 'kml-marker-point';
const NO_MARKER: FeatureCollection = { type: 'FeatureCollection', features: [] };
const markerData = (at?: [number, number]): FeatureCollection =>
  at ? { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: at } }] } : NO_MARKER;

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
}

/** The KML layers page's map: every visible line and point, with a press on a line to select it. */
export function KmlMap({ data, basemapEnabled, view, onLineClick, onPointClick, onContextMenu, marker, centerOn }: KmlMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const [ready, setReady] = useState(false);
  const markerRef = useRef(marker);
  const clickRef = useRef(onLineClick);
  const pointRef = useRef(onPointClick);
  const contextRef = useRef(onContextMenu);
  useEffect(() => {
    clickRef.current = onLineClick;
    pointRef.current = onPointClick;
    contextRef.current = onContextMenu;
  }, [onLineClick, onPointClick, onContextMenu]);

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
      map.on('click', LINE_LAYER, (event: MapLayerMouseEvent) => {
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
      for (const layer of [LINE_LAYER, POINT_LAYER]) {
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
