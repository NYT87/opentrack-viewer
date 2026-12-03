import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, renderHook, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { TrackSessionLinks } from './TrackSessionLinks';
import { useOverlayLapSource } from './useOverlayLapSource';
import { ROUTES } from '../app/routes';
import { useLapTimingStore } from '../state/lapTimingStore';
import { useMapImageStore } from '../state/mapImageStore';
import { useMapVideoStore } from '../state/mapVideoStore';
import { useOverlayStore } from '../state/overlayStore';
import { makeActivity } from '../test/helpers/activity';
import { NORTH_LINE, circuitSamples, activityFromSamples } from '../test/helpers/lapRoute';

/**
 * AV-1403 (TD-121). *Use this session*: each hand-over, the page's own session left as it was, and the exported lap.
 */
const T0 = Date.parse('2026-09-24T08:00:00Z');
const ride = makeActivity(
  Array.from({ length: 10 }, (_, i) => ({ time: new Date(T0 + i * 1000), lat: 10 + i * 0.001, lon: 20 + i * 0.002 })),
);
const lapRange = { startIndex: 2, endIndex: 5 };

const tree = (activity = ride, props: { lapRange?: typeof lapRange; lapName?: string } = { lapRange, lapName: 'Lap 2 (best)' }) => (
  <MemoryRouter initialEntries={[ROUTES.trackSession]}>
    <Routes>
      <Route path={ROUTES.trackSession} element={<TrackSessionLinks activity={activity} {...props} />} />
      <Route path={ROUTES.overlays} element={<p>overlay page</p>} />
      <Route path={ROUTES.mapVideo} element={<p>map video page</p>} />
    </Routes>
  </MemoryRouter>
);

let saved: Blob[] = [];
beforeEach(() => {
  useOverlayStore.getState().clear();
  useLapTimingStore.getState().reset();
  useOverlayStore.setState({ canvasMode: false, pendingStartLayout: undefined });
  useMapVideoStore.setState({ activity: undefined, origin: undefined });
  useMapImageStore.setState({ chosen: true });
  saved = [];
  const blobs = new Map<string, Blob>();
  Object.defineProperty(URL, 'createObjectURL', {
    value: (blob: Blob) => {
      const url = `blob:test/${blobs.size}`;
      blobs.set(url, blob);
      return url;
    },
    configurable: true,
    writable: true,
  });
  Object.defineProperty(URL, 'revokeObjectURL', { value: () => {}, configurable: true, writable: true });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    saved.push(blobs.get(this.href)!);
  });
});
afterEach(() => {
  Reflect.deleteProperty(URL, 'createObjectURL');
  Reflect.deleteProperty(URL, 'revokeObjectURL');
  vi.restoreAllMocks();
});

