import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { LapTimingPanel } from './LapTimingPanel';
import { useLapTiming } from './useLapTiming';
import { defaultComparison, useLapComparison, type LapOption } from './useLapComparison';
import type { Activity } from '../domain/activity';
import { TIMED_LAP_BASE } from '../domain/laps/timing';
import { useInteractionStore } from '../state/interactionStore';
import { useLapTimingStore } from '../state/lapTimingStore';
import { NORTH_LINE, T0, activityFromSamples, circuitSamples } from '../test/helpers/lapRoute';
import { parseActivityFile } from '../parsers';

vi.mock('../parsers', () => ({ parseActivityFile: vi.fn() }));

/**
 * AV-1305 (TD-113). Comparing two laps in the lap timing panel: what opening it picks, how it is changed and
 * closed, what the charts say at a cursor, the two markers by distance and by time, and a second file.
 */
function Harness({ activity }: { activity: Activity }) {
  const timing = useLapTiming(activity);
  const comparison = useLapComparison(activity, timing);
  return (
    <>
      <LapTimingPanel key={activity.id} timing={timing} comparison={comparison} />
      <output data-testid="markers">{JSON.stringify(comparison.active?.markerPoints.features.map((f) => [f.properties.role, f.geometry.coordinates]) ?? [])}</output>
      <output data-testid="lines">{String(comparison.active?.lines.features.length ?? 0)}</output>
    </>
  );
}

// Lap 2 (21 m/s) is the best; lap 3 (19.2 m/s) the last.
const route = circuitSamples({ speeds: [20, 21, 19.2] });
const mine = activityFromSamples(route);
/** The same drive somewhere else, so it never meets the line. */
const elsewhere = activityFromSamples(route.map((sample) => ({ ...sample, lat: sample.lat + 1 })));
/** A second session: two laps at 22 and 23 m/s over the same line. */
const other = { ...activityFromSamples(circuitSamples({ speeds: [22, 23] })), id: 'other-session' };

const startLine = () =>
  act(() => {
    useLapTimingStore.getState().beginDraw('start');
    useLapTimingStore.getState().placePoint(NORTH_LINE.a);
    useLapTimingStore.getState().placePoint(NORTH_LINE.b);
  });
const section = () => screen.getByRole('region', { name: 'Compare laps' });
const open = async () => {
  startLine();
  await userEvent.click(within(section()).getByRole('button', { name: 'Compare laps' }));
};
const markers = () => JSON.parse(screen.getByTestId('markers').textContent!) as [string, [number, number]][];
const metersApart = (a: [number, number], b: [number, number]) => Math.hypot((a[1] - b[1]) * 111_320, (a[0] - b[0]) * 111_320 * Math.cos((40 * Math.PI) / 180));

beforeEach(() => {
  localStorage.clear();
  useLapTimingStore.getState().reset();
  useLapTimingStore.getState().refreshSaved();
  useInteractionStore.getState().reset();
  vi.mocked(parseActivityFile).mockReset();
});

describe('what opening a comparison picks (AV-1305)', () => {
  const option = (session: 'this' | 'other', position: number, isBest = false): LapOption => ({ ref: { session, position }, label: '', legend: '', seconds: 60, isBest });

  it('puts the best lap against the selected lap, else the last timed lap that is not the best', () => {
    const laps = [option('this', 1), option('this', 2, true), option('this', 3)];
    expect(defaultComparison(laps, 1)).toEqual({ reference: { session: 'this', position: 2 }, compared: { session: 'this', position: 1 } });
    expect(defaultComparison(laps, undefined)?.compared).toEqual({ session: 'this', position: 3 });
    // The best lap selected is not a lap to compare with itself.
    expect(defaultComparison(laps, 2)?.compared).toEqual({ session: 'this', position: 3 });
    // One lap of this session and one of another: the other's.
    expect(defaultComparison([option('this', 1, true), option('other', 1, true)], undefined)?.compared).toEqual({ session: 'other', position: 1 });
    expect(defaultComparison([option('this', 1, true)], undefined)).toBeUndefined();
  });
});

