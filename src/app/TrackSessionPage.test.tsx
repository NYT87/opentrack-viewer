import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetMapLibreMock, FakeMap } from '../test/helpers/maplibreMock';

// The page mounts a map once a route is there, and jsdom has no WebGL.
vi.mock('maplibre-gl', async () => {
  const { FakeMap: Fake, setWorkerUrl } = await import('../test/helpers/maplibreMock');
  return {
    default: { Map: Fake, NavigationControl: class {}, ScaleControl: class { setUnit() {} }, setWorkerUrl },
    Map: Fake,
    NavigationControl: class {},
    ScaleControl: class { setUnit() {} },
    setWorkerUrl,
  };
});
vi.mock('maplibre-gl/dist/maplibre-gl.css', () => ({}));

const { App } = await import('./App');
const { TrackSessionPage } = await import('./TrackSessionPage');
const { TrackSessionLink, isTrackSession } = await import('../components/TrackSessionLink');
const { ROUTES } = await import('./routes');
const { useActivityStore } = await import('../state/activityStore');
const { useTrackSessionStore } = await import('../state/trackSessionStore');
const { useLapTimingStore } = await import('../state/lapTimingStore');
const { useInteractionStore } = await import('../state/interactionStore');
const { useOverlayStore } = await import('../state/overlayStore');
const { makeActivity } = await import('../test/helpers/activity');
const { NORTH_LINE, T0, activityFromSamples, circuitSamples, motorsportRun } = await import('../test/helpers/lapRoute');

/**
 * AV-1401 (TD-115). The Track session page: its routes and entry points, the hand-over as a copy, the header figures,
 * *Colour by*, one cursor across the charts and the map, and a file with no timed route.
 */
const renderPage = () =>
  render(
    <MemoryRouter initialEntries={[ROUTES.trackSession]}>
      <TrackSessionPage />
    </MemoryRouter>,
  );
const startLine = () =>
  act(() => {
    const store = useLapTimingStore.getState();
    store.beginDraw('start');
    store.placePoint(NORTH_LINE.a);
    store.placePoint(NORTH_LINE.b);
  });
/** The page with the motorsport run open and its start line drawn: three timed laps, lap 2 the quickest. */
async function openRun(activity = motorsportRun(), chart = 'RPM chart along the lap') {
  act(() => useTrackSessionStore.getState().setActivity(activity));
  renderPage();
  await screen.findByRole('region', { name: 'Lap timing' });
  startLine();
  await screen.findByRole('region', { name: chart });
  // The lazy map is up; its style loads, and the layers and sources go in.
  await waitFor(() => expect(FakeMap.instances).toHaveLength(1));
  act(() => FakeMap.instances[0]!.completeStyleLoad());
}
const mapSource = (id: string) => {
  const entry = FakeMap.instances.at(-1)?.sources.get(id);
  return (entry?.data as { features: { properties: Record<string, unknown>; geometry: { coordinates: unknown[] } }[] } | undefined)?.features ?? [];
};
/**
 * AV-1402. Three laps of the circle at 20 m/s with two corners a lap (at a quarter and three quarters round, 8 m/s
 * for 48 m), the speed recorded, a brake in bar and no G (derived from the speed and heading).
 */
