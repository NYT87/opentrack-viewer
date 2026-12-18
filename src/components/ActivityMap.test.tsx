import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { FakeMap, latestMap, resetMapLibreMock, setWorkerUrl } from '../test/helpers/maplibreMock';

// jsdom provides no WebGL context, so the real MapLibre Map cannot be created.
vi.mock('maplibre-gl', async () => {
  const { FakeMap: Fake, setWorkerUrl } = await import('../test/helpers/maplibreMock');
  return {
    default: { Map: Fake, NavigationControl: class {}, ScaleControl: class { setUnit() {} }, setWorkerUrl },
    Map: Fake,
    NavigationControl: class {}, ScaleControl: class { setUnit() {} },
    setWorkerUrl,
  };
});

vi.mock('maplibre-gl/dist/maplibre-gl.css', () => ({}));

const { ActivityMap, DEFAULT_BASEMAP_STYLE } = await import('./ActivityMap');
const { activityToRouteGeoJSON, pointToGeoJSON } = await import('../domain/geojson');
const { makeActivity } = await import('../test/helpers/activity');

const route = activityToRouteGeoJSON(
  makeActivity([
    { lat: 51.5, lon: -0.3 },
    { lat: 51.7, lon: -0.1 },
    { lat: 51.9, lon: 0.2 },
  ]),
);
const emptyMarker = pointToGeoJSON(undefined);

const renderMap = (props: Partial<Parameters<typeof ActivityMap>[0]> = {}) =>
  render(<ActivityMap route={route} marker={emptyMarker} basemapEnabled {...props} />);