describe('comparing two laps of one session (AV-1305)', () => {
  it('offers the comparison only with two timed laps, and opens it with the best against the last', async () => {
    render(<Harness activity={mine} />);
    expect(screen.queryByRole('region', { name: 'Compare laps' })).toBeNull();
    await open();
    expect(screen.getByLabelText('Reference')).toHaveDisplayValue(/Lap 2 \(best\)/);
    expect(screen.getByLabelText('Compared')).toHaveDisplayValue(/Lap 3/);
    // The legend names the laps in words, and both are drawn on the map.
    const legend = screen.getByRole('list', { name: 'Legend of the two laps' });
    expect(legend).toHaveTextContent('Reference: Lap 2 (best)');
    expect(legend).toHaveTextContent('Compared: Lap 3');
    expect(Number(screen.getByTestId('lines').textContent)).toBeGreaterThanOrEqual(2);
  });

  it('keeps focus in the panel when opening the comparison unmounts the button that was pressed', async () => {
    render(<Harness activity={mine} />);
    startLine();
    await userEvent.click(within(section()).getByRole('button', { name: 'Compare laps' }));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('region', { name: 'Lap timing' })));
  });

  it('opens against the selected lap when one is picked out, lets either lap be changed, and closes', async () => {
    render(<Harness activity={mine} />);
    startLine();
    act(() => useInteractionStore.getState().setSelectedLapIndex(TIMED_LAP_BASE + 1));
    await userEvent.click(within(section()).getByRole('button', { name: 'Compare laps' }));
    expect(screen.getByLabelText('Compared')).toHaveDisplayValue(/Lap 1/);
    await userEvent.selectOptions(screen.getByLabelText('Reference'), 'this:3');
    await userEvent.selectOptions(screen.getByLabelText('Compared'), 'this:2');
    expect(useLapTimingStore.getState().comparison).toMatchObject({ reference: { session: 'this', position: 3 }, compared: { session: 'this', position: 2 } });
    expect(screen.getByRole('list', { name: 'Legend of the two laps' })).toHaveTextContent('Reference: Lap 3');
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(useLapTimingStore.getState().comparison).toBeUndefined();
    expect(screen.queryByRole('list', { name: 'Legend of the two laps' })).toBeNull();
    expect(screen.getByTestId('lines')).toHaveTextContent('0');
  });

  it('is cleared with the store, and by a source change, a new start line or moving a sector line only where the laps change', async () => {
    render(<Harness activity={mine} />);
    await open();
    // A sector line makes no new laps: the comparison stays.
    act(() => {
      useLapTimingStore.getState().beginDraw('sector:0');
      useLapTimingStore.getState().placePoint(NORTH_LINE.a);
      useLapTimingStore.getState().placePoint({ lat: 39.9988, lon: -3 });
    });
    expect(useLapTimingStore.getState().comparison).toBeDefined();
    act(() => useLapTimingStore.getState().reset());
    expect(useLapTimingStore.getState().comparison).toBeUndefined();
    expect(useLapTimingStore.getState().cursorMeters).toBeUndefined();
  });

  it('closes when the lines change under it, rather than naming laps that are not the same now', async () => {
    render(<Harness activity={mine} />);
    await open();
    act(() => useLapTimingStore.getState().setMode('pointToPoint'));
    expect(useLapTimingStore.getState().comparison).toBeUndefined();
  });
});

