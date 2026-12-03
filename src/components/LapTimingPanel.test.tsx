import { beforeEach, describe, expect, it } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { LapTimingPanel, formatGap, formatLapTime, formatPrecision } from './LapTimingPanel';
import { useLapTiming } from './useLapTiming';
import { useLapComparison } from './useLapComparison';
import type { Activity } from '../domain/activity';
import { TIMING_LINES_STORAGE_KEY } from '../domain/laps/savedLines';
import { useInteractionStore } from '../state/interactionStore';
import { useLapTimingStore } from '../state/lapTimingStore';
import { EAST_LINE, NORTH_LINE, SOUTH_LINE, T0, activityFromSamples, circuitSamples } from '../test/helpers/lapRoute';

function Harness({ activity }: { activity: Activity }) {
  const timing = useLapTiming(activity);
  const comparison = useLapComparison(activity, timing);
  return <LapTimingPanel key={activity.id} timing={timing} comparison={comparison} />;
}

const samples = circuitSamples({ speeds: [20, 21, 19.2] });
const plain = activityFromSamples(samples);
const logger = activityFromSamples(samples, 'motorsport', [
  { index: 0, startTime: new Date(T0), endTime: new Date(T0 + 30_000) },
  { index: 1, startTime: new Date(T0 + 30_000), endTime: new Date(T0 + 52_500) },
]);

/** Two presses on the map, as the viewer routes them into the store. */
function drawLine(from: { lat: number; lon: number }, to: { lat: number; lon: number }) {
  act(() => {
    // With no button pressed first, the start line.
    if (!useLapTimingStore.getState().drawing) useLapTimingStore.getState().beginDraw('start');
    useLapTimingStore.getState().placePoint(from);
    useLapTimingStore.getState().placePoint(to);
  });
}

const rows = () => within(screen.getByRole('table')).getAllByRole('row').slice(1);

beforeEach(() => {
  localStorage.clear();
  useLapTimingStore.getState().reset();
  useLapTimingStore.getState().refreshSaved();
  useInteractionStore.getState().reset();
});

describe('formatting lap times (AV-1303)', () => {
  it('writes times to the millisecond, gaps with their sign, and the precision', () => {
    expect(formatLapTime(83.4567)).toBe('1:23.457');
    expect(formatLapTime(5.2)).toBe('0:05.200');
    expect(formatLapTime(3725.001)).toBe('1:02:05.001');
    expect(formatLapTime(undefined)).toBe('—');
    expect(formatGap(0.421)).toBe('+0.42 s');
    expect(formatGap(-1.5)).toBe('-1.50 s');
    expect(formatPrecision({ seconds: 0.05, hz: 10 })).toBe('±0.05 s at 10 Hz');
    expect(formatPrecision({ seconds: 0.005, hz: 100 })).toBe('±0.005 s at 100 Hz');
  });
});