describe('Use this session (AV-1403)', () => {
  it('hands the session to the overlay page, opens the canvas and asks for Motorsport', async () => {
    render(tree());
    await userEvent.click(screen.getByRole('button', { name: 'Make an overlay' }));

    const { source, canvasMode, pendingStartLayout } = useOverlayStore.getState();
    expect(screen.getByText('overlay page')).toBeInTheDocument();
    expect(source.activity).toBe(ride);
    expect(source.activityOrigin).toBe('hand');
    expect(source.focusedSection).toBeUndefined();
    expect(canvasMode).toBe(true);
    expect(pendingStartLayout).toBe('motorsport');
    // A map image chosen earlier would take the page from the canvas.
    expect(useMapImageStore.getState().chosen).toBe(false);
  });

  it('keeps a video already held on the overlay page', async () => {
    const video = { file: new File([new Uint8Array(4)], 'clip.mp4'), timing: { durationSeconds: 9, frameIntervalSeconds: 0.1 } };
    act(() => useOverlayStore.getState().setVideo(video));
    render(tree());
    await userEvent.click(screen.getByRole('button', { name: 'Make an overlay' }));
    expect(useOverlayStore.getState().source.video).toBe(video);
    expect(useOverlayStore.getState().source.activity).toBe(ride);
  });

  it('keeps the offset of a sync when the same session is handed over again', async () => {
    act(() => {
      useOverlayStore.getState().setActivity(ride, 'hand');
      useOverlayStore.getState().setOffsetSeconds(12);
    });
    render(tree());
    await userEvent.click(screen.getByRole('button', { name: 'Make an overlay' }));
    expect(useOverlayStore.getState().offsetSeconds).toBe(12);
  });

  it('hands the whole session to the map video, or with Only <lap> ticked the lap alone', async () => {
    const { unmount } = render(tree());
    await userEvent.click(screen.getByRole('button', { name: 'Make a map video' }));
    expect(screen.getByText('map video page')).toBeInTheDocument();
    expect(useMapVideoStore.getState().origin).toBe('trackSession');
    expect(useMapVideoStore.getState().activity).toBe(ride);
    unmount();

    render(tree());
    await userEvent.click(screen.getByRole('checkbox', { name: 'Only Lap 2 (best)' }));
    await userEvent.click(screen.getByRole('button', { name: 'Make a map video' }));
    const held = useMapVideoStore.getState().activity!;
    expect(held).not.toBe(ride);
    expect(held.points).toHaveLength(4);
    expect(ride.points).toHaveLength(10);
  });

  it('offers no lap without one, and no map video where the lap has no route', async () => {
    const { unmount } = render(tree(ride, {}));
    expect(screen.queryByRole('checkbox', { name: /^Only/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: 'Selected section' })).not.toBeInTheDocument();
    unmount();

    const partlyLocated = makeActivity([
      { lat: 10, lon: 20 },
      { lat: 10.001, lon: 20.001 },
      { elevationMeters: 1 },
      { elevationMeters: 2 },
    ]);
    render(tree(partlyLocated, { lapRange: { startIndex: 2, endIndex: 3 }, lapName: 'Lap 3' }));
    expect(screen.getByRole('button', { name: 'Make a map video' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Only Lap 3' }));
    expect(screen.queryByRole('button', { name: 'Make a map video' })).not.toBeInTheDocument();
    expect(screen.getByText(/no GPS coordinates/)).toBeInTheDocument();
  });

  it('exports the lap alone, the choice named for it, and the whole session when asked', async () => {
    render(tree());
    expect(screen.getByRole('radio', { name: 'Lap 2 (best)' })).toBeChecked();
    await userEvent.click(screen.getByRole('button', { name: 'Rewrite as GPX' }));
    expect((await saved[0]!.text()).match(/<trkpt/g)).toHaveLength(4);
    await userEvent.click(screen.getByRole('radio', { name: 'Whole activity' }));
    await userEvent.click(screen.getByRole('button', { name: 'Rewrite as GPX' }));
    expect((await saved[1]!.text()).match(/<trkpt/g)).toHaveLength(10);
  });

  it('carries the page\'s laps: a log with laps of its own timed by My lines arrives timed by the lines, for that activity only', async () => {
    const samples = circuitSamples({ speeds: [20, 20, 20] });
    const t = (i: number) => new Date(samples[i]!.time);
    const run = activityFromSamples(samples, 'motorsport', [
      { index: 0, startTime: t(0), endTime: t(Math.floor(samples.length / 2)) },
      { index: 1, startTime: t(Math.floor(samples.length / 2)), endTime: t(samples.length - 1) },
    ]);
    const before = JSON.stringify(run.points);
    act(() => {
      const store = useLapTimingStore.getState();
      store.beginDraw('start');
      store.placePoint(NORTH_LINE.a);
      store.placePoint(NORTH_LINE.b);
      store.setSource('lines');
    });
    render(tree(run, {}));
    await userEvent.click(screen.getByRole('button', { name: 'Make an overlay' }));
    // Leaving the page lets the box's lines go.
    act(() => useLapTimingStore.getState().reset());

    const { result, rerender } = renderHook(({ a }) => useOverlayLapSource(a), { initialProps: { a: useOverlayStore.getState().source.activity } });
    expect(result.current.from).toBe('viewer');
    expect(result.current.source?.kind).toBe('lines');
    expect(JSON.stringify(run.points)).toBe(before);

    // Another activity chosen on the overlay page resolves as it always did (here, by the file's laps or none).
    const other = activityFromSamples(samples, 'motorsport', run.laps);
    act(() => useOverlayStore.getState().setActivity(other, 'hand'));
    expect(useOverlayStore.getState().handedLaps).toBeUndefined();
    rerender({ a: other });
    expect(result.current.from).toBe('file');
  });
});