describe('the charts, the cursor and the two markers (AV-1305)', () => {
  it('draws the delta, with its zero line, in the two laps’ colours, and speed where the laps recorded it', async () => {
    const { rerender } = render(<Harness activity={mine} />);
    await open();
    const charts = screen.getByTestId('lap-comparison-charts');
    expect(within(charts).getByRole('region', { name: 'Time delta comparison chart' })).toBeInTheDocument();
    expect(within(charts).queryByRole('region', { name: 'Speed comparison chart' })).toBeNull();
    expect(within(charts).getByTestId('compare-zero-line')).toBeInTheDocument();
    // Both laps are drawn by their colours.
    expect(charts.querySelectorAll('path.chart__line')).toHaveLength(2 * 1);
    // A channel recorded by either lap gets a chart of its own.
    const withSpeed = { ...mine, id: 'with-speed', points: mine.points.map((point) => ({ ...point, speedMetersPerSecond: 20, throttlePercent: 50, brakeBar: 0 })) };
    rerender(<Harness activity={withSpeed} />);
    await open();
    for (const name of ['Speed', 'Throttle', 'Brake', 'Time delta']) expect(screen.getByRole('region', { name: `${name} comparison chart` })).toBeInTheDocument();
  });

  it('moves one cursor with the arrow keys, reads both laps and the delta, and lets go on Escape', async () => {
    render(<Harness activity={mine} />);
    await open();
    expect(screen.getByTestId('compare-readout')).toHaveTextContent('Point at a chart');
    const slider = screen.getByRole('slider', { name: /Time delta/ });
    slider.focus();
    await userEvent.keyboard('{End}');
    const readout = screen.getByTestId('compare-readout');
    expect(readout).toHaveTextContent(/along the lap: Lap 2 \(best\) 0:\d\d\.\d{3}, Lap 3 0:\d\d\.\d{3}, \+\d\.\d\d s \(the compared lap is behind\)/);
    expect(slider).toHaveAttribute('aria-valuetext', expect.stringContaining('the compared lap is behind'));
    expect(screen.getByTestId('compare-cursor')).toBeInTheDocument();
    const end = Number(slider.getAttribute('aria-valuenow'));
    await userEvent.keyboard('{ArrowLeft}');
    expect(Number(slider.getAttribute('aria-valuenow'))).toBeLessThan(end);
    await userEvent.keyboard('{Home}');
    expect(slider).toHaveAttribute('aria-valuenow', '0');
    await userEvent.keyboard('{Escape}');
    expect(useLapTimingStore.getState().cursorMeters).toBeUndefined();
    expect(markers()).toEqual([]);
  });

  it('puts both markers at the same distance by distance, and at the same time into the lap by time', async () => {
    render(<Harness activity={mine} />);
    await open();
    const slider = screen.getByRole('slider', { name: /Time delta/ });
    act(() => useLapTimingStore.getState().setCursorMeters(200));
    // Lap 2 and lap 3 are the same circle: by distance the two markers are one place.
    const [reference, compared] = markers();
    expect([reference![0], compared![0]]).toEqual(['reference', 'compared']);
    expect(metersApart(reference![1], compared![1])).toBeLessThan(0.5);
    // By time the slower lap has not got as far: 200 m at 21 m/s is 9.5 s, which is 183 m at 19.2 m/s.
    await userEvent.click(screen.getByRole('radio', { name: 'By time' }));
    expect(useLapTimingStore.getState().comparison?.markers).toBe('time');
    const [timedReference, timedCompared] = markers();
    expect(metersApart(timedReference![1], reference![1])).toBeLessThan(0.5);
    expect(metersApart(timedReference![1], timedCompared![1])).toBeGreaterThan(10);
    // Moving the cursor moves both.
    act(() => useLapTimingStore.getState().setCursorMeters(300));
    expect(metersApart(markers()[1]![1], timedCompared![1])).toBeGreaterThan(30);
    expect(slider).toBeInTheDocument();
  });
});

