import { useEffect, useRef, useState } from 'react';
import { Map as MapLibreMap, NavigationControl, type GeoJSONSource, type MapLayerMouseEvent } from 'maplibre-gl';
import type { FeatureCollection } from 'geojson';
// Importing ActivityMap also registers MapLibre's worker URL and its CSS, which this map needs as much.
import { DEFAULT_BASEMAP_STYLE, fitToBounds, withBasemapVisibility } from './ActivityMap';
import { POINT_COLOR } from '../kml/kmlLayers';

const SOURCE = 'kml-features';
const LINE_LAYER = 'kml-lines';
const POINT_LAYER = 'kml-points';

export interface KmlMapProps {
  /** Lines carry `id`, `color` and `selected`; points carry nothing the map reads. */
  data: FeatureCollection;
  basemapEnabled: boolean;
  /** Where to look: a new `key` moves the camera to `box` ([west, south, east, north]). */
  view?: { key: number; box: [number, number, number, number] };
  onLineClick: (id: number) => void;
}

/** The KML layers page's map: every visible line and point, with a press on a line to select it. */
export function KmlMap({ data, basemapEnabled, view, onLineClick }: KmlMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const [ready, setReady] = useState(false);
  const clickRef = useRef(onLineClick);
  useEffect(() => {
    clickRef.current = onLineClick;
  }, [onLineClick]);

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
      map.on('click', LINE_LAYER, (event: MapLayerMouseEvent) => {
        const id = event.features?.[0]?.properties?.id;
        if (typeof id === 'number') clickRef.current(id);
      });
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

  return (
    <div className="map" data-testid="kml-map">
      <div ref={containerRef} className="map__canvas" />
    </div>
  );
}
