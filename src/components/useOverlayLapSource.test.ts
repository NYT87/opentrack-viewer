import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TIMING_LINES_STORAGE_KEY } from '../domain/laps/savedLines';
import { useLapTimingStore } from '../state/lapTimingStore';
import { MOTORSPORT_LINES, NORTH_LINE, motorsportRun } from '../test/helpers/lapRoute';
import { useOverlayLapSource } from './useOverlayLapSource';

/** AV-1304 (TD-112). The laps the overlay times by, as the page resolves them from the viewer's choices. */
const ride = motorsportRun();
const saved = [{ id: 's', mode: 'circuit', start: NORTH_LINE, sectors: [], savedAt: 1 }];

beforeEach(() => {
  localStorage.clear();
  useLapTimingStore.setState(useLapTimingStore.getInitialState());
});
afterEach(() => localStorage.clear());

describe('useOverlayLapSource (AV-1304)', () => {
  it('has no laps for no activity, or a route no line crosses', () => {
    expect(renderHook(() => useOverlayLapSource(undefined)).result.current).toEqual({ source: undefined, from: 'none' });
    expect(renderHook(() => useOverlayLapSource(ride)).result.current.from).toBe('none');
  });

  it('takes the set saved for the place, then the viewer’s own lines once they are drawn, and follows a change of them', () => {
    localStorage.setItem(TIMING_LINES_STORAGE_KEY, JSON.stringify(saved));
    const { result } = renderHook(() => useOverlayLapSource(ride));
    expect(result.current.from).toBe('saved');
    act(() => useLapTimingStore.setState({ mode: 'circuit', start: MOTORSPORT_LINES.start, sectors: MOTORSPORT_LINES.sectors }));
    expect(result.current).toMatchObject({ from: 'viewer', source: { kind: 'lines', lines: { start: NORTH_LINE, sectors: MOTORSPORT_LINES.sectors } } });
  });

  it('keeps the same source object while nothing it reads has changed, so a timeline is not rebuilt', () => {
    localStorage.setItem(TIMING_LINES_STORAGE_KEY, JSON.stringify(saved));
    const { result, rerender } = renderHook(() => useOverlayLapSource(ride));
    const first = result.current.source;
    rerender();
    expect(result.current.source).toBe(first);
  });
});
