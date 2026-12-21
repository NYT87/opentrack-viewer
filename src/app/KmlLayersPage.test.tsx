import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

// jsdom has no WebGL.
const popups = vi.hoisted(() => [] as { at: unknown; text: string }[]);
vi.mock('maplibre-gl', async () => {
  const { FakeMap, setWorkerUrl } = await import('../test/helpers/maplibreMock');
  class Popup {
    at: unknown;
    setLngLat(at: unknown) { this.at = at; return this; }
    setText(text: string) { popups.push({ at: this.at, text }); return this; }
    addTo() { return this; }
  }
  return {
    default: { Map: FakeMap, NavigationControl: class {}, ScaleControl: class { setUnit() {} }, setWorkerUrl, Popup },
    Map: FakeMap,
    NavigationControl: class {}, ScaleControl: class { setUnit() {} },
    setWorkerUrl,
    Popup,
  };
});
vi.mock('maplibre-gl/dist/maplibre-gl.css', () => ({}));

const { App } = await import('./App');
const { ROUTES } = await import('./routes');
const { FakeMap, latestMap, resetMapLibreMock } = await import('../test/helpers/maplibreMock');
const { binaryFixtureFile, fixtureFile } = await import('../test/helpers/fixtures');
const { useRouteDraftStore } = await import('../state/routeDraftStore');
const { useInteractionStore } = await import('../state/interactionStore');
const { fireEvent, within } = await import('@testing-library/react');

beforeEach(() => {
  resetMapLibreMock();
  useRouteDraftStore.getState().clear();
  useInteractionStore.setState({ unitSystem: 'metric' });
  window.location.hash = `#${ROUTES.kmlLayers}`;
});