describe('ActivityMap (AV-302/AV-303)', () => {
  beforeEach(() => {
    resetMapLibreMock();
  });

  it('initializes a map and installs the route layers once the style loads', () => {
    renderMap();
    const map = latestMap();

    act(() => map.completeStyleLoad());

    expect(map.sources.has('activity-route')).toBe(true);
    expect(map.layers.map((layer) => layer.id)).toContain('activity-route-line');
  });

  it('centres on a place each time one is given, and not otherwise', () => {
    const { rerender } = renderMap();
    const map = latestMap();
    act(() => map.completeStyleLoad());
    const before = map.easeToCalls.length;
    rerender(<ActivityMap route={route} marker={emptyMarker} basemapEnabled centerOn={{ lat: 51.7, lon: -0.1 }} />);
    expect(map.easeToCalls.slice(before)).toEqual([{ center: [-0.1, 51.7], duration: 300 }]);
    rerender(<ActivityMap route={route} marker={emptyMarker} basemapEnabled centerOn={{ lat: 51.7, lon: -0.1 }} />);
    expect(map.easeToCalls.length).toBe(before + 2);
  });

  it('fits the map to the route bounds', () => {
    renderMap();
    const map = latestMap();

    act(() => map.completeStyleLoad());

    expect(map.fitBoundsCalls).toHaveLength(1);
    expect(map.fitBoundsCalls[0]?.[0]).toEqual([-0.3, 51.5, 0.2, 51.9]);
  });

  it('re-fits the route when the canvas resizes', () => {
    // Regression: the map is laid out before the elevation chart mounts, so the
    // canvas shrinks right after the first fit and left the track clipped off
    // the bottom of the viewport.
    renderMap();
    const map = latestMap();
    act(() => map.completeStyleLoad());
    expect(map.fitBoundsCalls).toHaveLength(1);

    act(() => map.emit('resize'));

    expect(map.fitBoundsCalls).toHaveLength(2);
    expect(map.fitBoundsCalls[1]?.[0]).toEqual([-0.3, 51.5, 0.2, 51.9]);
  });

  it('stops re-fitting once the user has moved the camera', () => {
    renderMap();
    const map = latestMap();
    act(() => map.completeStyleLoad());

    // Only user-initiated moves carry an originalEvent; our own fitBounds does not.
    act(() => map.emit('zoomstart', {}));
    act(() => map.emit('resize'));
    expect(map.fitBoundsCalls).toHaveLength(2);

    act(() => map.emit('dragstart', { originalEvent: new MouseEvent('mousedown') }));
    act(() => map.emit('resize'));
    expect(map.fitBoundsCalls).toHaveLength(2);
  });

  it('resumes automatic fitting when a new activity is loaded', () => {
    const { rerender } = renderMap();
    const map = latestMap();
    act(() => map.completeStyleLoad());
    act(() => map.emit('dragstart', { originalEvent: new MouseEvent('mousedown') }));

    const other = activityToRouteGeoJSON(
      makeActivity([
        { lat: 40.1, lon: -3.7 },
        { lat: 40.2, lon: -3.6 },
      ]),
    );
    rerender(<ActivityMap route={other} marker={emptyMarker} basemapEnabled />);
    act(() => map.emit('resize'));

    expect(map.fitBoundsCalls.length).toBeGreaterThan(2);
  });

  it('centers instead of fitting when the route has zero-area bounds', () => {
    const stationary = activityToRouteGeoJSON(
      makeActivity([
        { lat: 51.5, lon: -0.1 },
        { lat: 51.5, lon: -0.1 },
      ]),
    );

    renderMap({ route: stationary });
    const map = latestMap();
    act(() => map.completeStyleLoad());

    expect(map.fitBoundsCalls).toHaveLength(0);
    expect(map.easeToCalls).toHaveLength(1);
  });

  it('hides the basemap layers when the basemap is disabled (AV-803)', () => {
    renderMap({ basemapEnabled: false });
    const style = latestMap().options.style as { layers: { id: string; layout?: unknown }[] };

    // Applied before construction, so a disabled basemap fetches no tiles at all.
    expect(style.layers.find((layer) => layer.id === 'osm')?.layout).toMatchObject({
      visibility: 'none',
    });
    expect(style.layers.find((layer) => layer.id === 'background')?.layout).toBeUndefined();
  });

  it('ships a basemap with street-level tiles', () => {
    // Regression: the previous default (MapLibre demo tiles) stops at zoom 5,
    // so a fitted route rendered over a blank background.
    const source = DEFAULT_BASEMAP_STYLE.sources.osm;

    expect(source).toMatchObject({ type: 'raster', maxzoom: 19 });
    expect(DEFAULT_BASEMAP_STYLE.layers.map((layer) => layer.id)).toContain('osm');
  });

  it('never swaps the style when the basemap is toggled', () => {
    // Regression: MapLibre 6.6 terminates its worker on setStyle and never
    // respawns it, so every GeoJSON source stops loading and the route silently
    // disappears. Toggling layer visibility avoids setStyle entirely and keeps
    // the route on screen across the toggle.
    const { rerender } = renderMap();
    const map = latestMap();
    act(() => map.completeStyleLoad());

    rerender(<ActivityMap route={route} marker={emptyMarker} basemapEnabled={false} />);

    expect(map.setStyleCalls).toBe(0);
    expect(map.layoutProperties.osm).toBe('none');
    expect(map.sources.has('activity-route')).toBe(true);

    rerender(<ActivityMap route={route} marker={emptyMarker} basemapEnabled />);
    expect(map.layoutProperties.osm).toBe('visible');
  });

  it('ignores errors raised by its own GeoJSON sources', () => {
    renderMap();
    const map = latestMap();
    act(() => map.completeStyleLoad());

    act(() => map.emit('error', { sourceId: 'activity-route', error: new Error('nope') }));

    expect(screen.queryByText(/basemap unavailable/i)).not.toBeInTheDocument();
  });

  it('keeps the activity when the basemap fails to load', () => {
    renderMap();
    const map = latestMap();
    act(() => map.completeStyleLoad());

    act(() => map.emit('error', { error: new Error('tiles unreachable') }));

    expect(screen.getByRole('status')).toHaveTextContent(/basemap unavailable/i);
    expect(map.sources.has('activity-route')).toBe(true);
  });

  it('reports the nearest coordinate index on route hover (AV-603)', () => {
    const onRouteHover = vi.fn();
    renderMap({ onRouteHover });
    const map = latestMap();
    act(() => map.completeStyleLoad());

    map.queryRenderedFeatures.mockReturnValue([
      {
        properties: { featureIndex: 0 },
        geometry: { type: 'LineString', coordinates: [[-0.3, 51.5], [-0.1, 51.7], [0.2, 51.9]] },
      },
    ]);

    act(() =>
      map.emit(
        'mousemove',
        { point: { x: 10, y: 10 }, lngLat: { lng: -0.11, lat: 51.69 } },
        'activity-route-line',
      ),
    );

    // Resolved to the activity point index, not the coordinate index.
    expect(onRouteHover).toHaveBeenCalledWith(1);
  });

  it('resolves a hover on a later segment to the right activity point', () => {
    // Regression: with one feature per segment, a coordinate index alone is
    // ambiguous — it must be resolved against the feature that was hit.
    const segmented = activityToRouteGeoJSON(
      makeActivity([
        { lat: 51.5, lon: -0.3, segmentIndex: 0 },
        { lat: 51.6, lon: -0.2, segmentIndex: 0 },
        { lat: 48.85, lon: 2.35, segmentIndex: 1 },
        { lat: 48.86, lon: 2.36, segmentIndex: 1 },
      ]),
    );
    const onRouteHover = vi.fn();
    renderMap({ route: segmented, onRouteHover });
    const map = latestMap();
    act(() => map.completeStyleLoad());

    map.queryRenderedFeatures.mockReturnValue([
      {
        properties: { featureIndex: 1 },
        geometry: { type: 'LineString', coordinates: [[2.35, 48.85], [2.36, 48.86]] },
      },
    ]);

    act(() =>
      map.emit(
        'mousemove',
        { point: { x: 5, y: 5 }, lngLat: { lng: 2.36, lat: 48.859 } },
        'activity-route-line',
      ),
    );

    expect(onRouteHover).toHaveBeenCalledWith(3);
  });

  it('finds the nearest point in the run as given, not in the tile copy MapLibre reports (AV-1108, review)', () => {
    // Regression: the feature under the pointer carries the tile's geometry,
    // clipped at the tile's edge and simplified for the zoom. Here it has lost
    // the middle coordinate; an index into it would name the wrong point.
    const onRouteHover = vi.fn();
    const onRouteClick = vi.fn();
    renderMap({ onRouteHover, onRouteClick });
    const map = latestMap();
    act(() => map.completeStyleLoad());

    map.queryRenderedFeatures.mockReturnValue([
      {
        properties: { featureIndex: 0 },
        geometry: { type: 'LineString', coordinates: [[-0.3, 51.5], [0.2, 51.9]] },
      },
    ]);
    const nearMiddle = { point: { x: 10, y: 10 }, lngLat: { lng: -0.11, lat: 51.69 } };
    act(() => map.emit('mousemove', nearMiddle, 'activity-route-line'));
    act(() => map.emit('click', nearMiddle, 'activity-route-line'));

    expect(onRouteHover).toHaveBeenCalledWith(1);
    expect(onRouteClick).toHaveBeenCalledWith(1);
  });

  it('clears the hover when the pointer leaves the route', () => {
    const onRouteHover = vi.fn();
    renderMap({ onRouteHover });
    const map = latestMap();
    act(() => map.completeStyleLoad());

    act(() => map.emit('mouseleave', undefined, 'activity-route-line'));

    expect(onRouteHover).toHaveBeenCalledWith(undefined);
  });

  it('overrides the MapLibre worker URL with a bundled asset', () => {
    // Regression: MapLibre derives its worker URL from `import.meta.url` at
    // runtime, so a bundler never emits the file. The resulting 404 leaves a
    // dead worker that still draws raster tiles but never tiles a GeoJSON
    // source, so the route line vanishes with no error anywhere.
    expect(setWorkerUrl).toHaveBeenCalledTimes(1);
    expect(setWorkerUrl.mock.calls[0]?.[0]).toEqual(expect.stringContaining('maplibre-gl-worker'));
  });

  it('draws the focused section over a dimmed full route (AV-604)', () => {
    const focus = activityToRouteGeoJSON(
      makeActivity([
        { lat: 51.6, lon: -0.2 },
        { lat: 51.7, lon: -0.1 },
      ]),
    );

    const { rerender } = renderMap();
    const map = latestMap();
    act(() => map.completeStyleLoad());
    expect(map.paintProperties['activity-route-line.line-opacity']).toBe(1);

    rerender(
      <ActivityMap route={route} focusRoute={focus} marker={emptyMarker} basemapEnabled />,
    );

    // The whole route stays visible, dimmed, so the section keeps its context.
    expect(map.paintProperties['activity-route-line.line-opacity']).toBeLessThan(1);
    const data = map.getSource('activity-focus')?.data as { features: unknown[] };
    expect(data.features).toHaveLength(1);
  });

  it('fits the map to the focused section (AV-604)', () => {
    const focus = activityToRouteGeoJSON(
      makeActivity([
        { lat: 51.6, lon: -0.2 },
        { lat: 51.7, lon: -0.1 },
      ]),
    );

    const { rerender } = renderMap();
    const map = latestMap();
    act(() => map.completeStyleLoad());
    const fitsBefore = map.fitBoundsCalls.length;

    rerender(
      <ActivityMap route={route} focusRoute={focus} marker={emptyMarker} basemapEnabled />,
    );

    expect(map.fitBoundsCalls.length).toBe(fitsBefore + 1);
    expect(map.fitBoundsCalls.at(-1)?.[0]).toEqual([-0.2, 51.6, -0.1, 51.7]);
  });

  it('leaves the map alone after the reader moves it (AV-604)', () => {
    const focus = activityToRouteGeoJSON(
      makeActivity([
        { lat: 51.6, lon: -0.2 },
        { lat: 51.7, lon: -0.1 },
      ]),
    );

    const { rerender } = renderMap();
    const map = latestMap();
    act(() => map.completeStyleLoad());
    rerender(
      <ActivityMap route={route} focusRoute={focus} marker={emptyMarker} basemapEnabled />,
    );

    // The reader pans away, then something incidental resizes the map.
    act(() => map.emit('dragstart', { originalEvent: new MouseEvent('mousedown') }));
    const fitsAfterFocus = map.fitBoundsCalls.length;
    act(() => map.emit('resize'));

    expect(map.fitBoundsCalls.length).toBe(fitsAfterFocus);
  });

  it('restores the full route when the focus is cleared (AV-604)', () => {
    const focus = activityToRouteGeoJSON(
      makeActivity([
        { lat: 51.6, lon: -0.2 },
        { lat: 51.7, lon: -0.1 },
      ]),
    );

    const { rerender } = renderMap();
    const map = latestMap();
    act(() => map.completeStyleLoad());
    rerender(
      <ActivityMap route={route} focusRoute={focus} marker={emptyMarker} basemapEnabled />,
    );

    rerender(<ActivityMap route={route} marker={emptyMarker} basemapEnabled />);

    expect(map.paintProperties['activity-route-line.line-opacity']).toBe(1);
    const data = map.getSource('activity-focus')?.data as { features: unknown[] };
    expect(data.features).toHaveLength(0);
  });

  it('re-fits to the full route after a reset, not the old section (AV-604)', () => {
    // Regression: clearing the focus left boundsRef pointing at the focused
    // section, so the next resize snapped back to a section no longer selected.
    const focus = activityToRouteGeoJSON(
      makeActivity([
        { lat: 51.6, lon: -0.2 },
        { lat: 51.7, lon: -0.1 },
      ]),
    );

    const { rerender } = renderMap();
    const map = latestMap();
    act(() => map.completeStyleLoad());
    rerender(
      <ActivityMap route={route} focusRoute={focus} marker={emptyMarker} basemapEnabled />,
    );
    expect(map.fitBoundsCalls.at(-1)?.[0]).toEqual([-0.2, 51.6, -0.1, 51.7]);

    rerender(<ActivityMap route={route} marker={emptyMarker} basemapEnabled />);
    act(() => map.emit('resize'));

    expect(map.fitBoundsCalls.at(-1)?.[0]).toEqual([-0.3, 51.5, 0.2, 51.9]);
  });

  it('moves the camera back to the whole activity on reset (AV-604)', () => {
    const focus = activityToRouteGeoJSON(
      makeActivity([
        { lat: 51.6, lon: -0.2 },
        { lat: 51.7, lon: -0.1 },
      ]),
    );

    const { rerender } = renderMap();
    const map = latestMap();
    act(() => map.completeStyleLoad());
    rerender(
      <ActivityMap route={route} focusRoute={focus} marker={emptyMarker} basemapEnabled />,
    );
    // The reader pans around while focused.
    act(() => map.emit('dragstart', { originalEvent: new MouseEvent('mousedown') }));

    rerender(<ActivityMap route={route} marker={emptyMarker} basemapEnabled />);

    // Reset View is an explicit "show me the whole thing", so it overrides the
    // panning rather than waiting for a resize.
    expect(map.fitBoundsCalls.at(-1)?.[0]).toEqual([-0.3, 51.5, 0.2, 51.9]);
  });

  it('does not fit twice when an activity loads without a focus (AV-604)', () => {
    renderMap();
    const map = latestMap();

    act(() => map.completeStyleLoad());

    // Only the route's own fit: clearing a focus that never existed is not an
    // event.
    expect(map.fitBoundsCalls).toHaveLength(1);
  });

  it('says so when the focused section has no GPS points (AV-604)', () => {
    const noLocation = activityToRouteGeoJSON(makeActivity([{ elevationMeters: 5 }]));

    renderMap({ focusRoute: noLocation });
    act(() => latestMap().completeStyleLoad());

    expect(screen.getByRole('status')).toHaveTextContent(/no GPS points/i);
  });

  it('removes the map on unmount', () => {
    const { unmount } = renderMap();
    const map = latestMap();

    unmount();

    expect(map.removed).toBe(true);
  });
});

