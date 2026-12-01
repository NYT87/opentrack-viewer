import { beforeEach, describe, expect, it } from 'vitest';
import { MAX_SAVED_SETS, TIMING_LINES_STORAGE_KEY, findSavedSetFor, readSavedSets, removeLineSet, saveLineSet } from './savedLines';
import { EAST_LINE, NORTH_LINE, SOUTH_LINE, circuitSamples } from '../../test/helpers/lapRoute';

beforeEach(() => localStorage.clear());

describe('saved timing lines (AV-1303, TD-111)', () => {
  it('keeps a set with coordinates rounded to 1e-6 degrees, and nothing else', () => {
    saveLineSet('a', { mode: 'circuit', start: { a: { lat: 40.123456789, lon: -3.987654321 }, b: { lat: 40.1, lon: -3.9 } }, sectors: [EAST_LINE] });
    const stored = JSON.parse(localStorage.getItem(TIMING_LINES_STORAGE_KEY)!);
    expect(stored).toHaveLength(1);
    expect(Object.keys(stored[0]).sort()).toEqual(['id', 'mode', 'savedAt', 'sectors', 'start']);
    expect(stored[0].start.a).toEqual({ lat: 40.123457, lon: -3.987654 });
  });

  it('replaces a changed set by its id, newest first, and removes one', () => {
    saveLineSet('a', { mode: 'circuit', start: NORTH_LINE, sectors: [] });
    saveLineSet('b', { mode: 'circuit', start: SOUTH_LINE, sectors: [] });
    saveLineSet('a', { mode: 'circuit', start: NORTH_LINE, sectors: [EAST_LINE] });
    expect(readSavedSets().map((set) => [set.id, set.sectors.length])).toEqual([['a', 1], ['b', 0]]);
    removeLineSet('a');
    expect(readSavedSets().map((set) => set.id)).toEqual(['b']);
  });

  it('keeps at most 20, dropping the oldest', () => {
    for (let i = 0; i < MAX_SAVED_SETS + 3; i += 1) {
      saveLineSet(`s${i}`, { mode: 'circuit', start: NORTH_LINE, sectors: [] });
    }
    const ids = readSavedSets().map((set) => set.id);
    expect(ids).toHaveLength(MAX_SAVED_SETS);
    expect(ids).not.toContain('s0');
  });

  it('does not save a set without a start line, or a point to point set without a finish line', () => {
    saveLineSet('a', { mode: 'circuit', sectors: [] });
    saveLineSet('b', { mode: 'pointToPoint', start: NORTH_LINE, sectors: [] });
    expect(readSavedSets()).toEqual([]);
  });

  it('keeps a finish line while the set is a circuit', () => {
    saveLineSet('a', { mode: 'circuit', start: NORTH_LINE, finish: SOUTH_LINE, sectors: [] });
    expect(readSavedSets()[0]!.finish).toEqual(SOUTH_LINE);
  });

  it('trusts only what it wrote: junk and bad lines are dropped on read', () => {
    localStorage.setItem(
      TIMING_LINES_STORAGE_KEY,
      JSON.stringify([
        { id: 'ok', mode: 'circuit', start: NORTH_LINE, sectors: [NORTH_LINE, { a: { lat: 'x' } }], savedAt: 5, extra: 'dropped' },
        { id: 'bad', mode: 'circuit', start: { a: { lat: 95, lon: 0 }, b: { lat: 0, lon: 0 } }, sectors: [] },
        'junk',
        null,
      ]),
    );
    const sets = readSavedSets();
    expect(sets.map((set) => set.id)).toEqual(['ok']);
    expect(sets[0]!.sectors).toHaveLength(1);
    expect('extra' in sets[0]!).toBe(false);
    localStorage.setItem(TIMING_LINES_STORAGE_KEY, '{not json');
    expect(readSavedSets()).toEqual([]);
  });

  it('offers the first set whose start line the route crosses, and none for another place', () => {
    const elsewhere = { a: { lat: 41, lon: 0 }, b: { lat: 41.001, lon: 0 } };
    saveLineSet('here', { mode: 'circuit', start: NORTH_LINE, sectors: [] });
    saveLineSet('there', { mode: 'circuit', start: elsewhere, sectors: [] });
    const samples = circuitSamples({ speeds: [20] });
    expect(findSavedSetFor(samples)?.id).toBe('here');
    removeLineSet('here');
    expect(findSavedSetFor(samples)).toBeUndefined();
  });
});
