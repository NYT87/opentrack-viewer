import { beforeEach, describe, expect, it } from 'vitest';
import { forgetMapping, headerKey, MAPPINGS_STORAGE_KEY, recallMapping, rememberMapping } from './mappingMemory';
import type { ColumnMapping } from './fields';

const mapping: ColumnMapping = {
  delimiter: ';', decimal: ',', sport: 'motorsport',
  columns: [{ field: 'timeSeconds', unit: 's' }, { field: 'speed', unit: 'mph' }, { field: 'rpm' }, { field: 'ignore' }],
};

beforeEach(() => localStorage.clear());

describe('remembered column mappings (AV-1302, TD-110)', () => {
  it('is found again by the header names, however they are cased and unit-marked', () => {
    const key = headerKey(['Time', 'Speed (mph)', 'RPM', 'Note']);
    rememberMapping(key, mapping);
    expect(recallMapping(headerKey(['TIME', 'speed (mph)', 'rpm', 'note']), 4)).toEqual(mapping);
    expect(recallMapping(headerKey(['Time', 'Speed (mph)', 'RPM', 'Other']), 4)).toBeUndefined();
    expect(recallMapping(key, 5)).toBeUndefined();
  });

  it('stores the choices and never a value, nor the file name', () => {
    rememberMapping(headerKey(['Time', 'Speed (mph)', 'RPM', 'Note']), mapping);
    const stored = localStorage.getItem(MAPPINGS_STORAGE_KEY)!;
    expect(Object.keys(JSON.parse(stored))).toHaveLength(1);
    const entry = Object.values(JSON.parse(stored))[0] as Record<string, unknown>;
    expect(Object.keys(entry).sort()).toEqual(['at', 'columns', 'decimal', 'delimiter', 'sport']);
    // No header name is kept either: the key is a hash.
    expect(stored).not.toMatch(/Note|\(mph\)/i);
  });

  it('keeps at most 50 layouts, dropping the oldest, and forgets one on request', () => {
    for (let i = 0; i < 55; i += 1) rememberMapping(headerKey([`a${i}`, 'b']), { ...mapping, columns: [{ field: 'lat' }, { field: 'lon' }] });
    expect(Object.keys(JSON.parse(localStorage.getItem(MAPPINGS_STORAGE_KEY)!))).toHaveLength(50);
    const key = headerKey(['a54', 'b']);
    expect(recallMapping(key, 2)).toBeDefined();
    forgetMapping(key);
    expect(recallMapping(key, 2)).toBeUndefined();
  });

  it('trusts only what it wrote: an unknown field or unit, and text that is not JSON, are not used', () => {
    const key = headerKey(['a', 'b']);
    localStorage.setItem(MAPPINGS_STORAGE_KEY, JSON.stringify({ [key]: { at: 1, delimiter: 'x', decimal: 'y', sport: 'boat', columns: [{ field: '<script>' }, { field: 'speed', unit: 'furlongs' }] } }));
    expect(recallMapping(key, 2)).toEqual({ delimiter: ',', decimal: '.', sport: 'unknown', columns: [{ field: 'ignore' }, { field: 'speed' }] });
    localStorage.setItem(MAPPINGS_STORAGE_KEY, 'not json');
    expect(recallMapping(key, 2)).toBeUndefined();
  });

  it('does not offer a mapping for a header that states another unit, and survives odd storage (review)', () => {
    rememberMapping(headerKey(['Time', 'Speed (km/h)']), { ...mapping, columns: [{ field: 'timeSeconds', unit: 's' }, { field: 'speed', unit: 'kmh' }] });
    expect(recallMapping(headerKey(['time', 'speed_kmh']), 2)).toBeDefined();
    expect(recallMapping(headerKey(['Time', 'Speed (mph)']), 2)).toBeUndefined();
    const key = headerKey(['a', 'b']);
    localStorage.setItem(MAPPINGS_STORAGE_KEY, JSON.stringify({ x: null, [key]: { at: 1, delimiter: ',', decimal: '.', sport: 'toString', columns: [{ field: 'lat' }, { field: 'lon' }] } }));
    expect(recallMapping(key, 2)?.sport).toBe('unknown');
    rememberMapping(headerKey(['c', 'd']), mapping);
    expect(Object.keys(JSON.parse(localStorage.getItem(MAPPINGS_STORAGE_KEY)!))).toContain(headerKey(['c', 'd']));
  });
});