describe('FakeMap harness', () => {
  it('tracks created instances', () => {
    resetMapLibreMock();
    renderMap();
    expect(FakeMap.instances).toHaveLength(1);
  });
});

describe('a highlighted lap does not move the map (§17)', () => {
  const lapRoute = () =>
    activityToRouteGeoJSON(
      makeActivity([
        { lat: 51.6, lon: -0.2 },
        { lat: 51.61, lon: -0.2 },
      ]),
    );

  it('draws the lap without fitting to it', () => {
    const route = activityToRouteGeoJSON(
      makeActivity([
        { lat: 51.5, lon: -0.1 },
        { lat: 51.52, lon: -0.1 },
      ]),
    );

    const { rerender } = renderMap({ route });
    const map = latestMap();
    act(() => map.completeStyleLoad());
    const fitsAfterLoad = map.fitBoundsCalls.length;

    rerender(
      <ActivityMap route={route} marker={emptyMarker} basemapEnabled lapRoute={lapRoute()} />,
    );

    // The lap's own line is drawn...
    expect(map.sources.get('activity-lap')?.data).toMatchObject({ type: 'FeatureCollection' });
    // ...and the camera has not been asked to go anywhere. This is the whole
    // difference from a chart selection, which does fit to its section.
    expect(map.fitBoundsCalls).toHaveLength(fitsAfterLoad);
  });

  it('clears the lap line when the lap is let go', () => {
    const route = activityToRouteGeoJSON(makeActivity([{ lat: 51.5, lon: -0.1 }]));
    const { rerender } = renderMap({ route, lapRoute: lapRoute() });
    const map = latestMap();
    act(() => map.completeStyleLoad());

    rerender(<ActivityMap route={route} marker={emptyMarker} basemapEnabled />);

    expect(map.sources.get('activity-lap')?.data).toMatchObject({ features: [] });
  });
});