describe('KML layers page', () => {
  it('opens two KML files, draws them, merges the layers, moves items and joins the tracks', async () => {
    render(<App />);
    await userEvent.upload(screen.getByTestId('kml-input'), [
      fixtureFile('route-linestring.kml', 'application/vnd.google-earth.kml+xml'),
      fixtureFile('route-linestring.kml', 'application/vnd.google-earth.kml+xml'),
    ]);
    await waitFor(() => expect(FakeMap.instances.length).toBeGreaterThan(0));
    const map = latestMap();
    act(() => map.completeStyleLoad());
    await waitFor(() => expect((map.getSource('kml-features')?.data as { features: unknown[] }).features).toHaveLength(2));

    // Both layers start ticked (shown); merge them.
    await userEvent.click(screen.getByRole('button', { name: 'Merge ticked layers' }));
    expect(screen.getByRole('dialog', { name: 'Merge ticked layers' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Merge' }));
    expect(screen.getAllByRole('textbox', { name: 'Layer name' })).toHaveLength(1);

    // The target is asked for only once Move is pressed.
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    // Untick the first item: it is hidden from the map, and stays where it is.
    await userEvent.click(screen.getAllByRole('checkbox', { name: 'Tick Riverside loop' })[0]!);
    expect((map.getSource('kml-features')?.data as { features: unknown[] }).features).toHaveLength(1);
    await userEvent.click(screen.getByRole('button', { name: 'Move ticked items' }));
    expect(screen.getByRole('dialog', { name: 'Move ticked items' })).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByRole('combobox'), 'A new layer in route-linestring.kml · Synthetic KML document');
    await userEvent.click(screen.getByRole('button', { name: 'Move' }));
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    expect(screen.getAllByRole('textbox', { name: 'Layer name' })).toHaveLength(2);

    // A press on a line picks it, as the list does.
    act(() => map.emit('click', { features: [{ properties: { id: 2 } }] }, 'kml-lines'));
    await userEvent.click(screen.getAllByRole('checkbox', { name: /pts$/ })[1]!);
    await userEvent.click(screen.getByRole('button', { name: 'Join into a track' }));
    expect(screen.getByRole('dialog', { name: 'Join into a track' })).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByRole('combobox'), 'A new layer in a new group');
    await userEvent.click(screen.getByRole('button', { name: 'Join' }));
    expect(screen.getByDisplayValue('New group 1')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /^My track/ })).toBeInTheDocument();
    expect(screen.getByDisplayValue('My tracks')).toBeInTheDocument();

    // Zoom to moves the camera and brings the map into view.
    const scroll = vi.fn();
    screen.getByRole('region', { name: 'KML map' }).scrollIntoView = scroll;
    await userEvent.click(screen.getByRole('button', { name: 'Zoom to My track' }));
    expect(scroll).toHaveBeenCalled();
    expect(map.fitBoundsCalls.length).toBeGreaterThan(0);
  });

  it('renames a file and deletes it with its layers', async () => {
    render(<App />);
    await userEvent.upload(screen.getByTestId('kml-input'), fixtureFile('route-linestring.kml', 'application/vnd.google-earth.kml+xml'));
    expect(await screen.findByRole('button', { name: /^Save route-linestring\.kml .* as KML$/ })).toBeInTheDocument();
    const title = screen.getByRole('textbox', { name: 'File name' });
    await userEvent.clear(title);
    await userEvent.type(title, 'Rides{Enter}');
    expect(screen.getByRole('button', { name: 'Save Rides as KML' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Delete Rides' }));
    expect(screen.queryByRole('textbox', { name: 'Layer name' })).not.toBeInTheDocument();
  });

  it('deletes one item of an opened layer, and puts the focus on the next, the previous, then the file (AV-1502)', async () => {
    render(<App />);
    await userEvent.upload(screen.getByTestId('kml-input'), fixtureFile('multi-segment.kml', 'application/vnd.google-earth.kml+xml'));
    await userEvent.click(await screen.findByRole('button', { name: 'Items of Legs' }));
    await userEvent.click(screen.getByRole('button', { name: 'Items of Three-part route' }));
    // A delete button for a line, an other shape and a point.
    for (const name of ['Leg one', 'Leg two, both banks', 'Café']) expect(screen.getByRole('button', { name: `Delete ${name}` })).toHaveAttribute('title', 'Delete item');
    await userEvent.click(screen.getByRole('button', { name: 'Delete Leg one' }));
    expect(screen.queryByRole('checkbox', { name: 'Tick Leg one' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete Leg two, both banks' })).toHaveFocus();
    // The last of its layer: the layer goes too.
    await userEvent.click(screen.getByRole('button', { name: 'Delete Leg two, both banks' }));
    expect(screen.getAllByRole('textbox', { name: 'Layer name' })).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Delete Café' })).toBeInTheDocument();
    expect(screen.getAllByRole('textbox', { name: 'File name' }).find((x) => (x as HTMLInputElement).value.startsWith('multi-segment.kml'))).toHaveFocus();
    await userEvent.click(screen.getByRole('button', { name: 'Delete Café' }));
    expect(screen.getAllByRole('textbox', { name: 'File name' }).find((x) => (x as HTMLInputElement).value.startsWith('multi-segment.kml'))).toHaveFocus();
  });

  it('puts the focus on the previous item when the last of several is deleted (AV-1502)', async () => {
    render(<App />);
    const kml = `<kml xmlns="http://www.opengis.net/kml/2.2"><Document><Folder><name>F</name>${['a', 'b'].map((n) => `<Placemark><name>${n}</name><Point><coordinates>1,2</coordinates></Point></Placemark>`).join('')}</Folder></Document></kml>`;
    await userEvent.upload(screen.getByTestId('kml-input'), new File([kml], 'p.kml', { type: 'application/vnd.google-earth.kml+xml' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Items of F' }));
    await userEvent.click(screen.getByRole('button', { name: 'Delete b' }));
    expect(screen.getByRole('button', { name: 'Delete a' })).toHaveFocus();
  });

  it('highlights a point pressed on the map in the list, and adds a named point where the map is right-clicked', async () => {
    render(<App />);
    const kml = `<kml xmlns="http://www.opengis.net/kml/2.2"><Document><Folder><name>F</name>${['a', 'b'].map((n) => `<Placemark><name>${n}</name><Point><coordinates>1,2</coordinates></Point></Placemark>`).join('')}</Folder></Document></kml>`;
    await userEvent.upload(screen.getByTestId('kml-input'), new File([kml], 'p.kml', { type: 'application/vnd.google-earth.kml+xml' }));
    await waitFor(() => expect(FakeMap.instances.length).toBeGreaterThan(0));
    const map = latestMap();
    act(() => map.completeStyleLoad());
    const row = (name: string) => screen.getAllByRole('textbox', { name: 'Item name' }).find((i) => (i as HTMLInputElement).value === name)!.closest('li')!;

    // Point b is feature 3 (the layer is 1, a is 2); its layer opens to show it.
    act(() => map.emit('click', { features: [{ properties: { id: 3, name: 'b' }, geometry: { type: 'Point', coordinates: [1, 2] } }] }, 'kml-points'));
    expect(row('b')).toHaveAttribute('aria-current', 'true');
    expect(row('a')).not.toHaveAttribute('aria-current');

    act(() => map.emit('contextmenu', { lngLat: { lng: 5, lat: 6 }, preventDefault: () => {} }));
    const dialog = screen.getByRole('dialog', { name: 'Add a point' });
    await userEvent.clear(within(dialog).getByRole('textbox', { name: 'Name' }));
    await userEvent.type(within(dialog).getByRole('textbox', { name: 'Name' }), 'Camp');
    await userEvent.selectOptions(within(dialog).getByRole('combobox', { name: 'Add it to' }), 'F');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add point' }));

    expect(screen.queryByRole('dialog', { name: 'Add a point' })).not.toBeInTheDocument();
    expect(row('Camp')).toHaveAttribute('aria-current', 'true');
    expect(row('Camp').closest('ul')).toContainElement(row('a'));
    await waitFor(() =>
      expect((map.getSource('kml-features')?.data as { features: { geometry: { coordinates: number[] } }[] }).features.map((f) => f.geometry.coordinates)).toContainEqual([5, 6]),
    );

    // An item is renamed in place, as a layer is.
    const name = within(row('a')).getByRole('textbox', { name: 'Item name' });
    await userEvent.clear(name);
    await userEvent.type(name, 'Summit{Enter}');
    expect(row('Summit')).toBeTruthy();
  });

  it('splits a track where it is right-clicked', async () => {
    render(<App />);
    await userEvent.upload(screen.getByTestId('kml-input'), fixtureFile('route-linestring.kml', 'application/vnd.google-earth.kml+xml'));
    await waitFor(() => expect(FakeMap.instances.length).toBeGreaterThan(0));
    const map = latestMap();
    act(() => map.completeStyleLoad());
    const data = () => (map.getSource('kml-features')?.data as { features: { properties: { id: number }; geometry: { coordinates: number[][] } }[] }).features;
    await waitFor(() => expect(data()).toHaveLength(1));
    const [{ properties, geometry }] = data() as [ReturnType<typeof data>[number]];
    const mid = geometry.coordinates[Math.floor(geometry.coordinates.length / 2)]!;

    map.queryRenderedFeatures.mockReturnValue([{ properties: { id: properties.id } }]);
    act(() => map.emit('contextmenu', { point: { x: 0, y: 0 }, lngLat: { lng: mid[0], lat: mid[1] }, preventDefault: () => {} }));
    const dialog = screen.getByRole('dialog', { name: /^On / });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Split here' }));

    await waitFor(() => expect(data()).toHaveLength(2));
    expect(screen.getByRole('status', { name: 'Notes' })).toHaveTextContent(/in two/);
  });

  it('ticks a layer with its items, and its items with it', async () => {
    render(<App />);
    await userEvent.upload(screen.getByTestId('kml-input'), fixtureFile('route-linestring.kml', 'application/vnd.google-earth.kml+xml'));
    const layer = await screen.findByRole('checkbox', { name: 'Tick Synthetic KML document' });
    await userEvent.click(screen.getByRole('button', { name: 'Items of Synthetic KML document' }));
    const item = screen.getByRole('checkbox', { name: 'Tick Riverside loop' });
    await userEvent.click(layer);
    expect(item).not.toBeChecked();
    await userEvent.click(layer);
    expect(item).toBeChecked();
    // Its only item unticked, the layer is unticked; ticked again, so is the layer.
    await userEvent.click(item);
    expect(layer).not.toBeChecked();
    await userEvent.click(item);
    expect(layer).toBeChecked();
  });

  it('finds the edges of a track too long to spread into Math.min', async () => {
    const { boxOf } = await import('./KmlLayersPage');
    const track = Array.from({ length: 200_000 }, (_, i) => [i * 1e-5, 1 + (i % 2)]);
    expect(boxOf(track)).toEqual([0, 1, 199_999 * 1e-5, 2]);
  });

  it('puts a layer name back when it is cleared', async () => {
    render(<App />);
    await userEvent.upload(screen.getByTestId('kml-input'), fixtureFile('route-linestring.kml', 'application/vnd.google-earth.kml+xml'));
    const name = await screen.findByRole('textbox', { name: 'Layer name' });
    await userEvent.clear(name);
    await userEvent.tab();
    expect(name).toHaveValue('Synthetic KML document');
  });

  it('shows a point\'s name when it is pressed on the map', async () => {
    render(<App />);
    await userEvent.upload(screen.getByTestId('kml-input'), fixtureFile('route-linestring.kml', 'application/vnd.google-earth.kml+xml'));
    await waitFor(() => expect(FakeMap.instances.length).toBeGreaterThan(0));
    const map = latestMap();
    act(() => map.completeStyleLoad());
    popups.length = 0;
    act(() => map.emit('click', { features: [{ properties: { name: 'Summit' }, geometry: { type: 'Point', coordinates: [1, 2] } }] }, 'kml-points'));
    expect(popups).toEqual([{ at: [1, 2], text: 'Summit' }]);
  });

  it('adds a GPX file as a layer of its own, a line per segment that has one, beside a KML', async () => {
    render(<App />);
    await userEvent.upload(screen.getByTestId('kml-input'), [
      fixtureFile('route-linestring.kml', 'application/vnd.google-earth.kml+xml'),
      fixtureFile('multi-track.gpx', 'application/gpx+xml'),
    ]);
    await waitFor(() => expect(FakeMap.instances.length).toBeGreaterThan(0));
    const map = latestMap();
    act(() => map.completeStyleLoad());
    // The KML's one line and the GPX's two segments of two points; its third, one point, is no line.
    await waitFor(() => expect((map.getSource('kml-features')?.data as { features: unknown[] }).features).toHaveLength(3));
    expect(screen.getAllByRole('textbox', { name: 'Layer name' })).toHaveLength(2);
  });

  it('names a track file it cannot read', async () => {
    render(<App />);
    await userEvent.upload(screen.getByTestId('kml-input'), fixtureFile('malformed.gpx', 'application/gpx+xml'));
    expect(await screen.findByText(/malformed\.gpx could not be read/)).toBeInTheDocument();
  });

  it('names a file it cannot read', async () => {
    render(<App />);
    await userEvent.upload(screen.getByTestId('kml-input'), fixtureFile('malformed.kml', 'application/vnd.google-earth.kml+xml'));
    expect(await screen.findByText(/malformed\.kml could not be read/)).toBeInTheDocument();
  });

  /** Opens the two-line fixture and picks its lines in the order given; returns the map. */
  async function openAndPick(file: string, ...names: string[]) {
    render(<App />);
    await userEvent.upload(screen.getByTestId('kml-input'), fixtureFile(file, 'application/vnd.google-earth.kml+xml'));
    await waitFor(() => expect(FakeMap.instances.length).toBeGreaterThan(0));
    const map = latestMap();
    act(() => map.completeStyleLoad());
    for (const name of names) await userEvent.click(await screen.findByRole('checkbox', { name: new RegExp(`^${name}`) }));
    return map;
  }
  const markerAt = (map: ReturnType<typeof latestMap>) =>
    (map.getSource('kml-marker')?.data as { features: { geometry: { coordinates: number[] } }[] }).features.map((f) => f.geometry.coordinates);

  describe('the elevation chart (AV-1503)', () => {
    it('charts the picked lines joined in pick order, and marks the map where the cursor is', async () => {
      const map = await openAndPick('elevation-two-lines.kml');
      expect(screen.queryByRole('region', { name: 'Elevation profile' })).not.toBeInTheDocument();

      await userEvent.click(screen.getByRole('checkbox', { name: /^Climb/ }));
      await userEvent.click(screen.getByRole('checkbox', { name: /^Ridge/ }));
      const profile = screen.getByRole('region', { name: 'Elevation profile' });
      expect(within(profile).getByText('Climb').nextSibling).toHaveTextContent('70 m');
      expect(within(profile).getByText('Highest').nextSibling).toHaveTextContent('160 m');

      // The keyboard cursor puts a marker on the map; leaving the chart takes it off.
      const slider = within(profile).getByRole('slider');
      slider.focus();
      fireEvent.keyDown(slider, { key: 'End' });
      expect(markerAt(map)).toEqual([[0, 51.504]]);
      // Choosing that point (Enter, as a click does) centres the map on it.
      fireEvent.keyDown(slider, { key: 'Enter' });
      expect(map.easeToCalls.at(-1)).toEqual({ center: [0, 51.504], duration: 300 });
      fireEvent.mouseLeave(slider);
      expect(markerAt(map)).toEqual([]);

      // Unpicking a line charts the one left; unpicking both takes the chart away.
      await userEvent.click(screen.getByRole('checkbox', { name: /^Ridge/ }));
      expect(within(screen.getByRole('region', { name: 'Elevation profile' })).getByText('Highest').nextSibling).toHaveTextContent('130 m');
      await userEvent.click(screen.getByRole('checkbox', { name: /^Climb/ }));
      expect(screen.queryByRole('region', { name: 'Elevation profile' })).not.toBeInTheDocument();
    });

    it('says the lines have no elevation when every altitude is 0', async () => {
      await openAndPick('elevation-zeros.kml', 'Flat');
      expect(screen.getByText('These lines have no elevation')).toBeInTheDocument();
      expect(screen.queryByTestId('elevation-chart-svg')).not.toBeInTheDocument();
    });
  });

  describe('Open in Route Builder (AV-1504)', () => {
    const button = () => screen.getByRole('button', { name: 'Open in Route Builder' });

    it('is off until a line is picked', async () => {
      await openAndPick('elevation-two-lines.kml');
      expect(button()).toBeDisabled();
    });

    it('hands the picked lines over as one imported route and opens the Route Builder', async () => {
      await openAndPick('elevation-two-lines.kml', 'Ridge', 'Climb');
      await userEvent.click(button());
      const draft = useRouteDraftStore.getState().draft!;
      expect(draft.name).toBe('Ridge and 1 more');
      expect(draft.points.map((p) => p.elevationMeters)).toEqual([140, 160, 120, 130, 100]);
      expect(draft.sources[0]).toMatchObject({ fileName: 'KML layers' });
      expect(window.location.hash).toBe('#/route-builder');
      expect(await screen.findByRole('region', { name: 'Elevation profile' })).toBeInTheDocument();
      expect(screen.getByRole('region', { name: 'Planned track' })).toHaveTextContent('KML layers');
    });

    async function withHeldDraft() {
      await openAndPick('elevation-two-lines.kml', 'Climb');
      await userEvent.click(button());
      await screen.findByRole('region', { name: 'Planned track' });
      window.location.hash = `#${ROUTES.kmlLayers}`;
      // Leaving the page loses its project: open the file again and pick the other line.
      await userEvent.upload(await screen.findByTestId('kml-input'), fixtureFile('elevation-two-lines.kml', 'application/vnd.google-earth.kml+xml'));
      await userEvent.click(await screen.findByRole('checkbox', { name: /^Ridge/ }));
      await userEvent.click(button());
      return screen.getByRole('dialog', { name: 'Open in Route Builder' });
    }

    it('asks what to do with a draft already held; Cancel leaves it and stays', async () => {
      const dialog = await withHeldDraft();
      await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(useRouteDraftStore.getState().draft!.points).toHaveLength(3);
      expect(window.location.hash).toBe(`#${ROUTES.kmlLayers}`);
    });

    it('adds to the end of the draft', async () => {
      const dialog = await withHeldDraft();
      await userEvent.click(within(dialog).getByRole('button', { name: 'Add to the end of the draft' }));
      expect(useRouteDraftStore.getState().draft!.points).toHaveLength(6);
      expect(window.location.hash).toBe('#/route-builder');
    });

    it('replaces the draft', async () => {
      const dialog = await withHeldDraft();
      await userEvent.click(within(dialog).getByRole('button', { name: 'Replace the draft' }));
      const draft = useRouteDraftStore.getState().draft!;
      expect(draft.name).toBe('Ridge');
      expect(draft.points).toHaveLength(3);
      expect(window.location.hash).toBe('#/route-builder');
    });
  });

  it('opens a KMZ with a KML, as that file, and says its icons are not kept', async () => {
    render(<App />);
    await userEvent.upload(screen.getByTestId('kml-input'), [
      binaryFixtureFile('route-linestring.kmz', 'application/vnd.google-earth.kmz'),
      binaryFixtureFile('route-linestring-stored.kmz', 'application/vnd.google-earth.kmz'),
    ]);
    expect(await screen.findByRole('button', { name: /^Save route-linestring\.kmz .* as KML$/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Save route-linestring-stored\.kmz .* as KML$/ })).toBeInTheDocument();
    // Once, for the one archive that holds another file.
    expect(screen.getAllByText(/other files .* are not kept/)).toHaveLength(1);
    expect(screen.getByText(/^route-linestring\.kmz: its other files/)).toBeInTheDocument();
  });

  it('names a KMZ it cannot read, in the page\'s words', async () => {
    render(<App />);
    await userEvent.upload(screen.getByTestId('kml-input'), new File([new Uint8Array(100)], 'bad.kmz'));
    expect(await screen.findByText('bad.kmz could not be read: the archive is damaged or not a KMZ')).toBeInTheDocument();
  });
});