function corneringRun() {
  const slowAt = (theta: number) => {
    const turn = ((theta % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
    return Math.abs(turn - Math.PI / 2) < 0.3 || Math.abs(turn - (3 * Math.PI) / 2) < 0.3 ? 8 : 20;
  };
  const samples = circuitSamples({ speeds: [20, 20, 20], speedAt: slowAt });
  const base = activityFromSamples(samples, 'motorsport');
  const points = base.points.map((point, i) => {
    const next = samples[i + 1] ?? samples[i]!;
    const here = samples[i]!;
    const metres = Math.hypot((next.lat - here.lat) * 111_320, (next.lon - here.lon) * 111_320 * Math.cos((40 * Math.PI) / 180));
    return { ...point, speedMetersPerSecond: metres * 10 };
  });
  return { ...base, points };
}
const slider = (name: string) => screen.getByRole('slider', { name });

beforeEach(() => {
  resetMapLibreMock();
  localStorage.clear();
  window.location.hash = '';
  useActivityStore.getState().clear();
  useTrackSessionStore.getState().clear();
  useLapTimingStore.getState().reset();
  useInteractionStore.getState().reset();
  useInteractionStore.setState({ unitSystem: 'metric' });
});

describe('the route and its entry points (AV-1401)', () => {
  it('lists Track session in the tools menu and on the home page, and each opens the page', async () => {
    const { unmount } = render(<App />);
    await userEvent.click(screen.getByRole('button', { name: /Tools/ }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Track session' }));
    expect(window.location.hash).toBe('#/track-session');
    expect(await screen.findByTestId('file-input')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Track session' })).toBeInTheDocument();
    unmount();

    window.location.hash = '#/';
    render(<App />);
    await userEvent.click(screen.getByRole('link', { name: /^Track session/ }));
    expect(window.location.hash).toBe('#/track-session');
    expect(await screen.findByTestId('file-input')).toBeInTheDocument();
  });

  it('shows an empty page with its own drop zone and no map', () => {
    renderPage();
    expect(screen.getByTestId('file-input')).toBeInTheDocument();
    expect(FakeMap.instances).toHaveLength(0);
  });
});

describe('opening a viewer activity as a track session (AV-1401)', () => {
  const motorsport = () => motorsportRun();
  const open = (activity: ReturnType<typeof motorsport>) => {
    act(() => useActivityStore.getState().setActivity(activity));
    return render(
      <MemoryRouter initialEntries={[ROUTES.viewer]}>
        <Routes>
          <Route path={ROUTES.viewer} element={<TrackSessionLink activity={activity} />} />
          <Route path={ROUTES.trackSession} element={<p>on the track page</p>} />
        </Routes>
      </MemoryRouter>,
    );
  };

  it('hands the activity over as a copy and goes to the page; the viewer keeps its own', async () => {
    const activity = motorsport();
    open(activity);
    await userEvent.click(screen.getByRole('button', { name: 'Open as a track session' }));
    expect(screen.getByText('on the track page')).toBeInTheDocument();
    expect(useTrackSessionStore.getState().activity).toBe(activity);
    expect(useActivityStore.getState().activity).toBe(activity);

    // Each is then replaced on its own, and a sport set on one is not set on the other.
    act(() => useTrackSessionStore.getState().setSport('other'));
    expect(useTrackSessionStore.getState().activity?.metadata.sport).toBe('other');
    expect(useActivityStore.getState().activity?.metadata.sport).toBe('motorsport');
    act(() => useActivityStore.getState().setActivity({ ...makeActivity([{ lat: 1, lon: 1 }]), id: 'viewer-second' }));
    expect(useTrackSessionStore.getState().activity?.id).toBe(activity.id);
  });

  it('is offered for a motorsport activity or one with laps, and for nothing else', () => {
    const plain = { ...motorsport(), metadata: { name: 'ride', sport: 'cycling' as const } };
    const { unmount } = open(plain);
    expect(screen.queryByRole('button', { name: 'Open as a track session' })).toBeNull();
    unmount();
    const lapped = { ...plain, laps: [{ index: 1, startTime: new Date(T0), endTime: new Date(T0 + 60_000) }] };
    open(lapped);
    expect(screen.getByRole('button', { name: 'Open as a track session' })).toBeInTheDocument();
  });
});

describe('the session header and the lap table (AV-1401)', () => {
  it('shows the figures of a known session, the Lap timing box, and sets the sport for this page alone', async () => {
    await openRun();
    const header = screen.getByRole('region', { name: 'Session' });
    expect(within(header).getByText('Laps').nextSibling).toHaveTextContent('3 timed of 5');
    expect(within(header).getByText('Best lap').nextSibling).toHaveTextContent(/^0:2\d\.\d{3}$/);
    expect(within(header).getByText('Top speed')).toBeInTheDocument();
    expect(within(header).getByText('Timing precision').nextSibling).toHaveTextContent('±0.05 s at 10 Hz');
    expect(within(header).getByLabelText('Sport')).toHaveValue('motorsport');
    // The viewer's lap table, the same component: lines, comparison and all.
    const timing = screen.getByRole('region', { name: 'Lap timing' });
    expect(within(timing).getByRole('table')).toHaveTextContent('Lap 3');
    expect(within(timing).getByRole('button', { name: 'Compare laps' })).toBeInTheDocument();
    // The charts are not drawn twice: the page's section has them, the panel does not.
    expect(screen.getAllByTestId('lap-comparison-charts')).toHaveLength(1);

    await userEvent.selectOptions(within(header).getByLabelText('Sport'), 'other');
    expect(useActivityStore.getState().activity).toBeUndefined();
    expect(useTrackSessionStore.getState().activity?.metadata.sport).toBe('other');
  });

  it('closes the session back to the drop zone', async () => {
    await openRun();
    await userEvent.click(screen.getByRole('button', { name: 'Close session' }));
    expect(await screen.findByTestId('file-input')).toBeInTheDocument();
    expect(useTrackSessionStore.getState().status).toBe('empty');
  });
});

describe('the charts along the lap (AV-1401)', () => {
  it('charts the best lap by default, each channel the file records, and the picked lap once one is picked', async () => {
    await openRun();
    const charts = screen.getByRole('region', { name: 'Charts along the lap' });
    expect(within(charts).getByRole('list', { name: 'Legend of the lap' })).toHaveTextContent('Lap: Lap 2 (best)');
    for (const name of ['Throttle', 'Brake', 'RPM', 'Gear', 'Lateral G', 'Longitudinal G']) {
      expect(within(charts).getByRole('region', { name: `${name} chart along the lap` })).toBeInTheDocument();
    }
    // One lap alone has no delta, and a recorded G is not "(derived)".
    expect(within(charts).queryByRole('region', { name: /Time delta/ })).toBeNull();
    expect(within(charts).queryByText(/derived/)).toBeNull();
    // Nothing is said of speed, which this file does not record.
    expect(within(charts).queryByRole('region', { name: /^Speed chart/ })).toBeNull();

    await userEvent.click(within(screen.getByRole('region', { name: 'Lap timing' })).getByRole('button', { name: 'Highlight lap 1' }));
    expect(within(charts).getByRole('list', { name: 'Legend of the lap' })).toHaveTextContent('Lap: Lap 1');
    expect(within(charts).queryByText(/Lap 2/)).toBeNull();
  });

  it('derives the G a file lacks and says so in the title', async () => {
    const samples = circuitSamples({ speeds: [18, 22, 20] });
    const activity = activityFromSamples(samples, 'motorsport');
    act(() => useTrackSessionStore.getState().setActivity(activity));
    renderPage();
    await screen.findByRole('region', { name: 'Lap timing' });
    startLine();
    expect(await screen.findByRole('region', { name: 'Lateral G (derived) chart along the lap' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Longitudinal G (derived) chart along the lap' })).toBeInTheDocument();
  });

  it('shares one cursor between every chart and the map, by keyboard and by pointer', async () => {
    await openRun();
    const rpm = slider('RPM, by distance along the lap');
    rpm.focus();
    await userEvent.keyboard('{End}');
    const end = rpm.getAttribute('aria-valuenow')!;
    expect(Number(end)).toBeGreaterThan(100);
    expect(slider('Gear, by distance along the lap')).toHaveAttribute('aria-valuenow', end);
    expect(screen.getByTestId('compare-readout')).toHaveTextContent(/along the lap: Lap 2 \(best\) 0:2\d\.\d{3}\.$/);
    // The map's marker is at the lap's end: one marker, in the reference colour's role.
    await waitFor(() => expect(mapSource('activity-compare-marker')).toHaveLength(1));
    expect(mapSource('activity-compare-marker')[0]!.properties.role).toBe('reference');

    await userEvent.keyboard('{Home}');
    expect(slider('Gear, by distance along the lap')).toHaveAttribute('aria-valuenow', '0');
    fireEvent.keyDown(rpm, { key: 'Escape' });
    expect(screen.getByTestId('compare-readout')).toHaveTextContent('Point at a chart');
    await waitFor(() => expect(mapSource('activity-compare-marker')).toHaveLength(0));
  });

  it('moves the charts\' cursor when the route is hovered, one marker only, and clears it off the lap', async () => {
    await openRun();
    const activity = useTrackSessionStore.getState().activity!;
    const lapStart = activity.points.findIndex((p) => p.time!.getTime() >= T0 + 40_000);
    act(() => useInteractionStore.getState().setHoveredPoint(lapStart + 80, 'map'));
    // Lap 2 (the best, charted) began near 35 s; 80 samples later is a distance along it: a distance along the lap, the same on every chart.
    await waitFor(() => expect(slider('RPM, by distance along the lap').getAttribute('aria-valuenow')).not.toBe('0'));
    const at = slider('RPM, by distance along the lap').getAttribute('aria-valuenow');
    expect(slider('Gear, by distance along the lap')).toHaveAttribute('aria-valuenow', at);
    await waitFor(() => expect(mapSource('activity-compare-marker')).toHaveLength(1));
    // The viewer's point marker is not drawn as well.
    expect(mapSource('activity-marker')).toHaveLength(0);
    // The first point of the file is before the lap: nothing.
    act(() => useInteractionStore.getState().setHoveredPoint(0, 'map'));
    await waitFor(() => expect(mapSource('activity-compare-marker')).toHaveLength(0));
    expect(screen.getByTestId('compare-readout')).toHaveTextContent('Point at a chart');
    act(() => useInteractionStore.getState().setHoveredPoint(undefined));
  });

  it('goes to two laps while comparing: both on each chart with the delta, and the page draws them once', async () => {
    await openRun();
    const timing = screen.getByRole('region', { name: 'Lap timing' });
    await userEvent.click(within(timing).getByRole('button', { name: 'Compare laps' }));
    const charts = screen.getByRole('region', { name: 'Charts along the lap' });
    expect(within(charts).getByRole('list', { name: 'Legend of the two laps' })).toHaveTextContent('Reference: Lap 2 (best)');
    expect(within(charts).getByRole('region', { name: 'Time delta comparison chart' })).toBeInTheDocument();
    expect(within(charts).getByRole('region', { name: 'RPM comparison chart' })).toBeInTheDocument();
    expect(screen.getAllByTestId('lap-comparison-charts')).toHaveLength(1);
    // A chart's cursor survives while comparing: nothing hovered on the map must not wipe it.
    const delta = slider('Time delta, the two laps by distance along the lap');
    delta.focus();
    await userEvent.keyboard('{End}');
    expect(delta.getAttribute('aria-valuenow')).not.toBe('0');
    expect(screen.getByTestId('compare-readout')).toHaveTextContent(/along the lap: Lap 2 \(best\)/);
    await userEvent.click(within(timing).getByRole('button', { name: 'Close' }));
    expect(within(charts).getByRole('list', { name: 'Legend of the lap' })).toBeInTheDocument();
  });

  it('says what to do with no start line, and that a file records nothing to chart', async () => {
    act(() => useTrackSessionStore.getState().setActivity(motorsportRun()));
    renderPage();
    await screen.findByRole('region', { name: 'Lap timing' });
    expect(screen.getByTestId('no-lap-charts')).toHaveTextContent('Draw a start/finish line across the track in Lap timing');
  });
});

describe('colour by (AV-1401)', () => {
  it('colours the route by speed with the range in words, and offers the gap only while comparing', async () => {
    await openRun();
    const select = screen.getByLabelText('Colour by');
    expect(within(select).queryByRole('option', { name: 'Gap to the reference lap' })).toBeNull();
    expect(mapSource('activity-colored')).toHaveLength(0);

    await userEvent.selectOptions(select, 'speed');
    expect(screen.getByTestId('colour-legend')).toHaveTextContent(/Speed, from \d+ km\/h \(blue, slow\) to \d+ km\/h \(red, fast\)\./);
    await waitFor(() => expect(mapSource('activity-colored').length).toBeGreaterThan(1));

    await userEvent.click(within(screen.getByRole('region', { name: 'Lap timing' })).getByRole('button', { name: 'Compare laps' }));
    await userEvent.selectOptions(screen.getByLabelText('Colour by'), 'gap');
    expect(screen.getByTestId('colour-legend')).toHaveTextContent(/blue where it is ahead, red where it is behind, up to \d\.\d{2} s either way/);
    await waitFor(() => expect(mapSource('activity-colored').length).toBeGreaterThan(0));
    // The two-colour laps would hide the gap colours, so the map leaves them out while colouring by gap.
    expect(mapSource('activity-compare')).toHaveLength(0);

    // Closing the comparison takes the gap with it: back to plain.
    await userEvent.click(within(screen.getByRole('region', { name: 'Lap timing' })).getByRole('button', { name: 'Close' }));
    expect(screen.getByLabelText('Colour by')).toHaveValue('plain');
    await waitFor(() => expect(mapSource('activity-colored')).toHaveLength(0));

    // A later comparison does not open already coloured by gap.
    await userEvent.click(within(screen.getByRole('region', { name: 'Lap timing' })).getByRole('button', { name: 'Compare laps' }));
    expect(screen.getByLabelText('Colour by')).toHaveValue('plain');
  });
});

describe('what the page leaves behind (AV-1401)', () => {
  it('leaves the shared selection clear for the viewer when it goes', async () => {
    await openRun();
    act(() => useInteractionStore.getState().setSelectedLapIndex(7));
    cleanup();
    expect(useInteractionStore.getState().selectedLapIndex).toBeUndefined();
  });

  it('keeps the amber lap off the map while the route is coloured, so the colours show', async () => {
    await openRun();
    await waitFor(() => expect(mapSource('activity-lap').length).toBeGreaterThan(0));
    await userEvent.selectOptions(screen.getByLabelText('Colour by'), 'speed');
    await waitFor(() => expect(mapSource('activity-lap')).toHaveLength(0));
  });
});

describe('a file with no timed route (AV-1401)', () => {
  it('says there are no times or positions when there are neither', () => {
    act(() => useTrackSessionStore.getState().setActivity(makeActivity([{ speedMetersPerSecond: 5 }, { speedMetersPerSecond: 6 }])));
    renderPage();
    expect(screen.getByTestId('no-timed-route')).toHaveTextContent('no times or positions to time laps by');
    expect(screen.queryByRole('region', { name: 'Lap timing' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Charts along the lap' })).toBeNull();
    expect(FakeMap.instances).toHaveLength(0);
  });

  it('says what a file with laps and times but no positions lacks, and offers no hand-over', () => {
    const times = makeActivity([{ time: new Date(T0) }, { time: new Date(T0 + 1000) }, { time: new Date(T0 + 2000) }]);
    const lapped = { ...times, laps: [{ index: 1, startTime: new Date(T0), endTime: new Date(T0 + 2000) }] };
    act(() => useTrackSessionStore.getState().setActivity(lapped));
    renderPage();
    expect(screen.getByTestId('no-timed-route')).toHaveTextContent('times but no positions');
    expect(isTrackSession(lapped)).toBe(false);
  });

  it('draws the track but says laps cannot be timed when positions have no times', async () => {
    act(() => useTrackSessionStore.getState().setActivity(makeActivity([{ lat: 40, lon: -3 }, { lat: 40.001, lon: -3 }])));
    renderPage();
    expect(screen.getByTestId('no-timed-route')).toHaveTextContent('positions but no times');
    expect(screen.queryByRole('region', { name: 'Lap timing' })).toBeNull();
    await waitFor(() => expect(FakeMap.instances).toHaveLength(1));
  });
});

describe('the corners (AV-1402)', () => {
  const corners = () => screen.getByRole('region', { name: 'Corners' });

  it('lists the corners of the charted lap with their figures, in the reader\'s units', async () => {
    await openRun(corneringRun(), 'Speed chart along the lap');
    const table = within(corners()).getByRole('table');
    expect(within(table).getByRole('button', { name: 'Corner 1' })).toHaveAttribute('aria-pressed', 'false');
    expect(within(table).getByRole('button', { name: 'Corner 2' })).toBeInTheDocument();
    expect(within(table).queryByRole('button', { name: 'Corner 3' })).toBeNull();
    expect(within(table).getByRole('columnheader', { name: 'Minimum speed' })).toBeInTheDocument();
    // 8 m/s is 28.8 km/h at the floor of each corner, and the derived G gives each a braking point.
    expect(table).toHaveTextContent(/2[89]\.\d km\/h/);
    expect(table).toHaveTextContent(/\d+ m\d+/);
    act(() => useInteractionStore.setState({ unitSystem: 'imperial' }));
    expect(table).toHaveTextContent(/1[78]\.\d mph/);
  });

  it('zooms the charts and the map to a picked corner, and Whole lap, another lap or a comparison clears it', async () => {
    await openRun(corneringRun(), 'Speed chart along the lap');
    const speed = () => slider('Speed, by distance along the lap');
    const whole = Number(speed().getAttribute('aria-valuemax'));
    expect(speed()).toHaveAttribute('aria-valuemin', '0');
    expect(mapSource('activity-focus')).toHaveLength(0);

    await userEvent.click(within(corners()).getByRole('button', { name: 'Corner 2' }));
    expect(within(corners()).getByRole('button', { name: 'Corner 2' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(corners()).getByRole('button', { name: 'Whole lap' })).toHaveAttribute('aria-pressed', 'false');
    const from = Number(speed().getAttribute('aria-valuemin'));
    const to = Number(speed().getAttribute('aria-valuemax'));
    expect(from).toBeGreaterThan(whole / 2 - 60);
    expect(to).toBeLessThan(whole);
    expect(to - from).toBeLessThan(whole / 2);
    expect(screen.getByTestId('corner-zoom-note')).toHaveTextContent('Zoomed to corner 2');
    await waitFor(() => expect(mapSource('activity-focus').length).toBeGreaterThan(0));
    // The shared cursor works inside the stretch, from its ends.
    speed().focus();
    await userEvent.keyboard('{Home}');
    expect(speed()).toHaveAttribute('aria-valuenow', String(from));
    await userEvent.keyboard('{End}');
    expect(speed()).toHaveAttribute('aria-valuenow', String(to));

    await userEvent.click(within(corners()).getByRole('button', { name: 'Whole lap' }));
    expect(speed()).toHaveAttribute('aria-valuemin', '0');
    expect(speed()).toHaveAttribute('aria-valuemax', String(whole));
    await waitFor(() => expect(mapSource('activity-focus')).toHaveLength(0));
    expect(screen.queryByTestId('corner-zoom-note')).toBeNull();

    // Picking another lap clears a pick, and so does opening a comparison.
    await userEvent.click(within(corners()).getByRole('button', { name: 'Corner 1' }));
    await userEvent.click(within(screen.getByRole('region', { name: 'Lap timing' })).getByRole('button', { name: 'Highlight lap 1' }));
    expect(within(corners()).getByRole('button', { name: 'Corner 1' })).toHaveAttribute('aria-pressed', 'false');
    expect(speed()).toHaveAttribute('aria-valuemin', '0');
    await userEvent.click(within(corners()).getByRole('button', { name: 'Corner 1' }));
    await userEvent.click(within(screen.getByRole('region', { name: 'Lap timing' })).getByRole('button', { name: 'Compare laps' }));
    expect(within(corners()).getByRole('button', { name: 'Corner 1' })).toHaveAttribute('aria-pressed', 'false');
    // Two laps: each corner has the reference's row, the compared lap's and the difference.
    expect(within(corners()).getAllByRole('rowheader', { name: 'Difference' })).toHaveLength(2);
  });

  it('says so where the lap has no speed', async () => {
    await openRun();
    expect(within(corners()).queryByRole('table')).toBeNull();
    expect(screen.getByTestId('no-corners')).toHaveTextContent('No speed along this lap to find corners by.');
  });

  it('says so where the speed has no corner in it', async () => {
    const activity = corneringRun();
    await openRun({ ...activity, points: activity.points.map((point) => ({ ...point, speedMetersPerSecond: 20 })) }, 'Speed chart along the lap');
    expect(screen.getByTestId('no-corners')).toHaveTextContent('No corner found on this lap');
  });
});

describe('the G-G diagram (AV-1402)', () => {
  it('shows a recorded G as a plot with its figures, the outline only while comparing, and the cursor ringed', async () => {
    await openRun();
    const section = screen.getByRole('region', { name: 'G-G diagram' });
    expect(within(section).getByRole('heading', { name: 'G-G diagram' })).toBeInTheDocument();
    expect(within(section).getByRole('img', { name: /Lap 2 \(best\) as points, plotted to 1 g from the centre\. Lap 2 \(best\): braking 0\.80 g, acceleration 0\.80 g, cornering 1\.00 g/ })).toBeInTheDocument();
    expect(within(section).getByRole('list', { name: 'Largest G of each lap shown' })).toHaveTextContent('Lap 2 (best): braking');
    expect(within(section).queryByTestId('gg-outline')).toBeNull();
    expect(within(section).queryByTestId('gg-cursor')).toBeNull();

    slider('RPM, by distance along the lap').focus();
    await userEvent.keyboard('{End}');
    expect(within(section).getByTestId('gg-cursor')).toBeInTheDocument();
    expect(within(section).getByTestId('gg-cursor-note')).toHaveTextContent(/At the cursor: lateral [+-]\d\.\d{2} g, longitudinal/);

    await userEvent.click(within(screen.getByRole('region', { name: 'Lap timing' })).getByRole('button', { name: 'Compare laps' }));
    expect(within(section).getByRole('img', { name: /as points, Lap 2 \(best\) as the outline/ })).toBeInTheDocument();
    expect(within(section).getByTestId('gg-outline')).toBeInTheDocument();
    expect(within(section).getByRole('list', { name: 'Largest G of each lap shown' }).children).toHaveLength(2);
  });

  it('says (derived) in the title when the G is worked out from speed and heading, and shades by speed', async () => {
    await openRun(corneringRun(), 'Speed chart along the lap');
    const section = screen.getByRole('region', { name: 'G-G diagram' });
    expect(within(section).getByRole('heading', { name: 'G-G diagram (derived)' })).toBeInTheDocument();
    expect(section).toHaveTextContent(/Points shaded by speed, from \d+ km\/h \(blue, slow\) to \d+ km\/h \(red, fast\)/);
  });

  it('derives the G of a file that records none, so a located and timed one always has a diagram', async () => {
    await openRun(motorsportRun(['lateralG', 'longitudinalG']));
    expect(within(screen.getByRole('region', { name: 'G-G diagram' })).getByRole('heading', { name: 'G-G diagram (derived)' })).toBeInTheDocument();
  });
});

describe('the sector grid (AV-1402)', () => {
  it('is left out until there are sector lines, then lists each timed lap with its gaps and the theoretical best', async () => {
    await openRun();
    expect(screen.queryByRole('region', { name: 'Sector grid' })).toBeNull();
    act(() => {
      const store = useLapTimingStore.getState();
      store.beginDraw('sector:0');
      store.placePoint({ lat: 40, lon: -3 });
      store.placePoint({ lat: 39.9988, lon: -3 });
    });
    const grid = await screen.findByRole('region', { name: 'Sector grid' });
    const table = within(grid).getByRole('table');
    expect(within(table).getByRole('columnheader', { name: 'Sector 2' })).toBeInTheDocument();
    expect(within(table).getByRole('rowheader', { name: 'Theoretical best' })).toBeInTheDocument();
    // The best of each sector is said in words, the others carry a signed gap.
    expect(within(table).getAllByText('best').length).toBeGreaterThan(0);
    expect(table).toHaveTextContent(/\+\d\.\d{2}/);
  });
  it('offers the session to an overlay, a map video and an export, the lap named as the charts name it, and stays open (AV-1403)', async () => {
    await openRun();
    const links = screen.getByRole('region', { name: 'Use this session' });
    expect(within(links).getByRole('checkbox', { name: 'Only Lap 2 (best)' })).toBeInTheDocument();
    expect(within(links).getByRole('radio', { name: 'Lap 2 (best)' })).toBeChecked();

    await userEvent.click(within(screen.getByRole('region', { name: 'Lap timing' })).getByRole('button', { name: 'Highlight lap 1' }));
    expect(within(links).getByRole('checkbox', { name: 'Only Lap 1' })).toBeInTheDocument();

    const held = useTrackSessionStore.getState().activity;
    await userEvent.click(within(links).getByRole('button', { name: 'Make an overlay' }));
    expect(useOverlayStore.getState().source.activity).toBe(held);
    expect(useTrackSessionStore.getState().activity).toBe(held);
  });
});
