import { countedCrossings, type TimingSample } from './crossings';
import { MAX_SECTOR_LINES, isGate, type Gate } from './gates';
import type { TimingLines, TimingMode } from './timing';

/**
 * AV-1303 (TD-111). The timing lines this device remembers, in local storage, with the place they
 * mark. A set is the coordinates of its lines, rounded to a metre or so (1e-6 degrees), the mode and
 * when it was saved: no value from a file, no file name, no time from a recording. At most 20 are
 * kept, the oldest dropped. Never put in a file or sent anywhere.
 */
export const TIMING_LINES_STORAGE_KEY = 'opentrack.timingLines.v1';
export const MAX_SAVED_SETS = 20;

export interface SavedLineSet extends Omit<TimingLines, 'start'> {
  start: Gate;
  id: string;
  savedAt: number;
}

const round = (degrees: number) => Math.round(degrees * 1e6) / 1e6;
const roundGate = (gate: Gate): Gate => ({
  a: { lat: round(gate.a.lat), lon: round(gate.a.lon) },
  b: { lat: round(gate.b.lat), lon: round(gate.b.lon) },
});

/** Only what this app writes is trusted: a bad entry is dropped whole. */
function sanitize(entry: unknown): SavedLineSet | undefined {
  const set = entry as Partial<SavedLineSet> | null;
  if (!set || typeof set !== 'object' || typeof set.id !== 'string' || !isGate(set.start)) return undefined;
  const mode: TimingMode = set.mode === 'pointToPoint' ? 'pointToPoint' : 'circuit';
  if (mode === 'pointToPoint' && !isGate(set.finish)) return undefined;
  const sectors = Array.isArray(set.sectors) ? set.sectors.filter(isGate).slice(0, MAX_SECTOR_LINES).map(roundGate) : [];
  return {
    id: set.id.slice(0, 40),
    mode,
    start: roundGate(set.start),
    // Kept in either mode, so a finish line survives a look at the circuit.
    ...(isGate(set.finish) ? { finish: roundGate(set.finish) } : {}),
    sectors,
    savedAt: Number(set.savedAt) || 0,
  };
}

/** Newest first. */
export function readSavedSets(): SavedLineSet[] {
  try {
    const parsed: unknown = JSON.parse(globalThis.localStorage?.getItem(TIMING_LINES_STORAGE_KEY) ?? '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed.map(sanitize).filter((set): set is SavedLineSet => set !== undefined).sort((a, b) => b.savedAt - a.savedAt);
  } catch {
    // Blocked or private storage, or text that is not ours: nothing is remembered.
    return [];
  }
}

function writeSets(sets: SavedLineSet[]): void {
  try {
    globalThis.localStorage?.setItem(TIMING_LINES_STORAGE_KEY, JSON.stringify(sets.slice(0, MAX_SAVED_SETS)));
  } catch {
    // Remembering is a convenience: a full or blocked store does not stop the lines being used.
  }
}

/** Saves a set (by its id: a changed set replaces its earlier self). Needs a start line, and a finish line for point to point. */
export function saveLineSet(id: string, lines: TimingLines): void {
  if (!isGate(lines.start) || (lines.mode === 'pointToPoint' && !isGate(lines.finish))) return;
  const entry = sanitize({ ...lines, id, savedAt: Date.now() });
  if (entry) writeSets([entry, ...readSavedSets().filter((set) => set.id !== id)]);
}

export function removeLineSet(id: string): void {
  writeSets(readSavedSets().filter((set) => set.id !== id));
}

/** The newest saved set whose start line the route crosses: the place this activity was recorded at. */
export function findSavedSetFor(samples: TimingSample[], sets: SavedLineSet[] = readSavedSets()): SavedLineSet | undefined {
  return sets.find((set) => countedCrossings(samples, set.start).length > 0);
}

export function newLineSetId(): string {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}
