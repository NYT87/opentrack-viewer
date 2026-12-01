import type { ColumnMapping, CsvField } from './fields';
import { FIELD_SPEC, normalizeHeader } from './fields';
import { ACTIVITY_SPORT_LABELS, type ActivitySport } from '../../domain/activity';

/**
 * AV-1302 (TD-110). The column mappings this device remembers, in local storage: a mapping per header
 * layout, found by a hash of the header names alone. What is stored is the choices (which column is what,
 * its unit, the delimiter, the decimal separator, the sport) and never a value from a file; the file's
 * name is not stored either. At most 50 layouts are kept, the oldest dropped.
 */
export const MAPPINGS_STORAGE_KEY = 'opentrack.csvMappings.v1';
const MAX_ENTRIES = 50;

interface Stored extends ColumnMapping {
  at: number;
}

/** A 53-bit string hash (cyrb53) of the normalized header names, so two layouts rarely share a key. */
export function headerKey(header: string[]): string {
  // The unit a header states is part of the layout: `Speed (km/h)` and `Speed (mph)` are two exports.
  const text = header
    .map((name) => {
      const { key, unit } = normalizeHeader(name);
      return `${key || name.trim().toLowerCase()}|${unit.replace(/[^a-z0-9%]/g, '')}`;
    })
    .join('\u001f');
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ code, 2654435761);
    h2 = Math.imul(h2 ^ code, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${header.length}-${(4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36)}`;
}

function readAll(): Record<string, Stored> {
  try {
    const parsed: unknown = JSON.parse(globalThis.localStorage?.getItem(MAPPINGS_STORAGE_KEY) ?? '{}');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return Object.fromEntries(Object.entries(parsed).filter(([, entry]) => entry && typeof entry === 'object')) as Record<string, Stored>;
  } catch {
    // Blocked or private storage, or text that is not ours: nothing is remembered.
    return {};
  }
}

function writeAll(all: Record<string, Stored>): void {
  try {
    const entries = Object.entries(all).sort((a, b) => (Number(b[1].at) || 0) - (Number(a[1].at) || 0)).slice(0, MAX_ENTRIES);
    globalThis.localStorage?.setItem(MAPPINGS_STORAGE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // Remembering is a convenience: a full or blocked store does not stop the file opening.
  }
}

/** Only what this app writes is trusted: anything else in the entry is dropped. */
function sanitize(entry: Stored | undefined, columnCount: number): ColumnMapping | undefined {
  if (!entry || !Array.isArray(entry.columns) || entry.columns.length !== columnCount) return undefined;
  const sport = Object.hasOwn(ACTIVITY_SPORT_LABELS, entry.sport) ? (entry.sport as ActivitySport) : 'unknown';
  const columns = entry.columns.map((column) => {
    const field = FIELD_SPEC.has(column?.field as CsvField) ? (column.field as CsvField) : 'ignore';
    const unit = FIELD_SPEC.get(field)?.units?.find((candidate) => candidate.id === column.unit)?.id;
    return unit ? { field, unit } : { field };
  });
  return {
    delimiter: [',', ';', '\t'].includes(entry.delimiter) ? entry.delimiter : ',',
    decimal: entry.decimal === ',' ? ',' : '.',
    sport,
    columns,
  };
}

export function recallMapping(key: string, columnCount: number): ColumnMapping | undefined {
  return sanitize(readAll()[key], columnCount);
}

export function rememberMapping(key: string, mapping: ColumnMapping): void {
  const all = readAll();
  all[key] = { ...mapping, columns: mapping.columns.map((c) => (c.unit ? { field: c.field, unit: c.unit } : { field: c.field })), at: Date.now() };
  writeAll(all);
}

export function forgetMapping(key: string): void {
  const all = readAll();
  delete all[key];
  writeAll(all);
}
