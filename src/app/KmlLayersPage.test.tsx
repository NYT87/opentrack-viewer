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

beforeEach(() => {
  resetMapLibreMock();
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

  it('names a file it cannot read', async () => {
    render(<App />);
    await userEvent.upload(screen.getByTestId('kml-input'), fixtureFile('malformed.kml', 'application/vnd.google-earth.kml+xml'));
    expect(await screen.findByText(/malformed\.kml could not be read/)).toBeInTheDocument();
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