describe('the lap timing panel (AV-1303)', () => {
  it('asks for a line before it lists laps', () => {
    render(<Harness activity={plain} />);
    expect(screen.getByText(/Draw a start\/finish line across the track/)).toBeInTheDocument();
    expect(screen.queryByRole('table')).toBeNull();
    // No logger laps in a plain file: no choice of source.
    expect(screen.queryByRole('radio', { name: 'Laps from the file' })).toBeNull();
  });

  it('draws a line with two presses and lists the laps, the best marked in words', async () => {
    const user = userEvent.setup();
    render(<Harness activity={plain} />);
    await user.click(screen.getByRole('button', { name: 'Draw start/finish line' }));
    expect(screen.getByRole('status')).toHaveTextContent(/first end/);
    act(() => useLapTimingStore.getState().placePoint(NORTH_LINE.a));
    expect(screen.getByRole('status')).toHaveTextContent(/second end/);
    act(() => useLapTimingStore.getState().placePoint(NORTH_LINE.b));

    expect(screen.queryByRole('status')).toBeNull();
    const table = rows().map((row) => row.textContent);
    expect(table.map((text) => text?.replace(/\d:\d\d\.\d{3}/g, 'T'))).toEqual([
      expect.stringContaining('Out lapNot timed'),
      'Lap 1T',
      'Lap 2T (best)',
      'Lap 3T',
      expect.stringContaining('In lapNot timed'),
    ]);
    expect(rows()[2]!.textContent).toMatch(/0:23\.9\d\d \(best\)/);
    expect(screen.getByText(/Times are good to ±0\.05 s at 10 Hz/)).toBeInTheDocument();
  });

  it('puts an end at the map\u2019s centre for a reader with a keyboard, and Escape cancels a drawing', async () => {
    const user = userEvent.setup();
    render(<Harness activity={plain} />);
    act(() => useLapTimingStore.getState().setMapCenter(NORTH_LINE.a));
    await user.click(screen.getByRole('button', { name: 'Draw start/finish line' }));
    await user.click(screen.getByRole('button', { name: 'Place at the map\u2019s centre' }));
    act(() => useLapTimingStore.getState().setMapCenter(NORTH_LINE.b));
    await user.click(screen.getByRole('button', { name: 'Place at the map\u2019s centre' }));
    expect(useLapTimingStore.getState().start).toEqual(NORTH_LINE);

    await user.click(screen.getByRole('button', { name: 'Add a sector line' }));
    expect(screen.getByRole('status')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('status')).toBeNull();
    expect(useLapTimingStore.getState().sectors).toEqual([]);
  });

  it('writes each end as coordinates, which move the line when changed', async () => {
    const user = userEvent.setup();
    render(<Harness activity={plain} />);
    drawLine(NORTH_LINE.a, NORTH_LINE.b);
    const field = () => screen.getByRole('textbox', { name: 'Start/finish line, end B latitude' });
    let latitude = field();
    expect(latitude).toHaveValue('40.001200');
    await user.clear(latitude);
    await user.type(latitude, '40.0015{Enter}');
    expect(useLapTimingStore.getState().start?.b.lat).toBe(40.0015);
    // A value that is not a place goes back (the field is a new element once its value changed).
    latitude = field();
    await user.clear(latitude);
    await user.type(latitude, '95{Enter}');
    expect(useLapTimingStore.getState().start?.b.lat).toBe(40.0015);
    expect(latitude).toHaveValue('40.001500');
  });

  it('leaves a line alone when a field is tabbed through unchanged', async () => {
    const user = userEvent.setup();
    render(<Harness activity={plain} />);
    drawLine(NORTH_LINE.a, NORTH_LINE.b);
    await user.click(screen.getByRole('button', { name: 'Highlight lap 2' }));
    const before = useLapTimingStore.getState().start;
    await user.click(screen.getByRole('textbox', { name: 'Start/finish line, end A latitude' }));
    await user.tab();
    await user.tab();
    expect(useLapTimingStore.getState().start).toBe(before);
    expect(useInteractionStore.getState().selectedLapIndex).toBeDefined();
  });

  it('moves a line by drawing it again, and keeps focus in the panel when the drawing ends', async () => {
    const user = userEvent.setup();
    render(<Harness activity={plain} />);
    drawLine(NORTH_LINE.a, NORTH_LINE.b);
    await user.click(screen.getByRole('button', { name: 'Move Start/finish line' }));
    expect(screen.getByRole('status')).toHaveTextContent(/first end/);
    // The old line stays until the new one is placed.
    expect(useLapTimingStore.getState().start).toEqual(NORTH_LINE);
    drawLine(SOUTH_LINE.a, SOUTH_LINE.b);
    expect(useLapTimingStore.getState().start).toEqual(SOUTH_LINE);
    await user.click(screen.getByRole('button', { name: 'Move Start/finish line' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.getByRole('region', { name: 'Lap timing' })).toHaveFocus());
    // A press that leaves its button there leaves focus there too.
    await user.click(screen.getByRole('button', { name: 'Draw start/finish line' }));
    act(() => useLapTimingStore.getState().setMapCenter(NORTH_LINE.a));
    await user.click(screen.getByRole('button', { name: 'Place at the map\u2019s centre' }));
    expect(screen.getByRole('button', { name: 'Place at the map\u2019s centre' })).toHaveFocus();
  });

  it('starts another activity with none of the lines or the drawing of the last', () => {
    const first = render(<Harness activity={plain} />);
    drawLine(NORTH_LINE.a, NORTH_LINE.b);
    act(() => useLapTimingStore.getState().beginDraw('sector:0'));
    first.unmount();
    expect(useLapTimingStore.getState()).toMatchObject({ start: undefined, drawing: undefined, sectors: [] });
  });

  it('times sectors with lines, marks the best of each, and shows the theoretical best', async () => {
    const user = userEvent.setup();
    render(<Harness activity={plain} />);
    drawLine(NORTH_LINE.a, NORTH_LINE.b);
    await user.click(screen.getByRole('button', { name: 'Add a sector line' }));
    act(() => {
      useLapTimingStore.getState().placePoint(SOUTH_LINE.a);
      useLapTimingStore.getState().placePoint(SOUTH_LINE.b);
    });
    expect(screen.getByRole('columnheader', { name: 'Sector 2' })).toBeInTheDocument();
    expect(screen.getByRole('row', { name: /Theoretical best/ })).toBeInTheDocument();
    expect(rows()[2]!.textContent).toMatch(/\(best\).*\(best\).*\(best\)/);
  });

  it('removes a line, and stops adding sector lines at 8', async () => {
    const user = userEvent.setup();
    render(<Harness activity={plain} />);
    drawLine(NORTH_LINE.a, NORTH_LINE.b);
    for (let k = 0; k < 8; k += 1) {
      await user.click(screen.getByRole('button', { name: 'Add a sector line' }));
      drawLine(EAST_LINE.a, { lat: EAST_LINE.b.lat + k * 1e-4, lon: EAST_LINE.b.lon });
    }
    expect(screen.getByRole('button', { name: 'Add a sector line' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Remove Sector line 8' }));
    expect(screen.getByRole('button', { name: 'Add a sector line' })).toBeEnabled();
    await user.click(screen.getByRole('button', { name: 'Remove Start/finish line' }));
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('draws a start line and a finish line in point to point mode, and times one run', async () => {
    const user = userEvent.setup();
    render(<Harness activity={plain} />);
    await user.click(screen.getByRole('radio', { name: 'Point to point' }));
    expect(screen.queryByRole('button', { name: 'Draw start/finish line' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Draw start line' }));
    act(() => {
      useLapTimingStore.getState().placePoint(NORTH_LINE.a);
      useLapTimingStore.getState().placePoint(NORTH_LINE.b);
    });
    await user.click(screen.getByRole('button', { name: 'Draw finish line' }));
    act(() => {
      useLapTimingStore.getState().placePoint(SOUTH_LINE.a);
      useLapTimingStore.getState().placePoint(SOUTH_LINE.b);
    });
    expect(rows().map((row) => row.querySelector('th')?.textContent)).toEqual(['Out lap', 'Run 1', 'In lap']);
  });

  it('picks a timed lap out through the same selection as the file laps', async () => {
    const user = userEvent.setup();
    render(<Harness activity={plain} />);
    drawLine(NORTH_LINE.a, NORTH_LINE.b);
    await user.click(screen.getByRole('button', { name: 'Highlight lap 2' }));
    expect(useInteractionStore.getState().selectedLapIndex).toBeGreaterThanOrEqual(100_000);
    expect(screen.getByRole('button', { name: 'Highlight lap 2' })).toHaveAttribute('aria-pressed', 'true');
    // The untimed out lap has nothing to pick.
    expect(screen.queryByRole('button', { name: 'Highlight out lap' })).toBeNull();
  });

  it('shows the gap to the best lap and the predicted time for the point under the pointer', () => {
    render(<Harness activity={plain} />);
    drawLine(NORTH_LINE.a, NORTH_LINE.b);
    expect(screen.getByTestId('lap-delta')).toHaveTextContent(/Point at a timed lap/);
    // A point half way round lap 1 (the slowest but one).
    const halfWay = plain.points.findIndex((point) => point.time!.getTime() >= T0 + 6283 + 12_500);
    act(() => useInteractionStore.getState().setHoveredPoint(halfWay, 'map'));
    expect(screen.getByTestId('lap-delta')).toHaveTextContent(/Lap 1, \d+ m in: \+\d\.\d\d s to the best lap, on for 0:2\d\.\d{3}\./);
    // In the best lap itself.
    const inBest = plain.points.findIndex((point) => point.time!.getTime() >= T0 + 6283 + 25_133 + 5000);
    act(() => useInteractionStore.getState().setHoveredPoint(inBest, 'chart'));
    expect(screen.getByTestId('lap-delta')).toHaveTextContent(/Lap 2, \d+ m in: the best lap\./);
    // In the out lap: nothing timed.
    act(() => useInteractionStore.getState().setHoveredPoint(2, 'map'));
    expect(screen.getByTestId('lap-delta')).toHaveTextContent(/Point at a timed lap/);
  });
});

describe('the logger\u2019s laps (AV-1303)', () => {
  it('lists the file\u2019s laps by default and switches to the reader\u2019s lines', async () => {
    const user = userEvent.setup();
    render(<Harness activity={logger} />);
    expect(screen.getByRole('radio', { name: 'Laps from the file' })).toBeChecked();
    expect(rows().map((row) => row.textContent)).toEqual(['Lap 10:30.000', 'Lap 20:22.500 (best)']);
    expect(screen.queryByRole('button', { name: 'Draw start/finish line' })).toBeNull();
    expect(screen.getByText(/Sectors need lines/)).toBeInTheDocument();

    await user.click(screen.getByRole('radio', { name: 'My lines' }));
    expect(screen.getByRole('button', { name: 'Draw start/finish line' })).toBeInTheDocument();
    expect(screen.queryByRole('table')).toBeNull();
    await user.click(screen.getByRole('radio', { name: 'Laps from the file' }));
    expect(rows()).toHaveLength(2);
  });

  it('reads a lap that began before the first fix from the fix, not from the lap\u2019s start', () => {
    const early = activityFromSamples(samples, 'motorsport', [
      { index: 0, startTime: new Date(T0 - 30_000), endTime: new Date(T0 + 30_000) },
      { index: 1, startTime: new Date(T0 + 30_000), endTime: new Date(T0 + 60_000) },
    ]);
    render(<Harness activity={early} />);
    // 5 s after the first fix, in lap 1, is 5 s into what was driven: the car was 100 m on.
    act(() => useInteractionStore.getState().setHoveredPoint(early.points.findIndex((p) => p.time!.getTime() >= T0 + 5000), 'map'));
    expect(screen.getByTestId('lap-delta')).toHaveTextContent(/Lap 1, 10\d m in: /);
  });

  it('shows the gap in a file lap that runs past the recording, and never when the readout cannot be made', () => {
    const past = activityFromSamples(samples, 'motorsport', [
      { index: 0, startTime: new Date(T0 - 1000), endTime: new Date(T0 + 20_000) },
      { index: 1, startTime: new Date(T0 + 20_000), endTime: new Date(T0 + 70_000) },
    ]);
    render(<Harness activity={past} />);
    act(() => useInteractionStore.getState().setHoveredPoint(past.points.findIndex((p) => p.time!.getTime() >= T0 + 60_000), 'map'));
    expect(screen.getByTestId('lap-delta')).toHaveTextContent(/Lap 2, \d+ m in: /);
  });

  it('does not offer the choice for a motorsport file with one lap, or another sport with two', () => {
    const one = activityFromSamples(samples, 'motorsport', [{ index: 0, startTime: new Date(T0), endTime: new Date(T0 + 30_000) }]);
    const { unmount } = render(<Harness activity={one} />);
    expect(screen.queryByRole('radio', { name: 'My lines' })).toBeNull();
    unmount();
    render(<Harness activity={{ ...plain, laps: logger.laps }} />);
    expect(screen.queryByRole('radio', { name: 'My lines' })).toBeNull();
  });
});

describe('lines saved on this device (AV-1303, TD-111)', () => {
  it('saves a set when drawn and changed, offers it for the same place, and lists and removes it', async () => {
    const user = userEvent.setup();
    const first = render(<Harness activity={plain} />);
    drawLine(NORTH_LINE.a, NORTH_LINE.b);
    await user.click(screen.getByRole('button', { name: 'Add a sector line' }));
    drawLine(SOUTH_LINE.a, SOUTH_LINE.b);
    const stored = JSON.parse(localStorage.getItem(TIMING_LINES_STORAGE_KEY)!);
    // One set, changed in place.
    expect(stored).toHaveLength(1);
    expect(stored[0].sectors).toHaveLength(1);
    expect(within(screen.getByRole('list', { name: 'Saved lines' })).getAllByRole('listitem')).toHaveLength(1);
    first.unmount();

    // The same place, in another activity: offered.
    render(<Harness activity={{ ...activityFromSamples(circuitSamples({ speeds: [18, 18] })), id: 'another' }} />);
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.getByText('Use the lines saved for this place?')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Not now' }));
    expect(screen.queryByText('Use the lines saved for this place?')).toBeNull();
    expect(useLapTimingStore.getState().start).toBeUndefined();
  });

  it('uses a saved set when asked, and removes one from the list', async () => {
    const user = userEvent.setup();
    const first = render(<Harness activity={plain} />);
    drawLine(NORTH_LINE.a, NORTH_LINE.b);
    first.unmount();

    render(<Harness activity={{ ...plain, id: 'again' }} />);
    await user.click(screen.getByRole('button', { name: 'Use' }));
    expect(rows().length).toBeGreaterThan(3);
    await user.click(screen.getByRole('button', { name: /Remove saved lines near/ }));
    expect(localStorage.getItem(TIMING_LINES_STORAGE_KEY)).toBe('[]');
    expect(screen.queryByRole('list', { name: 'Saved lines' })).toBeNull();
    // The lines in use stay for this activity.
    expect(screen.getByRole('table')).toBeInTheDocument();
  });

  it('offers nothing for a place no saved line crosses', () => {
    localStorage.setItem(
      TIMING_LINES_STORAGE_KEY,
      JSON.stringify([{ id: 'x', mode: 'circuit', start: { a: { lat: 10, lon: 10 }, b: { lat: 10.001, lon: 10 } }, sectors: [], savedAt: 1 }]),
    );
    render(<Harness activity={plain} />);
    expect(screen.queryByText('Use the lines saved for this place?')).toBeNull();
  });
});