describe('editable points (AV-1104)', () => {
  const points = {
    type: 'FeatureCollection' as const,
    features: [
      { type: 'Feature' as const, geometry: { type: 'Point' as const, coordinates: [-0.3, 51.5] }, properties: { id: 'p0', selected: false } },
      { type: 'Feature' as const, geometry: { type: 'Point' as const, coordinates: [-0.1, 51.7] }, properties: { id: 'p1', selected: true } },
    ],
  };

  beforeEach(() => resetMapLibreMock());

  it('draws the points in a layer of their own and pushes changes to it', () => {
    const { rerender } = renderMap({ editPoints: points });
    const map = latestMap();
    act(() => map.completeStyleLoad());

    expect(map.layers.map((layer) => layer.id)).toContain('draft-point');
    expect(map.sources.get('draft-points')?.data).toBe(points);

    const fewer = { ...points, features: points.features.slice(0, 1) };
    rerender(<ActivityMap route={route} marker={emptyMarker} basemapEnabled editPoints={fewer} />);
    expect(map.sources.get('draft-points')?.data).toBe(fewer);
  });

  it('hands a press on the map to the page as a place, and a press on a point as its id', () => {
    const onMapClick = vi.fn();
    const onPointClick = vi.fn();
    renderMap({ editPoints: points, onMapClick, onPointClick });
    const map = latestMap();
    act(() => map.completeStyleLoad());

    act(() => map.emit('click', { point: { x: 1, y: 1 }, lngLat: { lng: -0.2, lat: 51.6 } }));
    expect(onMapClick).toHaveBeenCalledWith({ lat: 51.6, lon: -0.2 });
    expect(onPointClick).not.toHaveBeenCalled();

    // Over a point, the press is the point's, not the map's.
    map.queryRenderedFeatures.mockReturnValue([{ properties: { id: 'p1' } }]);
    onMapClick.mockClear();
    act(() => map.emit('click', { point: { x: 2, y: 2 }, lngLat: { lng: -0.1, lat: 51.7 } }));
    expect(onPointClick).toHaveBeenCalledWith('p1');
    expect(onMapClick).not.toHaveBeenCalled();
  });

  it('gives a press on a draft point to the point, not to the route under it (AV-1108, review)', () => {
    // A handle sits on the line, so a press on it is reported for both layers.
    // The handle names its point exactly; the route would only guess the
    // nearest, which can be a neighbour at the handle's edge.
    const onPointClick = vi.fn();
    const onRouteClick = vi.fn();
    renderMap({ editPoints: points, onPointClick, onRouteClick });
    const map = latestMap();
    act(() => map.completeStyleLoad());

    map.queryRenderedFeatures.mockImplementation(((_point: unknown, options?: { layers?: string[] }) =>
      options?.layers?.includes('draft-point')
        ? [{ properties: { id: 'p1' } }]
        : [{ properties: { featureIndex: 0 }, geometry: { type: 'LineString', coordinates: [] } }]) as never);
    act(() => map.emit('click', { point: { x: 2, y: 2 }, lngLat: { lng: -0.1, lat: 51.7 } }));

    expect(onPointClick).toHaveBeenCalledWith('p1');
    expect(onRouteClick).not.toHaveBeenCalled();

    // Off the handle, the route's press is the route's.
    map.queryRenderedFeatures.mockImplementation(((_point: unknown, options?: { layers?: string[] }) =>
      options?.layers?.includes('draft-point')
        ? []
        : [{ properties: { featureIndex: 0 }, geometry: { type: 'LineString', coordinates: [] } }]) as never);
    act(() => map.emit('click', { point: { x: 3, y: 3 }, lngLat: { lng: -0.11, lat: 51.69 } }));
    expect(onRouteClick).toHaveBeenCalledWith(1);
  });

  it('with a fit key, fits the camera once per key and not on every edit', () => {
    const { rerender } = renderMap({ fitKey: 'draft-a' });
    const map = latestMap();
    act(() => map.completeStyleLoad());
    expect(map.fitBoundsCalls).toHaveLength(1);

    // The same draft, edited: the camera stays where the reader has it.
    const edited = activityToRouteGeoJSON(
      makeActivity([{ lat: 51.5, lon: -0.3 }, { lat: 51.7, lon: -0.1 }, { lat: 52.1, lon: 0.4 }]),
    );
    rerender(<ActivityMap route={edited} marker={emptyMarker} basemapEnabled fitKey="draft-a" />);
    expect(map.fitBoundsCalls).toHaveLength(1);
    expect(map.sources.get('activity-route')?.data).toBe(edited.featureCollection);

    // A different draft is fitted afresh.
    rerender(<ActivityMap route={edited} marker={emptyMarker} basemapEnabled fitKey="draft-b" />);
    expect(map.fitBoundsCalls).toHaveLength(2);
  });

  it('without a fit key, keeps fitting every new route, as the viewer expects', () => {
    const { rerender } = renderMap();
    const map = latestMap();
    act(() => map.completeStyleLoad());
    const other = activityToRouteGeoJSON(makeActivity([{ lat: 40, lon: 1 }, { lat: 41, lon: 2 }]));
    rerender(<ActivityMap route={other} marker={emptyMarker} basemapEnabled />);
    expect(map.fitBoundsCalls).toHaveLength(2);
  });
});

