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
const { useKmlLayersStore } = await import('../state/kmlLayersStore');
const { fireEvent, within } = await import('@testing-library/react');

beforeEach(() => {
  resetMapLibreMock();
  useRouteDraftStore.getState().clear();
  useKmlLayersStore.getState().clear();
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

  it('swaps the box for an upload button in the header once a file is open, and back when the last is deleted', async () => {
    render(<App />);
    const box = screen.getByRole('button', { name: /^Open KML, KMZ/ });
    const header = within(document.querySelector<HTMLElement>('.shell__header')!);
    expect(header.queryByRole('button', { name: 'Add files' })).not.toBeInTheDocument();
    act(() => box.focus());
    const file = () => fixtureFile('route-linestring.kml', 'application/vnd.google-earth.kml+xml');
    fireEvent.drop(box, { dataTransfer: { files: [file()] } });

    const add = await header.findByRole('button', { name: 'Add files' });
    expect(box).not.toBeInTheDocument();
    // The box had the focus: it goes to the button in its place.
    expect(add).toHaveFocus();
    await userEvent.upload(screen.getByTestId('kml-input'), new File([await file().text()], 'second.kml'));
    await waitFor(() => expect(screen.getAllByRole('textbox', { name: 'File name' })).toHaveLength(2));
    // A refused file is still named on the page.
    fireEvent.drop(add, { dataTransfer: { files: [new File(['x'], 'notes.docx')] } });
    expect(within(screen.getByRole('main')).getByRole('alert')).toHaveTextContent('"notes.docx" is not supported');

    for (const left of [1, 0]) {
      await userEvent.click(screen.getAllByRole('button', { name: /^Delete .* · / })[0]!);
      expect(screen.queryAllByRole('textbox', { name: 'File name' })).toHaveLength(left);
    }
    expect(screen.getByRole('button', { name: /^Open KML, KMZ/ })).toBeInTheDocument();
    expect(header.queryByRole('button', { name: 'Add files' })).not.toBeInTheDocument();
  });

  it('shows an item on the map from its row: a line whole, a point in the centre, and nothing for a shape not drawn', async () => {
    render(<App />);
    const kml = `<kml xmlns="http://www.opengis.net/kml/2.2"><Document><Folder><name>F</name>
      <Placemark><name>Road</name><LineString><coordinates>1,2 3,5 2,4</coordinates></LineString></Placemark>
      <Placemark><name>Camp</name><Point><coordinates>7,8,100</coordinates></Point></Placemark>
      <Placemark><name>Lake</name><Polygon/></Placemark></Folder></Document></kml>`;
    await userEvent.upload(screen.getByTestId('kml-input'), new File([kml], 'p.kml'));
    await waitFor(() => expect(FakeMap.instances.length).toBeGreaterThan(0));
    const map = latestMap();
    act(() => map.completeStyleLoad());
    await userEvent.click(screen.getByRole('button', { name: 'Items of F' }));

    const fits = map.fitBoundsCalls.length;
    await userEvent.click(screen.getByRole('button', { name: 'Show Road on the map' }));
    expect(map.fitBoundsCalls).toHaveLength(fits + 1);
    expect(map.fitBoundsCalls.at(-1)![0]).toEqual([1, 2, 3, 5]);
    await userEvent.click(screen.getByRole('button', { name: 'Show Camp on the map' }));
    await userEvent.click(screen.getByRole('button', { name: 'Show Camp on the map' }));
    expect(map.easeToCalls).toEqual(Array(2).fill(expect.objectContaining({ center: [7, 8] })));
    expect(screen.getByRole('button', { name: 'Show Lake on the map' })).toBeDisabled();
  });

  it('marks a picked line in its layer: on the item, or on the layer while it is closed', async () => {
    render(<App />);
    await userEvent.upload(screen.getByTestId('kml-input'), fixtureFile('route-linestring.kml', 'application/vnd.google-earth.kml+xml'));
    await waitFor(() => expect(FakeMap.instances.length).toBeGreaterThan(0));
    const map = latestMap();
    act(() => map.completeStyleLoad());
    const pick = screen.getByRole('checkbox', { name: /^Riverside loop/ });
    const layerRow = screen.getByRole('textbox', { name: 'Layer name' }).closest('.kml-row')!;

    await userEvent.click(pick);
    expect(layerRow).toHaveClass('kml-row--picked');
    expect(screen.queryByRole('textbox', { name: 'Item name' })).not.toBeInTheDocument();
    await userEvent.click(pick);
    expect(layerRow).not.toHaveClass('kml-row--picked');

    // Picked on the map, its layer opens to show it.
    const id = (map.getSource('kml-features')?.data as { features: { properties: { id: number } }[] }).features[0]!.properties.id;
    act(() => map.emit('click', { features: [{ properties: { id } }] }, 'kml-lines'));
    expect(screen.getByRole('button', { name: 'Pick Riverside loop', pressed: true }).closest('li')).toHaveClass('kml-row--picked');
    expect(layerRow).not.toHaveClass('kml-row--picked');
    expect(pick).toBeChecked();
    act(() => map.emit('click', { features: [{ properties: { id } }] }, 'kml-lines'));
    expect(screen.getByRole('button', { name: 'Pick Riverside loop', pressed: false }).closest('li')).not.toHaveClass('kml-row--picked');
  });

  it('reorders the items of a layer with the arrow keys on the grip, which keeps the focus', async () => {
    render(<App />);
    const kml = `<kml xmlns="http://www.opengis.net/kml/2.2"><Document><Folder><name>F</name>${['a', 'b', 'c'].map((n) => `<Placemark><name>${n}</name><Point><coordinates>1,2</coordinates></Point></Placemark>`).join('')}</Folder></Document></kml>`;
    await userEvent.upload(screen.getByTestId('kml-input'), new File([kml], 'p.kml'));
    await userEvent.click(await screen.findByRole('button', { name: 'Items of F' }));
    const names = () => screen.getAllByRole('textbox', { name: 'Item name' }).map((i) => (i as HTMLInputElement).value);
    const grip = screen.getByRole('button', { name: 'Reorder a' });
    act(() => grip.focus());
    await userEvent.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}');
    expect(names()).toEqual(['b', 'c', 'a']);
    expect(screen.getByText('a: 3 of 3')).toHaveAttribute('role', 'status');
    expect(screen.getByRole('button', { name: 'Reorder a' })).toHaveFocus();
    await userEvent.keyboard('{ArrowUp}');
    expect(names()).toEqual(['b', 'a', 'c']);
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

  it('edits the points of a picked track: drags one, types a place, and splits at the selected one', async () => {
    render(<App />);
    await userEvent.upload(screen.getByTestId('kml-input'), fixtureFile('route-linestring.kml', 'application/vnd.google-earth.kml+xml'));
    await waitFor(() => expect(FakeMap.instances.length).toBeGreaterThan(0));
    const map = latestMap();
    act(() => map.completeStyleLoad());
    const lines = () => (map.getSource('kml-features')?.data as { features: { geometry: { coordinates: number[][] } }[] }).features.map((f) => f.geometry.coordinates);
    const handles = () => (map.getSource('kml-handles')?.data as { features: unknown[] }).features;
    const button = screen.getByRole('button', { name: 'Edit points' });
    expect(button).toBeDisabled();
    await userEvent.click(screen.getByRole('checkbox', { name: /^Riverside loop/ }));
    // Picked is enough: the handles are there before Edit points is pressed.
    expect(handles()).toHaveLength(5);
    expect(screen.queryByRole('region', { name: 'Edit points' })).not.toBeInTheDocument();
    const before = lines()[0]!;

    // Overlapping handles: the nearest to the press is taken. A press that hardly moves only selects.
    const at = (lng: number, lat: number, x: number) => ({ point: { x, y: 0 }, lngLat: { lng, lat } });
    const press = () => map.emit('mousedown', {
      ...at(before[2]![0]!, before[2]![1]!, 0), originalEvent: { button: 0 }, preventDefault: () => {},
      features: [{ properties: { index: 3 } }, { properties: { index: 2 } }],
    }, 'kml-handle-points');
    const release = () => window.dispatchEvent(new Event('mouseup'));
    act(() => { press(); map.emit('mousemove', at(9, 9, 2)); release(); });
    expect(lines()[0]).toEqual(before);
    // The press is the point's: the line under it stays picked.
    map.queryRenderedFeatures.mockReturnValue([{}]);
    act(() => map.emit('click', { features: [{ properties: { id: 2 } }] }, 'kml-lines'));
    map.queryRenderedFeatures.mockReturnValue([]);
    expect(handles()).toHaveLength(5);

    const undo = screen.getByRole('button', { name: 'Undo point edit' });
    expect(undo).toBeDisabled();
    act(() => { press(); map.emit('mousemove', at(5, 6, 50)); release(); });
    act(() => { press(); map.emit('mousemove', at(6, 6, 50)); release(); });
    await userEvent.click(undo);
    expect(lines()[0]![2]!.slice(0, 2)).toEqual([5, 6]);
    await userEvent.click(undo);
    expect(lines()[0]).toEqual(before);
    expect(undo).toBeDisabled();

    act(() => { press(); release(); });
    await userEvent.click(button);
    expect(screen.getByText('Point 3 of 5')).toBeInTheDocument();

    act(() => { press(); map.emit('mousemove', at(7, 8, 50)); release(); });
    expect(lines()[0]![2]!.slice(0, 2)).toEqual([7, 8]);
    act(() => map.emit('mousemove', at(1, 1, 90)));
    expect(lines()[0]![2]!.slice(0, 2)).toEqual([7, 8]);

    // By keyboard: a place out of range is put back, a good one moves the point.
    const latitude = screen.getByRole('textbox', { name: 'Latitude' });
    await userEvent.clear(latitude);
    await userEvent.type(latitude, '95{Enter}');
    expect(latitude).toHaveValue('8');
    await userEvent.clear(latitude);
    await userEvent.type(latitude, '8.5{Enter}');
    expect(lines()[0]![2]!.slice(0, 2)).toEqual([7, 8.5]);

    // Delete in a text field is the field's; elsewhere it removes the selected point, down to two.
    await userEvent.click(screen.getByRole('textbox', { name: 'Latitude' }));
    await userEvent.keyboard('{Delete}');
    expect(lines()[0]).toHaveLength(5);
    act(() => screen.getByRole('slider', { name: 'Selected point' }).focus());
    await userEvent.keyboard('{Delete}');
    expect(lines()[0]).toEqual([before[0], before[1], ...before.slice(3)]);
    expect(screen.getByText('Point 3 of 4')).toBeInTheDocument();
    await userEvent.keyboard('{Backspace}{Delete}{Delete}');
    expect(lines()[0]).toEqual(before.slice(0, 2));
    expect(screen.getByRole('status', { name: 'Notes' })).toHaveTextContent('A track needs two points');
    for (let i = 0; i < 3; i += 1) await userEvent.click(undo);
    expect(lines()[0]![2]!.slice(0, 2)).toEqual([7, 8.5]);
    fireEvent.change(screen.getByRole('slider', { name: 'Selected point' }), { target: { value: '3' } });

    await userEvent.click(screen.getByRole('button', { name: 'Split at this point' }));
    expect(lines().map((l) => l.length)).toEqual([3, 3]);
    expect(handles()).toHaveLength(3);
    fireEvent.change(screen.getByRole('slider', { name: 'Selected point' }), { target: { value: '1' } });
    expect(screen.getByText('Point 1 of 3')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.queryByRole('region', { name: 'Edit points' })).not.toBeInTheDocument();
    expect(button).toHaveFocus();
    await userEvent.click(screen.getByRole('button', { name: 'Clear picks' }));
    expect(handles()).toHaveLength(0);
  }, 20_000);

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

    it('looks up the elevation a track lacks on the way, and opens it all the same when that fails or maps are off', async () => {
      // jsdom decodes no images, so the lookup fails after asking.
      const fetched = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'));
      try {
        await openAndPick('elevation-zeros.kml', 'Flat');
        await userEvent.click(button());
        expect(await screen.findByText(/no elevation, and it could not be looked up/)).toBeInTheDocument();
        expect(String(fetched.mock.calls[0]![0])).toMatch(/^https:\/\/elevation-tiles-prod\.s3\.amazonaws\.com\/terrarium\/13\//);
        expect(useRouteDraftStore.getState().draft!.points).toHaveLength(3);

        fetched.mockClear();
        act(() => {
          useRouteDraftStore.getState().clear();
          useKmlLayersStore.getState().clear();
          useInteractionStore.setState({ basemapEnabled: false });
          window.location.hash = `#${ROUTES.kmlLayers}`;
        });
        await userEvent.upload(await screen.findByTestId('kml-input'), fixtureFile('elevation-zeros.kml', 'application/vnd.google-earth.kml+xml'));
        await userEvent.click(await screen.findByRole('checkbox', { name: /^Flat/ }));
        await userEvent.click(button());
        expect(await screen.findByText(/basemap tiles are off in Settings/)).toBeInTheDocument();
        expect(fetched).not.toHaveBeenCalled();
      } finally {
        useInteractionStore.setState({ basemapEnabled: true });
        fetched.mockRestore();
      }
    });

    async function withHeldDraft() {
      await openAndPick('elevation-two-lines.kml', 'Climb');
      await userEvent.click(button());
      await screen.findByRole('region', { name: 'Planned track' });
      window.location.hash = `#${ROUTES.kmlLayers}`;
      // The page kept its file and its pick: pick the other line in its place.
      await userEvent.click(await screen.findByRole('checkbox', { name: /^Climb/ }));
      await userEvent.click(screen.getByRole('checkbox', { name: /^Ridge/ }));
      await userEvent.click(button());
      return screen.getByRole('dialog', { name: 'Open in Route Builder' });
    }

    it('keeps the page for the way back, and takes the edited route as a new track', async () => {
      await openAndPick('elevation-two-lines.kml', 'Climb');
      const before = useKmlLayersStore.getState().project;
      await userEvent.click(button());
      await userEvent.click(await screen.findByRole('button', { name: 'Back to KML layers' }));
      expect(await screen.findByRole('checkbox', { name: /^Climb/ })).toBeChecked();
      expect(useKmlLayersStore.getState().project).toBe(before);
      act(() => latestMap().completeStyleLoad());
      expect(latestMap().fitBoundsCalls.length).toBeGreaterThan(0);

      act(() => { window.location.hash = `#${ROUTES.routeBuilder}`; });
      await screen.findByRole('region', { name: 'Planned track' });
      act(() => void useRouteDraftStore.getState().movePoint(useRouteDraftStore.getState().draft!.points[0]!.id, { lat: 10, lon: 20 }));
      await userEvent.click(screen.getByRole('button', { name: /^Send to KML layers/ }));
      const { project, selLines } = useKmlLayersStore.getState();
      expect(project.layers.slice(0, -1)).toEqual(before.layers);
      const sent = project.layers.at(-1)!.features;
      expect(sent.map((f) => f.name)).toEqual(['Climb']);
      expect(sent[0]!.coords![0]).toEqual([20, 10, 100]);
      expect(selLines).toEqual([sent[0]!.id]);
      expect(screen.getAllByRole('checkbox', { name: /^Climb/ }).map((box) => (box as HTMLInputElement).checked)).toEqual([false, true]);
    });

    it('offers the Route Builder no way to a KML page with nothing open', async () => {
      window.location.hash = `#${ROUTES.routeBuilder}`;
      render(<App />);
      await userEvent.click(await screen.findByRole('button', { name: 'Start a blank track' }));
      expect(screen.queryByRole('button', { name: /KML layers/ })).not.toBeInTheDocument();
    });

    it('closes every file from the header, once confirmed, and starts afresh', async () => {
      await openAndPick('elevation-two-lines.kml', 'Climb');
      const close = () => within(document.querySelector<HTMLElement>('.shell__header')!).getByRole('button', { name: 'Close KML' });
      await userEvent.click(close());
      await userEvent.click(within(screen.getByRole('dialog', { name: 'Close KML' })).getByRole('button', { name: 'Cancel' }));
      expect(screen.getByRole('checkbox', { name: /^Climb/ })).toBeChecked();
      await userEvent.click(close());
      await userEvent.click(screen.getByRole('button', { name: 'Close and discard' }));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Close KML' })).not.toBeInTheDocument();
      expect(useKmlLayersStore.getState()).toMatchObject({ selLines: [], links: [], pointEdits: [], project: { layers: [], sources: [] } });
      await waitFor(() => expect(screen.getByRole('button', { name: /^Open KML, KMZ/ })).toHaveFocus());
    });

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