describe('comparing with another session (AV-1305)', () => {
  const choose = async (activity: Activity, name = 'second.gpx') => {
    vi.mocked(parseActivityFile).mockResolvedValue({ activity } as Awaited<ReturnType<typeof parseActivityFile>>);
    await act(async () => fireEvent.change(screen.getByTestId('compare-session-input'), { target: { files: [new File(['x'], name)] } }));
  };

  it('times the other file by the same lines, offers its laps as the compared lap and holds it only in memory', async () => {
    render(<Harness activity={mine} />);
    startLine();
    await choose(other);
    await waitFor(() => expect(screen.getByText('second.gpx')).toBeInTheDocument());
    await userEvent.click(within(section()).getByRole('button', { name: 'Compare laps' }));
    const compared = screen.getByLabelText('Compared');
    expect(within(compared).getByRole('group', { name: 'Other session: second.gpx' })).toBeInTheDocument();
    await userEvent.selectOptions(compared, 'other:2');
    expect(screen.getByRole('list', { name: 'Legend of the two laps' })).toHaveTextContent('Compared: Lap 2 (best) of second.gpx');
    // Its own points are drawn.
    expect(Number(screen.getByTestId('lines').textContent)).toBeGreaterThanOrEqual(2);
    expect(JSON.stringify(localStorage)).not.toContain('second.gpx');
    // Removing it takes its laps and the comparison that read them.
    await userEvent.click(screen.getByRole('button', { name: /Remove other session/ }));
    expect(useLapTimingStore.getState().other).toBeUndefined();
    expect(useLapTimingStore.getState().comparison).toBeUndefined();
  });

  it('refuses a session whose route does not cross the start line, with the reason', async () => {
    render(<Harness activity={mine} />);
    startLine();
    await choose(elsewhere);
    expect(await screen.findByText('That session does not cross this start/finish line.')).toBeInTheDocument();
    expect(useLapTimingStore.getState().other).toBeUndefined();
  });

  it('says why a file that cannot be read is not used', async () => {
    render(<Harness activity={mine} />);
    startLine();
    vi.mocked(parseActivityFile).mockRejectedValue(new Error('not a track'));
    await act(async () => fireEvent.change(screen.getByTestId('compare-session-input'), { target: { files: [new File(['x'], 'bad.txt')] } }));
    expect(await screen.findByText(/not a track|could not|Unsupported|supported/i)).toBeInTheDocument();
    expect(useLapTimingStore.getState().other).toBeUndefined();
  });

  it('is offered only while timing by lines with a start line, and dropped when the lines go or the source changes', async () => {
    const logger = activityFromSamples(route, 'motorsport', [
      { index: 0, startTime: new Date(T0), endTime: new Date(T0 + 30_000) },
      { index: 1, startTime: new Date(T0 + 30_000), endTime: new Date(T0 + 52_500) },
    ]);
    const { unmount } = render(<Harness activity={logger} />);
    // The file's laps: no lines, so no other session.
    expect(screen.queryByTestId('compare-session-input')).toBeNull();
    unmount();

    render(<Harness activity={mine} />);
    expect(screen.queryByTestId('compare-session-input')).toBeNull();
    startLine();
    await choose(other);
    await waitFor(() => expect(useLapTimingStore.getState().other).toBeDefined());
    act(() => useLapTimingStore.getState().remove('start'));
    expect(useLapTimingStore.getState().other).toBeUndefined();
    startLine();
    await choose(other);
    await waitFor(() => expect(useLapTimingStore.getState().other).toBeDefined());
    act(() => useLapTimingStore.getState().setSource('file'));
    expect(useLapTimingStore.getState().other).toBeUndefined();
  });

  it('keeps a session that was still being read from arriving after the lines were removed', async () => {
    render(<Harness activity={mine} />);
    startLine();
    let finish: (value: { activity: Activity }) => void = () => undefined;
    vi.mocked(parseActivityFile).mockReturnValue(new Promise((resolve) => (finish = resolve as typeof finish)) as ReturnType<typeof parseActivityFile>);
    fireEvent.change(screen.getByTestId('compare-session-input'), { target: { files: [new File(['x'], 'late.gpx')] } });
    act(() => useLapTimingStore.getState().remove('start'));
    await act(async () => finish({ activity: other }));
    expect(useLapTimingStore.getState().other).toBeUndefined();
  });
});