describe('editing across the antimeridian and through a resize (AV-1104, review)', () => {
  beforeEach(() => resetMapLibreMock());

  it('wraps a press in a repeated world back to a real longitude', () => {
    const onMapClick = vi.fn();
    renderMap({ onMapClick });
    const map = latestMap();
    act(() => map.completeStyleLoad());

    act(() => map.emit('click', { point: { x: 0, y: 0 }, lngLat: { lng: 181, lat: 10 } }));
    act(() => map.emit('click', { point: { x: 0, y: 0 }, lngLat: { lng: -181, lat: 10 } }));
    act(() => map.emit('click', { point: { x: 0, y: 0 }, lngLat: { lng: 540.5, lat: 10 } }));
    act(() => map.emit('click', { point: { x: 0, y: 0 }, lngLat: { lng: -180, lat: 10 } }));

    expect(onMapClick.mock.calls.map(([place]) => (place as { lon: number }).lon)).toEqual([
      -179, 179, -179.5, -180,
    ]);
  });

  it('with a fit key, a resize after panning and editing leaves the camera alone', () => {
    const { rerender } = renderMap({ fitKey: 'draft-a' });
    const map = latestMap();
    act(() => map.completeStyleLoad());
    expect(map.fitBoundsCalls).toHaveLength(1);

    // The reader pans, then edits the draft.
    act(() => map.emit('dragstart', { originalEvent: new MouseEvent('mousedown') }));
    const edited = activityToRouteGeoJSON(
      makeActivity([{ lat: 51.5, lon: -0.3 }, { lat: 51.7, lon: -0.1 }, { lat: 52.1, lon: 0.4 }]),
    );
    rerender(<ActivityMap route={edited} marker={emptyMarker} basemapEnabled fitKey="draft-a" />);

    act(() => map.emit('resize'));
    expect(map.fitBoundsCalls).toHaveLength(1);
  });
});

