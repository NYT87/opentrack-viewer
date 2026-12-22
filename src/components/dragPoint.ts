import type { FeatureCollection } from 'geojson';
import type { Map as MapLibreMap, MapLayerMouseEvent, MapLayerTouchEvent, MapMouseEvent, MapTouchEvent } from 'maplibre-gl';
import { wrapLongitude } from './ActivityMap';

/** Pixels the pointer must travel before a press on a handle is a drag, not a selection. */
const DRAG_MIN = 4;
const MOVES = ['mousemove', 'touchmove'] as const;
const ENDS = ['mouseup', 'touchend', 'touchcancel'] as const;

export const lineData = (coordinates: number[][]): FeatureCollection =>
  ({ type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates } }] });

/**
 * Follows a press on a point's handle to its end: `onDrag` with each place,
 * `[lon, lat]`, then `onEnd` once, with the last one, or with none when the
 * press was not a drag or was cancelled.
 */
export function dragPoint(
  map: MapLibreMap,
  press: MapLayerMouseEvent | MapLayerTouchEvent,
  onDrag: (at: [number, number]) => void,
  onEnd: (at?: [number, number]) => void,
): void {
  // The drag moves the point, not the map, nor (with Shift) the zoom box.
  press.preventDefault();
  let at: [number, number] | undefined;
  const drag = (e: MapMouseEvent | MapTouchEvent) => {
    if (!at && Math.hypot(e.point.x - press.point.x, e.point.y - press.point.y) < DRAG_MIN) return;
    // Seven decimals are a centimetre.
    at = [Number(wrapLongitude(e.lngLat.lng).toFixed(7)), Number(e.lngLat.lat.toFixed(7))];
    onDrag(at);
  };
  const stop = (e: Event) => {
    for (const type of MOVES) map.off(type, drag);
    for (const type of ENDS) window.removeEventListener(type, stop);
    onEnd(e.type === 'touchcancel' ? undefined : at);
  };
  for (const type of MOVES) map.on(type, drag);
  // On the window: the button can be let go outside the map.
  for (const type of ENDS) window.addEventListener(type, stop);
}