describe('the route\'s ends (TD-056)', () => {
  beforeEach(() => resetMapLibreMock());

  it('marks where the route starts and finishes', () => {
    renderMap();
    const map = latestMap();
    act(() => map.completeStyleLoad());
    const ends = map.sources.get('activity-ends')?.data as { features: { properties: { end: string }; geometry: { coordinates: number[] } }[] };
    expect(ends.features.map((feature) => feature.properties.end)).toEqual(['start', 'finish']);
    expect(ends.features[0]!.geometry.coordinates).toEqual([-0.3, 51.5]);
    expect(ends.features[1]!.geometry.coordinates).toEqual([0.2, 51.9]);
  });

  it('leaves them to Route Builder\'s own handles when there are edit points', () => {
    renderMap({ editPoints: { type: 'FeatureCollection', features: [] } });
    const map = latestMap();
    act(() => map.completeStyleLoad());
    expect((map.sources.get('activity-ends')?.data as { features: unknown[] }).features).toHaveLength(0);
  });
});

describe('ActivityMap timing lines (AV-1303)', () => {
  beforeEach(() => resetMapLibreMock());

  const lines = {
    type: 'FeatureCollection' as const,
    features: [
      { type: 'Feature' as const, properties: { role: 'start' as const }, geometry: { type: 'LineString' as const, coordinates: [[-0.2, 51.6], [-0.1, 51.6]] } },
    ],
  };

  it('draws the lines in a layer of their own and keeps them current', () => {
    const { rerender } = renderMap({ timingLines: lines });
    const map = latestMap();
    act(() => map.completeStyleLoad());
    expect(map.layers.map((layer) => layer.id)).toEqual(expect.arrayContaining(['timing-lines-line', 'timing-lines-end']));
    expect(map.sources.get('timing-lines')?.data).toEqual(lines);

    const empty = { type: 'FeatureCollection' as const, features: [] };
    rerender(<ActivityMap route={route} marker={emptyMarker} basemapEnabled timingLines={empty} />);
    expect(map.sources.get('timing-lines')?.data).toEqual(empty);
  });

  it('makes the cursor a crosshair while a line is being drawn, and gives it back', () => {
    const { rerender } = renderMap({ drawing: true });
    const map = latestMap();
    act(() => map.completeStyleLoad());
    expect(map.canvasContainer.style.cursor).toBe('crosshair');
    rerender(<ActivityMap route={route} marker={emptyMarker} basemapEnabled drawing={false} />);
    expect(map.canvasContainer.style.cursor).toBe('');
  });

  it('reports the map’s centre when the camera settles, wrapped to a real longitude', () => {
    const onCenterChange = vi.fn();
    renderMap({ onCenterChange });
    const map = latestMap();
    act(() => map.completeStyleLoad());
    expect(onCenterChange).toHaveBeenCalled();
    map.view = { center: [181, 10] };
    act(() => map.emit('moveend'));
    expect(onCenterChange).toHaveBeenLastCalledWith({ lat: 10, lon: -179 });
  });
});

describe('ActivityMap lap comparison (AV-1305, TD-113)', () => {
  const lines = (role: 'reference' | 'compared'): GeoJSON.Feature<GeoJSON.LineString, { role: string }> => ({
    type: 'Feature',
    properties: { role },
    geometry: { type: 'LineString', coordinates: [[-0.2, 51.6], [-0.2, 51.61]] },
  });
  const collection = (...features: GeoJSON.Feature[]): GeoJSON.FeatureCollection => ({ type: 'FeatureCollection', features });
  const dot = (role: string): GeoJSON.Feature => ({ type: 'Feature', properties: { role }, geometry: { type: 'Point', coordinates: [-0.2, 51.6] } });

  beforeEach(() => resetMapLibreMock());

  it('draws the two laps in two colours by role and a marker each, keeps them current and never moves the camera', () => {
    const { rerender } = renderMap();
    const map = latestMap();
    act(() => map.completeStyleLoad());
    const fits = map.fitBoundsCalls.length;
    // Both layers are coloured by the feature's role: the legend names which colour is which.
    const colours = ['activity-compare-line', 'activity-compare-marker-dot'].map((id) => JSON.stringify(map.layers.find((layer) => layer.id === id)?.paint));
    for (const colour of colours) expect(colour).toContain('"match",["get","role"],"reference","#0072b2","#d55e00"');

    rerender(<ActivityMap route={route} marker={emptyMarker} basemapEnabled comparisonLines={collection(lines('reference'), lines('compared'))} comparisonMarkers={collection(dot('reference'), dot('compared'))} />);
    expect((map.sources.get('activity-compare')?.data as GeoJSON.FeatureCollection).features.map((f) => f.properties?.role)).toEqual(['reference', 'compared']);
    expect((map.sources.get('activity-compare-marker')?.data as GeoJSON.FeatureCollection).features).toHaveLength(2);
    expect(map.fitBoundsCalls).toHaveLength(fits);

    rerender(<ActivityMap route={route} marker={emptyMarker} basemapEnabled />);
    expect(map.sources.get('activity-compare')?.data).toMatchObject({ features: [] });
    expect(map.sources.get('activity-compare-marker')?.data).toMatchObject({ features: [] });
  });
});

describe('ActivityMap coloured route (AV-1401, TD-115)', () => {
  beforeEach(() => resetMapLibreMock());

  it('draws stretches in the colour each carries, above the route and below the lap, and never moves the camera', () => {
    const segments: GeoJSON.FeatureCollection<GeoJSON.LineString, { color: string }> = {
      type: 'FeatureCollection',
      features: [{ type: 'Feature', properties: { color: '#2c7bb6' }, geometry: { type: 'LineString', coordinates: [[-0.3, 51.5], [-0.1, 51.7]] } }],
    };
    const { rerender } = renderMap();
    const map = latestMap();
    act(() => map.completeStyleLoad());
    const fits = map.fitBoundsCalls.length;
    const order = map.layers.map((layer) => layer.id);
    expect(order.indexOf('activity-colored-line')).toBeGreaterThan(order.indexOf('activity-route-line'));
    expect(order.indexOf('activity-colored-line')).toBeLessThan(order.indexOf('activity-lap-line'));
    expect(JSON.stringify(map.layers.find((layer) => layer.id === 'activity-colored-line')?.paint)).toContain('["get","color"]');
    expect(map.sources.get('activity-colored')?.data).toMatchObject({ features: [] });

    rerender(<ActivityMap route={route} marker={emptyMarker} basemapEnabled colorSegments={segments} />);
    expect(map.sources.get('activity-colored')?.data).toBe(segments);
    expect(map.fitBoundsCalls).toHaveLength(fits);
    rerender(<ActivityMap route={route} marker={emptyMarker} basemapEnabled />);
    expect(map.sources.get('activity-colored')?.data).toMatchObject({ features: [] });
  });
});
